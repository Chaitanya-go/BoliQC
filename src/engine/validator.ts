// Step 3 of the engine: slots -> a validated inspection result.
// The INSPECTOR decides the result (pass / fail / rework). The app records what he said.
// If the template has a drawing spec, the reading is also checked against it, but that check
// only adds a note and a warning; it never overrules the inspector. If he says no result,
// the spec check fills it in, marked "(auto)". Impossible readings (420.3 vs 42.03) are
// still blocked, because that is a mishearing, not a judgement.

import type { Disposition, Extraction, Missing, Slots } from './slotFiller';
import { DIMENSIONS } from './vocabulary';
import { factoryLabel, factoryUnit, formatSpec, getTemplate, type DimensionSpec } from './templates';

export type ResultStatus = 'LOGGED' | 'NEEDS_CONFIRMATION' | 'NEEDS_CLARIFICATION' | 'CONTEXT_SET' | 'IGNORED';

export interface InspectionRecord {
  machine: string;
  lot: string;
  part: string;
  dimension: string;   // English label for the sheet
  dimensionKey: string;
  spec: string;        // "42.00 ±0.02"
  actual: string;
  unit: string;
  deviation: number | null;
  tol: number | null;
  /** The result for the Status column: what the inspector said, else the spec check, else null (blank). */
  disposition: Disposition | null;
  /** What the inspector actually said, if anything. */
  spoken: Disposition | null;
  /** What the drawing spec says about the reading (null when there is no spec). */
  specCheck: Disposition | null;
  /** True when Status came from the spec because the inspector didn't say a result. */
  auto: boolean;
  note: string;
}

/** Combine the inspector's word with the spec check. The inspector always wins. */
export function decide(spec: DimensionSpec | undefined, actual: string, tol: number | undefined, spoken: Disposition | null) {
  const check = spec ? dispositionFor(spec, Number(actual), tol ?? spec.tol) : null;
  const specCheck = check?.disposition ?? null;
  const disposition = spoken ?? specCheck;
  const notes: string[] = [];
  if (spoken && specCheck && spoken !== specCheck) {
    const d = check!.deviation;
    notes.push(`Spec check: ${specCheck} (${d > 0 ? '+' : ''}${d} mm)`);
  }
  if (!spoken && specCheck) notes.push('Result from spec, not spoken');
  if (!spoken && !specCheck) notes.push('Result not spoken');
  return { disposition, specCheck, spoken, auto: !spoken && !!specCheck, deviation: check?.deviation ?? null, notes };
}

export interface InspectionResult {
  status: ResultStatus;
  record?: InspectionRecord;
  /** Short English line for the screen. */
  message: string;
  /** One short Hinglish question, spoken aloud only when the reading can't be trusted. */
  prompt?: string;
  /** For NEEDS_CONFIRMATION: the value we think was meant. */
  suggestion?: string;
  /** For NEEDS_CLARIFICATION: which field the next answer should fill. */
  missing?: Missing;
  /** For CONTEXT_SET: the patrol context now in force. */
  context?: Context;
}

/** What the inspector said earlier in the patrol; machine and lot are not repeated every time. */
export interface Context { machine?: string; lot?: string; part?: number }

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

export function dispositionFor(spec: DimensionSpec, value: number, tol = spec.tol): { disposition: Disposition; deviation: number } {
  const deviation = round(value - spec.nominal);
  if (Math.abs(deviation) <= tol + 1e-9) return { disposition: 'PASS', deviation };
  if (spec.kind === 'external') return { disposition: deviation > 0 ? 'REWORK' : 'FAIL', deviation };
  if (spec.kind === 'internal') return { disposition: deviation < 0 ? 'REWORK' : 'FAIL', deviation };
  return { disposition: 'FAIL', deviation };
}

/** A reading is plausible if it is anywhere near the drawing size (catches a dropped or extra decimal). */
export function isPlausible(spec: DimensionSpec, value: number): boolean {
  return Math.abs(value - spec.nominal) <= Math.max(spec.nominal * 0.25, spec.tol * 20);
}

/** 420.3 -> 42.03 : try shifting the decimal point and keep the candidate closest to nominal. */
export function suggestCorrection(spec: DimensionSpec, value: number): string | undefined {
  const digits = Math.max(2, String(spec.tol).split('.')[1]?.length ?? 0);
  const candidates = [10, 100, 1000, 0.1, 0.01].map((f) => value / f).filter((v) => isPlausible(spec, v));
  if (!candidates.length) return undefined;
  candidates.sort((a, b) => Math.abs(a - spec.nominal) - Math.abs(b - spec.nominal));
  return candidates[0].toFixed(digits);
}

export function dimLabel(key: string): string {
  if (key.startsWith('custom:')) {
    // "pcd" -> "PCD", "surface finish" -> "Surface Finish"
    return key.slice(7).split(' ').map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
  }
  return factoryLabel(key) ?? DIMENSIONS.find((d) => d.key === key)?.label ?? key;
}

export function validate(ex: Extraction, templateId: string, ctx: Context = {}): InspectionResult {
  const { slots } = ex;
  if (!ex.hasInspectionData) return { status: 'IGNORED', message: 'No inspection data heard. Ignored.' };

  const template = getTemplate(templateId);
  const machine = slots.machine ?? ctx.machine;
  // A different machine usually runs a different lot: never carry the old machine's lot / part over.
  const movedMachine = slots.machine !== undefined && ctx.machine !== undefined && slots.machine !== ctx.machine;
  const lot = slots.lot ?? (movedMachine ? undefined : ctx.lot);
  const part = slots.part ?? (movedMachine ? undefined : ctx.part);

  // "machine teen, batch 409" with no reading: that's the inspector arriving at a machine. Remember it.
  const hasCount = slots.checkedQty !== undefined || slots.rejectedQty !== undefined;
  const hasReading = slots.value !== undefined || slots.dimension !== undefined || slots.defect !== undefined || slots.tolerance !== undefined || hasCount;
  if (!hasReading) {
    const context: Context = { machine, lot, part };
    const parts = [machine, lot && `Lot ${lot}`, part !== undefined && `Part ${part}`].filter(Boolean).join(' · ');
    return { status: 'CONTEXT_SET', context, message: `Now inspecting ${parts}. Say the readings.` };
  }

  if (!machine) return { status: 'NEEDS_CLARIFICATION', missing: 'machine', message: 'Machine number missing. Say just the number.', prompt: 'Machine number batao.' };
  if (!lot) return { status: 'NEEDS_CLARIFICATION', missing: 'lot', message: 'Lot number missing. Say just the number.', prompt: 'Lot number batao.' };

  const base = { machine, lot, part: part !== undefined ? String(part) : '' };

  // visual defect and/or a PDI count ("checked 50, rejected 3"), without a measurement
  if ((slots.defect || hasCount) && slots.value === undefined) {
    const spoken = slots.disposition ?? null;
    const counts = [slots.checkedQty !== undefined && `Checked ${slots.checkedQty}`, slots.rejectedQty !== undefined && `rejected ${slots.rejectedQty}`].filter(Boolean).join(', ');
    const note = [counts, spoken ? '' : 'Result not spoken', template.visual ? '' : 'Visual check on a dimensional template'].filter(Boolean).join('; ');
    const actual = slots.defect ?? (slots.rejectedQty !== undefined ? `${slots.rejectedQty} rejected` : 'Lot check');
    return {
      status: 'LOGGED',
      message: `${actual}${counts && slots.defect ? ` (${counts})` : ''} logged${spoken ? ` as ${spoken}` : ' (no result said)'}.`,
      record: { ...base, dimension: 'Visual', dimensionKey: 'visual', spec: 'No defects', actual, unit: '', deviation: null, tol: null, disposition: spoken, spoken, specCheck: null, auto: false, note },
    };
  }

  if (slots.value === undefined) {
    return { status: 'NEEDS_CLARIFICATION', missing: 'value', message: 'Reading missing. Say the value.', prompt: 'Reading kya hai?' };
  }
  if (!slots.dimension) {
    return { status: 'NEEDS_CLARIFICATION', missing: 'dimension', message: `Got ${slots.value}. Which dimension: bore, OD, length…? Say just the name.`, prompt: 'Kaunsa dimension — bore, OD ya length?' };
  }

  const value = Number(slots.value);
  if (value < 0) {
    return { status: 'NEEDS_CLARIFICATION', missing: 'value', message: `A size can't be negative (${slots.value}). Say the reading again.`, prompt: 'Reading dobara boliye.' };
  }
  const spec = template.specs.find((s) => s.key === slots.dimension);
  if (!spec) {
    const spoken = slots.disposition ?? null;
    return {
      status: 'LOGGED',
      message: `${dimLabel(slots.dimension)} ${slots.value}${spoken ? ` → ${spoken}` : ' logged (no result said)'}`,
      record: { ...base, dimension: dimLabel(slots.dimension), dimensionKey: slots.dimension, spec: '—', actual: slots.value, unit: slots.dimension.startsWith('custom:') ? '' : factoryUnit(slots.dimension) ?? 'mm', deviation: null, tol: null, disposition: spoken, spoken, specCheck: null, auto: false, note: spoken ? '' : 'Result not spoken' },
    };
  }

  if (!isPlausible(spec, value)) {
    const suggestion = suggestCorrection(spec, value);
    if (suggestion) {
      return {
        status: 'NEEDS_CONFIRMATION',
        message: `${slots.value} looks wrong for ${spec.label} (${formatSpec(spec)}). Did you mean ${suggestion}?`,
        prompt: `Reading confirm karo — ${suggestion} hai kya?`,
        suggestion,
        record: buildRecord(base, spec, slots, slots.value),
      };
    }
    return { status: 'NEEDS_CLARIFICATION', message: `${slots.value} is not a possible ${spec.label}.`, prompt: 'Reading samajh nahi aaya — dobara boliye.' };
  }

  const record = buildRecord(base, spec, slots, slots.value);
  const how = record.auto ? ' (auto from spec)' : record.specCheck && record.specCheck !== record.disposition ? ` (spec says ${record.specCheck})` : '';
  return { status: 'LOGGED', record, message: `${spec.label} ${record.actual} → ${record.disposition}${how}` };
}

function buildRecord(base: { machine: string; lot: string; part: string }, spec: DimensionSpec, slots: Slots, actual: string): InspectionRecord {
  const tol = slots.tolerance ?? spec.tol;
  const d = decide(spec, actual, tol, slots.disposition ?? null);
  const notes = [...d.notes];
  if (slots.tolerance !== undefined && slots.tolerance !== spec.tol) notes.push(`Spoken tolerance ±${slots.tolerance} used`);
  if (slots.defect) notes.push(slots.defect);
  return {
    ...base,
    dimension: spec.label,
    dimensionKey: spec.key,
    spec: formatSpec(spec, tol),
    actual,
    unit: spec.unit,
    deviation: d.deviation,
    tol,
    disposition: d.disposition,
    spoken: d.spoken,
    specCheck: d.specCheck,
    auto: d.auto,
    note: notes.join('; '),
  };
}
