// Public API of the BoliQC engine. Pure functions: no UI, no network, no AI model.

import { extract, mergeIntoDraft, type Extraction, type Missing, type Slots } from './slotFiller';
import { tokenize } from './normalizer';
import { validate, isPlausible, decide, type Context, type InspectionResult } from './validator';
import { getTemplate } from './templates';
import { YES_WORDS } from './vocabulary';

export type { Extraction, InspectionResult, Context };
export type { InspectionRecord, ResultStatus } from './validator';
export type { Disposition, DisplayWord } from './slotFiller';
export { TEMPLATES, getTemplate, formatSpec, setFactoryDimensions, defaultFactoryDimensions, slugKey } from './templates';
export { dimLabel } from './validator';
export type { Template, DimensionSpec, FactoryDimension, DimKind } from './templates';

export interface ParseOutput { extraction: Extraction; result: InspectionResult; ms: number }

export type { Missing, Slots };
export interface Draft { slots: Slots; missing?: Missing }

export function parseUtterance(transcript: string, templateId: string, ctx: Context = {}, draft?: Draft | null): ParseOutput {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const raw = extract(transcript);
  // chatter (no slots, no numbers) never touches an open draft
  const extraction = draft && (raw.hasInspectionData || raw.loose.length > 0 || raw.slots.disposition) ? mergeIntoDraft(draft, raw) : raw;
  const result = validate(extraction, templateId, ctx);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { extraction, result, ms: t1 - t0 };
}

export type ConfirmOutcome =
  | { kind: 'accepted'; result: InspectionResult }
  | { kind: 'replaced'; result: InspectionResult }
  | { kind: 'cancelled' }
  | { kind: 'unclear' };

/**
 * The inspector answers "Reading confirm karo — 42.03 hai kya?"
 * "haan" -> accept the suggestion; a number -> use that number; "nahi" alone -> discard.
 */
export function resolveConfirmation(pending: InspectionResult, answer: string, templateId: string): ConfirmOutcome {
  if (!pending.record) return { kind: 'unclear' };
  const tokens = tokenize(answer);
  const num = tokens.find((t) => t.kind === 'num');
  const spec = getTemplate(templateId).specs.find((s) => s.key === pending.record!.dimensionKey);

  // "haan, pass" / "42.03 fail": a result said in the answer counts as the inspector's result
  const saidNow = extract(answer).slots.disposition ?? null;

  const withValue = (actual: string): InspectionResult => {
    const rec = { ...pending.record! };
    rec.actual = actual;
    const d = decide(spec, actual, rec.tol ?? spec?.tol, saidNow ?? rec.spoken);
    rec.disposition = d.disposition;
    rec.spoken = d.spoken;
    rec.specCheck = d.specCheck;
    rec.auto = d.auto;
    rec.deviation = d.deviation;
    rec.note = [...d.notes, 'Confirmed by voice'].join('; ');
    return { status: 'LOGGED', record: rec, message: `${rec.dimension} ${actual} → ${rec.disposition ?? 'no result'} (confirmed)` };
  };

  if (num && num.kind === 'num') {
    if (spec && !isPlausible(spec, num.value)) return { kind: 'unclear' };
    return { kind: 'replaced', result: withValue(num.text) };
  }
  const words = tokens.filter((t) => t.kind === 'word').map((t) => t.text);
  if (words.some((w) => YES_WORDS.has(w)) && pending.suggestion) return { kind: 'accepted', result: withValue(pending.suggestion) };
  if (words.some((w) => ['nahi', 'nahin', 'no', 'cancel', 'galat'].includes(w))) return { kind: 'cancelled' };
  return { kind: 'unclear' };
}
