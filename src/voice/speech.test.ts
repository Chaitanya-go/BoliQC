import { describe, expect, it } from 'vitest';
import { deviceInfo, speechBrowserIssue } from './speech';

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
