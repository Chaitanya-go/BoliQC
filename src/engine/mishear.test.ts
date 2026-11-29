import { describe, expect, it } from 'vitest';
import { parseUtterance } from './index';
import { fixMishearings } from './mishear';
import { sentenceAlternatives } from '../voice/speech';

// What Chrome (en-IN / hi-IN) actually writes when an inspector says
// "machine 3, batch 409, bore 42.03, <result>". Each one used to force a repeat.
const BORE_PASS = [
  'machine 3 batch 409 board 42.03 pass',
  'machine 3 batch 409 bowl 42.03 pass',
  'machine 3 batch 409 bore 42.03 paas',
  'machine 3 batch 409 bore 42.03 parse',
  'machine 3 batch 409 bore 42.03 bass',
  'machine 3 bat 409 bore 42.03 pass',
  'machine 3 badge 409 bore 42.03 pass',
  'machine 3 load 409 bore 42.03 pass',
  'machine 3 plot 409 bore 42.03 pass',
  'mission 3 batch 409 bore 42.03 pass',
  'machine tree batch 409 bore 42.03 pass',
  'machine free batch 409 bore 42.03 pass',
  'machine 3 batch 4 0 9 bore 42.03 pass',
  'machine 3 batch 409 bore 42 03 pass',
  'machine 3 batch 409 bore 42.0 3 pass',
  'machine 3 batch 409 bore 42.03 millimetre pass',
  'machine 3 bacth 409 bore 42.03 pass',
];

describe('common mishearings still log the right row', () => {
  it.each(BORE_PASS)('%s', (said) => {
    const { result } = parseUtterance(said, 'inprocess', {});
    expect(result.status).toBe('LOGGED');
    expect(result.record).toMatchObject({ machine: 'CNC-03', lot: 'B409', dimensionKey: 'bore', actual: '42.03', spoken: 'PASS' });
  });

  it.each([
    ['fell', 'FAIL'], ['file', 'FAIL'], ['phail', 'FAIL'], ['review', 'REWORK'], ['rewards', 'REWORK'],
  ])('result word "%s" is the inspector saying %s', (word, disp) => {
    expect(parseUtterance(`machine 3 batch 409 bore 42.03 ${word}`, 'inprocess', {}).result.record?.spoken).toBe(disp);
  });

  it('other dimensions', () => {
    expect(parseUtterance('machine 3 batch 409 audi 56.02 pass', 'inprocess', {}).result.record?.dimensionKey).toBe('od');
    expect(parseUtterance('machine 3 batch 409 body 56.02 pass', 'inprocess', {}).result.record?.dimensionKey).toBe('od');
    expect(parseUtterance('machine 3 batch 409 lenght 120.05 pass', 'inprocess', {}).result.record?.dimensionKey).toBe('length');
    expect(parseUtterance('machine 3 batch 409 dept 15.02 pass', 'inprocess', {}).result.record?.dimensionKey).toBe('depth');
  });

  it('hi-IN Devanagari result words', () => {
    expect(parseUtterance('मशीन 3 बैच 409 बोर 42.03 फेल', 'inprocess', {}).result.record?.spoken).toBe('FAIL');
  });
});

describe('repairs stay narrow', () => {
  it('sound-alike digits only right after an ID word', () => {
    expect(fixMishearings('machine to batch 409')).toBe('machine 2 batch 409');
    expect(fixMishearings('bore 42.03 for lot 7')).toBe('bore 42.03 for lot 7');
  });
  it('does not fuzz everyday words', () => {
    expect(fixMishearings('i think it is ok')).toBe('i think it is ok');
    expect(fixMishearings('match')).toBe('match');
  });
  it('a two-digit pair is joined only after an ID word', () => {
    expect(fixMishearings('machine 1 2')).toBe('machine 12');
    expect(fixMishearings('bore 42.03 3 4')).toBe('bore 42.03 3 4');
  });
});

describe('browser alternatives', () => {
  it('top guess first, then one piece swapped at a time', () => {
    expect(sentenceAlternatives([['machine 3 batch 409'], ['board 42.03', 'bore 42.03'], ['pass']]))
      .toEqual(['machine 3 batch 409 board 42.03 pass', 'machine 3 batch 409 bore 42.03 pass']);
  });
});
