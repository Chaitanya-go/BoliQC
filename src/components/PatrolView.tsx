import { useMemo } from 'react';
import { isBlank, statusTone, useStore } from '../store';
import { padded } from './rows';

const VERDICT: Record<string, string> = { pass: 'PASS', rework: 'REWORK', reject: 'FAIL', confirm: 'CONFIRM?' };

/** Big-glance view, readable from two metres away on a shop-floor monitor. */
export function PatrolView() {
  const sheet = useStore((s) => s.sheets[s.templateId]);
  const alerts = useStore((s) => s.alerts);
  const rows = useMemo(() => padded(sheet).filter((r) => !isBlank(r) && r.cells.status), [sheet]);
  const last = rows[rows.length - 1];

  if (!last) {
    return (
      <section className="patrol">
        <div className="big"><div className="ctx">Patrol mode</div><div className="verdict">Waiting for the first reading…</div></div>
      </section>
    );
  }

  const tone = statusTone(last.cells.status);
  const recent = rows.slice(-4, -1).reverse();
  const sameDim = rows.filter((r) => r.cells.machine === last.cells.machine && r.cells.dimension === last.cells.dimension && r.cells.dev).slice(-4);
  const latestAlert = alerts[0];

  return (
    <section className="patrol" aria-live="polite">
      <div className={`big ${tone ? `tone-${tone}` : ''}`}>
        <div className="ctx">{last.cells.machine} · Lot {last.cells.lot}{last.cells.part ? ` · Part ${last.cells.part}` : ''}</div>
        <div className="ctx">{last.cells.dimension}{last.cells.spec && last.cells.spec !== '—' ? ` · ${last.cells.spec}` : ''}</div>
        <div className="val">{last.cells.actual}</div>
        <div className="verdict">{VERDICT[tone] ?? last.cells.status}{last.cells.dev ? ` · ${last.cells.dev} mm` : ''}</div>
      </div>
      <div className="recent">
        {recent.map((r) => {
          const t = statusTone(r.cells.status);
          return (
            <div key={r.id} className={`item ${t ? `tone-${t}` : ''}`}>
              <span><span className="mono">{r.cells.actual}</span> · {r.cells.dimension}</span>
              <span>{VERDICT[t] ?? r.cells.status}</span>
            </div>
          );
        })}
        {sameDim.length >= 2 && (
          <div className="trend">
            <div className="muted small">{last.cells.dimension} trend on {last.cells.machine}</div>
            <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>{sameDim.map((r) => r.cells.dev).join(' → ')}</div>
          </div>
        )}
        {latestAlert && <div className={`alert ${latestAlert.level}`} style={{ fontSize: 16 }}>{latestAlert.text}</div>}
      </div>
    </section>
  );
}
