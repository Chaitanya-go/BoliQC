import { afterEach, describe, expect, it } from 'vitest';
import { parseUtterance, setFactoryDimensions, getTemplate, defaultFactoryDimensions } from './index';

const ctx = { machine: 'CNC-03', lot: 'B409' };
const parse = (s: string, t = 'inprocess') => parseUtterance(s, t, ctx).result;

afterEach(() => setFactoryDimensions({}));

describe('any dimension name works', () => {
  it.each([
    ['keyway 8.02 pass', 'Keyway'],
    ['pcd 80.1 pass', 'PCD'],
    ['surface finish 1.6 pass', 'Surface Finish'],
    ['machine 3 batch 409 slot depth 15.04 fail', 'Depth'],
  ])('"%s" logs as %s', (said, label) => {
    const r = parse(said);
    expect(r.status).toBe('LOGGED');
    expect(r.record?.dimension).toBe(label);
  });
  it('width, however Chrome spells it', () => {
    for (const w of ['width', 'wridth', 'widht', 'with']) expect(parse(`${w} 20.5 pass`).record?.dimension).toBe('Width');
  });
  it('filler words are not taken as a name', () => {
    expect(parse('machine 3 batch 409 aaj 42.03 pass').status).toBe('NEEDS_CLARIFICATION');
    expect(parse('machine 3 batch 409 reading 42.03 pass').status).toBe('NEEDS_CLARIFICATION');
  });
  it('a name never swallows the machine or lot words', () => {
    const r = parse('machine 3 batch 409 keyway 8.02 pass');
    expect(r.record).toMatchObject({ machine: 'CNC-03', lot: 'B409', dimension: 'Keyway' });
  });
});

describe('factory dimensions (Dimensions editor)', () => {
  const keyway = { key: 'keyway', label: 'Keyway', words: ['key way', 'chabi'], nominal: 8, tol: 0.03, unit: 'mm', kind: 'internal' as const };

  it('their own words and spec are used', () => {
    setFactoryDimensions({ inprocess: [...defaultFactoryDimensions('inprocess'), keyway] });
    const r = parse('chabi 8.05 pass');
    expect(r.record).toMatchObject({ dimension: 'Keyway', spoken: 'PASS', specCheck: 'FAIL' });
    expect(r.record?.spec).toContain('8.00 ±0.03');
  });
  it('an edited spec replaces the built-in one', () => {
    setFactoryDimensions({ inprocess: defaultFactoryDimensions('inprocess').map((d) => (d.key === 'bore' ? { ...d, tol: 0.02 } : d)) });
    expect(getTemplate('inprocess').specs.find((s) => s.key === 'bore')?.tol).toBe(0.02);
    expect(parse('bore 42.03').record?.disposition).not.toBe('PASS');
  });
  it('a name without a spec is logged without a spec check', () => {
    setFactoryDimensions({ inprocess: [{ ...keyway, nominal: null, tol: null }] });
    expect(parse('chabi 8.05 pass').record).toMatchObject({ dimension: 'Keyway', spec: '—', spoken: 'PASS' });
  });
  it('factory words are never "corrected" into built-in ones', () => {
    setFactoryDimensions({ inprocess: [{ ...keyway, key: 'body', label: 'Body', words: [] }] });
    expect(parse('body 8.01 pass').record?.dimension).toBe('Body');
  });
});

describe('moving to another machine', () => {
  it('does not carry the old lot over: asks for the new one', () => {
    const r = parseUtterance('machine chhe, bore 42.02 pass', 'inprocess', { machine: 'CNC-03', lot: 'B409', part: 4 }).result;
    expect(r).toMatchObject({ status: 'NEEDS_CLARIFICATION', missing: 'lot' });
  });
  it('same machine keeps its lot', () => {
    const r = parseUtterance('machine teen, bore 42.02 pass', 'inprocess', { machine: 'CNC-03', lot: 'B409' }).result;
    expect(r.record?.lot).toBe('B409');
  });
  it('new machine with its lot is logged directly', () => {
    const r = parseUtterance('machine chhe batch 415 bore 42.02 pass', 'inprocess', { machine: 'CNC-03', lot: 'B409' }).result;
    expect(r.record).toMatchObject({ machine: 'CNC-06', lot: 'B415' });
  });
});
