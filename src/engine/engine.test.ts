import { describe, expect, it } from 'vitest';
import { tokenize, combineInteger } from './normalizer';
import { extract } from './slotFiller';
import { parseUtterance, resolveConfirmation } from './index';
import { suggestCorrection, dispositionFor } from './validator';
import { getTemplate } from './templates';

const nums = (s: string) => tokenize(s).filter((t) => t.kind === 'num').map((t) => t.text);
const P = 'inprocess';

describe('normalizer: spoken numbers', () => {
  it('reads literal decimals', () => expect(nums('bore 42.03 pass')).toEqual(['42.03']));
  it('joins "42 point 03"', () => expect(nums('42 point 03')).toEqual(['42.03']));
  it('keeps leading zeros after the point', () => expect(nums('zero point zero five')).toEqual(['0.05']));
  it('reads English number words', () => expect(nums('forty two point zero three')).toEqual(['42.03']));
  it('reads Hindi number words', () => expect(nums('bayalis point shunya teen')).toEqual(['42.03']));
  it('reads "char sau nau" as 409', () => expect(combineInteger(['char', 'sau', 'nau'])).toBe('409'));
  it('reads digit-by-digit "four zero nine" as 409', () => expect(nums('batch four zero nine')).toEqual(['409']));
  it('converts Devanagari digits and words', () => {
    expect(nums('बोर ४२.०३ पास')).toEqual(['42.03']);
    expect(tokenize('बोर ४२.०३ पास').map((t) => t.text)).toEqual(['bore', '42.03', 'pass']);
  });
  it('strips sentence punctuation but keeps decimals', () => expect(nums('Bore 42.08—nahi, 42.03.')).toEqual(['42.08', '42.03']));
  it('turns ± into a tolerance word', () => expect(tokenize('±0.02').map((t) => t.text)).toEqual(['plusminus', '0.02']));
});

// Transcripts exactly as Sarvam saaras:v4 wrote them for real phone recordings (5 Dec 2026)
describe('normalizer: Sarvam transcripts', () => {
  const words = (s: string) => tokenize(s).filter((t) => t.kind === 'word').map((t) => t.text);
  it('reads a word ending in the Hindi full stop "।"', () => {
    expect(words('हाँ।')).toEqual(['haan']);
    expect(words('नहीं।')).toEqual(['nahi']);
    expect(words('रुको।')).toEqual(['ruko']);
  });
  it('reads translit spellings of Hindi numbers', () => {
    expect(nums('OD untees point nau aath.')).toEqual(['29.98']);
    expect(nums('ID unnees point nau nau.')).toEqual(['19.99']);
    expect(nums('O D chhatees point zero zero.')).toEqual(['36.00']);
    expect(nums('Lot paanch sau baarah.')).toEqual(['512']);
  });
  it('reads "four o nine" as 409, but leaves a lone "o" alone', () => {
    expect(nums('Machine teen lot four o nine.')).toEqual(['3', '409']);
    expect(nums('lot four oh nine')).toEqual(['409']);
    expect(nums('bore forty two point zero three')).toEqual(['42.03']);
    expect(words('o ring theek hai')).toContain('o');
  });
});

describe('slot filler', () => {
  it('extracts the full demo utterance', () => {
    const { slots } = extract('Machine teen, batch 409, part number five, outer diameter 56 point 02, theek hai pass');
    expect(slots).toMatchObject({ machine: 'CNC-03', lot: 'B409', part: 5, dimension: 'od', value: '56.02', disposition: 'PASS' });
  });
  it('pops a retracted value: "42.08 nahi ruko 42.03"', () => {
    const ex = extract('batch 409 part number six bore diameter 42 point 08 nahi ruko 42 point 03 pass hai');
    expect(ex.slots.value).toBe('42.03');
    expect(ex.retractions).toEqual([{ slot: 'value', discarded: '42.08' }]);
    expect(ex.display.filter((d) => d.struck).map((d) => d.text)).toEqual(['42.08', 'nahi', 'ruko']);
    expect(ex.display.filter((d) => d.kind === 'trigger').map((d) => d.text)).toEqual(['nahi', 'ruko']);
    expect(ex.display.filter((d) => d.kind === 'retracted').map((d) => d.text)).toEqual(['42.08']);
    expect(ex.display.filter((d) => d.kind === 'committed').map((d) => d.text)).toEqual(['42.03']);
  });
  it('corrects a lot number: "batch 408 nahi 409"', () => {
    expect(extract('batch 408 nahi ruko 409 hai outer diameter 24.05').slots).toMatchObject({ lot: 'B409', dimension: 'od', value: '24.05' });
  });
  it('corrects a dimension word', () => {
    expect(extract('bore sorry length 120.05').slots).toMatchObject({ dimension: 'length', value: '120.05' });
  });
  it('does not treat "part no 5" as a correction', () => {
    const ex = extract('part no 5 bore 42.01');
    expect(ex.slots.part).toBe(5);
    expect(ex.retractions).toHaveLength(0);
  });
  it('reads spoken tolerance', () => {
    expect(extract('length 120 point 18 tolerance plus minus 0 point 10').slots).toMatchObject({ value: '120.18', tolerance: 0.1 });
  });
  it('understands Hinglish dimension words', () => {
    expect(extract('andar ka vyas 42.01').slots.dimension).toBe('bore');
    expect(extract('lambai 120.02').slots.dimension).toBe('length');
  });
  it('ignores coworker chatter', () => {
    expect(extract('chai peene chalein kya').hasInspectionData).toBe(false);
    expect(extract('ok do chai lao').hasInspectionData).toBe(false);
  });
});

describe('validator', () => {
  const ctx = { machine: 'CNC-03', lot: 'B409' };
  it('passes an in-tolerance reading', () => {
    const { result } = parseUtterance('bore 42.01', P, ctx);
    expect(result.status).toBe('LOGGED');
    expect(result.record).toMatchObject({ disposition: 'PASS', deviation: 0.01, spec: '42.00 ±0.05 mm' });
  });
  it('the self-correction demo passes, while the retracted value would have been scrap', () => {
    expect(parseUtterance('bore 42 point 08 nahi ruko 42 point 03 pass', P, ctx).result.record).toMatchObject({ actual: '42.03', disposition: 'PASS' });
    expect(parseUtterance('bore 42.08', P, ctx).result.record!.disposition).toBe('FAIL');
  });
  it('shows specs with two decimals', () => {
    expect(parseUtterance('length 120.05', P, ctx).result.record!.spec).toBe('120.00 ±0.10 mm');
    expect(parseUtterance('machine 1 batch 5 hardness 225', 'iqc').result.record!.spec).toBe('220 ±20 HB');
  });
  it('oversize OD can be reworked, undersize OD is scrap', () => {
    const spec = getTemplate(P).specs.find((s) => s.key === 'od')!;
    expect(dispositionFor(spec, 56.08).disposition).toBe('REWORK');
    expect(dispositionFor(spec, 55.9).disposition).toBe('FAIL');
  });
  it('undersize bore can be reworked, oversize bore is scrap', () => {
    const spec = getTemplate(P).specs.find((s) => s.key === 'bore')!;
    expect(dispositionFor(spec, 41.93).disposition).toBe('REWORK');
    expect(dispositionFor(spec, 42.08).disposition).toBe('FAIL');
  });
  it('the inspector decides: a spoken "pass" stays PASS even when the spec disagrees (flagged in the note)', () => {
    const { result } = parseUtterance('batch 409 part seven length 120 point 18 pass', P, ctx);
    expect(result.record).toMatchObject({ disposition: 'PASS', spoken: 'PASS', specCheck: 'REWORK', auto: false, deviation: 0.18 });
    expect(result.record!.note).toContain('Spec check: REWORK (+0.18 mm)');
  });
  it('a spoken "fail" stays FAIL even when the reading is inside spec', () => {
    expect(parseUtterance('bore 42.01 fail', P, ctx).result.record).toMatchObject({ disposition: 'FAIL', specCheck: 'PASS' });
  });
  it('"rework" and the misheard "revoke" both mean REWORK', () => {
    expect(parseUtterance('bore 42.01 rework', P, ctx).result.record!.disposition).toBe('REWORK');
    expect(parseUtterance('bore 42.01 revoke', P, ctx).result.record!.disposition).toBe('REWORK');
  });
  it('no result said: Status comes from the spec, marked auto', () => {
    expect(parseUtterance('length 120.18', P, ctx).result.record).toMatchObject({ disposition: 'REWORK', spoken: null, auto: true });
  });
  it('no result said and no spec: Status is left blank for the inspector', () => {
    expect(parseUtterance('thickness 4.5', P, ctx).result.record).toMatchObject({ disposition: null, auto: false, note: 'Result not spoken' });
  });
  it('blocks an impossible reading and suggests the likely value', () => {
    const { result } = parseUtterance('machine char batch 410 part ek bore 420 point 3', P);
    expect(result.status).toBe('NEEDS_CONFIRMATION');
    expect(result.suggestion).toBe('42.03');
    expect(result.prompt).toBe('Reading confirm karo — 42.03 hai kya?');
  });
  it('suggests decimal shifts both ways', () => {
    const bore = getTemplate(P).specs.find((s) => s.key === 'bore')!;
    expect(suggestCorrection(bore, 4.203)).toBe('42.03');
  });
  it('asks for the lot when nobody said it', () => {
    const { result } = parseUtterance('machine 3 bore 42.01', P);
    expect(result.status).toBe('NEEDS_CLARIFICATION');
    expect(result.prompt).toMatch(/Lot number/);
    expect(result.missing).toBe('lot');
  });
  it('carries machine and lot from earlier in the patrol', () => {
    expect(parseUtterance('od 56.01', P, ctx).result.record).toMatchObject({ machine: 'CNC-03', lot: 'B409' });
  });
  it('logs a visual defect', () => {
    expect(parseUtterance('part 3 scratch hai rework', 'pdi', ctx).result.record).toMatchObject({ dimension: 'Visual', actual: 'Scratch', disposition: 'REWORK' });
  });
  it('ignores chatter', () => expect(parseUtterance('chai peene chalein', P, ctx).result.status).toBe('IGNORED'));
  it('parses in well under a millisecond on average', () => {
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) parseUtterance('batch 409 part six bore 42 point 08 nahi ruko 42 point 03 pass', P);
    expect((performance.now() - t0) / 1000).toBeLessThan(1);
  });
});

describe('patrol memory across sentences', () => {
  it('"machine teen" alone sets context instead of asking a question', () => {
    const { result } = parseUtterance('machine number teen', P);
    expect(result.status).toBe('CONTEXT_SET');
    expect(result.context).toMatchObject({ machine: 'CNC-03' });
  });
  it('"machine 3 batch 409" sets both', () => {
    expect(parseUtterance('Machine 3, batch 409.', P).result.context).toMatchObject({ machine: 'CNC-03', lot: 'B409' });
  });
  it('a reading after context is logged without repeating machine and lot', () => {
    expect(parseUtterance('bore 42.03', P, { machine: 'CNC-03', lot: 'B409' }).result.status).toBe('LOGGED');
  });
  it('answers to "Lot number batao" are accepted as a bare number', () => {
    const first = parseUtterance('machine 3 bore 42.03 pass', P);
    expect(first.result).toMatchObject({ status: 'NEEDS_CLARIFICATION', missing: 'lot' });
    const second = parseUtterance('409', P, {}, { slots: first.extraction.slots, missing: 'lot' });
    expect(second.result.status).toBe('LOGGED');
    expect(second.result.record).toMatchObject({ machine: 'CNC-03', lot: 'B409', actual: '42.03' });
  });
  it('answers to "Machine number batao" work too, including Hindi words', () => {
    const first = parseUtterance('batch 409 bore 42.03', P);
    expect(first.result.missing).toBe('machine');
    expect(parseUtterance('teen', P, {}, { slots: first.extraction.slots, missing: 'machine' }).result.record?.machine).toBe('CNC-03');
  });
  it('chatter does not wipe an open question', () => {
    const first = parseUtterance('machine 3 bore 42.03', P);
    const chat = parseUtterance('chai lao', P, {}, { slots: first.extraction.slots, missing: 'lot' });
    expect(chat.result.status).toBe('IGNORED');
  });
  it('understands "mc3" and misheard "masheen"', () => {
    expect(extract('mc3 batch 409').slots.machine).toBe('CNC-03');
    expect(extract('masheen paanch').slots.machine).toBe('CNC-05');
  });
  it('understands hi-IN output with English words in Devanagari', () => {
    expect(extract('मशीन नंबर थ्री बैच 409 बोर डायमीटर 42.03').slots).toMatchObject({ machine: 'CNC-03', lot: 'B409', dimension: 'bore', value: '42.03' });
  });
});

describe('real recogniser output from a live test', () => {
  it('"machine number 4 Laut a 305" sets machine 4 and lot 305', () => {
    expect(parseUtterance('machine number 4 Laut a 305', P).result.context).toMatchObject({ machine: 'CNC-04', lot: 'B305' });
  });
  it('the joined sentence "Bori 45 fail" is read as bore, and waits for the decimals of 45', () => {
    const { result, extraction } = parseUtterance('Bori 45 fail', P, { machine: 'CNC-04', lot: 'B305' });
    expect(extraction.slots).toMatchObject({ dimension: 'bore', value: '45', disposition: 'FAIL' });
    expect(result).toMatchObject({ status: 'NEEDS_CLARIFICATION', missing: 'value', awaitDecimals: '45' });
  });
  it('pieces sent one by one still end up as one reading', () => {
    const ctx = { machine: 'CNC-04', lot: 'B305' };
    const a = parseUtterance('Bori', P, ctx);
    expect(a.result).toMatchObject({ status: 'NEEDS_CLARIFICATION', missing: 'value' });
    const b = parseUtterance('42.03', P, ctx, { slots: a.extraction.slots, missing: a.result.missing });
    expect(b.result.record).toMatchObject({ dimension: 'Bore Ø', actual: '42.03', disposition: 'PASS' });
  });
  it('a lone "pass" attaches to a waiting reading instead of being ignored', () => {
    const a = parseUtterance('bore', P, { machine: 'CNC-04', lot: 'B305' });
    const b = parseUtterance('pass', P, { machine: 'CNC-04', lot: 'B305' }, { slots: a.extraction.slots, missing: 'value' });
    expect(b.result.status).toBe('NEEDS_CLARIFICATION');
    expect(b.extraction.slots).toMatchObject({ dimension: 'bore', disposition: 'PASS' });
  });
});

describe('other dimensions and unlabeled numbers', () => {
  it('"outer 56.02" is OD', () => {
    expect(extract('machine number 9 batch 415 outer 56.02').slots).toMatchObject({ machine: 'CNC-09', lot: 'B415', dimension: 'od', value: '56.02' });
  });
  it('"outer 6 mm" is not logged and not guessed as 60.00: the decimals were lost, so it asks again', () => {
    const { result } = parseUtterance('machine number 9 batch 415 outer 6 mm', P);
    expect(result).toMatchObject({ status: 'NEEDS_CLARIFICATION', missing: 'value' });
  });
  it('a number with no dimension word is kept and the app asks which dimension', () => {
    const first = parseUtterance('machine 9 batch 415 56.02 mm', P);
    expect(first.result).toMatchObject({ status: 'NEEDS_CLARIFICATION', missing: 'dimension' });
    const second = parseUtterance('outer', P, {}, { slots: first.extraction.slots, missing: 'dimension' });
    expect(second.result.record).toMatchObject({ dimension: 'OD', actual: '56.02', disposition: 'PASS' });
  });
  it('chatter numbers are still ignored', () => {
    expect(parseUtterance('do chai lao', P).result.status).toBe('IGNORED');
  });
  it('dimensions without a spec in the template are logged with a note', () => {
    const r = parseUtterance('thickness 4.5', P, { machine: 'CNC-01', lot: 'B1' }).result;
    expect(r.status).toBe('LOGGED');
    expect(r.record).toMatchObject({ dimension: 'Thickness', actual: '4.5', spec: '—' });
  });
  it('"inner 42.01" is bore, "length" variants work', () => {
    expect(extract('inner 42.01').slots.dimension).toBe('bore');
    expect(extract('total length 120.02').slots.dimension).toBe('length');
  });
});

describe('adversarial inputs from the brutal test report', () => {
  it('A1: "4 machine number 6" sets CNC-06 and does not log 4 mm', () => {
    const r = parseUtterance('4 machine number 6', P).result;
    expect(r.status).toBe('CONTEXT_SET');
    expect(r.context?.machine).toBe('CNC-06');
  });
  it('A2: chatter with "machine" and "5 minute" is ignored', () => {
    expect(parseUtterance('arre yaar machine chal rahi hai chai laao 5 minute me', P).result.status).toBe('IGNORED');
  });
  it('A2b: "machine number teen" still works (fillers keep the keyword waiting)', () => {
    expect(parseUtterance('machine ka number teen', P).result.context?.machine).toBe('CNC-03');
  });
  it('A3: "42 .03" and "42. 03" are 42.03', () => {
    expect(parseUtterance('machine 6 batch 409 bore 42 .03', P).result.record?.actual).toBe('42.03');
    expect(parseUtterance('machine 6 batch 409 bore 42. 03', P).result.record?.actual).toBe('42.03');
  });
  it('A4: a negative size is refused, not turned positive', () => {
    const r = parseUtterance('machine 6 batch 409 bore -42.03', P).result;
    expect(r.status).toBe('NEEDS_CLARIFICATION');
    expect(r.record).toBeUndefined();
  });
  it('A4b: a dash used as a pause still works: "42.08-nahi 42.03"', () => {
    expect(parseUtterance('machine 6 batch 409 bore 42.08-nahi 42.03', P).result.record?.actual).toBe('42.03');
  });
  it('A5: "42..03" is read as 42.03, not 42', () => {
    expect(parseUtterance('machine 6 batch 409 bore 42..03', P).result.record?.actual).toBe('42.03');
  });
  it('A6: PDI count with a defect logs the burr, with the counts in the note', () => {
    const r = parseUtterance('batch 412, part 4, checked 50, rejected 3, burr defect, rework me daalo', 'pdi', { machine: 'CNC-06' }).result;
    expect(r.status).toBe('LOGGED');
    expect(r.record).toMatchObject({ dimension: 'Visual', actual: 'Burr', disposition: 'REWORK' });
    expect(r.record!.note).toContain('Checked 50, rejected 3');
  });
  it('A6b: a count without a defect still logs', () => {
    const r = parseUtterance('machine 6 batch 412 checked 50 rejected 2 fail', 'pdi').result;
    expect(r.record).toMatchObject({ actual: '2 rejected', disposition: 'FAIL' });
  });
});

describe('confirmation loop', () => {
  const pending = parseUtterance('machine 4 batch 410 bore 420.3', P).result;
  it('"haan" accepts the suggestion', () => {
    const out = resolveConfirmation(pending, 'haan', P);
    expect(out.kind).toBe('accepted');
    if (out.kind === 'accepted') expect(out.result.record).toMatchObject({ actual: '42.03', disposition: 'PASS' });
  });
  it('a new number replaces it', () => {
    const out = resolveConfirmation(pending, 'nahi 42.01', P);
    expect(out.kind).toBe('replaced');
    if (out.kind === 'replaced') expect(out.result.record).toMatchObject({ actual: '42.01', disposition: 'PASS' });
  });
  it('a result said in the answer is used: "haan, fail"', () => {
    const out = resolveConfirmation(pending, 'haan fail', P);
    if (out.kind === 'accepted') expect(out.result.record).toMatchObject({ actual: '42.03', disposition: 'FAIL', specCheck: 'PASS' });
    else throw new Error(out.kind);
  });
  it('"nahi" alone discards it', () => expect(resolveConfirmation(pending, 'nahi', P).kind).toBe('cancelled'));
});

describe('normalizer: patrol recordings', () => {
  it('"four forty two point zero one" is 4 and 42.01, never 46.01', () => expect(nums('four forty two point zero one')).toEqual(['4', '42.01']));
  it('reads "ekso vees" and "paanchso baara"', () => {
    expect(nums('length ekso vees point zero paanch')).toEqual(['120.05']);
    expect(nums('lot paanchso baara')).toEqual(['512']);
  });
  it('leaves "also" and "so" alone', () => expect(tokenize('so also').map((t) => t.text)).toEqual(['so', 'also']));
});

describe('normalizer: where a decimal ends', () => {
  it('a switch from Hindi to English digits starts a new number', () => {
    expect(nums('bayalis point zero paanch four chaar sau bees point teen')).toEqual(['42.05', '4', '420.3']);
  });
  it('"zero" fits either language', () => {
    expect(nums('bayalis point zero teen')).toEqual(['42.03']);
    expect(nums('forty two point zero three')).toEqual(['42.03']);
  });
  it('stops after 3 decimals (gauges read to 0.001 mm)', () => expect(nums('point zero zero five five')).toEqual(['0.005', '5']));
});
