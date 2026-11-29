import { useEffect, useRef } from 'react';
import { useStore } from '../store';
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
  const key = import.meta.env.VITE_CLOUD_ASR_KEY as string | undefined;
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
      <span className="footer-note">
        Cloud ASR: {key ? 'key set (optional)' : 'key not set · running local deterministic engine'}
      </span>
    </footer>
  );
}
