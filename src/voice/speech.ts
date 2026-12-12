// Thin wrapper over the browser's Web Speech API (Chrome / Edge). No key, no SDK.
// Two modes driven by the voice pill:
//   hold   - listen while the button / spacebar is held, send everything on release
//   locked - hands-free patrol; Chrome stops after silence, so we restart automatically
//
// Chrome splits speech into separate "final" pieces at every short pause, so
// "bore … 42.03 … pass" can arrive as three pieces. We keep joining pieces and only
// send the sentence once the inspector has been quiet for PAUSE_MS.

/* eslint-disable @typescript-eslint/no-explicit-any */
type SR = any;

export type ListenState = 'idle' | 'hold' | 'locked';

export interface SpeechCallbacks {
  onInterim: (text: string) => void;
  /**
   * text = the engine's best guess; alternatives = other full-sentence guesses, best first (Chrome only);
   * clip = the audio of that line when the engine recorded it itself (Sarvam), used as the audit proof.
   */
  onFinal: (text: string, alternatives: string[], clip?: Blob) => void;
  onState: (s: ListenState) => void;
  onError: (msg: string) => void;
  /** The browser started / stopped hearing sound that looks like speech. */
  onHearing?: (hearing: boolean) => void;
  /** The browser opened the mic for recognition (safe moment to start the audio-proof recorder). */
  onAudioStart?: () => void;
  /** Mic is open but recognition has heard no sound for a while. */
  onSilent?: () => void;
  /** The engine can't work right now (no key, server down, offline): switch to the other one. */
  onUnavailable?: (message: string) => void;
}

/** What the voice pill drives: the Chrome engine (SpeechInput) and the Sarvam engine (SarvamInput). */
export interface VoiceInput {
  readonly current: ListenState;
  lang: string;
  start(mode: 'hold' | 'locked'): void;
  lock(): void;
  release(): void;
  stop(): void;
  restart(): void;
  setMuted(m: boolean, prompt?: string): void;
}

/** Silence after the last word before a hands-free sentence is sent. */
export const PAUSE_MS = 1300;

/** No speech for this long after the mic opened = the browser is probably not getting audio. */
export const SILENCE_HINT_MS = 7000;
/**
 * Hands-free in noise: Chrome keeps showing the words but never closes the sentence, because the
 * background noise never lets it hear the end. If the live text hasn't changed for this long, take it
 * as said and open a fresh session (what pressing Stop and Lock again did by hand).
 */
export const STALL_MS = 2000;
/** The app's own question can still arrive as text this long after it stopped speaking. */
const ECHO_TAIL_MS = 2000;

/** Is this piece of text just the app's own spoken question coming back through the mic? */
export function isEcho(text: string, prompt: Set<string>): boolean {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s.]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length || !prompt.size) return false;
  return words.filter((w) => prompt.has(w)).length / words.length >= 0.6;
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

/**
 * Full-sentence guesses from per-piece alternatives: the browser's pick for every piece,
 * then one piece swapped at a time (keeps the list short: no combinatorial blow-up).
 */
export function sentenceAlternatives(pieces: string[][], max = 8): string[] {
  const top = pieces.map((p) => p[0]);
  const out = [top.join(' ').trim()];
  pieces.forEach((alts, i) => alts.slice(1).forEach((alt) => {
    const s = [...top.slice(0, i), alt, ...top.slice(i + 1)].join(' ').trim();
    if (!out.includes(s)) out.push(s);
  }));
  return out.slice(0, max);
}

export interface DeviceInfo { mobile: boolean; android: boolean; ios: boolean; brave: boolean; opera: boolean; inApp: boolean }

export function deviceInfo(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '', nav: any = typeof navigator !== 'undefined' ? navigator : {}): DeviceInfo {
  const android = /Android/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1);
  return {
    android,
    ios,
    mobile: android || ios || /Mobi/i.test(ua),
    brave: !!nav.brave,
    opera: /OPR\/|Opera/i.test(ua),
    // WhatsApp / Instagram / Facebook / Android WebView in-app browsers have no working speech service
    inApp: /; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(ua),
  };
}

/** A sentence explaining why live voice won't work in this browser, or null if it should. */
export function speechBrowserIssue(d: DeviceInfo = deviceInfo(), supported = speechSupported()): string | null {
  if (d.inApp) return 'This is an in-app browser (WhatsApp / Instagram). Open the link in Chrome for live voice.';
  if (d.brave) return 'Brave blocks the speech service. Open BoliQC in Chrome or Edge for live voice.';
  if (d.opera) return 'Opera has no working speech service. Open BoliQC in Chrome or Edge for live voice.';
  if (!supported) return d.ios ? 'Live voice needs Safari or Chrome on iOS 14.5+.' : 'Live voice needs Chrome or Edge. Demo phrases work everywhere.';
  return null;
}

export class SpeechInput implements VoiceInput {
  private rec: SR | null = null;
  private state: ListenState = 'idle';
  private muted = false;
  private echo = new Set<string>();
  private echoUntil = 0;
  private stallTimer: ReturnType<typeof setTimeout> | undefined;
  private buffer = '';
  /** alternatives for each final piece in the buffer (index 0 = the browser's pick) */
  private pieces: string[][] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private heardAnything = false;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;
  private device = deviceInfo();
  lang: string = 'en-IN';

  constructor(private cb: SpeechCallbacks) {}

  get current(): ListenState { return this.state; }

  /**
   * While the app itself is speaking, drop what is just its own question coming back through the mic,
   * but keep the inspector's words: Chrome often closes a sentence said before the question
   * only while the question is playing.
   */
  setMuted(m: boolean, prompt?: string) {
    this.muted = m;
    if (m && prompt) this.echo = new Set(prompt.toLowerCase().replace(/[^\p{L}\p{N}\s.]/gu, ' ').split(/\s+/).filter(Boolean));
    if (!m) this.echoUntil = Date.now() + ECHO_TAIL_MS;
  }

  /** The live text sat unchanged with no end of sentence: send it, and start listening afresh. */
  private stalled(text: string) {
    if (this.state !== 'locked' || !text) return;
    this.buffer = `${this.buffer} ${text}`.trim();
    this.pieces.push([text]);
    this.flush();
    this.cb.onInterim('');
    this.restart(); // drop Chrome's open sentence so the same words don't come back as a final later
  }

  start(mode: 'hold' | 'locked') {
    const issue = speechBrowserIssue(this.device);
    if (issue) { this.cb.onError(issue); return; }
    if (this.state !== 'idle') { this.setState(mode); return; }
    this.buffer = '';
    this.pieces = [];
    this.heardAnything = false;
    this.setState(mode);
    this.spawn();
  }

  /** Slide-to-lock while holding: keep listening, and send on pauses from now on. */
  lock() {
    if (this.state !== 'hold') return;
    this.setState('locked');
    if (this.buffer) this.scheduleFlush();
  }

  /** Release of push-to-talk: stop and let the last words arrive, then send. */
  release() {
    if (this.state !== 'hold') return;
    this.setState('idle');
    try { this.rec?.stop(); } catch { /* already stopped */ }
  }

  /** Open a fresh recognition session (e.g. after another app/recorder released the mic). */
  restart() {
    if (this.state === 'idle') return;
    const old = this.rec;
    this.rec = null;
    try { old?.abort(); } catch { /* ignore */ }
    this.spawn();
  }

  /** Stop hands-free: send anything already heard, then stop. */
  stop() {
    clearTimeout(this.silenceTimer);
    clearTimeout(this.stallTimer);
    this.cb.onHearing?.(false);
    this.flush();
    this.setState('idle');
    try { this.rec?.abort(); } catch { /* already stopped */ }
    this.rec = null;
    this.cb.onInterim('');
  }

  private setState(s: ListenState) { this.state = s; this.cb.onState(s); }

  private armSilenceWatch() {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => {
      if (this.state !== 'idle' && !this.heardAnything) this.cb.onSilent?.();
    }, SILENCE_HINT_MS);
  }

  private scheduleFlush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), PAUSE_MS);
  }

  private flush() {
    clearTimeout(this.flushTimer);
    const text = this.buffer.trim();
    const pieces = this.pieces;
    this.buffer = '';
    this.pieces = [];
    if (text) this.cb.onFinal(text, sentenceAlternatives(pieces).filter((a) => a !== text));
  }

  private spawn() {
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec: SR = new Ctor();
    rec.lang = this.lang;
    // Android Chrome repeats words in continuous mode; one phrase per session there, we restart on end
    rec.continuous = !this.device.android;
    rec.interimResults = true;
    rec.maxAlternatives = 4; // the parser picks the guess it understands best

    rec.onaudiostart = () => { if (this.rec === rec) { this.cb.onAudioStart?.(); this.armSilenceWatch(); } };
    rec.onspeechstart = () => { if (this.rec === rec) { this.heardAnything = true; clearTimeout(this.silenceTimer); this.cb.onHearing?.(true); } };
    rec.onspeechend = () => { if (this.rec === rec) this.cb.onHearing?.(false); };

    rec.onresult = (e: any) => {
      if (this.rec !== rec) return;
      const echoing = this.muted || Date.now() < this.echoUntil;
      this.heardAnything = true;
      clearTimeout(this.silenceTimer);
      clearTimeout(this.stallTimer);
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript.trim();
        if (echoing && isEcho(text, this.echo)) continue; // the app hearing its own question
        if (r.isFinal) {
          this.buffer = `${this.buffer} ${text}`.trim();
          const alts: string[] = [];
          for (let k = 0; k < r.length; k++) { const t = String(r[k]?.transcript ?? '').trim(); if (t && !alts.includes(t)) alts.push(t); }
          this.pieces.push(alts.length ? alts : [text]);
        }
        else interim += text + ' ';
      }
      // still talking (or just finished a piece): wait for a real pause before sending
      if (this.state === 'locked' && this.buffer) this.scheduleFlush();
      const live = interim.trim();
      if (this.state === 'locked' && live) this.stallTimer = setTimeout(() => { if (this.rec === rec) this.stalled(live); }, STALL_MS);
      if (!this.muted) this.cb.onInterim(`${this.buffer} ${interim}`.trim());
    };

    rec.onerror = (e: any) => {
      if (this.rec !== rec || e.error === 'aborted') return;
      if (e.error === 'no-speech') {
        if (!this.heardAnything) this.cb.onSilent?.();
        if (this.state !== 'locked') this.cb.onError('No speech detected by the browser. Check the right microphone is selected.');
        return;
      }
      if (e.error === 'audio-capture') { this.cb.onError('No microphone found. Plug in a mic / headset and reload.'); this.setState('idle'); return; }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.cb.onError('Microphone blocked. Allow mic access in the address bar, or use the demo phrases.');
        this.setState('idle');
        return;
      }
      if (e.error === 'network') this.cb.onError(this.device.brave ? 'Brave blocks the speech service. Open BoliQC in Chrome or Edge.' : 'Speech service unreachable (Chrome speech needs internet; some office / college Wi-Fi blocks it). Demo phrases still work.');
      else this.cb.onError(`Speech error: ${e.error}`);
    };

    rec.onend = () => {
      if (this.rec !== rec) return;
      this.cb.onHearing?.(false);
      if (this.state === 'locked') {
        // Chrome ended the session after silence: restart, keep the buffer and its pending flush
        try { rec.start(); } catch { setTimeout(() => this.state === 'locked' && this.spawn(), 250); }
        return;
      }
      if (this.state === 'hold') { try { rec.start(); } catch { /* ignore */ } return; }
      // push-to-talk released: send everything that was said while holding
      clearTimeout(this.silenceTimer);
      if (!this.buffer.trim() && !this.heardAnything) this.cb.onError('Heard nothing. Keep holding until you finish speaking, or slide up to lock.');
      this.flush();
      this.cb.onInterim('');
    };

    this.rec = rec;
    try { rec.start(); } catch (err) { this.cb.onError(String(err)); this.setState('idle'); }
  }
}
