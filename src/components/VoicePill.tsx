import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { bindMicMute, handleUtterance } from '../controller';
import { SpeechInput, deviceInfo, speechBrowserIssue, type ListenState, type SpeechCallbacks, type VoiceInput } from '../voice/speech';
import { SarvamInput } from '../voice/sarvam';
import { getTemplate } from '../engine';
import { factoryPhrases } from '../engine/templates';
import { AudioClipRecorder } from '../voice/recorder';
import { HeardLine } from './SidePanel';
import { ChevronUpIcon, LockIcon, MicIcon, SpeakerIcon, SpeakerOffIcon, StopIcon, UnlockIcon } from './Icons';
import { pickVoice } from '../voice/feedback';

const LOCK_DISTANCE = 60; // px to slide up before the mic locks (like a WhatsApp voice note)

/** The template's and the factory's own dimension words: Sarvam is biased towards them. */
function shopKeyterms(): string[] {
  const t = getTemplate(useStore.getState().templateId);
  const words = [...t.specs.map((s) => s.label.replace(/[^\p{L}\p{N} ]/gu, '').trim()), ...factoryPhrases().map(([p]) => p)];
  return [...new Set(words.filter(Boolean))].slice(0, 20);
}

/**
 * Floating voice pill, shown over every view.
 *   hold mic / spacebar        -> push-to-talk, release to send
 *   hold + slide up (or press L) -> lock: hands-free patrol
 *   tap the stop button        -> unlock
 */
export function VoicePill() {
  const lang = useStore((s) => s.lang);
  const heard = useStore((s) => s.heard);
  const pending = useStore((s) => s.pending);
  const voicePrompts = useStore((s) => s.voicePrompts);
  const setVoicePrompts = useStore.getState().setVoicePrompts;
  // the browser's voice list arrives late: look again when it changes
  const [voiceInfo, setVoiceInfo] = useState<string | null>(null);
  useEffect(() => {
    const update = () => { const p = pickVoice(); setVoiceInfo(p ? `${p.voice.name}${p.hindi ? ', Hindi' : ', Indian English'}` : null); };
    update();
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.addEventListener?.('voiceschanged', update);
    const t = setTimeout(update, 1500);
    return () => { speechSynthesis.removeEventListener?.('voiceschanged', update); clearTimeout(t); };
  }, []);
  const [state, setState] = useState<ListenState>('idle');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(0);
  const recorder = useRef(new AudioClipRecorder());
  const startY = useRef<number | null>(null);
  const [hearing, setHearing] = useState(false);
  // Opening the mic twice (speech + audio-proof recorder) starves speech recognition on phones and
  // some headsets: the mic shows active but nothing is heard. Phones never record; desktops stop
  // recording by themselves the first time speech hears nothing while the recorder is on.
  // (The Sarvam engine records the line itself, so it never needs the second recorder.)
  const proofOff = useRef(deviceInfo().mobile);
  const log = (message: string) => useStore.getState().logSpeech({ raw: '(mic)', source: 'voice', status: 'ERROR', message });
  const showError = (m: string, ms = 6000) => { setError(m); setTimeout(() => setError(null), ms); };

  // which engine is listening: Sarvam when picked and this server has its key, else Chrome
  const engine = useStore((s) => s.engine);
  const sttReady = useStore((s) => s.sttReady);
  const sttFallback = useStore((s) => s.sttFallback);
  const useSarvam = engine === 'sarvam' && sttReady === true && !sttFallback;
  const sarvamActive = () => { const s = useStore.getState(); return s.engine === 'sarvam' && s.sttReady === true && !s.sttFallback; };
  const browserIssue = useSarvam ? (typeof navigator !== 'undefined' && navigator.mediaDevices ? null : 'This browser has no microphone access. Demo phrases work everywhere.') : speechBrowserIssue();
  const supported = !browserIssue;

  const chrome = useRef<SpeechInput | null>(null);
  const sarvam = useRef<SarvamInput | null>(null);
  const input = (): VoiceInput => (sarvamActive() ? sarvam.current! : chrome.current!);

  if (!chrome.current) {
    const callbacks: SpeechCallbacks = {
      onInterim: setInterim,
      onFinal: async (text, alternatives, own) => {
        setInterim('');
        // Sarvam hands over the clip it transcribed; with Chrome, cut the proof recorder (at most 800 ms)
        const clip = own ?? await Promise.race([
          recorder.current.cut().catch(() => null),
          new Promise<null>((r) => setTimeout(() => r(null), 800)),
        ]);
        try {
          handleUtterance(text, 'voice', clip, alternatives);
        } catch (err) {
          useStore.getState().logSpeech({ raw: text, source: 'voice', status: 'ERROR', message: `Parser error: ${(err as Error).message}` });
        }
      },
      onState: (s) => {
        setState(s);
        useStore.getState().setListenState(s);
        if (s === 'idle') setTimeout(() => input().current === 'idle' && recorder.current.stop(), 1500);
      },
      onError: (m) => {
        showError(m);
        useStore.getState().logSpeech({ raw: '(no text)', source: 'voice', status: 'ERROR', message: m });
      },
      onHearing: setHearing,
      onAudioStart: () => { if (!proofOff.current && !sarvamActive()) void recorder.current.start(); },
      onSilent: () => {
        if (recorder.current.active) {
          // the recorder is probably holding the mic: give it back to speech recognition
          recorder.current.stop();
          proofOff.current = true;
          log('Mic was open but silent, so audio proof is off on this device (text hash instead). Listening again.');
          chrome.current?.restart();
          return;
        }
        const m = 'Mic is on but the browser hears no sound. Check the mic is not muted and the right one is picked (lock icon in the address bar → Site settings, and Windows Sound → Input).';
        showError(m, 9000);
        log(m);
      },
      // Sarvam can't be reached (no key, server down, offline): carry on with Chrome in the same mode
      onUnavailable: (reason) => {
        const mode = sarvam.current?.current ?? 'idle';
        sarvam.current?.stop();
        useStore.getState().setSttFallback(reason);
        const m = `Sarvam unavailable (${reason}). Switched to Chrome speech: say the last line again.`;
        showError(m, 9000);
        log(m);
        if (mode !== 'idle') chrome.current?.start(mode);
      },
    };
    chrome.current = new SpeechInput(callbacks);
    sarvam.current = new SarvamInput(callbacks, {
      keyterms: shopKeyterms,
      onUsage: (sec) => useStore.getState().addSarvamUsage(sec),
      // Silero couldn't load (offline on first use, old browser): lines are cut by loudness instead
      onCutter: (_c, reason) => log(`Speech detector unavailable (${reason}): cutting lines by loudness instead. Noise may be sent to Sarvam.`),
    });
  }

  // does this server have a Sarvam key? (a static host answers with the page itself: that's a no)
  useEffect(() => {
    fetch('/api/stt').then((r) => r.json()).then((j) => useStore.getState().setSttReady(!!j?.ready)).catch(() => useStore.getState().setSttReady(false));
  }, []);
  // switching engine while listening: stop the one that was listening
  const lastKind = useRef(useSarvam);
  useEffect(() => {
    if (lastKind.current === useSarvam) return;
    const prev = lastKind.current ? sarvam.current : chrome.current;
    if (prev && prev.current !== 'idle') { prev.stop(); recorder.current.stop(); setInterim(''); }
    lastKind.current = useSarvam;
  }, [useSarvam]);

  useEffect(() => { bindMicMute((m, prompt) => input().setMuted(m, prompt)); }, []);
  useEffect(() => { if (chrome.current) chrome.current.lang = lang; }, [lang]);

  const begin = (mode: 'hold' | 'locked') => {
    setError(null);
    input().start(mode);
  };
  const lock = () => input().lock();
  const release = () => input().release();
  const stop = () => { input().stop(); recorder.current.stop(); setInterim(''); };

  // spacebar = push-to-talk, L while holding = lock (ignored while typing in a cell)
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat && input().current === 'idle') begin('hold'); }
      if (e.code === 'KeyL' && input().current === 'hold') lock();
      if (e.code === 'Escape' && input().current !== 'idle') stop();
    };
    const up = (e: KeyboardEvent) => { if (!typing(e) && e.code === 'Space') release(); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (state === 'locked') { stop(); return; }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    startY.current = e.clientY;
    setDrag(0);
    begin('hold');
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (startY.current === null) return;
    const dy = Math.max(0, startY.current - e.clientY);
    setDrag(dy);
    if (dy >= LOCK_DISTANCE && input().current === 'hold') { lock(); startY.current = null; setDrag(0); }
  };
  const onPointerUp = () => {
    if (startY.current !== null) release();
    startY.current = null;
    setDrag(0);
  };

  const stateText = !supported
    ? `${browserIssue} · demo phrases work everywhere`
    : state !== 'idle' && hearing ? 'Hearing you…'
    : state === 'hold' ? 'Listening… release to send · slide up to lock'
    : state === 'locked' ? `Hands-free patrol · ${useSarvam ? 'Sarvam' : `Chrome ${lang}`} · pause after each reading`
    : pending ? 'Waiting: say "haan" or the right number'
    : 'Hold to talk (or spacebar) · slide up or press Lock for hands-free';

  const showHeard = !interim && heard;
  const targetText = interim ? null : heard?.target;

  return (
    <div className="pill-dock">
      <div className="pill" role="region" aria-label="Voice input">
        <button
          className={`mic ${state} ${supported ? '' : 'off'}`}
          aria-label={state === 'locked' ? 'Stop hands-free listening' : 'Hold to talk'}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          {state === 'locked' ? <StopIcon size={16} /> : <MicIcon size={16} />}
          <span className="mic-label">{state === 'locked' ? 'Stop' : state === 'hold' ? 'Listening…' : 'Hold to talk'}</span>
          {state === 'hold' && (
            <span className={`lock-hint ${drag > LOCK_DISTANCE * 0.6 ? 'armed' : ''}`} style={{ transform: `translate(-50%, ${-Math.min(drag, LOCK_DISTANCE)}px)` }}>
              <LockIcon size={14} /><ChevronUpIcon />
            </span>
          )}
        </button>
        <button
          className={`lock-btn ${state === 'locked' ? 'on' : ''}`}
          title={state === 'locked' ? 'Unlock: stop hands-free listening' : 'Lock the mic on for a hands-free patrol'}
          onClick={() => (state === 'locked' ? stop() : state === 'hold' ? lock() : begin('locked'))}
        >
          {state === 'locked' ? <LockIcon size={14} /> : <UnlockIcon size={14} />} {state === 'locked' ? 'Locked' : 'Lock'}
        </button>
        <button
          className={`speak-btn ${voicePrompts ? 'on' : ''}`}
          aria-label={voicePrompts ? 'Spoken questions on. Click to turn off' : 'Spoken questions off. Click to turn on'}
          aria-pressed={voicePrompts}
          title={
            !voicePrompts
              ? 'Spoken questions are off: you get a soft tone and the question on screen'
              : voiceInfo
                ? `Spoken questions on (${voiceInfo}). Click to turn off`
                : 'No Indian voice installed on this computer: questions stay silent (tone + on-screen text). In Chrome, "Google हिन्दी" is usually available.'
          }
          onClick={() => setVoicePrompts(!voicePrompts)}
        >
          {voicePrompts && voiceInfo ? <SpeakerIcon /> : <SpeakerOffIcon />}
        </button>
        <div className="pill-text">
          <span className="pill-state">{error ?? stateText}</span>
          <span className="pill-say">
            {interim ? `"${interim}"` : showHeard ? <>"<HeardLine heard={heard!} />"</> : <span className="muted">Try: "machine teen, batch 409, bore 42.08 nahi ruko 42.03, pass"</span>}
          </span>
        </div>
        {targetText && <span className={`target ${pending ? 'warn' : ''}`}>→ {targetText}</span>}
      </div>
    </div>
  );
}
