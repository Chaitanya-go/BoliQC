import { describe, expect, it } from 'vitest';
import { encodeWav, FRAME, RATE, Resampler, StreamingVad } from './vad';

// deterministic "noise" and "voice": a sine at a given amplitude, with a little jitter for the noise
const frames = (seconds: number, amp: number, freq = 220) => {
  const out: Int16Array[] = [];
  const n = Math.round((seconds * RATE) / FRAME);
  for (let f = 0; f < n; f++) {
    const fr = new Int16Array(FRAME);
    for (let i = 0; i < FRAME; i++) fr[i] = Math.round(amp * Math.sin((2 * Math.PI * freq * (f * FRAME + i)) / RATE) * (0.8 + 0.4 * ((i * 7919 + f * 104729) % 100) / 100));
    out.push(fr);
  }
  return out;
};
const run = (vad: StreamingVad, parts: Int16Array[][]) => {
  const clips: number[] = [];
  for (const p of parts) for (const fr of p) { const c = vad.push(fr); if (c) clips.push(c.length / RATE); }
  const last = vad.flush();
  if (last) clips.push(last.length / RATE);
  return clips;
};

describe('live line cutter (StreamingVad)', () => {
  it('cuts two lines said over steady machine noise, each about as long as it was spoken', () => {
    const clips = run(new StreamingVad(), [frames(2, 150), frames(1.2, 4000), frames(1.6, 150), frames(0.6, 4000), frames(1.6, 150)]);
    expect(clips).toHaveLength(2);
    expect(clips[0]).toBeGreaterThan(1.2);
    expect(clips[0]).toBeLessThan(2.0);
    expect(clips[1]).toBeGreaterThan(0.6);
    expect(clips[1]).toBeLessThan(1.4);
  });

  it('a click or cough shorter than 0.3 s is not a line', () => {
    expect(run(new StreamingVad(), [frames(2, 150), frames(0.1, 6000), frames(2, 150)])).toEqual([]);
  });

  it('a pause shorter than the line pause keeps one line together ("bore … 42.03")', () => {
    const clips = run(new StreamingVad({ pause: 1.0 }), [frames(2, 150), frames(0.8, 4000), frames(0.5, 150), frames(0.8, 4000), frames(1.6, 150)]);
    expect(clips).toHaveLength(1);
  });

  it('non-stop talk is cut at the maximum length, never one endless clip', () => {
    const clips = run(new StreamingVad({ maxLen: 5 }), [frames(2, 150), frames(12, 4000)]);
    expect(clips.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...clips)).toBeLessThanOrEqual(5.01);
  });

  it('noise that gets louder (a machine starting) raises the bar instead of becoming a line', () => {
    const clips = run(new StreamingVad(), [frames(2, 150), frames(8, 600), frames(1, 6000), frames(1.6, 600)]);
    expect(clips).toHaveLength(1);
  });
});

describe('audio helpers', () => {
  it('48 kHz mic audio becomes 16 kHz samples', () => {
    const r = new Resampler(48000);
    let n = 0;
    for (let k = 0; k < 10; k++) n += r.push(new Float32Array(4800).fill(0.5)).length;
    expect(n).toBeGreaterThanOrEqual(15990);
    expect(n).toBeLessThanOrEqual(16000);
  });

  it('WAV header: 44 bytes, 16 kHz mono 16-bit', async () => {
    const wav = encodeWav(new Int16Array(16000));
    expect(wav.size).toBe(44 + 32000);
    const v = new DataView(await wav.arrayBuffer());
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint16(34, true)).toBe(16);
  });
});
