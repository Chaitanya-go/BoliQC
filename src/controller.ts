// Glue between the engine and the app: one function handles every utterance,
// whether it came from the live mic or a demo button. Same path for both.

import { parseUtterance, resolveConfirmation, type InspectionRecord, type InspectionResult, type Context, type Slots } from './engine';
import { tokenize } from './engine/normalizer';
import { dimLabel } from './engine/validator';
import { currentColumns, currentRows, useStore, type Cells, type Chip, type Row } from './store';
import { playEarcon, speak } from './voice/feedback';
import { sha256Hex } from './voice/recorder';
import { sendRowToSheets } from './sheetsLink';

export const audioClips = new Map<string, string>(); // auditId -> object URL (this session only)

let muteMic: (m: boolean) => void = () => {};
export function bindMicMute(fn: (m: boolean) => void) { muteMic = fn; }

/** Speak a question only if the inspector wants spoken prompts and an Indian voice exists. */
function say(text: string) {
  if (!useStore.getState().voicePrompts) return;
  speak(text, () => muteMic(true), () => muteMic(false));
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
  return {
    machine: s.ctx.machine || fromRows.machine,
    lot: s.ctx.lot || fromRows.lot,
    part: s.ctx.part,
  };
}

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

/** Custom columns can be filled by voice: a column named "Operator" picks up "operator Ramesh". */
function customColumnValues(text: string): Cells {
  const cols = currentColumns(useStore.getState()).filter((c) => !c.field && c.label.trim());
  if (!cols.length) return {};
  const out: Cells = {};
  for (const col of cols) {
    const label = col.label.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    // keep the spoken word as-is ("Ramesh", "B-shift", "12.5")
    const m = new RegExp(`(?:^|\\s)${label}\\s+(?:hai\\s+|is\\s+|ka\\s+)?([^\\s,;]+)`, 'i').exec(text);
    if (m) out[col.id] = m[1].replace(/[.।]+$/, '');
  }
  return out;
}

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
    ? bestGuess([transcript, ...alternatives], s.templateId, patrolContext(), s.draft, s.pending?.result ?? null)
    : transcript.trim();
  if (!text) return;
  const display = tokenize(text).map((t) => ({ text: t.text, struck: false }));
  const log = (status: Parameters<typeof s.logSpeech>[0]['status'], message: string) => s.logSpeech({ raw: text, source, status, message });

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
    if (out.kind === 'cancelled') {
      s.removeRow(s.pending.rowId);
      s.setPending(null);
      s.setHeard({ display, status: 'CANCELLED', message: 'Reading discarded. Say it again.' });
      log('CANCELLED', 'Reading discarded');
      return;
    }
    // chatter ("chai le aao") is not an answer: keep the held reading and the question open
    const probe = parseUtterance(text, s.templateId, patrolContext(), s.draft);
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

  const st = useStore.getState();
  const { extraction, result, ms } = parseUtterance(text, st.templateId, patrolContext(), st.draft);
  log(result.status, result.message);

  switch (result.status) {
    case 'LOGGED': {
      st.setDraft(null);
      const row = logRecord(result.record!, text, source, clip);
      st.setHeard({ display: extraction.display, status: 'LOGGED', message: result.message, target: `Row ${row}`, ms, chips: chipsFor(result.record) });
      break;
    }
    case 'CONTEXT_SET': {
      st.setDraft(null);
      st.setCtx({ machine: result.context?.machine, lot: result.context?.lot, part: result.context?.part });
      st.setHeard({ display: extraction.display, status: 'CONTEXT_SET', message: result.message, ms, chips: slotChips(extraction.slots) });
      playEarcon('pass');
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
      // keep what we have; the next sentence (even a bare number) fills the gap
      st.setDraft({ slots: extraction.slots, missing: result.missing });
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
