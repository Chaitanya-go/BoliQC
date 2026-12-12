// Step 2 of the engine: tokens -> inspection slots, with a retraction stack for self-corrections.
//
// "bore diameter 42.08 nahi ruko 42.03 pass"
//   bore      -> dimension = bore          push {dimension}
//   42.08     -> value = 42.08             push {value}
//   nahi      -> pop {value}, discard 42.08, next number goes back into "value"
//   ruko      -> consecutive trigger, ignored
//   42.03     -> value = 42.03
//   pass      -> spokenDisposition = PASS
// Deterministic: same words in, same record out, in well under a millisecond.

import { tokenize, unknownDevanagariWords, type Token } from './normalizer';
import { factoryPhrases, factoryVersion } from './templates';
import {
  DECIMAL_WORDS, DEFECT_WORDS, DIMENSIONS, DISPOSITION_WORDS, RETRACTION_WORDS, SLOT_KEYWORDS, YES_WORDS, type SlotKeyword,
} from './vocabulary';

/** What "bore" turns into in noise when it starts a sentence. */
const BORE_SOUNDALIKES = new Set(['four', 'for', 'fore', 'far']);
/** What "machine paanch" turns into: "machine part", "machine parts", "machine pass". */
const MACHINE_NUMBER_SOUNDALIKES = new Set(['parts', 'pass', 'paas', 'pas', 'punch', 'path', 'park', 'pat', 'paanchh']);

export type Disposition = 'PASS' | 'REWORK' | 'FAIL';
type SlotName = 'machine' | 'lot' | 'part' | 'dimension' | 'value' | 'tolerance' | 'disposition' | 'defect' | 'checkedQty' | 'rejectedQty';

export interface Slots {
  machine?: string;        // "CNC-03"
  lot?: string;            // "B409"
  part?: number;
  dimension?: string;      // vocabulary key, e.g. "bore"
  value?: string;          // kept as text so "42.10" keeps its trailing zero
  tolerance?: number;
  disposition?: Disposition; // what the inspector SAID (advisory)
  defect?: string;
  checkedQty?: number;     // PDI: "checked 50"
  rejectedQty?: number;    // PDI: "rejected 3"
}

/** Words that can sit between a keyword and its number: "machine NUMBER teen", "batch KA 409". */
const FILLERS = new Set(['number', 'no', 'num', 'nambar', 'nr', 'ka', 'ki', 'ke', 'hai', 'is', 'the', 'a', 'an', 'id', 'ji', 'wala', 'wali', 'quantity', 'qty']);
/** A number followed by one of these is time, money or a count of something else, never a reading or ID. */
const NON_MEASURE_UNITS = new Set(['minute', 'minutes', 'min', 'mins', 'second', 'seconds', 'sec', 'baje', 'ghante', 'ghanta', 'hour', 'hours', 'hr', 'din', 'days', 'day', 'rupaye', 'rupee', 'rupees', 'rs', 'log', 'baar', 'times', 'cup', 'cups']);
/** "rejected 3" is a quantity, not a result word. */
const QTY_DISPOSITION_WORDS = new Set(['reject', 'rejected', 'fail', 'failed', 'kharab']);

export interface Retraction { slot: SlotName; discarded: string }

/** kind: retracted = discarded value, trigger = "nahi/ruko", committed = the value that replaced it. */
export interface DisplayWord { text: string; struck: boolean; kind?: 'normal' | 'retracted' | 'trigger' | 'committed' }

export interface Extraction {
  slots: Slots;
  retractions: Retraction[];
  display: DisplayWord[];   // transcript with retracted words struck through, for the UI
  hasInspectionData: boolean;
  /** Numbers that had no keyword in front of them, e.g. the "409" in a reply to "Lot number batao". */
  loose: Array<{ text: string; value: number; index?: number }>;
  /** The sentence stopped at "point" ("fifty six point"): the rest of the reading is still coming. */
  incomplete?: boolean;
  /** "Lot." or "machine paanch lot": a machine / lot keyword still waiting for its number. */
  open?: 'machine' | 'lot';
  /** "four 42.01" / "for 42.01": "bore" misheard as "four" in front of a reading. */
  boreGuess?: boolean;
  /** "machine part lot 512": the word "machine" was said but its number was lost. Never reuse the old machine. */
  machineUnheard?: boolean;
  /** "length 119 98": the reading came as two numbers (the "point" was lost). Holds the second one. */
  valueTail?: string;
  /** Words that are not slots, numbers, fillers or results: talk ("it takes a lot to hear the reply"). */
  chatter?: number;
}

interface Phrase<T> { words: string[]; value: T }

function phrases<T>(pairs: Array<[string, T]>): Phrase<T>[] {
  return pairs.map(([p, value]) => ({ words: p.split(' '), value })).sort((a, b) => b.words.length - a.words.length);
}

const SLOT_PHRASES = phrases<SlotKeyword>(SLOT_KEYWORDS);
const BUILTIN_DIMS: Array<[string, string]> = DIMENSIONS.flatMap((d) => d.phrases.map((p): [string, string] => [p, d.key]));
let dimCache: { v: number; list: Phrase<string>[] } = { v: -1, list: [] };
/** Built-in dimension words plus the factory's own (Dimensions editor). Factory words win on ties. */
function dimPhrases(): Phrase<string>[] {
  if (dimCache.v !== factoryVersion()) dimCache = { v: factoryVersion(), list: phrases<string>([...factoryPhrases(), ...BUILTIN_DIMS]) };
  return dimCache.list;
}

/** Words that are never a dimension name, even right before a number. */
const NOT_A_NAME = new Set([
  ...FILLERS, 'mm', 'reading', 'value', 'measurement', 'measured', 'size', 'approx', 'about', 'around', 'exactly', 'total', 'and', 'aur', 'then', 'phir',
  'toh', 'to', 'ye', 'yeh', 'wo', 'woh', 'was', 'at', 'of', 'me', 'mein', 'par', 'pe', 'se', 'aaj', 'abhi', 'bhi', 'ab', 'so', 'okay', 'ok', 'um', 'uh', 'hmm', 'aa', 'raha', 'rahi', 'aaya', 'aayi', 'gaya', 'are', 'it', 'its', 'this', 'that', 'here', 'yahan', 'wahan', 'kitna', 'minus', 'plus', 'equal', 'equals',
]);
const DISP_PHRASES = phrases<Disposition>(DISPOSITION_WORDS);
const DEFECT_PHRASES = phrases<string>(DEFECT_WORDS);

function matchAt<T>(tokens: Token[], i: number, list: Phrase<T>[]): Phrase<T> | undefined {
  return list.find((p) => p.words.every((w, k) => tokens[i + k]?.kind === 'word' && tokens[i + k].text === w));
}

function machineId(prefixWord: string, n: number): string {
  const prefix = prefixWord === 'vmc' ? 'VMC' : 'CNC';
  return `${prefix}-${String(Math.round(n)).padStart(2, '0')}`;
}

export function extract(transcript: string): Extraction {
  const tokens = tokenize(transcript);
  const slots: Slots = {};
  const struck = new Set<number>();
  const retractions: Retraction[] = [];
  // each assignment remembers the previous value and which tokens produced it, so it can be undone
  const stack: Array<{ slot: SlotName; prev: unknown; tokenIdx: number[] }> = [];

  // age = unrelated words heard since the keyword; after 2 the keyword stops waiting for its number
  let expect: { slot: SlotKeyword; word: string; age: number } | null = null;
  let lastIdIdx = -1; // position of the last machine / lot / part number
  let pending: SlotName | null = null; // slot re-opened by a retraction
  let lastWasTrigger = false;
  const loose: Extraction['loose'] = [];
  let valueIdx = -1;
  let otherWords = 0; // words that are not slots, numbers or fillers: chatter, names
  let machineUnheard = false;
  let valueTail: string | undefined;

  const triggers = new Set<number>();
  const committed = new Set<number>();
  let reopened: SlotName | null = null; // slot just emptied by a retraction

  const assign = (slot: SlotName, value: unknown, tokenIdx: number[]) => {
    if (slot === reopened) { tokenIdx.forEach((k) => committed.add(k)); reopened = null; }
    if (slot === 'machine' || slot === 'lot' || slot === 'part') lastIdIdx = Math.max(lastIdIdx, ...tokenIdx);
    stack.push({ slot, prev: (slots as Record<string, unknown>)[slot], tokenIdx });
    (slots as Record<string, unknown>)[slot] = value;
  };

  for (let i = 0; i < tokens.length; ) {
    const t = tokens[i];

    // self-correction trigger
    if (t.kind === 'word' && RETRACTION_WORDS.has(t.text)) {
      struck.add(i);
      triggers.add(i);
      if (!lastWasTrigger && stack.length) {
        const last = stack.pop()!;
        const current = (slots as Record<string, unknown>)[last.slot];
        retractions.push({ slot: last.slot, discarded: String(current) });
        (slots as Record<string, unknown>)[last.slot] = last.prev;
        last.tokenIdx.forEach((k) => struck.add(k));
        pending = last.slot;
        reopened = last.slot;
        expect = null;
        if (last.slot === 'value') valueTail = undefined;
      }
      lastWasTrigger = true;
      i++;
      continue;
    }
    lastWasTrigger = false;

    if (t.kind === 'word') {
      // "machine" followed straight away by "part / parts / pass" or another keyword: its number was misheard
      const machineWaiting = expect?.slot === 'machine' && expect.age === 0 && slots.machine === undefined;
      if (machineWaiting && MACHINE_NUMBER_SOUNDALIKES.has(t.text)) { machineUnheard = true; expect = null; i++; continue; }

      const kw = matchAt(tokens, i, SLOT_PHRASES);
      if (kw) {
        if (machineWaiting && kw.value !== 'machine') machineUnheard = true;
        expect = { slot: kw.value, word: kw.words[0], age: 0 }; pending = null; i += kw.words.length; continue;
      }

      const dim = matchAt(tokens, i, dimPhrases());
      if (machineWaiting && dim) machineUnheard = true;
      if (dim) {
        assign('dimension', dim.value, range(i, dim.words.length));
        expect = null;
        pending = 'value';
        i += dim.words.length;
        continue;
      }

      const defect = matchAt(tokens, i, DEFECT_PHRASES);
      if (defect) { assign('defect', defect.value, range(i, defect.words.length)); i += defect.words.length; continue; }

      // "rejected 3" on a PDI check: a quantity, not the result
      if (QTY_DISPOSITION_WORDS.has(t.text) && tokens[i + 1]?.kind === 'num') {
        assign('rejectedQty', Math.round((tokens[i + 1] as { value: number }).value), [i, i + 1]);
        i += 2;
        continue;
      }

      const disp = matchAt(tokens, i, DISP_PHRASES);
      if (disp) { assign('disposition', disp.value, range(i, disp.words.length)); i += disp.words.length; continue; }

      // any other word: a filler ("number", "ka") keeps the keyword waiting; real words make it give up
      if (!FILLERS.has(t.text) && !DECIMAL_WORDS.has(t.text) && !YES_WORDS.has(t.text)) otherWords++;
      if (expect && !FILLERS.has(t.text) && ++expect.age >= 2) expect = null;
      i++;
      continue;
    }

    if (t.kind === 'code') {
      const m = /^(mc|m|cnc|vmc)(\d+)$/.exec(t.text);
      if (m && expect?.slot !== 'lot') assign('machine', machineId(m[1], Number(m[2])), [i]); // "mc3", "cnc3"
      else if (!expect || expect.slot === 'lot') assign('lot', t.text.toUpperCase(), [i]);    // "b409"
      expect = null;
      i++;
      continue;
    }

    // numbers. "5 minute", "100 rupaye": not a measurement or an ID
    const next = tokens[i + 1];
    if (next?.kind === 'word' && NON_MEASURE_UNITS.has(next.text)) { expect = null; i += 2; continue; }

    const target: SlotName | null = expect
      ? (expect.slot === 'checked' ? 'checkedQty' : (expect.slot as SlotName))
      : pending === 'value' || pending === 'machine' || pending === 'lot' || pending === 'part' || pending === 'tolerance'
        ? pending
        : slots.value === undefined && (slots.dimension !== undefined || t.text.includes('.'))
          ? 'value'
          : null;

    if (target === 'machine') assign('machine', machineId(expect?.word ?? 'machine', t.value), [i]);
    else if (target === 'lot') assign('lot', `B${Math.round(t.value)}`, [i]);
    else if (target === 'part') assign('part', Math.round(t.value), [i]);
    else if (target === 'tolerance') assign('tolerance', t.value, [i]);
    else if (target === 'value') {
      assign('value', t.text, [i]); valueIdx = i;
      // "119 98": a whole number straight after the reading, with nothing in between
      const nx = tokens[i + 1];
      if (!t.text.includes('.') && nx?.kind === 'num' && !(tokens[i + 2]?.kind === 'word' && NON_MEASURE_UNITS.has(tokens[i + 2].text))) valueTail = nx.text;
    }
    else if (target === 'checkedQty') assign('checkedQty', Math.round(t.value), [i]);

    if (target) { expect = null; pending = null; }
    else loose.push({ text: t.text, value: t.value, index: i });
    i++;
  }

  // "machine 9 batch 415 … 6 mm": a number with no dimension word in front of it is still a reading.
  // Keep it (the validator will ask which dimension) instead of dropping it silently.
  // Only numbers said AFTER the machine / lot / part count ("4 machine number 6": the 4 is not a reading),
  // and never when the sentence is a visual defect or a quantity count.
  const saidMm = tokens.some((tk) => tk.kind === 'word' && (tk.text === 'mm' || tk.text === 'millimeter' || tk.text === 'millimetre'));
  const afterIds = loose.filter((l) => (l.index ?? 0) > lastIdIdx);
  const isCountOrDefect = slots.defect !== undefined || slots.checkedQty !== undefined || slots.rejectedQty !== undefined;
  if (slots.value === undefined && afterIds.length && !isCountOrDefect && (saidMm || slots.machine || slots.lot || slots.part !== undefined)) {
    const pick = afterIds[afterIds.length - 1];
    slots.value = pick.text;
    valueIdx = pick.index ?? -1;
    loose.splice(loose.indexOf(pick), 1);
  }

  // "four forty two point zero one" / "for 42.01": in noise "bore" is heard as "four".
  // Don't invent a dimension called "FOR"; the validator asks "Bore 42.01 hai kya?".
  let boreGuess = false;
  if (slots.value !== undefined && slots.dimension === undefined && valueIdx > 0) {
    const before = tokens[valueIdx - 1];
    if (before.kind === 'word' && BORE_SOUNDALIKES.has(before.text)) boreGuess = true;
    if (before.kind === 'num' && before.text === '4') {
      boreGuess = true;
      const k = loose.findIndex((l) => l.index === valueIdx - 1);
      if (k >= 0) loose.splice(k, 1);
    }
  }

  // "keyway 8.02 pass": a word we don't know, right before the reading, is the factory's own
  // name for the feature. Log it under that name instead of asking "which dimension?".
  if (slots.value !== undefined && slots.dimension === undefined && valueIdx > 0 && !boreGuess) {
    const name: string[] = [];
    for (let k = valueIdx - 1; k >= 0 && name.length < 3; k--) {
      const tk = tokens[k];
      if (tk.kind !== 'word' || struck.has(k) || k <= lastIdIdx) break;
      if (NOT_A_NAME.has(tk.text)) { if (name.length) break; continue; }
      if (matchAt(tokens, k, SLOT_PHRASES) || matchAt(tokens, k, DISP_PHRASES) || matchAt(tokens, k, DEFECT_PHRASES) || RETRACTION_WORDS.has(tk.text) || YES_WORDS.has(tk.text)) break;
      name.unshift(tk.text);
    }
    const label = name.join(' ');
    if (label.length >= 2 && /[a-z]/.test(label)) slots.dimension = `custom:${label}`;
  }

  // the reading stopped at "point": "fifty six point" is not 56, the decimals are in the next breath
  const last = tokens[tokens.length - 1];
  const beforeLast = tokens[tokens.length - 2];
  const incomplete = last?.kind === 'word' && DECIMAL_WORDS.has(last.text) && beforeLast?.kind === 'num' && !beforeLast.text.includes('.');

  // "Lot." on its own, or "machine paanch lot": the number is in the next breath. Not for chatter
  // that merely mentions the machine ("arre woh machine").
  const open = expect && (expect.slot === 'machine' || expect.slot === 'lot') && otherWords === 0 && unknownDevanagariWords(transcript) === 0 && slots[expect.slot] === undefined
    ? expect.slot : undefined;

  if (slots.machine !== undefined) machineUnheard = false;
  if (valueTail !== undefined && (slots.value === undefined || slots.value.includes('.'))) valueTail = undefined;

  const hasInspectionData = !!open || incomplete || machineUnheard || ['machine', 'lot', 'part', 'dimension', 'value', 'tolerance', 'defect', 'checkedQty', 'rejectedQty']
    .some((k) => (slots as Record<string, unknown>)[k] !== undefined);

  return {
    ...(incomplete ? { incomplete } : {}),
    ...(open ? { open } : {}),
    ...(boreGuess ? { boreGuess } : {}),
    ...(machineUnheard ? { machineUnheard } : {}),
    ...(valueTail !== undefined ? { valueTail } : {}),
    ...(otherWords ? { chatter: otherWords } : {}),
    slots,
    retractions,
    display: tokens.map((tk, k): DisplayWord => ({
      text: tk.text,
      struck: struck.has(k),
      kind: triggers.has(k) ? 'trigger' : struck.has(k) ? 'retracted' : committed.has(k) ? 'committed' : 'normal',
    })),
    hasInspectionData,
    loose,
  };
}

/**
 * Hands-free mode in noise can deliver several readings in one breath:
 *   "depth 15.07, machine paanch lot 512, bore 42.01 pass"
 * Split it before each new dimension or machine / lot / part word that follows a complete reading,
 * so every reading becomes its own row. A self-correction ("42.08 nahi ruko bore 42.03")
 * is never split: the second value replaces the first.
 */
export function splitReadings(transcript: string): string[] {
  const tokens = tokenize(transcript);
  const pieces: Token[][] = [[]];
  let dimSeen = false;
  let complete = false; // a dimension and a number after it
  let correcting = false; // a "nahi / ruko" since the last number
  for (let i = 0; i < tokens.length; ) {
    const t = tokens[i];
    const dim = t.kind === 'word' ? matchAt(tokens, i, dimPhrases()) : undefined;
    const kw = t.kind === 'word' && !dim ? matchAt(tokens, i, SLOT_PHRASES) : undefined;
    // "… depth 15.02, part do, bore 42.08": "part do" belongs to the NEXT reading
    const startsNew = !!dim || kw?.value === 'machine' || kw?.value === 'lot' || kw?.value === 'part';
    if (startsNew && complete && !correcting) {
      pieces.push([]);
      dimSeen = complete = false;
    }
    const len = dim?.words.length ?? kw?.words.length ?? 1;
    pieces[pieces.length - 1].push(...tokens.slice(i, i + len));
    if (dim) dimSeen = true;
    // "15.07 part 2 scratch reject …": a decimal reading is complete even when its dimension word was lost
    if (t.kind === 'num' && (dimSeen || t.text.includes('.'))) { complete = true; correcting = false; }
    // "reject scratch, bore 41.93": a visual defect is a whole reading on its own
    if (t.kind === 'word' && !dim && matchAt(tokens, i, DEFECT_PHRASES)) complete = true;
    if (t.kind === 'word' && RETRACTION_WORDS.has(t.text)) correcting = true;
    i += len;
  }
  if (pieces.length < 2) return [transcript];
  return pieces.filter((p) => p.length).map((p) => p.map((t) => t.text).join(' '));
}

export type Missing = 'machine' | 'lot' | 'value' | 'dimension';

/**
 * Patrol memory: the inspector may say "machine teen", then "batch 409", then "bore 42.03"
 * as three sentences, or answer "Lot number batao?" with just "409".
 * Merge a new utterance into what is still open from the previous one.
 */
export function mergeIntoDraft(draft: { slots: Slots; missing?: Missing }, ex: Extraction): Extraction {
  const slots: Slots = { ...draft.slots };
  for (const [k, v] of Object.entries(ex.slots)) if (v !== undefined) (slots as Record<string, unknown>)[k] = v;
  const loose = [...ex.loose];
  const miss = draft.missing;
  if (miss && (slots as Record<string, unknown>)[miss] === undefined && loose.length) {
    const n = loose.shift()!;
    if (miss === 'lot') slots.lot = `B${Math.round(n.value)}`;
    else if (miss === 'machine') {
      // a machine number is a small whole number; "119 98" is a reading, not machine 119
      if (Number.isInteger(n.value) && n.value > 0 && n.value < 100 && loose.length === 0) slots.machine = machineId('machine', n.value);
      else loose.unshift(n);
    }
    else if (miss === 'value') {
      slots.value = n.text;
      // "119 98" as the answer: the point was lost between them
      if (!n.text.includes('.') && loose[0] && n.index !== undefined && loose[0].index === n.index + 1) return { ...ex, slots, loose, hasInspectionData: true, valueTail: loose[0].text };
    }
  }
  const hasInspectionData = ex.hasInspectionData || Object.values(slots).some((v) => v !== undefined);
  // still waiting for the machine number: every further reading waits too, never the old machine
  const machineUnheard = ex.machineUnheard || (miss === 'machine' && slots.machine === undefined);
  return { ...ex, slots, loose, hasInspectionData, ...(machineUnheard ? { machineUnheard } : {}) };
}

function range(start: number, len: number): number[] {
  return Array.from({ length: len }, (_, k) => start + k);
}
