// Live voice-activity cutter for the Sarvam engine: turns the mic stream into one clip per spoken line.
// Same loudness rule as scripts/vad.mjs (used to cut the test recordings), made streaming:
// the background level is re-measured from the last few seconds, so a fan or a machine starting up
// raises the bar instead of turning into one endless "sentence".

export const RATE = 16000;
export const FRAME = 320; // 20 ms at 16 kHz

export interface VadOptions {
  /** Seconds of quiet that end a line. */
  pause?: number;
  /** dB above the background that counts as voice. */
  gate?: number;
  /** Audio kept from before the voice started, so the first sound of "bore" isn't cut. */
  preRoll?: number;
  /** Audio kept after the voice stopped. */
  postRoll?: number;
  /** Shorter than this (seconds of voice) is a click or a cough, not a line. */
  minSpeech?: number;
  /** A line is cut here even without a pause (Sarvam's REST limit is 30 s). */
  maxLen?: number;
  /** Seconds of history used to measure the background level. */
  floorWindow?: number;
}

/** RMS level of one frame in dBFS. */
export function frameDb(frame: Int16Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return 20 * Math.log10(Math.sqrt(sum / Math.max(1, frame.length)) / 32768 + 1e-9);
}

/**
 * Feed 20 ms frames with push(); it returns a finished clip (16 kHz mono samples) whenever a line ends.
 * `speaking` is true while a line is open (for the "Hearing you…" hint).
 */
export class StreamingVad {
  private o: Required<VadOptions>;
  private history: number[] = [];
  private floor = -90;
  private sinceFloor = 0;
  private pre: Int16Array[] = [];
  private clip: Int16Array[] = [];
  private above = 0;
  private quiet = 0;
  private voiced = 0;
  speaking = false;

  constructor(opts: VadOptions = {}) {
    this.o = { pause: 1.0, gate: 10, preRoll: 0.3, postRoll: 0.15, minSpeech: 0.3, maxLen: 15, floorWindow: 5, ...opts };
  }

  private frames(sec: number) { return Math.round((sec * RATE) / FRAME); }

  /** Background = the quieter 15 % of the last few seconds. */
  private updateFloor(db: number) {
    this.history.push(db);
    const max = this.frames(this.o.floorWindow);
    if (this.history.length > max) this.history.shift();
    if (++this.sinceFloor >= 10 || this.history.length < 25) {
      this.sinceFloor = 0;
      const sorted = [...this.history].sort((a, b) => a - b);
      this.floor = sorted[Math.floor(sorted.length * 0.15)] ?? -90;
    }
  }

  get thresholdDb() { return this.floor + this.o.gate; }

  push(frame: Int16Array): Int16Array | null {
    const db = frameDb(frame);
    // don't let the inspector's own voice raise the background estimate while a line is open
    if (!this.speaking) this.updateFloor(db);
    const loud = db > this.thresholdDb;

    if (!this.speaking) {
      this.pre.push(frame);
      if (this.pre.length > this.frames(this.o.preRoll) + 3) this.pre.shift();
      this.above = loud ? this.above + 1 : 0;
      if (this.above >= 3) { // 60 ms of voice opens a line
        this.speaking = true;
        this.clip = [...this.pre];
        this.pre = [];
        this.quiet = 0;
        this.voiced = 3;
      }
      return null;
    }

    this.clip.push(frame);
    if (loud) { this.quiet = 0; this.voiced++; } else this.quiet++;
    const tooLong = this.clip.length >= this.frames(this.o.maxLen);
    if (this.quiet >= this.frames(this.o.pause) || tooLong) return this.close();
    return null;
  }

  /** End the open line now (push-to-talk released, mic stopped). */
  flush(): Int16Array | null {
    return this.speaking ? this.close() : null;
  }

  private close(): Int16Array | null {
    // keep a little of the quiet tail, drop the rest
    const drop = Math.max(0, this.quiet - this.frames(this.o.postRoll));
    const kept = this.clip.slice(0, this.clip.length - drop);
    const enough = this.voiced >= this.frames(this.o.minSpeech);
    this.speaking = false;
    this.clip = [];
    this.above = 0;
    this.quiet = 0;
    this.voiced = 0;
    if (!enough || !kept.length) return null;
    const out = new Int16Array(kept.reduce((n, f) => n + f.length, 0));
    let at = 0;
    for (const f of kept) { out.set(f, at); at += f.length; }
    return out;
  }
}

/** 16-bit mono PCM -> a WAV file. */
export function encodeWav(pcm: Int16Array, rate = RATE): Blob {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, 36 + pcm.byteLength, true); text(8, 'WAVE');
  text(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, pcm.byteLength, true);
  return new Blob([header, new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)], { type: 'audio/wav' });
}

/**
 * Float samples at the mic's rate -> 16 kHz 16-bit samples. Averages the samples that fall into each
 * output slot (a cheap low-pass), which is plenty for speech recognition.
 */
export class Resampler {
  private carry: number[] = [];
  private pos = 0;
  constructor(private inRate: number, private outRate = RATE) {}

  push(input: Float32Array): Int16Array {
    const step = this.inRate / this.outRate;
    const src = this.carry.length ? Float32Array.from([...this.carry, ...input]) : input;
    const out: number[] = [];
    let p = this.pos;
    while (p + step <= src.length) {
      let sum = 0;
      const a = Math.floor(p), b = Math.max(a + 1, Math.floor(p + step));
      for (let i = a; i < b; i++) sum += src[i];
      const s = Math.max(-1, Math.min(1, sum / (b - a)));
      out.push(s < 0 ? s * 0x8000 : s * 0x7fff);
      p += step;
    }
    const used = Math.floor(p);
    this.carry = Array.from(src.subarray(used));
    this.pos = p - used;
    return Int16Array.from(out);
  }
}
