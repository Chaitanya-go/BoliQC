import { expect, it } from 'vitest';
import { parseUtterance } from './index';

// Benchmark: 62 realistic ways Chrome (en-IN / hi-IN) transcribes ONE reading,
// "machine 3, batch 409, <dimension> <value>, <result>".
// "Correct in one go" = logged straight away for CNC-03 / B409, with the result the inspector
// said and the full decimal value. Before the mishearing-repair layer (src/engine/mishear.ts)
// 30 of 62 passed; now 58 do. The 4 that don't meet this strict bar are listed at the bottom.
const CASES = [
  'machine 3 batch 409 bore 42.03 pass',
  'Machine 3, batch 409, bore 42.03. Pass.',
  'machine 3 batch 409 board 42.03 pass',
  'machine 3 batch 409 bowl 42.03 pass',
  'machine 3 batch 409 bore 42.03 paas',
  'machine 3 batch 409 bore 42.03 parse',
  'machine 3 batch 409 bore 42.03 path',
  'machine 3 batch 409 bore 42.03 bass',
  'machine 3 batch 409 bore 42.03 pas',
  'machine 3 batch 409 bore 42.03 fell',
  'machine 3 batch 409 bore 42.03 file',
  'machine 3 batch 409 bore 42.03 phail',
  'machine 3 batch 409 bore 42.03 review',
  'machine 3 batch 409 bore 42.03 re-work',
  'machine 3 batch 409 bore 42.03 rewards',
  'machine 3 bat 409 bore 42.03 pass',
  'machine 3 badge 409 bore 42.03 pass',
  'machine 3 batch 4 0 9 bore 42.03 pass',
  'machine 3 batch four zero nine bore 42.03 pass',
  'machine 3 batch 409 bore 42 point 03 pass',
  'machine 3 batch 409 bore 42 point zero three pass',
  'machine 3 batch 409 bore forty two point zero three pass',
  'machine 3 batch 409 bore 4203 pass',
  'machine 3 batch 409 bore 42.3 pass',
  'machine 3 batch 409 bore 42.0 3 pass',
  'machine 3 batch 409 bore 42 03 pass',
  'machine 3 batch 409 bore 42.03 millimetre pass',
  'machine 3 batch 409 bore is 42.03 pass',
  'mission 3 batch 409 bore 42.03 pass',
  'machine three batch 409 bore 42.03 pass',
  'machine tree batch 409 bore 42.03 pass',
  'machine free batch 409 bore 42.03 pass',
  'machine to batch 409 bore 42.03 pass',
  'machine for batch 409 bore 42.03 pass',
  'machine 3 lord 409 bore 42.03 pass',
  'machine 3 load 409 bore 42.03 pass',
  'machine 3 plot 409 bore 42.03 pass',
  'machine 3 lot no 409 bore 42.03 pass',
  'machine 3 batch 409 audi 56.02 pass',
  'machine 3 batch 409 body 56.02 pass',
  'machine 3 batch 409 o.d. 56.02 pass',
  'machine 3 batch 409 OD 56.02 pass',
  'machine 3 batch 409 outer diameter 56.02 pass',
  'machine 3 batch 409 lenght 120.05 pass',
  'machine 3 batch 409 length 120.05 okay',
  'machine 3 batch 409 depth 15.02 pass',
  'machine 3 batch 409 dept 15.02 pass',
  'machine 3 batch 409 bore 42.03 pass hai',
  'machine number 3 batch number 409 bore 42.03 pass',
  'Machine 3 batch 409 Bore 42.03 Pass',
  'machine 3 batch 409 bore 42.03 is pass',
  'machine teen batch char sau nau bore bayalis point zero teen pass',
  'मशीन 3 बैच 409 बोर 42.03 पास',
  'मशीन तीन बैच 409 बोर 42.03 पास',
  'मशीन 3 बैच 409 बोर 42.03 पास है',
  'मशीन 3 बैच 409 बोर 42.03 फेल',
  'मशीन 3 बैच 409 बोर 42.03 रिवर्क',
  'मशीन 3 बैच 409 ओडी 56.02 पास',
  'मशीन 3 बैच 409 बोर 42 पॉइंट 03 पास',
  'मशीन 3 लोट 409 बोर 42.03 पास',
  'मशीन नंबर 3 बैच नंबर 409 बोर 42.03 पास',
  'मशीन 3 बैच 409 लेंथ 120.05 पास',
];

function correctInOneGo(said: string): boolean {
  const { result } = parseUtterance(said, 'inprocess', {});
  const r = result.record;
  return result.status === 'LOGGED' && r?.machine === 'CNC-03' && r?.lot === 'B409' && !!r?.spoken
    && /\.\d\d$/.test(r.actual); // full two-decimal reading, not 42, 42.3 or 42.0
}

it('62 realistic transcripts: 58 are logged correctly in one go (30 before mishearing repair)', () => {
  expect(CASES).toHaveLength(62);
  const misses = CASES.filter((c) => !correctInOneGo(c));
  // The 4 that miss this strict bar, and why that is acceptable:
  expect(misses).toEqual([
    'machine 3 batch 409 bore 4203 pass',    // decimal dropped: app asks "42.03 hai kya?", one "haan" fixes it
    'machine 3 batch 409 bore 42.3 pass',    // Chrome really wrote 42.3: logged as heard, spec check flags it
    'machine to batch 409 bore 42.03 pass',  // "to" = 2: correctly logged for machine 2
    'machine for batch 409 bore 42.03 pass', // "for" = 4: correctly logged for machine 4
  ]);
  expect(CASES.length - misses.length).toBe(58);
});
