import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// no audio, speech or extension bridge in the test runner
vi.mock('./voice/feedback', () => ({ playEarcon: () => {}, speak: () => {} }));
vi.mock('./sheetsLink', () => ({ sendRowToSheets: () => {} }));

import { handleUtterance } from './controller';
import { forgetCustomNames } from './engine';
import { currentColumns, currentRows, useStore } from './store';

const rowById = (id: string) => currentRows(useStore.getState()).find((r) => r.id === id);

describe('open confirmation question', () => {
  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409' });
  });

  it('chatter keeps the held reading and the question; "haan" then logs it', () => {
    handleUtterance('bore char sau bees point teen', 'demo');
    const held = useStore.getState().pending;
    expect(held?.result.status).toBe('NEEDS_CONFIRMATION');
    expect(rowById(held!.rowId)?.cells.status).toBe('CONFIRM?');

    handleUtterance('chai le aao yaar', 'demo');
    expect(useStore.getState().pending?.rowId).toBe(held!.rowId);
    expect(rowById(held!.rowId)?.cells.status).toBe('CONFIRM?');
    expect(useStore.getState().heard?.status).toBe('IGNORED');

    handleUtterance('haan', 'demo');
    expect(useStore.getState().pending).toBeNull();
    expect(rowById(held!.rowId)?.cells).toMatchObject({ machine: 'CNC-03', lot: 'B409', actual: '42.03' });
  });

  it('a new reading instead of an answer still drops the held one', () => {
    handleUtterance('bore char sau bees point teen', 'demo');
    const held = useStore.getState().pending!;
    handleUtterance('OD 30.01', 'demo');
    expect(rowById(held.rowId)).toBeUndefined();
    expect(useStore.getState().pending).toBeNull();
  });

  it('"four 42.01" (bore misheard) asks "Bore 42.01 hai kya?" and "haan" logs it as Bore', () => {
    handleUtterance('Four forty two point zero one.', 'voice');
    const held = useStore.getState().pending!;
    expect(held.result.prompt).toBe('Bore 42.01 hai kya?');
    handleUtterance('haan', 'voice');
    expect(rowById(held.rowId)?.cells).toMatchObject({ dimension: 'Bore Ø', actual: '42.01' });
  });

  it('"nahi" still discards the held reading', () => {
    handleUtterance('bore char sau bees point teen', 'demo');
    const held = useStore.getState().pending!;
    handleUtterance('nahi', 'demo');
    expect(rowById(held.rowId)).toBeUndefined();
    expect(useStore.getState().heard?.status).toBe('CANCELLED');
  });
});

// Hands-free (lock mode): the cutter splits on pauses, so readings arrive in pieces or several at once.
// Clips below are exactly what Sarvam returned for real patrol recordings (5 Dec 2026).
describe('hands-free patrol pieces', () => {
  const rows = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.machine} ${r.cells.lot} ${r.cells.dimension} ${r.cells.actual}`);
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));

  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: undefined });
  });

  it('a reading cut after "point" waits for its decimals instead of logging 56', () => {
    say('OD.', 'Fifty six point.');
    expect(rows()).toEqual([]);
    say('Zero one zero.');
    expect(rows()).toEqual(['CNC-03 B409 OD 56.010']);
  });

  it('"Bori." / "Forty two point." / "Zero one." / "Pass." becomes one row', () => {
    say('Bori.', 'Forty two point.', 'Zero one.');
    expect(rows()).toEqual(['CNC-03 B409 Bore Ø 42.01']);
  });

  it('chatter after a half-reading does not get glued onto it', () => {
    say('OD fifty six point', 'chai le aao yaar', 'zero two');
    expect(rows()).toEqual(['CNC-03 B409 OD 56.02']);
  });

  it('chatter that mentions the machine is ignored, also in Devanagari', () => {
    say('अरे, वो मशीन बंद करो।', 'arre woh machine band karo');
    expect(useStore.getState().heard?.status).toBe('IGNORED');
    say('मशीन।'); // the keyword alone still waits for its number
    expect(useStore.getState().heard?.message).toMatch(/Machine number/);
  });

  it('"Lot." then "Paanchso baara" sets the lot', () => {
    say('Machine paanch.', 'Lot.', 'Paanchso baara.', 'bore bayalis point zero paanch');
    expect(rows()).toEqual(['CNC-05 B512 Bore Ø 42.05']);
  });

  it('a new machine without a lot asks for the lot instead of reusing B409', () => {
    say('Machine paanch.', 'bore bayalis point zero paanch');
    expect(rows()).toEqual([]);
    expect(useStore.getState().heard?.message).toMatch(/Lot number/);
    say('paanch sau baarah');
    expect(rows()).toEqual(['CNC-05 B512 Bore Ø 42.05']);
  });

  it('several readings in one clip each get a row, under the right machine and lot', () => {
    say('Depth pandrah point zero saat, machine paanch, lot paanch sau baarah, bore forty two point zero one paas.');
    expect(rows()).toEqual(['CNC-03 B409 Depth 15.07', 'CNC-05 B512 Bore Ø 42.01']);
    say('Machine teen lot chaar sau nau bore bayalis point zero teen OD chhappan point zero do.');
    expect(rows().slice(2)).toEqual(['CNC-03 B409 Bore Ø 42.03', 'CNC-03 B409 OD 56.02']);
  });

  it('a half-finished reading is forgotten after 20 seconds', () => {
    vi.useFakeTimers();
    say('OD.');
    vi.advanceTimersByTime(25_000);
    say('forty point zero three');
    vi.useRealTimers();
    expect(rows()).toEqual([]); // 40.03 is not glued onto the old "OD": it asks which dimension
    expect(useStore.getState().heard?.message).toMatch(/Which dimension/);
  });

  it('a correction inside one clip is not split into two rows', () => {
    say('Bore bayalis point zero aath nahi, ruko bore bayalis point zero teen.');
    expect(rows()).toEqual(['CNC-03 B409 Bore Ø 42.03']);
  });
});

// Session 1 lock-mode test (6 Dec 2026): what Chrome and Sarvam actually wrote. Each case used to log a wrong row.
describe('session 1 recordings: ask instead of logging a wrong row', () => {
  const rows = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.machine} ${r.cells.lot} P${r.cells.part ?? ''} ${r.cells.dimension} ${r.cells.actual} ${r.cells.status}`);
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));
  const heard = () => useStore.getState().heard?.message ?? '';

  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: 1 });
    forgetCustomNames();
  });

  it('"machine" with its number lost asks the machine, never uses CNC-03', () => {
    say('machine lot 512 part 1 length 119.98 pass');
    expect(rows()).toEqual([]);
    expect(heard()).toMatch(/Machine number/);
  });

  // 10 Dec, noisy room, collar mic: Chrome wrote "machine paanch" as "machine parts" every single time
  it('"machine parts" / "machine pass" / "machine part lot" is machine 5', () => {
    say('machine parts lot 512 part 1 bore 42.01 pass', 'machine pass lot 512 part 1 od 55.97 pass', 'machine part lot 512 part 1 length 119.98 pass');
    expect(rows()).toEqual(['CNC-05 B512 P1 Bore Ø 42.01 PASS', 'CNC-05 B512 P1 OD 55.97 PASS', 'CNC-05 B512 P1 Length 119.98 PASS']);
  });

  it('readings in the same breath wait for the machine number, then all log on it', () => {
    say('Machine lot paanch sau baarah part ek bore bayalis point shunya ek OD pachpan point nau saat.');
    expect(rows()).toEqual([]);
    say('machine paanch');
    expect(rows()).toEqual(['CNC-05 B512 P1 Bore Ø 42.01 PASS (auto)', 'CNC-05 B512 P1 OD 55.97 PASS (auto)']);
  });

  it('a bare number answers "Machine number?", but "119 98" is never machine 119', () => {
    say('machine lot 512 part 1 bore 42.01', '119 98');
    expect(rows()).toEqual([]);
    say('paanch');
    expect(rows()).toEqual([]); // read back first: "Machine 5 hai kya?"
    say('haan');
    expect(rows()).toEqual(['CNC-05 B512 P1 Bore Ø 42.01 PASS (auto)']);
  });

  it('chatter that mentions the machine does not trigger the question', () => {
    say('Are, vo machine band karo. Part do kharoch hai, reject.');
    expect(rows()).toEqual(['CNC-03 B409 P2 Visual Scratch FAIL']);
  });

  it('"119 98" (the point was lost) asks "119.98 hai kya?" instead of logging 119', () => {
    say('length 119 98 pass');
    expect(useStore.getState().pending?.result.suggestion).toBe('119.98');
    say('haan');
    expect(rows()).toEqual(['CNC-03 B409 P1 Length 119.98 PASS']);
  });

  it('an unfamiliar word as a dimension ("Japan" for chhappan) is asked about once', () => {
    say('japan 0.10 river');
    expect(useStore.getState().pending?.result.status).toBe('NEEDS_CONFIRMATION');
    say('nahi');
    expect(rows()).toEqual([]);
    say('action 120.0', 'haan', 'action 120.1');
    expect(rows()).toEqual(['CNC-03 B409 P1 Action 120.0 ', 'CNC-03 B409 P1 Action 120.1 ']);
  });

  it('real feature names still log straight away', () => {
    say('keyway 8.02 pass', 'pcd 80.1 pass');
    expect(rows()).toEqual(['CNC-03 B409 P1 Keyway 8.02 PASS', 'CNC-03 B409 P1 PCD 80.1 PASS']);
  });

  it('"part do" after a finished reading belongs to the next reading', () => {
    say('Depth pandrah point zero do part do bore bayalis point zero aath.');
    expect(rows()).toEqual(['CNC-03 B409 P1 Depth 15.02 PASS (auto)', 'CNC-03 B409 P2 Bore Ø 42.08 FAIL (auto)']);
    say('depth 15 .07 ruko 15.02 part 3 bore 42.02');
    expect(rows().slice(2)).toEqual(['CNC-03 B409 P2 Depth 15.02 PASS (auto)', 'CNC-03 B409 P3 Bore Ø 42.02 PASS (auto)']);
  });

  it('a defect and a reading in one breath are two rows', () => {
    say('part 2 reject scratch bore forty one point nine three');
    expect(rows()).toEqual(['CNC-03 B409 P2 Visual Scratch FAIL', 'CNC-03 B409 P2 Bore Ø 41.93 REWORK (auto)']);
  });

  it('how recognisers spell chhappan and kharoch', () => {
    say('OD chappann point ek shoonya rework', 'part 2 kharch hai reject', 'Part do kharo che, reject');
    expect(rows()).toEqual(['CNC-03 B409 P1 OD 56.10 REWORK', 'CNC-03 B409 P2 Visual Scratch FAIL', 'CNC-03 B409 P2 Visual Scratch FAIL']);
  });
});

// Session 1 again (6 Dec afternoon): what Chrome wrote live on the new parser, each case a wrong or lost row.
describe('session 1 retest: Chrome text that still went wrong', () => {
  const rows = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.machine} ${r.cells.lot} P${r.cells.part ?? ''} ${r.cells.dimension} ${r.cells.actual} ${r.cells.status}`);
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));
  const heard = () => useStore.getState().heard;

  beforeEach(() => {
    vi.useRealTimers();
    useStore.getState().clearSheet();
    useStore.getState().setDraft(null);
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: 1 });
    forgetCustomNames();
  });

  it('A: "lot 4 or 9" is lot 409, not lot 4 and a dimension called "OR"', () => {
    say('machine 3 lot 4 or 9', 'part 1 bore 42.03');
    expect(rows()).toEqual(['CNC-03 B409 P1 Bore Ø 42.03 PASS (auto)']);
    say('machine three lot four or nine bore forty two point zero three');
    expect(rows()[1]).toBe('CNC-03 B409 P1 Bore Ø 42.03 PASS (auto)');
  });

  it('B: a new reading is not the answer to an open confirm question', () => {
    say('japan 0.10');
    expect(useStore.getState().pending?.result.status).toBe('NEEDS_CONFIRMATION');
    say('part 1 bore 42.03');
    expect(rows()).toEqual(['CNC-03 B409 P1 Bore Ø 42.03 PASS (auto)']);
    say('bore char sau bees point aath', 'confirm karo 42.08'); // still an answer: a number, no known dimension
    expect(rows()[1]).toBe('CNC-03 B409 P1 Bore Ø 42.08 FAIL (auto)');
  });

  it('C: "dep" waits for its number; a scratch and a bore in one breath are two rows, "reject" stays with the scratch', () => {
    useStore.getState().setCtx({ machine: 'CNC-05', lot: 'B512', part: 1 });
    say('length 119.98 dep', '15.07 part 2 scratch reject bore 41.93');
    expect(rows()).toEqual([
      'CNC-05 B512 P1 Length 119.98 PASS (auto)',
      'CNC-05 B512 P1 Depth 15.07 FAIL (auto)',
      'CNC-05 B512 P2 Visual Scratch FAIL',
      'CNC-05 B512 P2 Bore Ø 41.93 REWORK (auto)',
    ]);
  });

  it('D: talk that happens to say "lot 2" does not change the lot', () => {
    say('it takes a lot 2 hear the reply ha should we say yes yes is tekken faster than ha');
    expect(heard()?.status).toBe('IGNORED');
    expect(useStore.getState().ctx.lot).toBe('B409');
    say('machine paanch lot paanch sau baarah'); // a short line still moves the patrol
    expect(useStore.getState().ctx).toMatchObject({ machine: 'CNC-05', lot: 'B512' });
  });

  it('E: readings said while "Machine number?" is open wait for it, even after 20 s', () => {
    vi.useFakeTimers();
    say('machine lot 512');
    vi.advanceTimersByTime(21_000);
    say('part 1 od 55.97');
    expect(rows()).toEqual([]);
    expect(heard()?.message).toMatch(/Machine number first/);
    say('machine five');
    vi.useRealTimers();
    expect(rows()).toEqual(['CNC-05 B512 P1 OD 55.97 PASS (auto)']);
  });

  it('F: a stray "2" is read back as "Machine 2 hai kya?"; "nahi" drops it', () => {
    say('machine lot 512 part 1 od 55.97', '2');
    expect(rows()).toEqual([]);
    expect(heard()?.message).toMatch(/Machine 2\?/);
    say('nahi', 'machine five');
    expect(rows()).toEqual(['CNC-05 B512 P1 OD 55.97 PASS (auto)']);
  });
});

// 10 Dec, noisy room, collar mic: Chrome text from the localhost take
describe('noisy retest: Chrome text from 10 Dec', () => {
  const rows = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.machine} ${r.cells.lot} P${r.cells.part ?? ''} ${r.cells.dimension} ${r.cells.actual} ${r.cells.status}`);
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));

  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setDraft(null);
    useStore.getState().setPending(null);
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: 1 });
    forgetCustomNames();
  });

  it('"machine 3 not 409" is lot 409', () => {
    say('machine 3 not 409 part 1 bore 42.03 pass');
    expect(rows()).toEqual(['CNC-03 B409 P1 Bore Ø 42.03 PASS']);
  });

  it('talk with a number in it does not answer a confirm question', () => {
    say('bore char sau bees point teen');
    const held = useStore.getState().pending!;
    say('21 let me complete here we have given option of but the option of now should also be there');
    expect(useStore.getState().pending?.rowId).toBe(held.rowId);
  });

  it('"depth 115.02" (ek sau pandrah) suggests 15.02, not 11.50', () => {
    say('depth 115.02');
    expect(useStore.getState().pending?.result.suggestion).toBe('15.02');
  });

  it('"8 pass" given as the machine number is read back first', () => {
    say('machine lot 512', '8 pass');
    expect(useStore.getState().ctx.machine).toBe('CNC-03');
    expect(useStore.getState().heard?.message).toMatch(/Machine 8\?/);
  });
});


describe('first complete test: Chrome text from 11 Dec', () => {
  const rows = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.machine} ${r.cells.lot} P${r.cells.part ?? ''} ${r.cells.dimension} ${r.cells.actual} ${r.cells.status}`);
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));

  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setDraft(null);
    useStore.getState().setPending(null);
    useStore.setState({ speechLog: [] });
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: 1 });
    forgetCustomNames();
  });

  it('A: "length 120" (decimals dropped) is held, and "zero paanch" completes it', () => {
    say('length 120');
    expect(rows()).toEqual([]);
    expect(useStore.getState().heard?.message).toMatch(/no decimals/);
    say('zero paanch');
    expect(rows()).toEqual(['CNC-03 B409 P1 Length 120.05 PASS (auto)']);
  });

  it('A: "OD 56" then the full "56.10" logs 56.10, not 56', () => {
    say('OD 56', '56.10');
    expect(rows()).toEqual(['CNC-03 B409 P1 OD 56.10 REWORK (auto)']);
  });

  it('B: "1205" suggests 120.05 (lost zero), with 120.50 as the other option', () => {
    say('length 1205 pass');
    const p = useStore.getState().pending!;
    expect(p.result.suggestion).toBe('120.05');
    expect(p.result.message).toMatch(/Or 120\.50/);
  });

  it('B: "depth 115.2" suggests 15.02', () => {
    say('depth 115.2');
    expect(useStore.getState().pending?.result.suggestion).toBe('15.02');
  });

  it('C: "nahi 420.8" asks about 42.08 for the same reading instead of dropping it', () => {
    say('part 2 bore 4208');
    say('nahi 420.8');
    expect(useStore.getState().pending?.result.suggestion).toBe('42.08');
    say('haan');
    expect(rows()).toEqual(['CNC-03 B409 P2 Bore Ø 42.08 FAIL (auto)']);
  });

  it('C: "nahi 42.08" during a confirm logs 42.08 on the held row', () => {
    say('bore 420.3', 'nahi 42.08');
    expect(rows()).toEqual(['CNC-03 B409 P1 Bore Ø 42.08 FAIL (auto)']);
  });

  it('E: "bore 420" (no decimals) asks for the full reading, never guesses 42.00', () => {
    say('bore 420 point at');
    expect(useStore.getState().pending).toBeNull();
    expect(useStore.getState().heard?.message).toMatch(/decimals seem lost/);
    say('42.08');
    expect(rows()).toEqual(['CNC-03 B409 P1 Bore Ø 42.08 FAIL (auto)']);
  });

  it('D: "machine 3409 part 2" is machine 3, lot 409', () => {
    useStore.getState().setCtx({ machine: 'CNC-05', lot: 'B512' });
    say('machine 3409 part 2 od 56.1 0 rework');
    expect(rows()[0]).toMatch(/^CNC-03 B409 P2 OD/);
  });

  it('D: "machine 3 machine 3 part 409" sets lot 409, not part 409', () => {
    say('machine 3 machine 3 part 409');
    expect(useStore.getState().ctx).toMatchObject({ machine: 'CNC-03', lot: 'B409' });
  });

  it('F: "machine 3 lot 49" then "409" corrects the lot', () => {
    say('machine 3 lot 49', '409');
    expect(useStore.getState().ctx.lot).toBe('B409');
  });

  it('after logging: "arre nahi, length 119.08" corrects that row instead of adding one', () => {
    say('length 119.07', 'bore 42.03');
    say('arre nahi length 119.08');
    expect(rows()).toEqual(['CNC-03 B409 P1 Length 119.08 FAIL (auto)', 'CNC-03 B409 P1 Bore Ø 42.03 PASS (auto)']);
    expect(currentRows(useStore.getState())[0].cells.note).toMatch(/was 119\.07/);
  });

  it('after logging: "nahi 15.02" with no dimension corrects the last row', () => {
    say('depth 15.07');
    say('nahi 15.02');
    expect(rows()).toEqual(['CNC-03 B409 P1 Depth 15.02 PASS (auto)']);
  });

  it('a correction for a dimension not logged on this part is a new reading', () => {
    say('bore 42.03', 'part 2');
    say('nahi bore 41.93');
    expect(rows()).toEqual(['CNC-03 B409 P1 Bore Ø 42.03 PASS (auto)', 'CNC-03 B409 P2 Bore Ø 41.93 REWORK (auto)']);
  });
});

describe('voice undo: "peeche karo" / "undo karo"', () => {
  const rows = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.dimension} ${r.cells.actual}`);
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));

  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setDraft(null);
    useStore.getState().setPending(null);
    useStore.setState({ speechLog: [], audit: [] });
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: 1 });
  });

  it('"peeche karo" deletes the last row, "undo" the one before; the next reading reuses the space', () => {
    say('bore 42.03', 'OD 56.02', 'length 120.05');
    say('peeche karo');
    expect(rows()).toEqual(['Bore Ø 42.03', 'OD 56.02']);
    expect(useStore.getState().heard?.message).toMatch(/Row 3 deleted: Length 120\.05/);
    say('Undo.');
    expect(rows()).toEqual(['Bore Ø 42.03']);
    say('depth 15.02');
    expect(currentRows(useStore.getState())[1].cells.dimension).toBe('Depth');
  });

  it('Chrome spellings, Devanagari and the old word work: "Piche karo", "पीछे करो", "peeche hato"', () => {
    say('bore 42.03', 'OD 56.02', 'length 120.05');
    say('Piche karo.', 'पीछे करो', 'peeche hato');
    expect(rows()).toEqual([]);
  });

  it('"undo" inside a sentence of talk deletes nothing', () => {
    say('bore 42.03');
    say('how do I undo this thing yaar');
    expect(rows()).toEqual(['Bore Ø 42.03']);
  });

  it('a held "confirm karo" reading is removed first', () => {
    say('bore 42.03', 'OD 560.2');
    expect(useStore.getState().pending).not.toBeNull();
    say('undo');
    expect(useStore.getState().pending).toBeNull();
    expect(rows()).toEqual(['Bore Ø 42.03']);
  });

  it('rows typed by hand are never deleted by voice', () => {
    useStore.getState().editCell(0, 'actual', '42.03');
    say('undo');
    expect(currentRows(useStore.getState())[0].cells.actual).toBe('42.03');
    expect(useStore.getState().heard?.message).toMatch(/Nothing to undo/);
  });

  it('a deleted FAIL row withdraws its alert, and the deletion is in the audit trail', async () => {
    say('bore 42.08');
    say('undo');
    expect(useStore.getState().alerts[0].text).toMatch(/deleted by voice undo/);
    await new Promise((r) => setTimeout(r, 20));
    expect(useStore.getState().audit[0].record).toMatch(/Row 1 deleted by voice/);
  });
});

describe('drawing check ("check digits"): readings the drawing makes unlikely are read back', () => {
  const rows = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.dimension} ${r.cells.actual} ${r.cells.status}`);
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));

  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setDraft(null);
    useStore.getState().setPending(null);
    useStore.setState({ speechLog: [] });
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: 1 });
  });

  it('Sarvam\'s "point zero teen paanch" (pass heard as paanch) is not logged as 42.035: it asks 42.03', () => {
    say('Machine teen lot chaar sau nau part ek bore bayalis point zero teen paanch.');
    const p = useStore.getState().pending!;
    expect(p.result.suggestion).toBe('42.03');
    expect(p.result.message).toMatch(/more decimals than the gauge shows/);
    say('haan');
    expect(rows()).toEqual(['Bore Ø 42.03 PASS (auto)']);
  });

  it('a trailing zero is fine: "56.100" logs as it is', () => {
    say('OD 56.100');
    expect(useStore.getState().pending).toBeNull();
    expect(rows()).toEqual(['OD 56.100 REWORK (auto)']);
  });

  it('far outside the tolerance (Length 98 on 120 ±0.10) is read back once; "haan" logs it as heard', () => {
    say('length 98.00 pass');
    expect(useStore.getState().pending?.result.message).toMatch(/far outside the tolerance/);
    say('haan');
    expect(rows()).toEqual(['Length 98.00 PASS']);
  });

  it('far outside, then the right number: "nahi 119.98" logs 119.98', () => {
    say('length 98.00');
    say('nahi 119.98');
    expect(rows()).toEqual(['Length 119.98 PASS (auto)']);
  });

  it('a real out-of-spec reading a few tolerances off is logged straight away (OD 56.20)', () => {
    say('OD 56.20');
    expect(useStore.getState().pending).toBeNull();
    expect(rows()).toEqual(['OD 56.20 REWORK (auto)']);
  });
});

describe('"How to use" card: every Try phrase does what the card says', () => {
  it('in order, from a fresh sheet', async () => {
    const { TRY } = await import('./components/HelpCard');
    useStore.getState().clearSheet();
    useStore.getState().setDraft(null);
    useStore.getState().setPending(null);
    useStore.setState({ speechLog: [], alerts: [] });
    useStore.getState().setCtx({ machine: undefined, lot: undefined, part: undefined });
    const status: Record<string, string> = {};
    for (const t of TRY) {
      handleUtterance(t.say, 'demo');
      status[t.group] = `${useStore.getState().heard?.status}: ${useStore.getState().heard?.message}`;
      if (t.group === 'Misheard number') handleUtterance('haan', 'demo');
    }
    expect(status['Who']).toMatch(/Inspector: Ramesh/);
    expect(status['Start']).toMatch(/CNC-03 · Lot B409 · Part 1/);
    expect(status['A reading']).toMatch(/Bore Ø 42.03 → PASS/);
    expect(status['In English']).toMatch(/OD 56.02 → PASS/);
    expect(status['Change your mind']).toMatch(/Depth 15.02/);
    expect(status['Out of spec']).toMatch(/Bore Ø 42.08 → FAIL/);
    expect(status['Misheard number']).toMatch(/Did you mean 42.08\?/);
    expect(status['Fix a logged row']).toMatch(/Corrected Row \d+: Bore Ø 42.08 → 42.04 → PASS/);
    expect(status['Undo']).toMatch(/deleted/);
    expect(status['Visual defect']).toMatch(/Scratch logged as FAIL/);
    expect(status['Chatter']).toMatch(/^IGNORED/);
    const rows = currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => `${r.cells.dimension} ${r.cells.actual}`);
    expect(rows).toEqual(expect.arrayContaining(['Length 120.05', 'Depth 15.02']));
    expect(useStore.getState().alerts.some((a) => /Tool offset check karo/.test(a.text))).toBe(true);
  });
});

describe('"inspector <name>" fills the Inspector column', () => {
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));
  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setDraft(null);
    useStore.getState().setPending(null);
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409', part: 1, inspector: '' });
  });
  const lastRow = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).slice(-1)[0].cells;

  it('"Inspector Chaitanya." sets the name, and the next rows carry it', () => {
    say('Inspector Chaitanya.');
    expect(useStore.getState().ctx.inspector).toBe('Chaitanya');
    expect(useStore.getState().heard?.message).toMatch(/Inspector: Chaitanya/);
    say('bore 42.03');
    expect(lastRow()).toMatchObject({ inspector: 'Chaitanya', actual: '42.03' });
  });

  it('"inspector ka naam Ravi Kumar hai" -> Ravi Kumar', () => {
    say('inspector ka naam ravi kumar hai');
    expect(useStore.getState().ctx.inspector).toBe('Ravi Kumar');
  });

  it('name and a reading in one breath: both happen', () => {
    say('inspector Chaitanya machine teen lot chaar sau nau part ek bore bayalis point zero teen pass');
    expect(lastRow()).toMatchObject({ inspector: 'Chaitanya', machine: 'CNC-03', lot: 'B409', actual: '42.03', status: 'PASS' });
  });

  it('Devanagari (hi-IN): "इंस्पेक्टर चैतन्य"', () => {
    say('इंस्पेक्टर चैतन्य');
    expect(useStore.getState().ctx.inspector).toBe('चैतन्य');
  });

  it('talk that only mentions an inspector renames nobody', () => {
    say('Inspector Chaitanya');
    say('the inspector said it is fine');
    expect(useStore.getState().ctx.inspector).toBe('Chaitanya');
  });
});

describe('the shop\'s own columns are remembered like Inspector', () => {
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));
  let opId = '';
  beforeEach(() => {
    const st = useStore.getState();
    st.resetColumns();
    st.clearSheet();
    st.setDraft(null);
    st.setPending(null);
    st.setCtx({ machine: 'CNC-03', lot: 'B409', part: 1, inspector: '', custom: {} });
    const before = new Set(currentColumns(useStore.getState()).map((c) => c.id));
    st.addColumn();
    opId = currentColumns(useStore.getState()).find((c) => !before.has(c.id))!.id;
    st.renameColumn(opId, 'Operator');
  });
  afterAll(() => useStore.getState().resetColumns());
  const lastRow = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).slice(-1)[0].cells;

  it('"operator Suresh" alone sets it, and the next rows carry it', () => {
    say('operator Suresh');
    expect(useStore.getState().ctx.custom?.[opId]).toBe('Suresh');
    expect(useStore.getState().heard?.status).toBe('CONTEXT_SET');
    expect(useStore.getState().heard?.message).toMatch(/Operator: Suresh/);
    say('bore 42.03');
    expect(lastRow()[opId]).toBe('Suresh');
    say('OD 56.02');
    expect(lastRow()[opId]).toBe('Suresh');
  });

  it('said with a reading: that row and the next ones carry it', () => {
    say('operator Suresh bore 42.03');
    expect(lastRow()).toMatchObject({ [opId]: 'Suresh', actual: '42.03' });
    say('OD 56.02');
    expect(lastRow()[opId]).toBe('Suresh');
  });

  it('a new name replaces the old one from then on', () => {
    say('operator Suresh', 'bore 42.03', 'operator Ravi', 'OD 56.02');
    const rows = currentRows(useStore.getState()).filter((r) => r.cells.actual);
    expect(rows.map((r) => r.cells[opId])).toEqual(['Suresh', 'Ravi']);
  });

  it('rows that need a "haan" carry it too', () => {
    say('operator Suresh', 'bore char sau bees point aath', 'haan');
    expect(lastRow()).toMatchObject({ [opId]: 'Suresh', actual: '42.08' });
  });

  it('a deleted column is not filled', () => {
    say('operator Suresh');
    useStore.getState().deleteColumn(opId);
    say('bore 42.03');
    expect(lastRow()[opId]).toBeUndefined();
  });
});

describe('"arre nahi, machine / lot / part …" fixes the rows just logged', () => {
  const say = (...clips: string[]) => clips.forEach((c) => handleUtterance(c, 'voice'));
  beforeEach(() => {
    const st = useStore.getState();
    st.clearSheet();
    st.setDraft(null);
    st.setPending(null);
    st.setCtx({ machine: 'CNC-03', lot: 'B409', part: 1, inspector: '', custom: {} });
  });
  const logged = () => currentRows(useStore.getState()).filter((r) => r.cells.actual).map((r) => r.cells);

  it('"arre nahi, machine chaar": the row moves to CNC-04, keeps its lot, and the next reading follows', () => {
    say('bore 42.03', 'arre nahi, machine chaar');
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject({ machine: 'CNC-04', lot: 'B409', part: '1', actual: '42.03' });
    expect(logged()[0].note).toMatch(/Corrected by voice \(was machine CNC-03\)/);
    expect(useStore.getState().draft).toBeNull();
    say('OD 56.02');
    expect(logged()[1]).toMatchObject({ machine: 'CNC-04', lot: 'B409' });
  });

  it('"arre nahi, lot chaar sau das": the row moves to lot B410', () => {
    say('bore 42.03', 'arre nahi, lot chaar sau das');
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject({ machine: 'CNC-03', lot: 'B410' });
    expect(useStore.getState().ctx.lot).toBe('B410');
  });

  it('"arre nahi, part do": the row moves to part 2', () => {
    say('bore 42.03', 'arre nahi, part do');
    expect(logged()[0]).toMatchObject({ part: '2', actual: '42.03' });
    expect(useStore.getState().ctx.part).toBe(2);
  });

  it('every reading at that stop is fixed, earlier stops are not', () => {
    say('machine paanch lot 512', 'bore 42.01', 'machine teen lot chaar sau nau', 'bore 42.03', 'OD 56.02', 'arre nahi, machine chaar');
    expect(logged().map((c) => c.machine)).toEqual(['CNC-05', 'CNC-04', 'CNC-04']);
  });

  it('machine and lot together', () => {
    say('bore 42.03', 'nahi, machine chaar lot chaar sau das');
    expect(logged()[0]).toMatchObject({ machine: 'CNC-04', lot: 'B410' });
  });

  it('without "nahi" it is just moving on: the logged row stays', () => {
    say('bore 42.03', 'machine chaar lot chaar sau das');
    expect(logged()[0]).toMatchObject({ machine: 'CNC-03', lot: 'B409' });
    expect(useStore.getState().ctx).toMatchObject({ machine: 'CNC-04', lot: 'B410' });
  });

  it('the reading fix still works: "arre nahi, bore 42.04"', () => {
    say('bore 42.03', 'arre nahi, bore 42.04');
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject({ machine: 'CNC-03', actual: '42.04' });
  });

  it('nothing logged yet: it just sets the machine', () => {
    say('arre nahi, machine chaar lot 410');
    expect(logged()).toHaveLength(0);
    expect(useStore.getState().ctx).toMatchObject({ machine: 'CNC-04', lot: 'B410' });
  });
});
