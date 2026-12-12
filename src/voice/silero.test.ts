import { describe, expect, it } from 'vitest';
import { SILERO_FRAME, SpeechCutter } from './silero';
import { RATE } from './vad';

// Silero's probabilities for 32 ms frames, given as runs of (seconds, probability)
const run = (cutter: SpeechCutter, runs: Array<[number, number]>) => {
  const clips: number[] = [];
  for (const [sec, p] of runs) {
    for (let k = 0; k < Math.round((sec * RATE) / SILERO_FRAME); k++) {
      const c = cutter.push(new Int16Array(SILERO_FRAME), p);
      if (c) clips.push(+(c.length / RATE).toFixed(2));
    }
  }
  const last = cutter.flush();
  if (last) clips.push(+(last.length / RATE).toFixed(2));
  return clips;
};

describe('Silero line cutter (settings tested on the real recordings)', () => {
  it('a line keeps 1 s before it (so Sarvam hears the first word) and 0.5 s after', () => {
    const [clip] = run(new SpeechCutter(), [[3, 0.02], [2, 0.9], [3, 0.02]]);
    expect(clip).toBeGreaterThan(3.3);
    expect(clip).toBeLessThan(3.7); // 1.0 + 2.0 + 0.5
  });

  it('noise only (Silero scores it ~0) is never a line, however loud it was', () => {
    expect(run(new SpeechCutter(), [[30, 0.01]])).toEqual([]);
  });

  it('a short pause inside a line ("depth … chaudah point nau chhe") keeps it as one line', () => {
    expect(run(new SpeechCutter(), [[2, 0], [0.5, 0.9], [0.9, 0.1], [2, 0.9], [3, 0]])).toHaveLength(1);
  });

  it('a pause of 1.3 s or more ends the line: two readings, two lines', () => {
    expect(run(new SpeechCutter(), [[2, 0], [2, 0.9], [2, 0], [2, 0.9], [3, 0]])).toHaveLength(2);
  });

  it('a lone short word ("lot", 0.15 s) is kept, not thrown away', () => {
    expect(run(new SpeechCutter(), [[2, 0], [0.15, 0.8], [3, 0]])).toHaveLength(1);
  });

  it('a 0.05 s blip is dropped', () => {
    expect(run(new SpeechCutter(), [[2, 0], [0.05, 0.8], [3, 0]])).toEqual([]);
  });

  it('non-stop speech is cut at 15 s', () => {
    const clips = run(new SpeechCutter(), [[2, 0], [40, 0.9]]);
    expect(clips.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...clips)).toBeLessThanOrEqual(15.01);
  });

  it('the quiet after a line becomes the next line\'s lead-in (nothing is lost between lines)', () => {
    const clips = run(new SpeechCutter(), [[2, 0], [1, 0.9], [1.4, 0], [1, 0.9], [3, 0]]);
    expect(clips).toHaveLength(2);
    expect(clips[1]).toBeGreaterThan(1.9); // lead-in carried over + speech + tail
  });
});
