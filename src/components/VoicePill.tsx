import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { bindMicMute, handleUtterance } from '../controller';
import { SpeechInput, deviceInfo, speechBrowserIssue, type ListenState } from '../voice/speech';
import { AudioClipRecorder } from '../voice/recorder';
import { HeardLine } from './SidePanel';
import { ChevronUpIcon, LockIcon, MicIcon, SpeakerIcon, SpeakerOffIcon, StopIcon, UnlockIcon } from './Icons';
import { pickVoice } from '../voice/feedback';

const LOCK_DISTANCE = 60; // px to slide up before the mic locks (like a WhatsApp voice note)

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
  const speech = useRef<SpeechInput | null>(null);
  const recorder = useRef(new AudioClipRecorder());
  const startY = useRef<number | null>(null);
  const [hearing, setHearing] = useState(false);
  // Opening the mic twice (speech + audio-proof recorder) starves speech recognition on phones and
  // some headsets: the mic shows active but nothing is heard. Phones never record; desktops stop
  // recording by themselves the first time speech hears nothing while the recorder is on.
  const proofOff = useRef(deviceInfo().mobile);
  const browserIssue = speechBrowserIssue();
  const supported = !browserIssue;
  const log = (message: string) => useStore.getState().logSpeech({ raw: '(mic)', source: 'voice', status: 'ERROR', message });

  if (!speech.current) {
    speech.current = new SpeechInput({
      onInterim: setInterim,
      onFinal: async (text, alternatives) => {
        setInterim('');
        // never let the audio clip hold up the reading: give the recorder at most 800 ms
        const clip = await Promise.race([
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
        if (s === 'idle') setTimeout(() => speech.current?.current === 'idle' && recorder.current.stop(), 1500);
      },
      onError: (m) => {
        setError(m);
        setTimeout(() => setError(null), 6000);
        useStore.getState().logSpeech({ raw: '(no text)', source: 'voice', status: 'ERROR', message: m });
      },
      onHearing: setHearing,
      onAudioStart: () => { if (!proofOff.current) void recorder.current.start(); },
      onSilent: () => {
        if (recorder.current.active) {
          // the recorder is probably holding the mic: give it back to speech recognition
          recorder.current.stop();
          proofOff.current = true;
          log('Mic was open but silent, so audio proof is off on this device (text hash instead). Listening again.');
          speech.current?.restart();
          return;
        }
        const m = 'Mic is on but the browser hears no sound. Check the mic is not muted and the right one is picked (lock icon in the address bar → Site settings, and Windows Sound → Input).';
        setError(m);
        setTimeout(() => setError(null), 9000);
        log(m);
      },
    });
  }

  useEffect(() => { bindMicMute((m) => speech.current?.setMuted(m)); }, []);
  useEffect(() => { if (speech.current) speech.current.lang = lang; }, [lang]);

  const begin = (mode: 'hold' | 'locked') => {
    setError(null);
    speech.current!.start(mode);
  };
  const lock = () => speech.current!.lock();
  const release = () => speech.current!.release();
  const stop = () => { speech.current!.stop(); recorder.current.stop(); setInterim(''); };

  // spacebar = push-to-talk, L while holding = lock (ignored while typing in a cell)
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat && speech.current!.current === 'idle') begin('hold'); }
      if (e.code === 'KeyL' && speech.current!.current === 'hold') lock();
      if (e.code === 'Escape' && speech.current!.current !== 'idle') stop();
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
    if (dy >= LOCK_DISTANCE && speech.current!.current === 'hold') { lock(); startY.current = null; setDrag(0); }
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
    : state === 'locked' ? `Hands-free patrol · ${lang} · pause after each reading`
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
