import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { defaultFactoryDimensions, getTemplate, slugKey, type DimKind, type FactoryDimension } from '../engine';
import { PlusIcon, TrashIcon } from './Icons';

/** Form row: numbers kept as text while typing so "0." and "" are allowed. */
interface Draft { key: string; label: string; words: string; nominal: string; tol: string; unit: string; kind: DimKind }

const toDraft = (d: FactoryDimension): Draft => ({
  key: d.key, label: d.label, words: d.words.join(', '),
  nominal: d.nominal === null ? '' : String(d.nominal), tol: d.tol === null ? '' : String(d.tol), unit: d.unit, kind: d.kind,
});

const num = (s: string): number | null => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));

function toDims(rows: Draft[]): FactoryDimension[] {
  const used = new Set<string>();
  return rows
    .filter((r) => r.label.trim())
    .map((r) => {
      let key = r.key || slugKey(r.label);
      while (used.has(key)) key = `${key}-2`;
      used.add(key);
      return {
        key, label: r.label.trim(),
        words: r.words.split(',').map((w) => w.trim()).filter(Boolean),
        nominal: num(r.nominal), tol: num(r.tol), unit: r.unit.trim(), kind: r.kind,
      };
    });
}

/**
 * Per-factory dimension list: the features this shop checks, the words its inspectors say for
 * them, and (optionally) the drawing spec used to double-check the inspector's result.
 */
export function DimensionsEditor({ onClose }: { onClose: () => void }) {
  const templateId = useStore((s) => s.templateId);
  const saved = useStore((s) => s.dims[s.templateId]);
  const setDims = useStore((s) => s.setDims);
  const [rows, setRows] = useState<Draft[]>(() => (saved ?? defaultFactoryDimensions(templateId)).map(toDraft));
  const dialog = useRef<HTMLDialogElement>(null);
  const template = getTemplate(templateId);

  useEffect(() => { dialog.current?.showModal(); }, []);

  const edit = (i: number, patch: Partial<Draft>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const add = () => setRows((r) => [...r, { key: '', label: '', words: '', nominal: '', tol: '', unit: 'mm', kind: 'external' }]);
  const save = () => { setDims(templateId, toDims(rows)); onClose(); };
  const reset = () => { if (confirm('Go back to the built-in dimensions for this template? Your own are removed.')) { setDims(templateId, null); onClose(); } };

  return (
    <dialog ref={dialog} className="dims-dialog" onClose={onClose} aria-labelledby="dims-title">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <header className="dims-head">
          <div>
            <h2 id="dims-title">Dimensions · {template.name}</h2>
            <p className="muted small">
              List what your shop checks and the words your inspectors say for it. Nominal and ± are optional: with them,
              BoliQC double-checks the inspector's PASS / FAIL against the drawing. Anything not listed still works: say
              its name before the number ("keyway 8.02 pass") and it is logged under that name.
            </p>
          </div>
        </header>

        <div className="dims-table-wrap">
          <table className="dims-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Other words people say <span className="muted">(comma separated)</span></th>
                <th>Nominal</th>
                <th>± Tol</th>
                <th>Unit</th>
                <th title="Which way a part can still be saved by rework">Type</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td><input aria-label="Name" value={r.label} placeholder="e.g. Keyway" onChange={(e) => edit(i, { label: e.target.value })} /></td>
                  <td><input aria-label="Other words" value={r.words} placeholder={r.label ? 'optional' : 'e.g. key way, chabi'} onChange={(e) => edit(i, { words: e.target.value })} /></td>
                  <td><input aria-label="Nominal" className="num" inputMode="decimal" value={r.nominal} placeholder="—" onChange={(e) => edit(i, { nominal: e.target.value })} /></td>
                  <td><input aria-label="Tolerance" className="num" inputMode="decimal" value={r.tol} placeholder="—" onChange={(e) => edit(i, { tol: e.target.value })} /></td>
                  <td><input aria-label="Unit" className="unit" value={r.unit} onChange={(e) => edit(i, { unit: e.target.value })} /></td>
                  <td>
                    <select aria-label="Type" value={r.kind} onChange={(e) => edit(i, { kind: e.target.value as DimKind })}>
                      <option value="external">Outside (OD, length)</option>
                      <option value="internal">Inside (bore, depth)</option>
                      <option value="neutral">Neither (hardness…)</option>
                    </select>
                  </td>
                  <td><button type="button" className="ghost danger" aria-label={`Remove ${r.label || 'row'}`} onClick={() => setRows((x) => x.filter((_, k) => k !== i))}><TrashIcon /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <footer className="dims-foot">
          <button type="button" className="ghost" onClick={add}><PlusIcon /> Dimension</button>
          <button type="button" className="ghost" onClick={reset}>Reset to built-in</button>
          <span className="spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Save</button>
        </footer>
      </form>
    </dialog>
  );
}
