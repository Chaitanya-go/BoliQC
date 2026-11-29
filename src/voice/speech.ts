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
  onFinal: (text: string) => void;
  onState: (s: ListenState) => void;
  onError: (msg: string) => void;
}

/** Silence after the last word before a hands-free sentence is sent. */
export const PAUSE_MS = 1300;

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export class SpeechInput {
  private rec: SR | null = null;
  private state: ListenState = 'idle';
  private muted = false;
  private buffer = '';
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private heardAnything = false;
  lang: string = 'en-IN';

  constructor(private cb: SpeechCallbacks) {}

  get current(): ListenState { return this.state; }

  /** Ignore results while the app itself is speaking, so it never logs its own voice. */
  setMuted(m: boolean) { this.muted = m; }

  start(mode: 'hold' | 'locked') {
    if (!speechSupported()) { this.cb.onError('Live voice needs Chrome or Edge. Demo phrases work everywhere.'); return; }
    if (this.state !== 'idle') { this.setState(mode); return; }
    this.buffer = '';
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

  /** Stop hands-free: send anything already heard, then stop. */
  stop() {
    this.flush();
    this.setState('idle');
    try { this.rec?.abort(); } catch { /* already stopped */ }
    this.rec = null;
    this.cb.onInterim('');
  }

  private setState(s: ListenState) { this.state = s; this.cb.onState(s); }

  private scheduleFlush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), PAUSE_MS);
  }

  private flush() {
    clearTimeout(this.flushTimer);
    const text = this.buffer.trim();
    this.buffer = '';
    if (text) this.cb.onFinal(text);
  }

  private spawn() {
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec: SR = new Ctor();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (e: any) => {
      if (this.muted) return;
      this.heardAnything = true;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript.trim();
        if (r.isFinal) this.buffer = `${this.buffer} ${text}`.trim();
        else interim += text + ' ';
      }
      // still talking (or just finished a piece): wait for a real pause before sending
      if (this.state === 'locked' && this.buffer) this.scheduleFlush();
      this.cb.onInterim(`${this.buffer} ${interim}`.trim());
    };

    rec.onerror = (e: any) => {
      if (e.error === 'aborted') return;
      if (e.error === 'no-speech') { if (this.state !== 'locked') this.cb.onError('No speech detected by the browser. Check the right microphone is selected.'); return; }
      if (e.error === 'audio-capture') { this.cb.onError('No microphone found. Plug in a mic / headset and reload.'); this.setState('idle'); return; }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.cb.onError('Microphone blocked. Allow mic access in the address bar, or use the demo phrases.');
        this.setState('idle');
        return;
      }
      if (e.error === 'network') this.cb.onError('Speech service unreachable (Chrome speech needs internet). Demo phrases still work.');
      else this.cb.onError(`Speech error: ${e.error}`);
    };

    rec.onend = () => {
      if (this.rec !== rec) return;
      if (this.state === 'locked') {
        // Chrome ended the session after silence: restart, keep the buffer and its pending flush
        try { rec.start(); } catch { setTimeout(() => this.state === 'locked' && this.spawn(), 250); }
        return;
      }
      if (this.state === 'hold') { try { rec.start(); } catch { /* ignore */ } return; }
      // push-to-talk released: send everything that was said while holding
      if (!this.buffer.trim() && !this.heardAnything) this.cb.onError('Heard nothing. Keep holding until you finish speaking, or slide up to lock.');
      this.flush();
      this.cb.onInterim('');
    };

    this.rec = rec;
    try { rec.start(); } catch (err) { this.cb.onError(String(err)); this.setState('idle'); }
  }
}
