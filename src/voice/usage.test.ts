import { afterEach, describe, expect, it, vi } from 'vitest';
import { SARVAM_RUPEES_PER_MIN, useStore } from '../store';

describe('Sarvam usage counter', () => {
  afterEach(() => vi.useRealTimers());

  it('adds up the seconds and lines sent today, and starts again the next day', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 0, 0));
    useStore.setState({ sarvamUsage: { day: '2026-12-12', seconds: 0, lines: 0 } });
    useStore.getState().addSarvamUsage(4.2);
    useStore.getState().addSarvamUsage(3.8);
    expect(useStore.getState().sarvamUsage).toEqual({ day: '2026-12-12', seconds: 8, lines: 2 });

    vi.setSystemTime(new Date(2026, 11, 13, 7, 30, 0)); // next morning
    useStore.getState().addSarvamUsage(5);
    expect(useStore.getState().sarvamUsage).toEqual({ day: '2026-12-13', seconds: 5, lines: 1 });
  });

  it('the estimate is ₹30 per hour of audio plus 18% GST', () => {
    expect(SARVAM_RUPEES_PER_MIN * 60).toBeCloseTo(35.4, 5);
  });
});
