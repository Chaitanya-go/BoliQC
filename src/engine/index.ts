// Public API of the BoliQC engine. Pure functions: no UI, no network, no AI model.

import { extract, mergeIntoDraft, type Extraction, type Missing, type Slots } from './slotFiller';
export { splitReadings } from './slotFiller';
import { tokenize } from './normalizer';
import { validate, isPlausible, decide, confirmCustomName, suggestCorrections, lostDecimals, type Context, type InspectionResult } from './validator';
import { formatSpec } from './templates';
import { getTemplate } from './templates';
import { FRACTION_ZERO_WORDS, YES_WORDS } from './vocabulary';

export type { Extraction, InspectionResult, Context };
export type { InspectionRecord, ResultStatus } from './validator';
export type { Disposition, DisplayWord } from './slotFiller';
export { TEMPLATES, getTemplate, formatSpec, setFactoryDimensions, defaultFactoryDimensions, slugKey } from './templates';
export { dimLabel, forgetCustomNames } from './validator';
export type { Template, DimensionSpec, FactoryDimension, DimKind } from './templates';

/** text: what was actually parsed (the previous half-reading plus this sentence, when they were joined). */
export interface ParseOutput { extraction: Extraction; result: InspectionResult; ms: number; text: string }

export type { Missing, Slots };
/**
 * joinText: a half-reading ("fifty six point") waiting for its decimals in the next sentence.
 * queue: readings said in the same breath after "machine" lost its number; logged once the machine is known.
 * machineGuess: a bare number given as the machine ("2"), read back as "Machine 2 hai kya?" before it is used.
 */
export interface Draft { slots: Slots; missing?: Missing; joinText?: string; at?: number; queue?: string[]; machineGuess?: number }

/** "zero one zero", "03", "oh three": the rest of a reading that stopped at "point". */
function continuesNumber(transcript: string): boolean {
  const first = tokenize(transcript)[0];
  // "56.02" again in full is a new reading, not the decimals of "56 point"
  return (first?.kind === 'num' && !first.text.includes('.')) || (first?.kind === 'word' && FRACTION_ZERO_WORDS.has(first.text));
}

export function parseUtterance(transcript: string, templateId: string, ctx: Context = {}, draft?: Draft | null): ParseOutput {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const text = draft?.joinText && continuesNumber(transcript) ? `${draft.joinText} ${transcript}` : transcript;
  const raw = extract(text);
  // chatter (no slots, no numbers) never touches an open draft
  // a visual defect is a whole row on its own: never glue it (or its "reject") onto a half-reading
  const ownRow = raw.slots.defect !== undefined && (draft?.missing === 'value' || draft?.missing === 'dimension');
  const extraction = draft && !ownRow && (raw.hasInspectionData || raw.loose.length > 0 || raw.slots.disposition) ? mergeIntoDraft(draft, raw) : raw;
  const result = validate(extraction, templateId, ctx);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { extraction, result, ms: t1 - t0, text };
}

export type ConfirmOutcome =
  | { kind: 'accepted'; result: InspectionResult }
  | { kind: 'replaced'; result: InspectionResult }
  | { kind: 'reask'; result: InspectionResult }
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

  // "part 1 bore 42": a line with its own dimension, machine, lot, part or defect is the next reading,
  // not an answer. Taking its "1" as the corrected value logged a junk row ("OR 1").
  const ans = extract(answer);
  const said = ans.slots;
  // "21 let me complete here, we have given option of…": talk that contains a number is not an answer
  if ((ans.chatter ?? 0) >= 4) return { kind: 'unclear' };
  // (an unknown word before the number, "confirm karo 42.08", is not a dimension here: it is still an answer)
  // "nahi, bore 42.08" while Bore is being confirmed: the same dimension is still the answer
  const knownDim = said.dimension !== undefined && !said.dimension.startsWith('custom:') && said.dimension !== pending.record.dimensionKey;
  if (knownDim || said.machine !== undefined || said.lot !== undefined || said.part !== undefined || said.defect !== undefined) return { kind: 'unclear' };
  // "haan, pass" / "42.03 fail": a result said in the answer counts as the inspector's result
  const saidNow = said.disposition ?? null;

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
    confirmCustomName(rec.dimensionKey); // a new name, once confirmed, is not asked about again
    return { status: 'LOGGED', record: rec, message: `${rec.dimension} ${actual} → ${rec.disposition ?? 'no result'} (confirmed)` };
  };

  // the value as heard in the answer; "nahi 119 98" -> 119.98
  const value = said.value ?? num?.text;
  if (value !== undefined) {
    // "nahi 420.8": the number after "nahi" is the reading. Still impossible? Ask about it, for the same
    // dimension, instead of dropping the entry and making the inspector say the whole line again.
    if (spec && !isPlausible(spec, Number(value))) {
      const [suggestion, other] = suggestCorrections(spec, Number(value));
      if (!suggestion) return { kind: 'unclear' };
      const record = { ...pending.record, actual: value };
      return {
        kind: 'reask',
        result: {
          status: 'NEEDS_CONFIRMATION', record, suggestion,
          message: `${value} looks wrong for ${spec.label} (${formatSpec(spec)}). Did you mean ${suggestion}?${other ? ` (Or ${other}: say the number.)` : ''}`,
          prompt: `Reading confirm karo — ${suggestion} hai kya?`,
        },
      };
    }
    // "nahi 120": decimals lost again; keep the question open rather than log a whole number
    if (lostDecimals(spec, value)) return { kind: 'unclear' };
    return { kind: 'replaced', result: withValue(value) };
  }
  const words = tokens.filter((t) => t.kind === 'word').map((t) => t.text);
  if (words.some((w) => YES_WORDS.has(w)) && pending.suggestion) return { kind: 'accepted', result: withValue(pending.suggestion) };
  if (words.some((w) => ['nahi', 'nahin', 'no', 'cancel', 'galat'].includes(w))) return { kind: 'cancelled' };
  return { kind: 'unclear' };
}
