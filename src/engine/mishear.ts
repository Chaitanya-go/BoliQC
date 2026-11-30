// Repairs what the browser's speech recogniser typically mishears on an Indian shop floor,
// so the inspector doesn't have to repeat the whole sentence.
// Runs on cleaned, lowercase text (see normalizer.cleanText). Pure data + small rules.

import { NUMBER_WORDS } from './vocabulary';
import { factoryPhrases, factoryVersion } from './templates';

/** Whole-word mishearings seen with Chrome en-IN / hi-IN. Key -> what the inspector meant. */
export const MISHEARINGS: Record<string, string> = {
  // bore
  board: 'bore', bowl: 'bore', bour: 'bore', bhor: 'bore', boor: 'bore', bored: 'bore', bores: 'bore', boer: 'bore',
  // OD
  audi: 'od', audie: 'od', body: 'od', odie: 'od', oddie: 'od', outar: 'outer',
  // length / depth
  lenght: 'length', lengh: 'length', lent: 'length', dept: 'depth', death: 'depth', deapth: 'depth', debt: 'depth',
  // width
  widh: 'width', vidth: 'width', wedth: 'width', widths: 'width', wirth: 'width',
  // lot / batch
  bat: 'batch', bats: 'batch', badge: 'batch', batchh: 'batch', baatch: 'batch', bacth: 'batch',
  load: 'lot', plot: 'lot', lots: 'lot', loud: 'lot', lotte: 'lot',
  // machine
  mission: 'machine', mushin: 'machine', mashing: 'machine', machina: 'machine', machinee: 'machine', meshin: 'machine',
  // results
  paas: 'pass', pas: 'pass', parse: 'pass', path: 'pass', bass: 'pass', past: 'pass', pasa: 'pass', paash: 'pass', passs: 'pass',
  fell: 'fail', file: 'fail', phail: 'fail', fale: 'fail', fel: 'fail', feil: 'fail', fails: 'fail', phel: 'fail',
  review: 'rework', reward: 'rework', rewards: 'rework', reworked: 'rework', rewalk: 'rework', rewok: 'rework', rewire: 'rework',
  rejects: 'reject', rejectt: 'reject', rijekt: 'reject',
  // units
  millimetre: 'mm', millimeter: 'mm', millimetres: 'mm', millimeters: 'mm', mili: 'mm', milli: 'mm',
};

/** Right after "machine / lot / batch / part / number", these sound-alikes are the digit. */
const NUMBER_SOUNDALIKES: Record<string, string> = {
  tree: '3', free: '3', tri: '3', thee: '3',
  to: '2', too: '2', tu: '2', tow: '2',
  for: '4', fore: '4', far: '4',
  won: '1', wan: '1',
  ate: '8', aath: '8',
  fine: '5', fife: '5',
  nein: '9',
};

const ID_KEYWORDS = new Set(['machine', 'mc', 'cnc', 'vmc', 'batch', 'lot', 'part', 'number', 'no', 'piece']);
const DIM_WORDS = new Set(['bore', 'od', 'id', 'outer', 'inner', 'diameter', 'dia', 'length', 'depth', 'width', 'height', 'thickness', 'mm']);

/** Long keywords that may be fixed by a one-letter slip ("lenght", "machinr"). Short words are too risky. */
const FUZZY_TARGETS = ['machine', 'batch', 'length', 'depth', 'width', 'height', 'radius', 'thread', 'outer', 'inside', 'diameter', 'rework', 'reject', 'rejected', 'passed', 'failed', 'accept', 'accepted', 'hardness', 'chamfer'];
const NEVER_FUZZ = new Set(['weight', 'eighth', 'bread', 'threat', 'radios', 'think', 'thing', 'match', 'catch', 'inter', 'order', 'other', 'outed', 'better', 'letter', 'eighth']);

/** Damerau-Levenshtein distance, capped: returns >1 as soon as it is clearly more than one edit. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
    if (diff.length === 1) return true;
    return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.slice(i) === l.slice(i + 1);
}

function fuzzy(w: string): string | undefined {
  if (w.length < 5 || NEVER_FUZZ.has(w) || NUMBER_WORDS[w] !== undefined || /\d/.test(w)) return undefined;
  const hits = FUZZY_TARGETS.filter((t) => t !== w && withinOneEdit(w, t));
  return hits.length === 1 ? hits[0] : undefined;
}

const isDigit = (w: string) => /^\d$/.test(w);

let ownWords = new Set<string>();
let ownVersion = -1;
/** A factory's own dimension words are never "corrected" into something else. */
function factoryWords(): Set<string> {
  if (ownVersion !== factoryVersion()) {
    ownWords = new Set(factoryPhrases().flatMap(([p]) => p.split(' ')));
    ownVersion = factoryVersion();
  }
  return ownWords;
}

/** "chaabi" / "chabbi" -> "chabi": doubled letters are the commonest spelling difference in romanised Hindi. */
const collapse = (w: string) => w.replace(/(.)\1+/g, '$1');

/**
 * A factory's own word, spelt a little differently from how it was typed in the Dimensions editor
 * ("chabi" heard, "chaabi" typed): use the factory's spelling. Same letters without doubles, or one
 * letter off for longer words; only when exactly one factory word fits.
 */
function ownSpelling(w: string, own: Set<string>): string | undefined {
  if (own.has(w) || /\d/.test(w) || NUMBER_WORDS[w] !== undefined || NEVER_FUZZ.has(w)) return undefined;
  const hits = [...own].filter((o) => o.length >= 4 && (collapse(o) === collapse(w) || (o.length >= 5 && w.length >= 5 && withinOneEdit(o, w))));
  return hits.length === 1 ? hits[0] : undefined;
}

/** Heard instead of "batch" when a number follows: "machine 5 bag 412", "machine 3 bad 409". */
const BATCH_BEFORE_NUMBER = new Set(['bag', 'bags', 'bad', 'back', 'batches']);

export function fixMishearings(cleaned: string): string {
  let words = cleaned.split(' ').filter(Boolean);
  if (!words.length) return cleaned;
  const own = factoryWords();
  const startsWithDigit = (w: string | undefined) => /^\d/.test(w ?? '');

  // 1. word-level fixes (the factory's own words first, then known mishearings)
  words = words.map((w) => ownSpelling(w, own) ?? w);
  words = words.map((w) => (FUZZY_TARGETS.includes(w) || own.has(w) ? w : MISHEARINGS[w] ?? fuzzy(w) ?? w));
  // "with 20.5" is almost always "width 20.5"
  words = words.map((w, i) => (w === 'with' && startsWithDigit(words[i + 1]) ? 'width' : w));
  // "bag 412" / "bad 409" -> "batch 412"
  words = words.map((w, i) => (BATCH_BEFORE_NUMBER.has(w) && startsWithDigit(words[i + 1]) ? 'batch' : w));
  // "120.18 working" -> "120.18 rework" (only right after a number, so "machine is working" stays)
  words = words.map((w, i) => (w === 'working' && i > 0 && startsWithDigit(words[i - 1]) ? 'rework' : w));

  // 2. "machine tree" -> "machine 3"
  words = words.map((w, i) => (i > 0 && ID_KEYWORDS.has(words[i - 1]) && NUMBER_SOUNDALIKES[w] ? NUMBER_SOUNDALIKES[w] : w));
  // "machine se bore 42.02" -> machine 6, but only in a sentence with a reading:
  // "machine se awaaz aa rahi hai" (Hindi "from the machine") must not change the machine.
  const hasReading = words.some((w) => /^\d+\.\d+$/.test(w));
  words = words.map((w, i) => ((w === 'se' || w === 'say') && hasReading && i > 0 && words[i - 1] === 'machine' ? '6' : w));

  // 3. spelled-out digits: "batch 4 0 9" -> "batch 409" (after an ID word, or any run of 3+)
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    if (isDigit(words[i])) {
      let j = i;
      while (j < words.length && isDigit(words[j])) j++;
      const run = j - i;
      if (run >= 3 || (run === 2 && i > 0 && ID_KEYWORDS.has(words[i - 1]))) { out.push(words.slice(i, j).join('')); i = j - 1; continue; }
    }
    out.push(words[i]);
  }
  words = out;

  // 4. a dropped decimal point after a dimension: "bore 42 03" -> 42.03, "bore 42.0 3" -> 42.03
  for (let i = 1; i + 1 < words.length; i++) {
    if (!DIM_WORDS.has(words[i - 1])) continue;
    if (/^\d+$/.test(words[i]) && /^0\d{1,2}$/.test(words[i + 1])) { words.splice(i, 2, `${words[i]}.${words[i + 1]}`); continue; }
    if (/^\d+\.0$/.test(words[i]) && isDigit(words[i + 1])) words.splice(i, 2, `${words[i]}${words[i + 1]}`);
  }

  return words.join(' ');
}
