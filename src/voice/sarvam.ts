// Sarvam engine: the app listens itself, cuts the mic into one clip per spoken line, and sends each
// clip to /api/stt (our server adds the key and calls Sarvam). Same controls and callbacks as the
// Chrome engine (SpeechInput), so the voice pill works the same with either.
//
//   hold   - everything said while holding is sent as one clip on release
//   locked - hands-free: a pause ends a line, each line is sent on its own
//
// Lines are transcribed in parallel but handed to the parser in the order they were spoken.
// The WAV that was sent is also the audio proof for the audit trail (one mic, not two).

import { encodeWav, FRAME, RATE, Resampler, StreamingVad } from './vad';
import { loadSilero, SILERO_FRAME, SpeechCutter, type SpeechScorer } from './silero';
import type { ListenState, SpeechCallbacks, VoiceInput } from './speech';
import { SILENCE_HINT_MS } from './speech';

/** Give up on one line after this long and say so. */
const REQUEST_TIMEOUT_MS = 12_000;
/** The app's own spoken question can still reach the mic just after it stops. */
const MUTE_TAIL_MS = 400;

const TAP_WORKLET = `
class BoliqcTap extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
}
registerProcessor('boliqc-tap', BoliqcTap);`;

export interface SarvamOptions {
  /** Shop words to bias recognition towards (the template's and factory's dimension names). */
  keyterms?: () => string[];
  endpoint?: string;
  fetchImpl?: typeof fetch;
  /** Seconds of audio Sarvam transcribed (what it bills on), for the usage counter. */
  onUsage?: (seconds: number) => void;
  /** How the mic is cut into lines: 'silero' (speech vs noise, default) or 'loudness' (the fallback). */
  cutter?: 'silero' | 'loudness';
  /** Told when Silero can't be used and the loudness rule takes over. */
  onCutter?: (cutter: 'loudness', reason: string) => void;
  /** For tests: a fake speech scorer instead of the Silero model. */
  loadScorer?: () => Promise<SpeechScorer>;
}

export type SttResult = { ok: true; text: string } | { ok: false; unavailable: boolean; message: string };

/** One clip -> text via our /api/stt. `unavailable` = switch to Chrome (no key, Sarvam down, offline). */
export async function transcribe(wav: Blob, opts: SarvamOptions = {}): Promise<SttResult> {
  const form = new FormData();
  form.append('file', wav, 'line.wav');
  form.append('keyterms', JSON.stringify(opts.keyterms?.() ?? []));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await (opts.fetchImpl ?? fetch)(opts.endpoint ?? '/api/stt', { method: 'POST', body: form, signal: ctrl.signal });
    const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string; message?: string };
    if (res.ok) return { ok: true, text: (body.text ?? '').trim() };
    if (res.status === 429) return { ok: false, unavailable: false, message: 'Sarvam is busy (rate limit). Say that line again.' };
    if (res.status === 413 || res.status === 400) return { ok: false, unavailable: false, message: 'That clip could not be sent. Say the line again.' };
    return { ok: false, unavailable: true, message: body.message ?? `Speech server error ${res.status}` };
  } catch (err) {
    const aborted = (err as Error)?.name === 'AbortError';
    return { ok: false, unavailable: !aborted, message: aborted ? 'Sarvam took too long. Say that line again.' : 'Speech server unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

export class SarvamInput implements VoiceInput {
  private state: ListenState = 'idle';
  /** Holding the button: lines are collected and sent as one clip on release. */
  private holding = false;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private tap: AudioNode | null = null;
  private resampler: Resampler | null = null;
  // the line cutter: Silero (speech vs noise) when it loaded, else the loudness rule
  private scorer: Promise<SpeechScorer> | null = null;
  private useSilero = true;
  private cutter = new SpeechCutter();
  private vad = new StreamingVad();
  private samples: number[] = [];
  private pumping: Promise<void> | null = null;
  private holdClips: Int16Array[] = [];
  private queue: Promise<void> = Promise.resolve();
  private muted = false;
  private muteUntil = 0;
  private heardAnything = false;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;
  private dead = false;
  lang = 'en-IN'; // Sarvam detects Hindi / English / mixed by itself

  constructor(private cb: SpeechCallbacks, private opts: SarvamOptions = {}) {
    this.useSilero = opts.cutter !== 'loudness';
  }

  get current(): ListenState { return this.state; }

  start(mode: 'hold' | 'locked') {
    if (this.state !== 'idle') { this.holding = mode === 'hold'; this.setState(mode); return; }
    this.dead = false;
    this.heardAnything = false;
    this.holdClips = [];
    this.samples = [];
    this.holding = mode === 'hold';
    this.cutter = new SpeechCutter();
    this.vad = new StreamingVad();
    if (this.useSilero) this.loadScorer();
    this.setState(mode);
    this.openMic().catch(() => {
      this.cb.onError('Microphone blocked or missing. Allow mic access in the address bar, or use the demo phrases.');
      this.closeMic();
      this.setState('idle');
    });
  }

  /** Slide-to-lock while holding: what was said so far goes now, then hands-free. */
  lock() {
    if (this.state !== 'hold') return;
    this.holding = false;
    this.setState('locked');
    this.sendHold();
  }

  /** Push-to-talk released: send everything said while holding. */
  release() {
    if (this.state !== 'hold') return;
    this.closeMic();
    this.setState('idle');
    void this.finish(true);
  }

  /** Stop hands-free: send the line in progress, then stop. */
  stop() {
    this.closeMic();
    this.setState('idle');
    this.cb.onHearing?.(false);
    void this.finish(false);
  }

  /** Nothing to restart: the app owns the mic stream (kept for the shared interface). */
  restart() {}

  /** While the app speaks its question, don't treat its voice as the inspector's line. */
  setMuted(m: boolean) {
    this.muted = m;
    if (m) {
      const open = this.activeCutter().flush();
      if (open) this.handleClip(open);
    } else this.muteUntil = Date.now() + MUTE_TAIL_MS;
  }

  /** Stop using this engine for good (the pill switched to Chrome). */
  dispose() { this.dead = true; this.closeMic(); this.state = 'idle'; }

  private setState(s: ListenState) { this.state = s; this.cb.onState(s); }

  private activeCutter(): { flush(): Int16Array | null; speaking: boolean } { return this.useSilero ? this.cutter : this.vad; }

  private loadScorer() {
    if (this.scorer) return;
    this.scorer = (this.opts.loadScorer ?? (() => loadSilero()))();
    this.scorer.catch((err) => {
      // offline on first use, or a browser that can't run it: carry on with the loudness rule
      this.useSilero = false;
      this.scorer = null;
      this.opts.onCutter?.('loudness', (err as Error)?.message ?? 'Speech detector could not load');
    });
  }

  /** After the mic stopped: score what is still queued, close the open line, send. */
  private async finish(wasHolding: boolean) {
    await this.pumping;
    if (this.useSilero) await this.pump();
    const last = this.activeCutter().flush();
    if (last) (wasHolding ? this.holdClips.push(last) : this.send(last));
    if (wasHolding && !this.holdClips.length && !this.heardAnything) this.cb.onError('Heard nothing. Keep holding until you finish speaking, or slide up to lock.');
    this.sendHold();
    this.holding = false;
  }

  private async openMic() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    if (this.state === 'idle') { this.closeMic(); return; } // released before the mic opened
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.resampler = new Resampler(ctx.sampleRate);
    const source = ctx.createMediaStreamSource(this.stream);
    const silent = ctx.createGain();
    silent.gain.value = 0;
    silent.connect(ctx.destination);
    if (ctx.audioWorklet) {
      const url = URL.createObjectURL(new Blob([TAP_WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(ctx, 'boliqc-tap');
      node.port.onmessage = (e) => this.onAudio(e.data as Float32Array);
      source.connect(node).connect(silent);
      this.tap = node;
    } else {
      // older browsers: the deprecated but universal ScriptProcessor
      const node = ctx.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => this.onAudio(e.inputBuffer.getChannelData(0).slice(0));
      source.connect(node).connect(silent);
      this.tap = node;
    }
    this.cb.onAudioStart?.();
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => { if (this.state !== 'idle' && !this.heardAnything) this.cb.onSilent?.(); }, SILENCE_HINT_MS);
  }

  /** Stop the mic. Audio already captured stays queued so finish() can still cut it. */
  private closeMic() {
    clearTimeout(this.silenceTimer);
    try { this.tap?.disconnect(); } catch { /* ignore */ }
    this.tap = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.resampler = null;
  }

  private onAudio(samples: Float32Array) {
    if (this.state === 'idle' || !this.resampler) return;
    const pcm = this.resampler.push(samples);
    const muted = this.muted || Date.now() < this.muteUntil;
    if (muted) return; // the app's own question: never part of a line
    for (let i = 0; i < pcm.length; i++) this.samples.push(pcm[i]);
    if (this.useSilero) { void this.pump(); return; }
    while (this.samples.length >= FRAME) this.feed(this.vad, Int16Array.from(this.samples.splice(0, FRAME)));
  }

  /** Score queued 32 ms frames with Silero, one at a time, in order. */
  private pump(): Promise<void> {
    this.pumping ??= (async () => {
      try {
        if (!this.scorer) this.loadScorer();
        const scorer = await this.scorer!;
        while (this.useSilero && this.samples.length >= SILERO_FRAME) {
          const frame = Int16Array.from(this.samples.splice(0, SILERO_FRAME));
          this.feed(this.cutter, frame, await scorer.score(frame));
        }
      } catch {
        // Silero failed: the loudness rule takes over, starting with the audio still queued
        this.useSilero = false;
        while (this.samples.length >= FRAME) this.feed(this.vad, Int16Array.from(this.samples.splice(0, FRAME)));
      } finally {
        this.pumping = null;
      }
    })();
    return this.pumping;
  }

  private feed(cut: SpeechCutter | StreamingVad, frame: Int16Array, p?: number) {
    const was = cut.speaking;
    const clip = cut instanceof SpeechCutter ? cut.push(frame, p ?? 0) : cut.push(frame);
    if (cut.speaking !== was) {
      this.cb.onHearing?.(cut.speaking);
      if (cut.speaking) { this.heardAnything = true; clearTimeout(this.silenceTimer); this.cb.onInterim('…'); }
    }
    if (clip) this.handleClip(clip);
  }

  private handleClip(pcm: Int16Array) {
    if (this.holding) this.holdClips.push(pcm);
    else this.send(pcm);
  }

  private sendHold() {
    if (!this.holdClips.length) return;
    const total = this.holdClips.reduce((n, c) => n + c.length, 0);
    const all = new Int16Array(total);
    let at = 0;
    for (const c of this.holdClips) { all.set(c, at); at += c.length; }
    this.holdClips = [];
    this.send(all);
  }

  private send(pcm: Int16Array) {
    const wav = encodeWav(pcm);
    this.cb.onInterim('…');
    const result = transcribe(wav, this.opts); // in flight now
    this.queue = this.queue.then(async () => {
      const r = await result;
      if (this.dead) return;
      if (r.ok) {
        this.opts.onUsage?.(pcm.length / RATE);
        this.cb.onInterim('');
        if (r.text) this.cb.onFinal(r.text, [], wav);
        return;
      }
      this.cb.onInterim('');
      if (r.unavailable && this.cb.onUnavailable) this.cb.onUnavailable(r.message);
      else this.cb.onError(r.message);
    });
  }
}
