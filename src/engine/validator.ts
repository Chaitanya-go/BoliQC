// Step 3 of the engine: slots -> a validated inspection result.
// The INSPECTOR decides the result (pass / fail / rework). The app records what he said.
// If the template has a drawing spec, the reading is also checked against it, but that check
// only adds a note and a warning; it never overrules the inspector. If he says no result,
// the spec check fills it in, marked "(auto)". Impossible readings (420.3 vs 42.03) are
// still blocked, because that is a mishearing, not a judgement.

import type { Disposition, Extraction, Missing, Slots } from './slotFiller';
import { DIMENSIONS, FEATURE_WORDS } from './vocabulary';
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
  /** "length 120" with no decimals: the whole number, kept so the next "zero paanch" completes it. */
  awaitDecimals?: string;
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

/**
 * 420.3 -> 42.03 : try shifting the decimal point; closest to nominal first.
 * Also the lost zero of "point zero paanch": Chrome writes 120.05 as "1205" and 115.02 as "115.2".
 */
export function suggestCorrections(spec: DimensionSpec, value: number): string[] {
  const digits = Math.max(2, String(spec.tol).split('.')[1]?.length ?? 0);
  const bases = [value];
  const txt = String(value);
  const oneDecimal = /^(\d+)\.(\d)$/.exec(txt);
  if (oneDecimal) bases.push(Number(`${oneDecimal[1]}.0${oneDecimal[2]}`)); // 115.2 -> 115.02
  if (/^\d{3,}$/.test(txt)) bases.push(Number(`${txt.slice(0, -1)}.0${txt.slice(-1)}`)); // 1205 -> 120.05
  const candidates: number[] = [];
  for (const b of bases) {
    candidates.push(b, ...[10, 100, 1000, 0.1, 0.01].map((f) => b / f));
    // "ek sau pandrah point zero do" (115.02) for a 15 mm depth: an extra hundreds in front
    if (b >= 100) candidates.push(b % 100, b % 1000);
  }
  // a candidate needing rounding (420.08 / 10 = 42.008) is not what the gauge showed
  const exact = (v: number) => Math.abs(v - Number(v.toFixed(digits))) < 1e-9;
  const plausible = candidates.filter((v) => v !== value && exact(v) && isPlausible(spec, v));
  plausible.sort((a, b) => Math.abs(a - spec.nominal) - Math.abs(b - spec.nominal));
  return [...new Set(plausible.map((v) => v.toFixed(digits)))];
}
export function suggestCorrection(spec: DimensionSpec, value: number): string | undefined {
  return suggestCorrections(spec, value)[0];
}

/** Decimals the gauge shows for this dimension: from the tolerance, and at least 2 for millimetres. */
export function gaugeDecimals(spec: DimensionSpec, tol?: number): number {
  const dec = (n: number | undefined) => (n === undefined ? 0 : String(n).split('.')[1]?.length ?? 0);
  return Math.max(spec.unit === 'mm' ? 2 : 0, dec(spec.tol), dec(tol));
}

/** A real out-of-spec part is a few tolerances off; this many tolerances off is more likely a mishearing. */
export const FAR_TOLERANCES = 10;

/**
 * The drawing's own check on a heard reading, before it is logged:
 *  - more decimals than the gauge shows ("point zero teen pass" heard as 42.035): offer the gauge's value
 *  - far outside the tolerance (Length 98 on a 120 ±0.10 drawing): read the value back once
 * Returns null when the reading looks like something the gauge could have shown.
 */
export function drawingCheck(spec: DimensionSpec, value: string, tol?: number): { suggestion: string; message: string } | null {
  const places = gaugeDecimals(spec, tol);
  const [whole, frac = ''] = value.split('.');
  if (frac.length > places && /[1-9]/.test(frac.slice(places))) {
    const cut = places ? `${whole}.${frac.slice(0, places)}` : whole;
    return {
      suggestion: cut,
      message: `${spec.label} ${value} has more decimals than the gauge shows (${places}). Did you mean ${cut}? (A word after the number, like "pass", can be heard as a digit.)`,
    };
  }
  const t = tol ?? spec.tol;
  const dev = Number(value) - spec.nominal;
  if (t > 0 && Math.abs(dev) > FAR_TOLERANCES * t) {
    return {
      suggestion: value,
      message: `${spec.label} ${value} is ${Math.abs(dev).toFixed(places)} ${spec.unit} off ${formatSpec(spec, t)}, far outside the tolerance. Is ${value} right? Say haan, or the right number.`,
    };
  }
  return null;
}

/** Below this tolerance a reading always has decimals: a whole "120" means Chrome dropped them. */
const DECIMAL_TOL = 0.5;
export function lostDecimals(spec: DimensionSpec | undefined, value: string, tol?: number): boolean {
  return !!spec && !value.includes('.') && (tol ?? spec.tol) < DECIMAL_TOL;
}

/** Unlisted names the inspector has already confirmed once ("haan") in this session. */
const confirmedNames = new Set<string>();
export function confirmCustomName(key: string) { if (key.startsWith('custom:')) confirmedNames.add(key); }
export function forgetCustomNames() { confirmedNames.clear(); }
/** "keyway", "pcd", "surface finish": a real feature name. "japan", "action", "band karo": probably misheard. */
function trustedName(key: string): boolean {
  return confirmedNames.has(key) || key.slice(7).split(' ').some((w) => FEATURE_WORDS.has(w));
}

export function dimLabel(key: string): string {
  if (key.startsWith('custom:')) {
    // "pcd" -> "PCD", "surface finish" -> "Surface Finish"
    return key.slice(7).split(' ').map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
  }
  return factoryLabel(key) ?? DIMENSIONS.find((d) => d.key === key)?.label ?? key;
}

/** This many talk words in a line with no reading: it is conversation, even if it says "lot 2". */
const CHATTER_WORDS = 4;

export function validate(ex: Extraction, templateId: string, ctx: Context = {}): InspectionResult {
  const { slots } = ex;
  if (!ex.hasInspectionData) return { status: 'IGNORED', message: 'No inspection data heard. Ignored.' };

  const template = getTemplate(templateId);
  const machine = slots.machine ?? ctx.machine;
  // A different machine usually runs a different lot: never carry the old machine's lot / part over.
  const movedMachine = slots.machine !== undefined && ctx.machine !== undefined && slots.machine !== ctx.machine;
  const lot = slots.lot ?? (movedMachine ? undefined : ctx.lot);
  const part = slots.part ?? (movedMachine ? undefined : ctx.part);

  // "fifty six point" + pause: never log 56. Wait for the decimals.
  if (ex.incomplete) {
    const heard = [slots.dimension && dimLabel(slots.dimension), `${slots.value ?? ex.loose[ex.loose.length - 1]?.text ?? ''} point …`].filter(Boolean).join(' ');
    return { status: 'NEEDS_CLARIFICATION', missing: 'value', message: `Heard ${heard}. Waiting for the rest of the reading.`, prompt: 'Point ke baad kya?' };
  }

  // "machine part lot 512 …": "machine" was said but its number got lost. Don't put the reading on the old machine.
  if (ex.machineUnheard && !slots.machine) {
    return { status: 'NEEDS_CLARIFICATION', missing: 'machine', message: 'Heard "machine" but not its number. Machine number?', prompt: 'Machine number batao.' };
  }

  // "machine teen, batch 409" with no reading: that's the inspector arriving at a machine. Remember it.
  const hasCount = slots.checkedQty !== undefined || slots.rejectedQty !== undefined;
  const hasReading = slots.value !== undefined || slots.dimension !== undefined || slots.defect !== undefined || slots.tolerance !== undefined || hasCount;
  // "it takes a lot 2 hear the reply…": a lone machine / lot / part number inside a sentence of talk is
  // talk, not the inspector moving on. Two of them together ("machine three lot 409, sorry, forgot the
  // mic") is a real patrol line even with talk around it.
  const ids = [slots.machine, slots.lot, slots.part].filter((v) => v !== undefined).length;
  if (!hasReading && ids <= 1 && (ex.chatter ?? 0) >= CHATTER_WORDS) return { status: 'IGNORED', message: 'Sounds like talk, not a reading. Ignored.' };
  // "Lot." / "machine paanch lot": the number comes next
  if (!hasReading && ex.open && !(ex.open === 'machine' ? slots.machine : slots.lot)) {
    return ex.open === 'machine'
      ? { status: 'NEEDS_CLARIFICATION', missing: 'machine', message: 'Machine number?', prompt: 'Machine number batao.' }
      : { status: 'NEEDS_CLARIFICATION', missing: 'lot', message: `${slots.machine ? `${slots.machine}. ` : ''}Lot number?`, prompt: 'Lot number batao.' };
  }
  // moved to another machine without saying the lot: ask, never reuse the old machine's lot
  if (!hasReading && movedMachine && !lot) {
    return { status: 'NEEDS_CLARIFICATION', missing: 'lot', message: `Now at ${machine}. Lot number?`, prompt: 'Lot number batao.' };
  }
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
    // "four 42.01" or "442.03" (Sarvam glued the "four" on): "bore" heard as "four". Ask, never guess.
    const bore = template.specs.find((s) => s.key === 'bore');
    const glued = /^4(\d+\.\d+)$/.exec(slots.value);
    const guess = ex.boreGuess ? slots.value : glued && !(bore && isPlausible(bore, Number(slots.value))) ? glued[1] : undefined;
    if (bore && guess !== undefined && isPlausible(bore, Number(guess))) {
      return {
        status: 'NEEDS_CONFIRMATION',
        message: `Heard "four ${guess}" with no dimension. Did you mean Bore ${guess}?`,
        prompt: `Bore ${guess} hai kya?`,
        suggestion: guess,
        record: buildRecord(base, bore, slots, guess),
      };
    }
    return { status: 'NEEDS_CLARIFICATION', missing: 'dimension', message: `Got ${slots.value}. Which dimension: bore, OD, length…? Say just the name.`, prompt: 'Kaunsa dimension — bore, OD ya length?' };
  }

  const value = Number(slots.value);
  if (value < 0) {
    return { status: 'NEEDS_CLARIFICATION', missing: 'value', message: `A size can't be negative (${slots.value}). Say the reading again.`, prompt: 'Reading dobara boliye.' };
  }
  const spec = template.specs.find((s) => s.key === slots.dimension);

  // "length 119 98": the point was lost between two numbers. Offer 119.98, never log 119.
  if (ex.valueTail !== undefined) {
    const joined = `${slots.value}.${ex.valueTail}`;
    const label = spec?.label ?? dimLabel(slots.dimension);
    if (spec && isPlausible(spec, Number(joined))) {
      return {
        status: 'NEEDS_CONFIRMATION',
        message: `Heard "${slots.value} ${ex.valueTail}". Did you mean ${label} ${joined}?`,
        prompt: `Reading confirm karo — ${joined} hai kya?`,
        suggestion: joined,
        record: buildRecord(base, spec, slots, joined),
      };
    }
    return { status: 'NEEDS_CLARIFICATION', missing: 'value', message: `Heard "${slots.value} ${ex.valueTail}" for ${label}. Say the reading again.`, prompt: 'Reading dobara boliye.' };
  }

  if (!spec) {
    const spoken = slots.disposition ?? null;
    const custom = slots.dimension.startsWith('custom:');
    const record: InspectionRecord = { ...base, dimension: dimLabel(slots.dimension), dimensionKey: slots.dimension, spec: '—', actual: slots.value, unit: custom ? '' : factoryUnit(slots.dimension) ?? 'mm', deviation: null, tol: null, disposition: spoken, spoken, specCheck: null, auto: false, note: spoken ? '' : 'Result not spoken' };
    // "Japan 0.10" (chhappan misheard): an unfamiliar word as a dimension name is asked about once
    if (custom && !trustedName(slots.dimension)) {
      return {
        status: 'NEEDS_CONFIRMATION',
        message: `"${record.dimension}" is not a dimension I know. Log ${record.dimension} ${slots.value}? Say haan, nahi, or the reading again.`,
        prompt: `${record.dimension} naya dimension hai kya?`,
        suggestion: slots.value,
        record,
      };
    }
    return {
      status: 'LOGGED',
      message: `${record.dimension} ${slots.value}${spoken ? ` → ${spoken}` : ' logged (no result said)'}`,
      record,
    };
  }

  if (!isPlausible(spec, value)) {
    const [suggestion, other] = suggestCorrections(spec, value);
    // "bore 420" (the "point aath" was lost): 42.00 would be a guess, not a correction. Ask for the reading.
    if (suggestion && lostDecimals(spec, slots.value, slots.tolerance) && /\.0+$/.test(suggestion)) {
      return { status: 'NEEDS_CLARIFICATION', missing: 'value', message: `Heard ${spec.label} ${slots.value}: the decimals seem lost. Say the full reading.`, prompt: 'Reading dobara boliye.' };
    }
    if (suggestion) {
      return {
        status: 'NEEDS_CONFIRMATION',
        message: `${slots.value} looks wrong for ${spec.label} (${formatSpec(spec)}). Did you mean ${suggestion}?${other ? ` (Or ${other}: say the number.)` : ''}`,
        prompt: `Reading confirm karo — ${suggestion} hai kya?`,
        suggestion,
        record: buildRecord(base, spec, slots, slots.value),
      };
    }
    return { status: 'NEEDS_CLARIFICATION', message: `${slots.value} is not a possible ${spec.label}.`, prompt: 'Reading samajh nahi aaya — dobara boliye.' };
  }

  // "length 120" / "OD 56" for 120.05 / 56.10: Chrome dropped "point zero paanch". Never log a whole
  // number on a tight spec; wait for the decimals (the next "zero paanch" is joined on).
  if (lostDecimals(spec, slots.value, slots.tolerance)) {
    return {
      status: 'NEEDS_CLARIFICATION', missing: 'value', awaitDecimals: slots.value,
      message: `Heard ${spec.label} ${slots.value} with no decimals. Say the decimals, or the full reading.`,
      prompt: `${slots.value} point kitna?`,
    };
  }

  // "Check digits" from the drawing: like warehouse voice-picking, where every spoken item is checked
  // against known data, a reading the drawing makes unlikely is read back instead of logged silently.
  const check = drawingCheck(spec, slots.value, slots.tolerance);
  if (check) {
    return {
      status: 'NEEDS_CONFIRMATION',
      message: check.message,
      prompt: `${check.suggestion} hai kya?`,
      suggestion: check.suggestion,
      record: buildRecord(base, spec, slots, slots.value),
    };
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
