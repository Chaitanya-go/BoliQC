// Zero-chatter feedback. BoliQC stays silent except for short earcons,
// and speaks only one short question when a reading can't be trusted.

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, vol = 0.18, type: OscillatorType = 'sine') {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export type Earcon = 'pass' | 'fail' | 'confirm' | 'ignored';

export function playEarcon(kind: Earcon) {
  switch (kind) {
    case 'pass': tone(1046, 0, 0.2); break;                                   // one soft chime
    case 'fail': tone(440, 0, 0.14, 0.25, 'square'); tone(440, 0.2, 0.14, 0.25, 'square'); break; // double beep
    case 'confirm': tone(660, 0, 0.12); tone(990, 0.13, 0.16); break;         // rising "question" tone
    case 'ignored': break;                                                    // chatter: stay silent
  }
}

let current: SpeechSynthesisUtterance | null = null; // keep a reference: Chrome drops onend if it's garbage-collected
let unmuteTimer: ReturnType<typeof setTimeout> | undefined;

// ── voice choice ─────────────────────────────────────────────────────────────
// Chrome fills the voice list AFTER the page loads, so asking once at start returns nothing
// and the browser falls back to its default (often a deep US-English voice reading Hinglish).
// We wait for the list and only ever use an Indian voice. No Indian voice = stay silent.

let voices: SpeechSynthesisVoice[] = [];
function refreshVoices() { try { voices = speechSynthesis.getVoices(); } catch { voices = []; } }
if (typeof speechSynthesis !== 'undefined') {
  refreshVoices();
  speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
}

const HINDI_PREFERENCE = [/google.*हिन्दी|google.*hindi/i, /swara|natural/i, /kalpana|hemant|madhur/i];
const EN_IN_PREFERENCE = [/google/i, /neerja|natural/i, /heera|ravi|prabhat/i];

function rank(list: SpeechSynthesisVoice[], prefs: RegExp[]) {
  for (const p of prefs) { const v = list.find((x) => p.test(x.name)); if (v) return v; }
  return list[0];
}

type VoiceLike = Pick<SpeechSynthesisVoice, 'name' | 'lang'>;

/** Pure choice from a list: Hindi first, then Indian English, never anything else. */
export function chooseVoice<V extends VoiceLike>(list: V[]): { voice: V; hindi: boolean } | undefined {
  const norm = (v: V) => v.lang.replace('_', '-').toLowerCase();
  const hi = list.filter((v) => norm(v) === 'hi-in');
  if (hi.length) return { voice: rank(hi as unknown as SpeechSynthesisVoice[], HINDI_PREFERENCE) as unknown as V, hindi: true };
  const enIn = list.filter((v) => norm(v) === 'en-in');
  if (enIn.length) return { voice: rank(enIn as unknown as SpeechSynthesisVoice[], EN_IN_PREFERENCE) as unknown as V, hindi: false };
  return undefined;
}

/** Best installed voice right now. undefined = no Indian voice installed. */
export function pickVoice(): { voice: SpeechSynthesisVoice; hindi: boolean } | undefined {
  refreshVoices();
  return chooseVoice(voices);
}

/** The engine's Hinglish prompts, written in Devanagari so a Hindi voice pronounces them naturally. */
export function toDevanagari(prompt: string): string {
  return prompt
    .replace(/Reading confirm karo\s*—\s*([\d.]+) hai kya\?/i, 'रीडिंग कन्फर्म करो, $1 है क्या?')
    .replace(/Reading samajh nahi aaya\s*—\s*dobara boliye\./i, 'रीडिंग समझ नहीं आई, दोबारा बोलिए।')
    .replace(/Reading dobara boliye\./i, 'रीडिंग दोबारा बोलिए।')
    .replace(/Reading kya hai\?/i, 'रीडिंग क्या है?')
    .replace(/Lot number batao\.?/i, 'लॉट नंबर बताओ।')
    .replace(/Machine number batao\.?/i, 'मशीन नंबर बताओ।')
    .replace(/Kaunsa dimension\s*—\s*bore, OD ya length\?/i, 'कौन सा डाइमेंशन? बोर, ओ डी, या लेंथ?');
}

/**
 * Speak a short prompt with an Indian voice. Returns false (and says nothing) when no Indian
 * voice is installed, so the caller can rely on the on-screen text and the question tone instead.
 * Calls onStart/onEnd so the mic can be muted meanwhile.
 */
export function speak(text: string, onStart: () => void, onEnd: () => void): boolean {
  if (typeof speechSynthesis === 'undefined') { onEnd(); return false; }
  const pick = pickVoice();
  if (!pick) { onEnd(); return false; }
  const u = new SpeechSynthesisUtterance(pick.hindi ? toDevanagari(text) : text);
  try {
    u.voice = pick.voice;
  } catch {
    onEnd(); // never fall back to the browser's default (non-Indian) voice
    return false;
  }
  u.lang = pick.voice.lang;
  u.rate = 1;
  u.pitch = 1;
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    clearTimeout(unmuteTimer);
    setTimeout(onEnd, 350); // small tail so the echo isn't picked up
  };
  u.onstart = onStart;
  u.onend = done;
  u.onerror = done;
  current = u;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  // safety net: never leave the mic muted, even if the browser never reports the end of speech
  clearTimeout(unmuteTimer);
  unmuteTimer = setTimeout(done, 1500 + text.length * 90);
  void current;
  return true;
}
