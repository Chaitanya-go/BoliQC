import { afterEach, describe, expect, it } from 'vitest';
import { parseUtterance, setFactoryDimensions, defaultFactoryDimensions } from './index';

// Transcripts exactly as Chrome wrote them during a real demo recording (30 Nov 2026),
// where an AI voice played from a phone was heard through a laptop mic.
const ctx3 = { machine: 'CNC-03', lot: 'B409' };
const parse = (s: string, ctx = {}) => parseUtterance(s, 'inprocess', ctx).result;

afterEach(() => setFactoryDimensions({}));

describe('mishearings from a real recording', () => {
  it('"bag" / "bad" before a number is batch', () => {
    expect(parse('machine 5 bag 412 part 1 bore 42.01 pass').record).toMatchObject({ machine: 'CNC-05', lot: 'B412', actual: '42.01' });
    expect(parse('machine 3 bad 409 operator suresh bore 42.03 pass').record).toMatchObject({ machine: 'CNC-03', lot: 'B409' });
  });

  it('"machine se" with a reading is machine 6', () => {
    expect(parse('machine se bori 42.02 pass batch 415', ctx3).record).toMatchObject({ machine: 'CNC-06', lot: 'B415', actual: '42.02' });
  });

  it('"working" right after a reading is rework', () => {
    expect(parse('machine 6 batch 415 length 120.18 working river').record?.spoken).toBe('REWORK');
  });

  it('a factory word matches however it is spelt ("chaabi" typed, "chabi" heard)', () => {
    const keyway = { key: 'keyway', label: 'Keyway', words: ['chaabi'], nominal: 8, tol: 0.03, unit: 'mm', kind: 'external' as const };
    setFactoryDimensions({ inprocess: [...defaultFactoryDimensions('inprocess'), keyway] });
    const r = parse('machine 5 batch 412 chabi 8.05 pass');
    expect(r.record).toMatchObject({ dimension: 'Keyway', spoken: 'PASS', specCheck: 'REWORK' });
    expect(parse('machine 5 batch 412 chabbi 8.01 pass').record?.dimension).toBe('Keyway');
  });
});

describe('the new rules stay narrow', () => {
  it('Hindi "machine se" chatter does not change the machine', () => {
    const r = parse('machine se awaaz aa rahi hai', ctx3);
    expect(r.record?.machine).not.toBe('CNC-06');
    expect(r.context?.machine).not.toBe('CNC-06');
  });
  it('"the machine is working fine" is not a rework', () => {
    expect(parse('the machine is working fine', ctx3).status).toBe('IGNORED');
  });
  it('"bad" and "back" without a number stay as they are', () => {
    // no number after "bad" / "back": logged as a scratch on the current lot, no new batch invented
    expect(parse('bad part hai, back side pe scratch', ctx3).record).toMatchObject({ lot: 'B409', dimension: 'Visual', actual: 'Scratch' });
    expect(parse('machine 3 batch 409 bore 42.03 pass, back to work', ctx3).record).toMatchObject({ lot: 'B409', spoken: 'PASS' });
  });
});
