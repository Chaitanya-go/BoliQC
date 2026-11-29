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

/** Speak a short Hinglish prompt. Calls onStart/onEnd so the mic can be muted meanwhile. */
export function speak(text: string, onStart: () => void, onEnd: () => void) {
  if (typeof speechSynthesis === 'undefined') { onEnd(); return; }
  const u = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  u.voice = voices.find((v) => v.lang === 'hi-IN') ?? voices.find((v) => v.lang === 'en-IN') ?? null;
  u.lang = u.voice?.lang ?? 'en-IN';
  u.rate = 1.05;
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
}
