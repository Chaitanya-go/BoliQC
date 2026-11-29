import { describe, expect, it } from 'vitest';
import { chooseVoice, toDevanagari } from './feedback';

const v = (name: string, lang: string) => ({ name, lang });
const US = [v('Microsoft David - English (United States)', 'en-US'), v('Microsoft Zira', 'en-US')];

describe('spoken question voice', () => {
  it('never uses a US/UK voice: no Indian voice means stay silent', () => {
    expect(chooseVoice(US)).toBeUndefined();
  });
  it('prefers Google Hindi over other Hindi voices', () => {
    const pick = chooseVoice([...US, v('Microsoft Kalpana', 'hi-IN'), v('Google हिन्दी', 'hi-IN')]);
    expect(pick).toMatchObject({ voice: { name: 'Google हिन्दी' }, hindi: true });
  });
  it('uses a Windows Hindi voice when that is all there is', () => {
    expect(chooseVoice([...US, v('Microsoft Kalpana - Hindi (India)', 'hi-IN')])?.voice.name).toContain('Kalpana');
  });
  it('falls back to Indian English, not US English', () => {
    expect(chooseVoice([...US, v('Microsoft Heera - English (India)', 'en-IN')])).toMatchObject({ hindi: false, voice: { lang: 'en-IN' } });
  });
  it('accepts hi_IN style language codes', () => {
    expect(chooseVoice([v('Hindi', 'hi_IN')])?.hindi).toBe(true);
  });
});

describe('prompts in Devanagari for a Hindi voice', () => {
  it('confirm question', () => expect(toDevanagari('Reading confirm karo — 42.03 hai kya?')).toBe('रीडिंग कन्फर्म करो, 42.03 है क्या?'));
  it('lot and machine questions', () => {
    expect(toDevanagari('Lot number batao.')).toBe('लॉट नंबर बताओ।');
    expect(toDevanagari('Machine number batao.')).toBe('मशीन नंबर बताओ।');
  });
  it('dimension question', () => expect(toDevanagari('Kaunsa dimension — bore, OD ya length?')).toBe('कौन सा डाइमेंशन? बोर, ओ डी, या लेंथ?'));
});
