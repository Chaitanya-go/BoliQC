// Step 1 of the engine: raw transcript -> clean tokens with spoken numbers turned into digits.
// "bore bayalis point zero teen" -> [bore] [42.03]
// "char sau nau"                 -> [409]

import {
  DECIMAL_WORDS, DEVANAGARI_WORDS, ENGLISH_NUMBER_WORDS, FRACTION_ZERO_WORDS, HUNDRED_WORDS, NUMBER_WORDS, THOUSAND_WORDS,
} from './vocabulary';
import { fixMishearings } from './mishear';

export type Token =
  | { kind: 'word'; text: string; index: number }
  | { kind: 'num'; text: string; value: number; index: number }
  | { kind: 'code'; text: string; index: number }; // alphanumeric like "b409"

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

/** Lowercase, convert Devanagari, and strip punctuation without destroying decimals. */
export function cleanText(raw: string): string {
  let s = raw.normalize('NFC');
  s = s.replace(/[।॥]/g, ' ');                       // Hindi full stop: "हाँ।" must still be "हाँ"
  s = s.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
  s = s.replace(/[ऀ-ॿ]+/g, (w) => ` ${DEVANAGARI_WORDS[w] ?? ''} `);
  s = s.toLowerCase();
  s = s.replace(/±|\+\s*\/\s*-|\+-/g, ' plusminus ');
  s = s.replace(/(\d),(\d{3})\b/g, '$1$2');         // 1,000 -> 1000
  s = s.replace(/(\d)\s*mm\b/g, '$1 mm');           // 42.03mm -> 42.03 mm
  s = s.replace(/(\d)[ \t]*\.+[ \t]*(\d)/g, '$1.$2'); // "42 .03", "42. 03", "42..03" -> 42.03
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, ' ');         // keep only dots between digits
  s = s.replace(/[—–,;:!?"'()[\]{}…]/g, ' ');
  s = s.replace(/(\d)-(?=\d)/g, '$1 ');              // "42.08-42.03" (a pause) -> two numbers
  s = s.replace(/-(?![0-9])/g, ' ');                 // stray dashes; "-42.03" keeps its sign
  return fixMishearings(s.replace(/\s+/g, ' ').trim());
}

/** Devanagari words cleanText drops because it doesn't know them ("अरे", "बंद"): a sign of chatter. */
export function unknownDevanagariWords(raw: string): number {
  return (raw.normalize('NFC').replace(/[।॥]/g, ' ').match(/[ऀ-ॿ]+/g) ?? []).filter((w) => DEVANAGARI_WORDS[w] === undefined).length;
}

type Raw = { text: string; num?: number; digitsOnly?: boolean };

function wordValue(w: string): number | undefined {
  return NUMBER_WORDS[w];
}

function isNumberish(w: string): boolean {
  return /^\d+(\.\d+)?$/.test(w) || wordValue(w) !== undefined || HUNDRED_WORDS.has(w) || THOUSAND_WORDS.has(w);
}

/** Combine a run of integer number words: "char sau nau" -> 409, "forty two" -> 42, "four zero nine" -> 409. */
export function combineInteger(parts: string[]): string {
  const values = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : wordValue(p)));
  const allSingleDigits = parts.length > 1 && parts.every((p, i) => !HUNDRED_WORDS.has(p) && !THOUSAND_WORDS.has(p) && values[i] !== undefined && values[i]! <= 9);
  if (allSingleDigits) return values.join('');
  let total = 0;
  let current = 0;
  parts.forEach((p, i) => {
    if (HUNDRED_WORDS.has(p)) current = (current || 1) * 100;
    else if (THOUSAND_WORDS.has(p)) { total += (current || 1) * 1000; current = 0; }
    else current += values[i] ?? 0;
  });
  return String(total + current);
}

export function tokenize(raw: string): Token[] {
  const words = cleanText(raw).split(' ').filter(Boolean);
  const out: Raw[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    if (/^-?\d+\.\d+$/.test(w) || /^-\d+$/.test(w)) { out.push({ text: w, num: Number(w) }); i++; continue; }
    if (/^-/.test(w)) { out.push({ text: w.replace(/^-+/, '') || w }); i++; continue; }

    // integer part: a literal number on its own, or a run of number words
    const intParts: string[] = [];
    if (/^\d+$/.test(w)) { intParts.push(w); i++; }
    else {
      while (i < words.length && !/^\d/.test(words[i])) {
        // "four forty two" is two numbers (4 and 42), never 46: a digit can't be followed by a tens word
        const v = wordValue(words[i]);
        if (v !== undefined && v >= 10 && v < 100 && isSingleDigit(intParts[intParts.length - 1])) break;
        // "four chaar sau": English then Hindi number words are two numbers, never 820
        const l = digitLanguage(words[i]);
        const runLang = intParts.map(digitLanguage).find((x) => x);
        if (l && runLang && l !== runLang) break;
        if (isNumberish(words[i])) { intParts.push(words[i]); i++; continue; }
        // "four o nine" -> 409: "o"/"oh" is a zero only between two single digits
        if (FRACTION_ZERO_WORDS.has(words[i]) && isSingleDigit(intParts[intParts.length - 1]) && isSingleDigit(words[i + 1])) { intParts.push('zero'); i++; continue; }
        break;
      }
    }

    const startsWithDecimal = intParts.length === 0 && DECIMAL_WORDS.has(w) && i + 1 < words.length && isFractionWord(words[i + 1]);
    if (intParts.length === 0 && !startsWithDecimal) { out.push({ text: w }); i++; continue; }

    let text = intParts.length ? combineInteger(intParts) : '0';
    // fractional part: "point zero three", "point 03", "point eighteen"
    if (i < words.length && DECIMAL_WORDS.has(words[i]) && i + 1 < words.length && isFractionWord(words[i + 1])) {
      i++;
      let frac = '';
      let lang: 'en' | 'hi' | null = null;
      while (i < words.length && isFractionWord(words[i])) {
        const f = words[i];
        // "bayalis point zero paanch FOUR chaar sau…": a switch from Hindi to English digits (or back)
        // starts a new number, usually "bore" misheard as "four". "zero" fits either language.
        const l = digitLanguage(f);
        if (l && lang && l !== lang) break;
        if (frac.length >= 3) break; // gauges read to 0.001 mm; a 4th digit is the next number
        if (l) lang = l;
        frac += /^\d+$/.test(f) ? f : FRACTION_ZERO_WORDS.has(f) ? '0' : String(wordValue(f));
        i++;
      }
      text = `${text}.${frac}`;
    }
    out.push({ text, num: Number(text) });
  }

  return out.map((r, index): Token => {
    if (r.num !== undefined) return { kind: 'num', text: r.text, value: r.num, index };
    if (/^[a-z]{1,3}-?\d+$/.test(r.text)) return { kind: 'code', text: r.text.replace('-', ''), index };
    return { kind: 'word', text: r.text, index };
  });
}

/** Which language a spoken number word is in; null for digits and words that mean zero in both. */
function digitLanguage(w: string): 'en' | 'hi' | null {
  if (/^\d+$/.test(w) || FRACTION_ZERO_WORDS.has(w) || wordValue(w) === 0) return null;
  if (ENGLISH_NUMBER_WORDS.has(w)) return 'en';
  return wordValue(w) !== undefined ? 'hi' : null;
}

/** A spoken digit word (not a literal digit, which ends a word run). */
function isSingleDigit(w: string | undefined): boolean {
  const v = w === undefined ? undefined : wordValue(w);
  return v !== undefined && v <= 9;
}

function isFractionWord(w: string): boolean {
  return /^\d+$/.test(w) || FRACTION_ZERO_WORDS.has(w) || (wordValue(w) !== undefined && wordValue(w)! < 100);
}
