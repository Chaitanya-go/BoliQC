import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceInfo, PAUSE_MS, SpeechInput, speechBrowserIssue, STALL_MS } from './speech';

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const WHATSAPP_WV = 'Mozilla/5.0 (Linux; Android 13; RMX3511 Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 WhatsApp/2.24';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const OPERA = `${CHROME_WIN} OPR/114.0.0.0`;

describe('which devices get live voice', () => {
  it('desktop Chrome: no issue, records audio proof', () => {
    const d = deviceInfo(CHROME_WIN, {});
    expect(d.mobile).toBe(false);
    expect(speechBrowserIssue(d, true)).toBeNull();
  });
  it('Android Chrome works but is treated as mobile (no parallel recorder)', () => {
    const d = deviceInfo(CHROME_ANDROID, {});
    expect(d).toMatchObject({ android: true, mobile: true, inApp: false });
    expect(speechBrowserIssue(d, true)).toBeNull();
  });
  it('iPhone is mobile', () => expect(deviceInfo(IPHONE, {}).ios).toBe(true));
  it('WhatsApp in-app browser asks to open in Chrome', () => {
    expect(speechBrowserIssue(deviceInfo(WHATSAPP_WV, {}), true)).toMatch(/in-app browser/);
  });
  it('Brave and Opera are told to use Chrome or Edge', () => {
    expect(speechBrowserIssue(deviceInfo(CHROME_WIN, { brave: {} }), true)).toMatch(/Brave/);
    expect(speechBrowserIssue(deviceInfo(OPERA, {}), true)).toMatch(/Opera/);
  });
  it('Firefox (no speech API) gets the Chrome/Edge message', () => {
    expect(speechBrowserIssue(deviceInfo('Mozilla/5.0 (Windows NT 10.0; rv:133.0) Gecko/20100101 Firefox/133.0', {}), false)).toMatch(/Chrome or Edge/);
  });
});

// A stand-in for Chrome's recogniser: the test pushes results into whichever session is live.
class FakeRec {
  static live: FakeRec[] = [];
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  aborted = false;
  start() { FakeRec.live.push(this); }
  stop() {}
  abort() { this.aborted = true; }
  say(text: string, isFinal: boolean) {
    const r = Object.assign([{ transcript: text }], { isFinal });
    this.onresult?.({ resultIndex: 0, results: [r] });
  }
}

describe('hands-free in noise (10 Dec): Chrome shows the words but never ends the sentence', () => {
  const setup = () => {
    vi.useFakeTimers();
    FakeRec.live = [];
    (globalThis as any).window = { webkitSpeechRecognition: FakeRec };
    const finals: string[] = [];
    const input = new SpeechInput({ onInterim: () => {}, onFinal: (t) => finals.push(t), onState: () => {}, onError: () => {} });
    input.start('locked');
    return { input, finals, rec: () => FakeRec.live[FakeRec.live.length - 1] };
  };
  afterEach(() => { vi.useRealTimers(); delete (globalThis as any).window; });

  it('live text that sits unchanged is sent, and listening starts afresh', () => {
    const { finals, rec } = setup();
    const first = rec();
    first.say('machine 5 lot 512 part 1 bore 42.01', false);
    vi.advanceTimersByTime(STALL_MS + 100);
    expect(finals).toEqual(['machine 5 lot 512 part 1 bore 42.01']);
    expect(first.aborted).toBe(true);           // the stuck session is dropped
    expect(rec()).not.toBe(first);               // a new one is listening
    first.say('machine 5 lot 512 part 1 bore 42.01', true); // a late final from the old session is ignored
    vi.advanceTimersByTime(PAUSE_MS + 100);
    expect(finals).toHaveLength(1);
  });

  it('a normal sentence that ends on time is sent once', () => {
    const { finals, rec } = setup();
    rec().say('depth 15.02', false);
    vi.advanceTimersByTime(500);
    rec().say('depth 15.02', true);
    vi.advanceTimersByTime(PAUSE_MS + STALL_MS);
    expect(finals).toEqual(['depth 15.02']);
  });

  it('while the app asks its question, its own words are dropped but the inspector\'s are kept', () => {
    const { input, finals, rec } = setup();
    input.setMuted(true, 'Reading confirm karo — 15.02 hai kya?');
    rec().say('reading confirm karo 15.02 hai kya', true);
    rec().say('haan', true);
    input.setMuted(false);
    vi.advanceTimersByTime(PAUSE_MS + 100);
    expect(finals).toEqual(['haan']);
  });
});
