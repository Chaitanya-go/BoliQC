// Silero VAD: a small speech-vs-noise model (MIT licence) that tells a voice from machine noise.
// It replaces the loudness rule for cutting the mic into lines in the Sarvam engine, so a fan or a
// running machine is never taken for someone still talking, and noise is never sent to Sarvam.
//
// Settings were picked on the real test recordings (research/SILERO_TEST.md): with them, Sarvam got
// 43/48 rows right with 1 wrong row on the 4-round recording (loudness cutter: 34/48, 6 wrong), and
// in phone noise 37 % less audio was sent, with no lines stuck at the 15 s limit.

import { RATE } from './vad';

/** Silero v5 works on 32 ms frames at 16 kHz. */
export const SILERO_FRAME = 512;
const CONTEXT = 64; // tail of the previous frame, as silero-vad's own wrapper does
const FRAME_SEC = SILERO_FRAME / RATE;

export interface CutterOptions {
  /** A frame with speech probability above this starts (or keeps up) a line. */
  positive?: number;
  /** Below this counts towards the end-of-line pause. */
  negative?: number;
  /** Seconds of non-speech that end a line. */
  pause?: number;
  /** Audio kept before the speech started: Sarvam misses a word that sits right at the start of a clip. */
  leadIn?: number;
  /** Audio kept after the last speech. */
  tail?: number;
  /** Shortest line kept (seconds of speech): a lone "depth" or "lot" must survive. */
  minSpeech?: number;
  /** A line is cut here even without a pause. */
  maxLen?: number;
}

export const SILERO_DEFAULTS: Required<CutterOptions> = {
  positive: 0.3, negative: 0.25, pause: 1.3, leadIn: 1.0, tail: 0.5, minSpeech: 0.12, maxLen: 15,
};

/**
 * The line-cutting rule on top of Silero's speech probabilities (pure: no model, no audio APIs).
 * push(frame, probability) returns a finished line (16 kHz samples) when one ends.
 */
export class SpeechCutter {
  private o: Required<CutterOptions>;
  private pre: Int16Array[] = [];
  private clip: Int16Array[] = [];
  private low = 0;
  private voiced = 0;
  speaking = false;

  constructor(opts: CutterOptions = {}) { this.o = { ...SILERO_DEFAULTS, ...opts }; }

  private frames(sec: number) { return Math.round(sec / FRAME_SEC); }

  push(frame: Int16Array, p: number): Int16Array | null {
    if (!this.speaking) {
      this.pre.push(frame);
      if (this.pre.length > this.frames(this.o.leadIn)) this.pre.shift();
      if (p > this.o.positive) {
        this.speaking = true;
        this.clip = [...this.pre]; // the lead-in, ending with this frame
        this.pre = [];
        this.low = 0;
        this.voiced = 1;
      }
      return null;
    }
    this.clip.push(frame);
    if (p < this.o.negative) this.low++;
    else { this.low = 0; if (p > this.o.positive) this.voiced++; }
    if (this.low >= this.frames(this.o.pause)) return this.close(this.low);
    if (this.clip.length >= this.frames(this.o.maxLen)) return this.close(0);
    return null;
  }

  /** End the open line now (push-to-talk released, mic stopped). */
  flush(): Int16Array | null { return this.speaking ? this.close(this.low) : null; }

  private close(trailingQuiet: number): Int16Array | null {
    // keep `tail` seconds of the quiet after the last speech, drop the rest of the pause
    const drop = Math.max(0, trailingQuiet - this.frames(this.o.tail));
    const kept = this.clip.slice(0, this.clip.length - drop);
    const enough = this.voiced >= Math.max(1, this.frames(this.o.minSpeech));
    // the dropped quiet frames become the next line's lead-in
    this.pre = this.clip.slice(this.clip.length - drop).slice(-this.frames(this.o.leadIn));
    this.speaking = false;
    this.clip = [];
    this.low = 0;
    this.voiced = 0;
    if (!enough || !kept.length) return null;
    const out = new Int16Array(kept.reduce((n, f) => n + f.length, 0));
    let at = 0;
    for (const f of kept) { out.set(f, at); at += f.length; }
    return out;
  }
}

/** Something that scores 32 ms frames for speech (the Silero model, or a fake in tests). */
export interface SpeechScorer { score(frame: Int16Array): Promise<number> }

/* eslint-disable @typescript-eslint/no-explicit-any */
let loading: Promise<SpeechScorer> | null = null;

/**
 * Load Silero once per page (the model and the ONNX runtime are fetched only when the Sarvam engine
 * first starts listening, then cached by the browser). Rejects if the browser can't run it; the
 * Sarvam engine then keeps using the loudness cutter.
 */
export function loadSilero(base = import.meta.env.BASE_URL): Promise<SpeechScorer> {
  loading ??= (async () => {
    const ort: any = await import('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1; // no cross-origin isolation needed
    const session = await ort.InferenceSession.create(`${base}vad/silero_vad_v5.onnx`);
    const sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), [1]);
    let state = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
    let context = new Float32Array(CONTEXT);
    return {
      async score(frame: Int16Array) {
        const input = new Float32Array(CONTEXT + frame.length);
        input.set(context, 0);
        for (let i = 0; i < frame.length; i++) input[CONTEXT + i] = frame[i] / 32768;
        context = input.slice(-CONTEXT);
        const out = await session.run({ input: new ort.Tensor('float32', input, [1, input.length]), state, sr });
        state = out.stateN;
        return Number(out.output.data[0]);
      },
    };
  })();
  loading.catch(() => { loading = null; }); // allow a retry later (e.g. it was offline)
  return loading;
}
