// Glue between the engine and the app: one function handles every utterance,
// whether it came from the live mic or a demo button. Same path for both.

import { parseUtterance, resolveConfirmation, splitReadings, type InspectionRecord, type InspectionResult, type Context, type Slots } from './engine';
import { tokenize } from './engine/normalizer';
import { extract } from './engine/slotFiller';
import { YES_WORDS } from './engine/vocabulary';
import { dimLabel } from './engine/validator';
import { getTemplate } from './engine/templates';
import { currentColumns, currentRows, useStore, type Cells, type Chip, type Row } from './store';
import { playEarcon, speak } from './voice/feedback';
import { sha256Hex } from './voice/recorder';
import { sendRowToSheets } from './sheetsLink';

export const audioClips = new Map<string, string>(); // auditId -> object URL (this session only)

let muteMic: (m: boolean, prompt?: string) => void = () => {};
export function bindMicMute(fn: (m: boolean, prompt?: string) => void) { muteMic = fn; }

/** Speak a question only if the inspector wants spoken prompts and an Indian voice exists. */
function say(text: string) {
  if (!useStore.getState().voicePrompts) return;
  speak(text, () => muteMic(true, text), () => muteMic(false));
}

/** Patrol context: what the inspector set (bar or voice), falling back to the last logged row. */
function patrolContext(): Context {
  const s = useStore.getState();
  const fromRows: Context = {};
  const rows = currentRows(s);
  for (let i = rows.length - 1; i >= 0; i--) {
    const c = rows[i].cells;
    if (c.machine && c.lot && !(c.status ?? '').startsWith('CONFIRM')) { fromRows.machine = c.machine; fromRows.lot = c.lot; break; }
  }
  const machine = s.ctx.machine || fromRows.machine;
  return {
    machine,
    // the last row's lot belongs to the last row's machine: never pair it with a different machine
    lot: s.ctx.lot || (fromRows.machine === machine ? fromRows.lot : undefined),
    part: s.ctx.part,
  };
}

/** A half-finished reading is forgotten after this long, so a stray word can't complete it minutes later. */
const DRAFT_TTL_MS = 20_000;
/** "Machine number?" waits longer: the readings held behind it must not fall onto the old machine. */
const MACHINE_TTL_MS = 60_000;
function liveDraft() {
  const d = useStore.getState().draft;
  const ttl = d?.missing === 'machine' ? MACHINE_TTL_MS : DRAFT_TTL_MS;
  return d && (d.at === undefined || Date.now() - d.at < ttl) ? d : null;
}

const NO_WORDS = new Set(['nahi', 'nahin', 'no', 'galat', 'cancel']);

function machineShort(m: string) { return m.replace(/^(CNC|VMC)-0?/, 'Machine '); }

function alertFor(rec: InspectionRecord) {
  const s = useStore.getState();
  const dev = rec.deviation !== null ? ` (${rec.deviation > 0 ? '+' : ''}${rec.deviation} mm)` : '';
  if (rec.disposition === 'FAIL' || rec.disposition === 'REWORK') {
    const who = rec.auto ? 'spec check' : 'inspector';
    // a scratch or burr is a batch problem, not a tool-offset problem
    const text = rec.dimensionKey === 'visual'
      ? `${machineShort(rec.machine)}, lot ${rec.lot}: ${rec.actual}${rec.note.startsWith('Checked') ? ` (${rec.note.split(';')[0]})` : ''} → ${rec.disposition}. Batch segregate karo.`
      : `${machineShort(rec.machine)}: ${rec.dimension} ${rec.actual}${dev} → ${rec.disposition} (${who}). Tool offset check karo.`;
    s.addAlert({ level: 'danger', text });
    return;
  }
  // inspector said PASS, but the reading is outside the drawing spec: flag it, don't overrule him
  if (rec.disposition === 'PASS' && rec.specCheck && rec.specCheck !== 'PASS') {
    s.addAlert({ level: 'warning', text: `${machineShort(rec.machine)}: ${rec.dimension} ${rec.actual} marked PASS, but spec check says ${rec.specCheck}${dev}. Please verify.` });
    return;
  }
  if (rec.disposition !== 'PASS') return;
  // drift: three readings on the same machine + dimension creeping the same way, now past half the tolerance
  if (rec.tol === null) return;
  const devs = currentRows(s)
    .filter((r) => r.cells.machine === rec.machine && r.cells.dimension === rec.dimension && r.cells.dev)
    .map((r) => Number(r.cells.dev))
    .slice(-3);
  if (devs.length === 3) {
    const sameSign = devs.every((d) => Math.sign(d) === Math.sign(devs[2]) && d !== 0);
    const growing = Math.abs(devs[0]) < Math.abs(devs[1]) && Math.abs(devs[1]) < Math.abs(devs[2]);
    if (sameSign && growing && Math.abs(devs[2]) >= rec.tol * 0.5) {
      s.addAlert({ level: 'warning', text: `${machineShort(rec.machine)}: ${rec.dimension} drifting ${devs.map((d) => (d > 0 ? '+' : '') + d).join(' → ')}. Insert check karo before it goes out.` });
    }
  }
}

/**
 * Custom columns can be filled by voice: a column named "Operator" picks up "operator Ramesh".
 * Returns the values and the line with those phrases taken out.
 */
function takeCustomColumns(text: string): { values: Cells; rest: string } {
  const cols = currentColumns(useStore.getState()).filter((c) => !c.field && c.label.trim());
  const values: Cells = {};
  let rest = text;
  for (const col of cols) {
    const label = col.label.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    // keep the spoken word as-is ("Ramesh", "B-shift", "12.5")
    const re = new RegExp(`(^|\\s)${label}\\s+(?:hai\\s+|is\\s+|ka\\s+)?([^\\s,;]+)`, 'i');
    const m = re.exec(rest);
    if (m) {
      values[col.id] = m[2].replace(/[.।]+$/, '');
      rest = rest.replace(re, ' ');
    }
  }
  return { values, rest: rest.replace(/^[\s,;.।]+|[\s,;.।]+$/g, '').trim() };
}
const customColumnValues = (text: string): Cells => takeCustomColumns(text).values;

async function audit(rowId: string, transcript: string, rec: InspectionRecord, clip: Blob | null) {
  const hash = await sha256Hex(clip ?? `${transcript}|${new Date().toISOString()}`);
  const summary = `${rec.machine} ${rec.lot}${rec.part ? ` P${rec.part}` : ''} ${rec.dimension} ${rec.actual} ${rec.disposition ?? '(no result)'}${rec.auto ? ' (auto)' : ''}`;
  useStore.getState().addAudit({ rowId, transcript, hash, hashSource: clip ? 'audio' : 'text', record: summary });
  if (clip) {
    const id = useStore.getState().audit[0]?.id;
    if (id) audioClips.set(id, URL.createObjectURL(clip));
  }
}

function logRecord(rec: InspectionRecord, transcript: string, source: Row['source'], clip: Blob | null, replaceRowId?: string) {
  const s = useStore.getState();
  let rowId = replaceRowId;
  let rowNumber: number;
  if (replaceRowId) {
    s.replaceRow(replaceRowId, rec);
    rowNumber = currentRows(useStore.getState()).findIndex((r) => r.id === replaceRowId) + 1;
  } else {
    const r = s.injectRecord(rec, source, false, customColumnValues(transcript));
    rowId = r.rowId;
    rowNumber = r.rowNumber;
  }
  // the machine / lot / part just used become the patrol context for the next reading
  s.setCtx({ machine: rec.machine, lot: rec.lot, part: rec.part ? Number(rec.part) : undefined });
  playEarcon(rec.disposition === 'FAIL' || rec.disposition === 'REWORK' ? 'fail' : rec.specCheck && rec.specCheck !== 'PASS' ? 'confirm' : 'pass');
  alertFor(rec);
  void audit(rowId!, transcript, rec, clip);
  const row = currentRows(useStore.getState()).find((r) => r.id === rowId);
  if (row) sendRowToSheets(row, `${rec.machine} · ${rec.lot} · ${rec.dimension} ${rec.actual} · ${rec.disposition ?? '—'}`);
  return rowNumber;
}

const TONE: Record<string, Chip['tone']> = { PASS: 'pass', REWORK: 'rework', FAIL: 'reject' };

function chipsFor(rec: InspectionRecord | undefined, provisional = false): Chip[] {
  if (!rec) return [];
  const chips: Chip[] = [{ text: rec.machine }, { text: rec.lot }];
  if (rec.part) chips.push({ text: `Part ${rec.part}` });
  if (rec.dimensionKey === 'visual') chips.push({ text: rec.actual, tone: 'defect' });
  else chips.push({ text: rec.dimension }, { text: `${rec.actual} ${rec.unit}`.trim(), tone: provisional ? 'confirm' : 'value' });
  if (provisional) chips.push({ text: 'CONFIRM?', tone: 'confirm' });
  else if (rec.disposition) chips.push({ text: rec.auto ? `${rec.disposition} (auto)` : rec.disposition, tone: TONE[rec.disposition] });
  return chips;
}

function slotChips(slots: Slots): Chip[] {
  const dim = slots.dimension ? dimLabel(slots.dimension) : undefined;
  return [slots.machine, slots.lot, slots.part !== undefined ? `Part ${slots.part}` : undefined, dim, slots.value]
    .filter((v): v is string => !!v)
    .map((text) => ({ text }));
}

const LEAD_FILLERS = new Set(['arre', 'are', 'arey', 'areh', 'oh', 'acha', 'achha', 'accha', 'ok', 'okay', 'oho']);
const CORRECTION_WORDS = new Set(['nahi', 'nahin', 'nai', 'galat', 'correction', 'sorry', 'change', 'badlo']);

/** "arre nahi, length 120.01": the first real word says the last entry was wrong. */
function startsWithCorrection(text: string): boolean {
  const first = tokenize(text).find((t) => !(t.kind === 'word' && LEAD_FILLERS.has(t.text)));
  return first?.kind === 'word' && CORRECTION_WORDS.has(first.text);
}

/** Only rows logged by voice in the last few minutes can be corrected by voice. */
const CORRECT_WINDOW_MS = 5 * 60_000;
const CORRECT_ROWS = 6;

/**
 * "nahi, length 119.08" after "length 119.07" was logged: replace the value in that row (same
 * machine, same part, same dimension) and re-check it. "nahi, 119.08" with no dimension fixes the
 * last row. The old value stays in the note and the audit trail. Returns false if there is nothing
 * to correct, so the line is handled as a normal reading.
 */
function correctLoggedRow(text: string, source: Row['source'], clip: Blob | null): boolean {
  const s = useStore.getState();
  const now = Date.now();
  const recent = currentRows(s)
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.cells.actual && r.cells.dimension && r.cells.dimension !== 'Visual' && r.injectedAt && now - r.injectedAt < CORRECT_WINDOW_MS
      && !(r.cells.status ?? '').startsWith('CONFIRM'))
    .slice(-CORRECT_ROWS);
  if (!recent.length) return false;
  const ex = extract(text);
  if (ex.slots.value === undefined && !ex.loose.some((n) => String(n.text).includes('.'))) return false;
  if (ex.slots.lot !== undefined || ex.slots.defect !== undefined) return false;

  const ctx = patrolContext();
  let target: (typeof recent)[number] | undefined;
  let draft: Parameters<typeof parseUtterance>[3] = null;
  if (ex.slots.dimension) {
    const label = dimLabel(ex.slots.dimension);
    const machine = ex.slots.machine ?? ctx.machine;
    const part = ex.slots.part ?? ctx.part;
    target = [...recent].reverse().find(({ r }) => r.cells.dimension === label && r.cells.machine === machine
      && (part === undefined || r.cells.part === String(part)));
  } else {
    target = recent[recent.length - 1];
    const key = getTemplate(s.templateId).specs.find((sp) => sp.label === target!.r.cells.dimension)?.key;
    if (!key) return false;
    draft = { slots: { dimension: key }, missing: 'value' };
  }
  if (!target) return false;

  const c = target.r.cells;
  const rowCtx: Context = { machine: c.machine, lot: c.lot, part: c.part ? Number(c.part) : undefined };
  const { result, extraction, ms } = parseUtterance(text, s.templateId, rowCtx, draft);
  if (result.status !== 'LOGGED' || !result.record) return false;
  const rec = { ...result.record, note: [result.record.note, `Corrected by voice (was ${c.actual})`].filter(Boolean).join('; ') };
  logRecord(rec, text, source, clip, target.r.id);
  // an alert already went out for the old value: tell the shift lead it no longer stands
  const oldBad = /FAIL|REWORK/.test(c.status ?? '');
  if (oldBad && rec.disposition === 'PASS') {
    s.addAlert({ level: 'warning', text: `${machineShort(rec.machine)}: ${rec.dimension} corrected ${c.actual} → ${rec.actual} (PASS). The earlier ${(c.status ?? '').replace(' (auto)', '')} alert no longer applies.` });
  }
  const message = `Corrected Row ${target.i + 1}: ${rec.dimension} ${c.actual} → ${rec.actual} → ${rec.disposition ?? 'no result'}`;
  s.setHeard({ display: extraction.display, status: 'CONFIRMED', message, target: `Row ${target.i + 1}`, ms, chips: chipsFor(rec) });
  s.logSpeech({ raw: text, source, status: 'CONFIRMED', message });
  return true;
}

/**
 * "arre nahi, machine chaar" / "nahi, lot 410" / "nahi, part do" after readings were logged on the
 * wrong machine, lot or part: fix those rows (the last row and the rows just before it on the same
 * machine, lot and part, logged by voice in the last few minutes), and use the new values from now on.
 * The old value stays in the note. Returns false if the line isn't such a fix.
 */
function correctLoggedContext(text: string, source: Row['source']): boolean {
  const ex = extract(text);
  const { machine, lot, part } = ex.slots;
  if (machine === undefined && lot === undefined && part === undefined) return false;
  if (ex.slots.value !== undefined || ex.slots.dimension !== undefined || ex.slots.defect !== undefined) return false;
  if (ex.loose.some((n) => String(n.text).includes('.'))) return false;

  const s = useStore.getState();
  const now = Date.now();
  const rows = currentRows(s);
  const fresh = (r: Row) => r.cells.actual && r.source !== 'manual' && r.injectedAt && now - r.injectedAt < CORRECT_WINDOW_MS
    && !(r.cells.status ?? '').startsWith('CONFIRM');
  let last = -1;
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].cells.actual) { last = i; break; }
  if (last < 0 || !fresh(rows[last])) return false;

  // the rows logged on the same machine, lot and part, back to where that patrol stop began
  const lc = rows[last].cells;
  const same = (r: Row) => r.cells.machine === lc.machine && r.cells.lot === lc.lot && (part === undefined || r.cells.part === lc.part);
  const targets: number[] = [];
  for (let i = last; i >= 0 && targets.length < CORRECT_ROWS; i--) {
    const r = rows[i];
    if (!r.cells.actual) continue;
    if (!fresh(r) || !same(r)) break;
    targets.push(i);
  }

  const changes: Array<[keyof Cells & string, string]> = [];
  if (machine !== undefined && machine !== lc.machine) changes.push(['machine', machine]);
  if (lot !== undefined && lot !== lc.lot) changes.push(['lot', lot]);
  if (part !== undefined && String(part) !== lc.part) changes.push(['part', String(part)]);
  const label: Record<string, string> = { machine: 'machine', lot: 'lot', part: 'part' };
  const was = changes.map(([k]) => `${label[k]} ${lc[k] ?? '—'}`).join(', ');
  for (const i of targets) {
    for (const [k, v] of changes) s.editCell(i, k, v);
    if (changes.length) s.editCell(i, 'note', [rows[i].cells.note, `Corrected by voice (was ${was})`].filter(Boolean).join('; '));
  }

  // the corrected values are where the inspector is now
  s.setCtx({
    machine: machine ?? lc.machine,
    lot: lot ?? lc.lot,
    part: part !== undefined ? Number(part) : lc.part ? Number(lc.part) : undefined,
  });
  s.setDraft(null);

  const now2 = changes.map(([k, v]) => `${label[k]} ${v}`).join(', ');
  const rowList = targets.length === 1 ? `Row ${targets[0] + 1}` : `Rows ${targets[targets.length - 1] + 1}–${targets[0] + 1}`;
  const message = changes.length
    ? `Corrected ${rowList}: ${was} → ${now2}. Readings from now on use it too.`
    : `${rowList} already says that. Nothing to change.`;
  s.setHeard({ display: ex.display, status: 'CONFIRMED', message, target: rowList, chips: slotChips(ex.slots) });
  s.logSpeech({ raw: text, source, status: 'CONFIRMED', message });
  playEarcon('pass');
  return true;
}

/**
 * Voice undo. The whole line must be the command (fillers allowed), so "undo" inside a sentence of
 * talk never deletes anything. Chrome writes "peeche" many ways; Devanagari for hi-IN.
 */
const UNDO_PHRASES = new Set([
  'undo', 'undo karo', 'undo kar do', 'undo it',
  // "peeche karo" is the word to teach; "peeche hato" keeps working
  'peeche karo', 'piche karo', 'pichhe karo', 'peechhe karo', 'peche karo', 'pichey karo', 'peeche kar do', 'piche kar do',
  'peeche hato', 'piche hato', 'pichhe hato', 'peechhe hato', 'peche hato', 'pichey hato', 'peeche hatao', 'piche hatao',
  'pichla hatao', 'pichhla hatao', 'pichle hatao', 'pichla hata do', 'pichla delete', 'last delete', 'delete last', 'delete last entry',
  'पीछे करो', 'पिछे करो', 'पीछे कर दो', 'पीछे हटो', 'पिछे हटो', 'पीछे हटाओ', 'पिछला हटाओ', 'अनडू', 'अन्डू',
]);
const UNDO_FILLERS = /^(arre|are|arey|oh|acha|achha|accha|ok|okay|please|bhai)\s+|\s+(please|bhai|na)$/g; // not "karo": it is part of "peeche karo"
function isUndo(text: string): boolean {
  let t = text.toLowerCase().replace(/[.,!?।"']/g, ' ').replace(/\s+/g, ' ').trim();
  for (let k = 0; k < 3; k++) t = t.replace(UNDO_FILLERS, '').trim();
  return UNDO_PHRASES.has(t);
}

/** Delete the newest voice row from the last few minutes. Returns the message, or null if none. */
function undoLastRow(text: string, clip: Blob | null): string | null {
  const s = useStore.getState();
  const now = Date.now();
  const rows = currentRows(s);
  let i = -1;
  for (let k = rows.length - 1; k >= 0; k--) {
    const r = rows[k];
    if (r.source !== 'voice' && r.source !== 'demo') continue;
    if (!r.injectedAt || now - r.injectedAt >= CORRECT_WINDOW_MS) continue;
    if (!(r.cells.actual || r.cells.dimension)) continue;
    // newest by time, not by position: a corrected row higher up may be the last thing said
    if (i === -1 || (r.injectedAt ?? 0) > (rows[i].injectedAt ?? 0)) i = k;
  }
  if (i === -1) return null;
  const c = rows[i].cells;
  const what = `${c.dimension ?? ''} ${c.actual ?? ''} ${c.status ?? ''}`.replace(/\s+/g, ' ').trim();
  s.removeRow(rows[i].id);
  if (/FAIL|REWORK/.test(c.status ?? '') && c.machine) {
    s.addAlert({ level: 'warning', text: `${machineShort(c.machine)}: ${c.dimension} ${c.actual} was deleted by voice undo. The earlier ${(c.status ?? '').replace(' (auto)', '')} alert no longer applies.` });
  }
  // the audit trail keeps the deletion: nothing disappears without a trace
  void sha256Hex(clip ?? `${text}|${new Date().toISOString()}`).then((hash) =>
    useStore.getState().addAudit({ rowId: rows[i].id, transcript: text, hash, hashSource: clip ? 'audio' : 'text', record: `Row ${i + 1} deleted by voice: ${c.machine ?? ''} ${c.lot ?? ''} ${what}`.replace(/\s+/g, ' ') }));
  return `Row ${i + 1} deleted: ${what}. Say "undo" again for the one before.`;
}

/** Just set "lot 49", then a bare "409": the same lot with the digit Chrome lost. */
function lotRepair(text: string): string | null {
  const s = useStore.getState();
  const last = s.speechLog[0];
  if (!last || last.status !== 'CONTEXT_SET' || Date.now() - (last.ts ?? 0) > 20_000) return null;
  const toks = tokenize(text);
  if (toks.length !== 1 || toks[0].kind !== 'num' || !/^\d{3,4}$/.test(toks[0].text)) return null;
  const cur = (s.ctx.lot ?? '').replace(/^B/, '');
  const n = toks[0].text;
  if (!cur || cur.length !== n.length - 1) return null;
  let k = 0;
  for (const ch of n) if (ch === cur[k]) k++;
  return k === cur.length ? `B${n}` : null;
}

/** How speech engines write "inspector" (Latin and Devanagari). */
const INSPECTOR_WORDS = new Set(['inspector', 'inspecter', 'inspektor', 'inspectar', 'insp', 'इंस्पेक्टर', 'इन्स्पेक्टर']);
/** Words between "inspector" and the name: "inspector ka naam Chaitanya hai", "inspector is Ravi". */
const NAME_FILLERS = new Set(['ka', 'ki', 'ke', 'naam', 'name', 'is', 'hai', 'hain', 'hoon', 'hu', 'mera', 'main', 'mai', 'का', 'नाम', 'है']);
/** A name stops at the first word that belongs to a reading. */
const READING_WORDS = new Set(['machine', 'mc', 'cnc', 'vmc', 'lot', 'batch', 'part', 'bore', 'od', 'id', 'length', 'depth', 'width', 'pass', 'fail', 'rework', 'reject', 'and', 'aur', 'hai', 'hoon', 'hu']);

/**
 * "Inspector Chaitanya." / "inspector ka naam Ravi Kumar hai, machine teen…" -> the name, and what's
 * left of the line. Only when "inspector" opens the line (after fillers like "main" / "mera"), so
 * "the inspector said 42" in talk doesn't rename anyone. null = not an inspector line.
 */
function takeInspector(text: string): { name: string | null; rest: string } | null {
  const words = text.replace(/[,.।!?]/g, ' ').split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < words.length && NAME_FILLERS.has(words[i].toLowerCase())) i++;
  if (i >= words.length || !INSPECTOR_WORDS.has(words[i].toLowerCase())) return null;
  i++;
  while (i < words.length && NAME_FILLERS.has(words[i].toLowerCase())) i++;
  const name: string[] = [];
  while (i < words.length && name.length < 3) {
    const w = words[i];
    if (READING_WORDS.has(w.toLowerCase()) || /\d/.test(w)) break;
    name.push(/^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w);
    i++;
  }
  while (i < words.length && NAME_FILLERS.has(words[i].toLowerCase())) i++;
  return { name: name.length ? name.join(' ') : null, rest: words.slice(i).join(' ') };
}

const SCORE: Record<string, number> = { LOGGED: 5, NEEDS_CONFIRMATION: 3, CONTEXT_SET: 2, NEEDS_CLARIFICATION: 1, IGNORED: 0 };

/**
 * The browser gives a few guesses for what was said. Use the one the engine understands best,
 * so a mishearing in the first guess doesn't force the inspector to repeat the sentence.
 * Ties keep the browser's first guess.
 */
export function bestGuess(guesses: string[], templateId: string, ctx: Parameters<typeof parseUtterance>[2], draft: Parameters<typeof parseUtterance>[3], pending: InspectionResult | null): string {
  const list = [...new Set(guesses.map((g) => g.trim()).filter(Boolean))];
  if (list.length < 2) return list[0] ?? '';
  if (pending) return list.find((g) => resolveConfirmation(pending, g, templateId).kind !== 'unclear') ?? list[0];
  let best = list[0];
  let bestScore = -1;
  for (const g of list) {
    const { result } = parseUtterance(g, templateId, ctx, draft);
    const score = (SCORE[result.status] ?? 0) + (result.record?.spoken ? 1 : 0);
    if (score > bestScore) { best = g; bestScore = score; }
  }
  return best;
}

export function handleUtterance(transcript: string, source: Row['source'], clip: Blob | null = null, alternatives: string[] = []) {
  const s = useStore.getState();
  const text = alternatives.length
    ? bestGuess([transcript, ...alternatives], s.templateId, patrolContext(), liveDraft(), s.pending?.result ?? null)
    : transcript.trim();
  if (!text) return;

  // "inspector Chaitanya": who is inspecting. Fills the Inspector column of every row logged from now on.
  const who = takeInspector(text);
  if (who) {
    if (who.name) {
      s.setCtx({ inspector: who.name });
      const message = `Inspector: ${who.name}. Every row from now on carries this name.`;
      s.setHeard({ display: tokenize(text).map((t) => ({ text: t.text, struck: false })), status: 'CONTEXT_SET', message, chips: [{ text: who.name }] });
      s.logSpeech({ raw: text, source, status: 'CONTEXT_SET', message });
      playEarcon('pass');
    }
    // "inspector Chaitanya, machine teen lot 409 …": the rest of the breath is handled as usual
    if (who.rest) handleUtterance(who.rest, source, clip);
    return;
  }

  // "operator Suresh": a value for the shop's own column, remembered for every row from now on (like Inspector)
  const own = takeCustomColumns(text);
  if (Object.keys(own.values).length) {
    s.setCtx({ custom: { ...(s.ctx.custom ?? {}), ...own.values } });
    if (!own.rest) {
      const cols = currentColumns(useStore.getState());
      const said = Object.entries(own.values).map(([id, v]) => `${cols.find((c) => c.id === id)?.label ?? id}: ${v}`);
      const message = `${said.join(', ')}. Every row from now on carries this.`;
      s.setHeard({ display: tokenize(text).map((t) => ({ text: t.text, struck: false })), status: 'CONTEXT_SET', message, chips: Object.values(own.values).map((v) => ({ text: v })) });
      s.logSpeech({ raw: text, source, status: 'CONTEXT_SET', message });
      playEarcon('pass');
      return;
    }
  }

  // several readings in one breath (hands-free in noise): one row each, in order
  const pieces = splitReadings(text);
  if (pieces.length > 1) {
    for (let k = 0; k < pieces.length; k++) {
      handleUtterance(pieces[k], source, clip);
      // "machine part lot 512, bore 42.01, OD 55.97": once the app asks "Machine number?", hold the
      // rest of the breath and log it after the answer, instead of losing it or using the old machine
      const d = useStore.getState().draft;
      if (d?.missing === 'machine' && k < pieces.length - 1) {
        useStore.getState().setDraft({ ...d, queue: [...(d.queue ?? []), ...pieces.slice(k + 1)] });
        return;
      }
    }
    return;
  }
  const display = tokenize(text).map((t) => ({ text: t.text, struck: false }));
  const log = (status: Parameters<typeof s.logSpeech>[0]['status'], message: string) => s.logSpeech({ raw: text, source, status, message });

  // "peeche karo" / "undo karo": take back the last voice row
  if (isUndo(text)) {
    if (s.pending) {
      // a reading still waiting for "haan" is the last one: drop it
      s.removeRow(s.pending.rowId);
      s.setPending(null);
      s.setHeard({ display, status: 'CANCELLED', message: 'Held reading removed.' });
      log('CANCELLED', 'Held reading removed by voice undo');
      playEarcon('ignored');
      return;
    }
    s.setDraft(null);
    const message = undoLastRow(text, clip) ?? 'Nothing to undo: no voice row in the last few minutes.';
    s.setHeard({ display, status: 'CANCELLED', message });
    log('CANCELLED', message);
    playEarcon('ignored');
    return;
  }

  // answering an open "confirm karo" question
  if (s.pending) {
    const out = resolveConfirmation(s.pending.result, text, s.templateId);
    if (out.kind === 'accepted' || out.kind === 'replaced') {
      const row = logRecord(out.result.record!, text, source, clip, s.pending.rowId);
      s.setPending(null);
      s.setHeard({ display, status: 'CONFIRMED', message: out.result.message, target: `Row ${row}`, chips: chipsFor(out.result.record) });
      log('CONFIRMED', out.result.message);
      return;
    }
    if (out.kind === 'reask') {
      // "nahi 420.8": same row, same dimension, new number; ask about that one
      s.removeRow(s.pending.rowId);
      const { rowId, rowNumber } = s.injectRecord(out.result.record!, source, true);
      s.setPending({ result: out.result, rowId });
      s.setHeard({ display, status: 'NEEDS_CONFIRMATION', message: out.result.message, target: `Row ${rowNumber}`, chips: chipsFor(out.result.record, true) });
      log('NEEDS_CONFIRMATION', out.result.message);
      playEarcon('confirm');
      if (out.result.prompt) say(out.result.prompt);
      return;
    }
    if (out.kind === 'cancelled') {
      s.removeRow(s.pending.rowId);
      s.setPending(null);
      s.setHeard({ display, status: 'CANCELLED', message: 'Reading discarded. Say it again.' });
      log('CANCELLED', 'Reading discarded');
      return;
    }
    // chatter ("chai le aao") is not an answer: keep the held reading and the question open
    const probe = parseUtterance(text, s.templateId, patrolContext(), liveDraft());
    if (probe.result.status === 'IGNORED') {
      s.setHeard({ display: probe.extraction.display, status: 'IGNORED', message: `Ignored. Still waiting: ${s.pending.result.prompt ?? s.pending.result.message}`, ms: probe.ms });
      log('IGNORED', 'Chatter ignored; confirmation still open');
      playEarcon('ignored');
      return;
    }
    // a new reading instead of an answer: treat it as a fresh reading and drop the open question
    s.removeRow(s.pending.rowId);
    s.setPending(null);
  }

  // "arre nahi, length 120.01" after the row was logged: fix that row, don't add a new one
  if (!s.pending && !liveDraft() && startsWithCorrection(text) && correctLoggedRow(text, source, clip)) return;
  // "arre nahi, machine chaar" / "nahi, lot 410" / "nahi, part do": fix the rows just logged
  if (!s.pending && !liveDraft() && startsWithCorrection(text) && correctLoggedContext(text, source)) return;

  // "machine 3 lot 49" (a digit lost), then just "409": the lot just set is being corrected
  const lotFix = lotRepair(text);
  if (lotFix) {
    const was = s.ctx.lot;
    s.setCtx({ lot: lotFix });
    const message = `Lot corrected: ${was} → ${lotFix}.`;
    s.setHeard({ display, status: 'CONTEXT_SET', message, chips: [{ text: s.ctx.machine ?? '' }, { text: lotFix }].filter((c) => c.text) });
    log('CONTEXT_SET', message);
    playEarcon('pass');
    return;
  }

  // the app asked "Machine number?": hold readings, and read a bare number back before using it
  let said = text;
  const waiting = liveDraft();
  if (waiting?.missing === 'machine') {
    const ex = extract(text);
    const words = tokenize(text).filter((t) => t.kind === 'word').map((t) => t.text);
    const plain = !ex.hasInspectionData && ex.loose.length === 0;
    const ask = (draft: typeof waiting, message: string, prompt: string, status: 'NEEDS_CLARIFICATION' | 'NEEDS_CONFIRMATION' = 'NEEDS_CLARIFICATION') => {
      s.setDraft({ ...draft, at: Date.now() });
      s.setHeard({ display, status, message, chips: slotChips(draft.slots) });
      log(status, message);
      playEarcon('confirm');
      if (prompt) say(prompt);
    };
    if (waiting.machineGuess !== undefined && plain && words.some((w) => YES_WORDS.has(w))) said = `machine ${waiting.machineGuess}`;
    else if (waiting.machineGuess !== undefined && plain && words.some((w) => NO_WORDS.has(w))) {
      return ask({ ...waiting, machineGuess: undefined }, 'Machine number?', 'Machine number batao.');
    } else {
      const n = ex.loose[0]?.value;
      const bare = ex.slots.machine === undefined && ex.loose.length === 1 && Number.isInteger(n) && n! > 0 && n! < 100
        && Object.entries(ex.slots).every(([k, v]) => v === undefined || k === 'disposition'); // "8 pass" too
      // a stray "2" from the room must not become machine 2 without a "haan"
      if (bare) return ask({ ...waiting, machineGuess: n }, `Machine ${n}? Say haan, or say "machine" and the number.`, `Machine ${n} hai kya?`, 'NEEDS_CONFIRMATION');
      // a new reading before the machine is known: keep it for after the answer, never the old machine
      const reading = ex.slots.machine === undefined && (ex.slots.dimension !== undefined || ex.slots.value !== undefined || ex.slots.defect !== undefined);
      // no spoken prompt here: each one mutes the mic, and the question was already asked
      if (reading) return ask({ ...waiting, queue: [...(waiting.queue ?? []), text] }, 'Machine number first. This reading is held until then.', '');
    }
  }

  const st = useStore.getState();
  const queued = liveDraft()?.queue;
  const { extraction, result, ms, text: parsed } = parseUtterance(said, st.templateId, patrolContext(), liveDraft());
  // the machine is known now: log the readings that were held back
  const replayQueue = () => { if (queued?.length && !useStore.getState().draft) for (const q of queued) handleUtterance(q, source, clip); };
  log(result.status, result.message);

  switch (result.status) {
    case 'LOGGED': {
      st.setDraft(null);
      const row = logRecord(result.record!, text, source, clip);
      st.setHeard({ display: extraction.display, status: 'LOGGED', message: result.message, target: `Row ${row}`, ms, chips: chipsFor(result.record) });
      replayQueue();
      break;
    }
    case 'CONTEXT_SET': {
      st.setDraft(null);
      st.setCtx({ machine: result.context?.machine, lot: result.context?.lot, part: result.context?.part });
      st.setHeard({ display: extraction.display, status: 'CONTEXT_SET', message: result.message, ms, chips: slotChips(extraction.slots) });
      playEarcon('pass');
      replayQueue();
      break;
    }
    case 'NEEDS_CONFIRMATION': {
      st.setDraft(null);
      const { rowId, rowNumber } = st.injectRecord(result.record!, source, true);
      st.setPending({ result, rowId });
      st.setHeard({ display: extraction.display, status: 'NEEDS_CONFIRMATION', message: result.message, target: `Row ${rowNumber}`, ms, chips: chipsFor(result.record, true) });
      playEarcon('confirm');
      if (result.prompt) say(result.prompt);
      break;
    }
    case 'NEEDS_CLARIFICATION': {
      // keep what we have; the next sentence (even a bare number) fills the gap.
      // A half-reading ("fifty six point") is kept as text and joined to the next sentence's digits.
      // still no machine number: keep the held-back readings waiting
      const queue = result.missing === 'machine' && queued?.length ? { queue: queued } : {};
      // "length 120" with no decimals: keep "120 point" so "zero paanch" makes it 120.05
      const joinText = extraction.incomplete ? parsed : result.awaitDecimals ? `${result.awaitDecimals} point` : undefined;
      st.setDraft(joinText !== undefined || result.missing === 'value'
        ? { slots: { ...extraction.slots, value: undefined }, missing: result.missing, ...(joinText ? { joinText } : {}), at: Date.now(), ...queue }
        : { slots: extraction.slots, missing: result.missing, at: Date.now(), ...queue });
      st.setHeard({ display: extraction.display, status: 'NEEDS_CLARIFICATION', message: result.message, ms, chips: slotChips(extraction.slots) });
      playEarcon('confirm');
      // a missing reading/dimension usually means the inspector is mid-sentence: stay quiet and keep
      // the mic open. Only ask out loud for machine / lot, which they may have genuinely forgotten.
      if (result.prompt && (result.missing === 'machine' || result.missing === 'lot' || result.missing === 'dimension')) say(result.prompt);
      break;
    }
    case 'IGNORED':
      st.setHeard({ display: extraction.display, status: 'IGNORED', message: result.message, ms });
      playEarcon('ignored');
      break;
  }
}
