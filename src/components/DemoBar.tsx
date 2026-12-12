import { useEffect, useRef } from 'react';
import { SARVAM_RUPEES_PER_MIN, today, useStore } from '../store';
import { handleUtterance } from '../controller';
import { KeyboardIcon } from './Icons';

type Badge = 'pass' | 'pop' | 'rework' | 'confirm' | 'ignored' | 'hindi' | 'defect';

/** One-click scenarios so judges without a working mic can test every feature end to end. */
export const DEMO_PHRASES: Array<{ label: string; badge: Badge; badgeText: string; text: string; templates?: string[] }> = [
  { label: 'Normal reading', badge: 'pass', badgeText: 'PASS', text: 'Machine teen, batch 409, part number five, outer diameter 56 point 02, theek hai pass' },
  { label: 'Self-correction', badge: 'pop', badgeText: 'POP', text: 'Batch 409, part number six, bore diameter 42 point 08 — nahi ruko, 42 point 03, pass hai' },
  { label: 'Out of spec', badge: 'rework', badgeText: 'REWORK', text: 'Machine teen, batch 409, part number seven, length 120 point 18, tolerance plus minus 0 point 10, rework me daalo' },
  { label: 'Glitch 420.3', badge: 'confirm', badgeText: 'CONFIRM', text: 'Machine char, batch 410, part ek, bore 420 point 3' },
  { label: 'Coworker chatter', badge: 'ignored', badgeText: 'IGNORED', text: 'Arre bhai chai peene chalein kya?' },
  { label: 'Hindi', badge: 'hindi', badgeText: 'हिंदी', text: 'मशीन तीन बैच 409 पार्ट आठ बोर ४२.०१ पास' },
  { label: 'Visual defect', badge: 'defect', badgeText: 'DEFECT', text: 'Batch 409 part nine scratch hai, rework', templates: ['pdi', 'iqc'] },
];

export function DemoBar() {
  const pending = useStore((s) => s.pending);
  const templateId = useStore((s) => s.templateId);
  const engine = useStore((s) => s.engine);
  const sttReady = useStore((s) => s.sttReady);
  const sttFallback = useStore((s) => s.sttFallback);
  const speechNote = engine === 'chrome' ? 'Speech: Chrome (Sarvam off)'
    : sttReady === null ? 'Speech: checking Sarvam…'
    : !sttReady ? 'Speech: Chrome · Sarvam key not set on this server'
    : sttFallback ? 'Speech: Chrome (Sarvam unavailable, retry from the top bar)'
    : 'Speech: Sarvam · Chrome as fallback';
  // what Sarvam has been sent today (it bills on audio length, not words)
  const usage = useStore((s) => s.sarvamUsage);
  const used = usage.day === today() ? usage : { seconds: 0, lines: 0 };
  const mmss = `${Math.floor(used.seconds / 60)} min ${String(Math.round(used.seconds % 60)).padStart(2, '0')} s`;
  const usageNote = engine === 'sarvam' || used.lines > 0
    ? ` · Sarvam today: ${mmss}, ${used.lines} ${used.lines === 1 ? 'line' : 'lines'} ≈ ₹${((used.seconds / 60) * SARVAM_RUPEES_PER_MIN).toFixed(2)}`
    : '';
  const ref = useRef<HTMLElement>(null);

  // the bar wraps on narrow screens: keep the floating voice pill sitting just above it
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--demobar-h', `${el.offsetHeight + 10}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <footer ref={ref} className="demobar" aria-label="Demo phrases">
      <span className="label">Try:</span>
      {DEMO_PHRASES.filter((d) => !d.templates || d.templates.includes(templateId)).map((d) => (
        <button key={d.label} className="demo-btn" title={d.text} onClick={() => handleUtterance(d.text, 'demo')}>
          {d.label} <span className={`badge badge-${d.badge}`}>{d.badgeText}</span>
        </button>
      ))}
      {pending && (
        <button className="demo-btn answer" onClick={() => handleUtterance('haan', 'demo')}>Answer "haan"</button>
      )}
      <form
        className="typed-say"
        onSubmit={(e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem('say') as HTMLInputElement;
          if (input.value.trim()) { handleUtterance(input.value, 'demo'); input.value = ''; }
        }}
      >
        <KeyboardIcon />
        <input name="say" aria-label="Type what you would say" placeholder="Or type what you'd say, press Enter" />
      </form>
      <span className="footer-note" title="Sarvam bills on the length of audio sent: about ₹30 per hour, plus 18% GST. Only lines where a voice was heard are sent; silence never is. This is an estimate: the Sarvam dashboard shows the real bill.">
        {speechNote}{usageNote} · parsing runs on this device
      </span>
    </footer>
  );
}
