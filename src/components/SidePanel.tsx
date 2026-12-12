import { useEffect, useState } from 'react';
import { AUDIT_PANEL_WINDOW_MS, useStore, type Heard } from '../store';
import { audioClips } from '../controller';
import { AlertIcon, CheckIcon, CopyIcon, CpuIcon, PlayIcon, ShieldIcon, WaveIcon } from './Icons';

const STATUS_TEXT: Record<Heard['status'], string> = {
  LOGGED: 'Logged',
  NEEDS_CONFIRMATION: 'Waiting for confirmation',
  NEEDS_CLARIFICATION: 'Needs one more detail',
  CONTEXT_SET: 'Context set',
  ERROR: 'Problem',
  IGNORED: 'Ignored (no inspection data)',
  CONFIRMED: 'Confirmed by voice',
  CANCELLED: 'Discarded',
};

const STATUS_TONE: Partial<Record<Heard['status'], string>> = {
  LOGGED: 'ok', CONFIRMED: 'ok', CONTEXT_SET: 'info', NEEDS_CONFIRMATION: 'warn', NEEDS_CLARIFICATION: 'warn', ERROR: 'bad', CANCELLED: 'muted', IGNORED: 'muted',
};

/** Transcript with the self-correction made visible: trigger amber, discarded red, replacement green. */
export function HeardLine({ heard }: { heard: Heard }) {
  return (
    <span className="tok-line">
      {heard.display.map((w, i) => {
        const kind = w.kind ?? (w.struck ? 'retracted' : 'normal');
        if (kind === 'retracted') return <s key={i} className="tok tok-retracted" title="Discarded by self-correction">{w.text}</s>;
        if (kind === 'trigger') return <span key={i} className="tok tok-trigger">{w.text}</span>;
        if (kind === 'committed') return <span key={i} className="tok tok-committed" title="Kept after the correction">{w.text}</span>;
        return <span key={i} className="tok">{w.text}</span>;
      })}
    </span>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="link-btn"
      onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); } catch { /* clipboard blocked */ } }}
    >
      {done ? <CheckIcon size={12} /> : <CopyIcon size={12} />} {done ? 'Copied' : label}
    </button>
  );
}

export function SidePanel() {
  const heard = useStore((s) => s.heard);
  const alerts = useStore((s) => s.alerts);
  const audit = useStore((s) => s.audit);
  const pending = useStore((s) => s.pending);
  const speechLog = useStore((s) => s.speechLog);
  const ctx = useStore((s) => s.ctx);
  const { clearAlerts, clearAudit, clearSpeechLog } = useStore.getState();

  // re-check the time window every 30 s so old audit cards drop off the panel on their own
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id); }, []);
  const recentAudit = audit.filter((a) => Date.parse(a.at) > Math.max(now, Date.now()) - AUDIT_PANEL_WINDOW_MS);
  const olderAudit = audit.length - recentAudit.length;

  return (
    <aside className="side" aria-label="Live parse, alerts and audit">
      <section className="card">
        <header className="card-head">
          <span className="card-title"><CpuIcon /> You said and parsed</span>
          {heard?.ms !== undefined && <span className="ms-badge" title="Parse time, no AI model">{heard.ms < 0.1 ? '<0.1' : heard.ms.toFixed(2)} ms</span>}
        </header>
        <div className="heard-box">
          {heard ? <HeardLine heard={heard} /> : (
            <span className="empty">
              Active: {ctx.machine ?? '—'} · {ctx.lot ?? '—'}. Hold the mic (or spacebar) and speak, or try a demo phrase.
            </span>
          )}
        </div>
        {heard?.chips?.length ? (
          <div className="chips">
            {heard.chips.map((c, i) => <span key={i} className={`chip ${c.tone ? `chip-${c.tone}` : ''}`}>{c.text}</span>)}
          </div>
        ) : null}
        {heard && (
          <div className={`status-line st-${STATUS_TONE[heard.status] ?? 'muted'}`}>
            <b>{STATUS_TEXT[heard.status]}</b>{heard.target ? ` → ${heard.target}` : ''}
            <div>{heard.message}</div>
          </div>
        )}
        {pending && <div className="status-line st-warn">Say <b>"haan"</b> to accept {pending.result.suggestion}, <b>"nahi"</b> to drop it, or say the right number.</div>}
      </section>

      {alerts.length > 0 && (
        <section className={`card card-${alerts[0].level}`}>
          <header className="card-head">
            <span className="card-title"><AlertIcon /> Shift-lead alert</span>
            <span className="head-actions">
              <CopyButton text={alerts[0].text} label="Copy for WhatsApp" />
              <button className="link-btn" onClick={clearAlerts} title="Dismiss all alerts">Clear</button>
            </span>
          </header>
          <p className="alert-text">{alerts[0].text}</p>
          {alerts.slice(1, 4).map((a) => (
            <p key={a.id} className="alert-older"><span className="mono">{a.at}</span> {a.text}</p>
          ))}
        </section>
      )}

      <section className="card">
        <header className="card-head">
          <span className="card-title"><ShieldIcon /> Audit sidecar (SHA-256)</span>
          <span className="head-actions">
            <span className="count-badge" title="Readings in the last 30 minutes / all saved">{recentAudit.length} recent · {audit.length} saved</span>
            {audit.length > 0 && (
              <button
                className="link-btn"
                title="Clear the audit trail saved in this browser"
                onClick={() => {
                  if (confirm('Clear the audit trail in this browser?\n\nIn real use the audit trail is kept permanently as proof each reading was taken live. Clear it only for demos or testing. Export to .xlsx first if you need it (the export includes an Audit trail sheet).')) {
                    audioClips.forEach((url) => URL.revokeObjectURL(url));
                    audioClips.clear();
                    clearAudit();
                  }
                }}
              >
                Clear
              </button>
            )}
          </span>
        </header>
        {recentAudit.length ? recentAudit.slice(0, 5).map((a) => {
          const url = audioClips.get(a.id);
          return (
            <div key={a.id} className="audit-item">
              <div className="audit-top"><span className="mono">{new Date(a.at).toTimeString().slice(0, 8)}</span><span>{a.record}</span></div>
              <div className="hash" title={a.hash}>{a.hashSource} sha256: {a.hash.slice(0, 16)}…</div>
              {url && <button className="link-btn" onClick={() => void new Audio(url).play()} aria-label="Play recorded audio"><PlayIcon /> Play clip</button>}
            </div>
          );
        }) : <p className="empty">Every logged reading gets a timestamp and a hash of the spoken audio: proof it was measured at the machine, not filled in at 5:30 PM.</p>}
        {olderAudit > 0 && (
          <p className="audit-note">{olderAudit} older {olderAudit === 1 ? 'entry is' : 'entries are'} hidden here but still saved, and included in the .xlsx export (Audit trail sheet).</p>
        )}
      </section>

      <section className="card">
        <header className="card-head">
          <span className="card-title" title="Entries disappear after 10 minutes"><WaveIcon /> Recent speech · last 10 min</span>
          {speechLog.length > 0 && <button className="link-btn" onClick={clearSpeechLog}>Clear</button>}
        </header>
        {speechLog.length ? speechLog.slice(0, 6).map((e, i) => (
          <div key={i} className="slog">
            <div className="raw">"{e.raw}"</div>
            <div className="st">{e.at} · {e.source} · {STATUS_TEXT[e.status]} · {e.message}</div>
          </div>
        )) : <p className="empty">Raw text from the speech recogniser shows here, so you can see what it heard.</p>}
      </section>
    </aside>
  );
}
