import { useMemo, useState } from 'react';
import { currentColumns, isBlank, statusTone, useStore, type Column } from '../store';
import { getTemplate } from '../engine';
import { PlusIcon, RulerIcon, TableIcon, TrashIcon } from './Icons';
import { DimensionsEditor } from './DimensionsEditor';
import { padded } from './rows';
import { ContextBar } from './ContextBar';

const NUMERIC = new Set(['actual', 'dev', 'part']);

export function Grid() {
  const sheet = useStore((s) => s.sheets[s.templateId]);
  const colState = useStore((s) => s.columns);
  const templateId = useStore((s) => s.templateId);
  const cursor = useStore((s) => s.cursor);
  const { setCursor, editCell, addRow, deleteRow, clearSheet, addColumn, renameColumn, deleteColumn, resetColumns } = useStore.getState();
  const rows = useMemo(() => padded(sheet), [sheet]);
  const columns = currentColumns({ columns: colState, templateId });
  useStore((s) => s.dims); // re-render when the factory edits its dimensions
  const [editDims, setEditDims] = useState(false);
  const { moveColumn } = useStore.getState();
  // column being dragged by its ⋮⋮ grip, and where it would land
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; side: 'before' | 'after' } | null>(null);
  const dropColumn = (id: string, targetId: string, side: 'before' | 'after') => {
    if (id === targetId) return;
    const rest = columns.filter((c) => c.id !== id);
    const at = rest.findIndex((c) => c.id === targetId);
    moveColumn(id, side === 'before' ? at : at + 1);
  };
  const template = getTemplate(templateId);
  const filled = rows.filter((r) => !isBlank(r)).length;
  const fileName = `${template.short}_Inspection_Log_${new Date().toISOString().slice(0, 10)}`;

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowUp' ? r - 1 : r + 1;
      const el = document.querySelector<HTMLInputElement>(`[data-cell="${next}-${c}"]`);
      el?.focus();
      if (el) setCursor(next);
    }
  };

  const removeColumn = (col: Column) => {
    const hasData = rows.some((r) => r.cells[col.id]);
    if (hasData && !confirm(`Delete the "${col.label}" column and the values in it?`)) return;
    deleteColumn(col.id);
  };

  return (
    <section className="sheet-area" aria-label="Inspection sheet">
      <ContextBar />
      <div className="sheet-card">
      <div className="sheet-tools">
        {editDims && <DimensionsEditor onClose={() => setEditDims(false)} />}
        <span className="file-name"><TableIcon /> {fileName}.xlsx</span>
        <span className="muted small">{filled} {filled === 1 ? 'reading' : 'readings'} · click any cell or column name to edit</span>
        <span className="spacer" />
        <button className="ghost" onClick={addRow} aria-label="Add row below the cursor" title="Add row below the cursor"><PlusIcon /> Row</button>
        <button className="ghost" onClick={deleteRow} aria-label="Delete the cursor row" title="Delete the cursor row"><TrashIcon /> Row</button>
        <button className="ghost" onClick={() => setEditDims(true)} title="What your shop checks, the words inspectors say, and the specs"><RulerIcon /> Dimensions</button>
        <button className="ghost" onClick={() => addColumn()} aria-label="Add column" title="Add a custom column"><PlusIcon /> Column</button>
        <button className="ghost" onClick={() => { if (confirm('Restore the default columns? Custom columns are removed.')) resetColumns(); }}>Reset columns</button>
        <button className="ghost danger" onClick={() => { if (confirm('Clear every row in this sheet? This cannot be undone.')) clearSheet(); }} title="Clear the rows of this sheet only">Clear</button>      </div>
      <div className="grid-wrap">
        <table className="grid">
          <colgroup>
            <col style={{ width: 40 }} />
            {columns.map((c) => <col key={c.id} style={{ width: c.width }} />)}
          </colgroup>
          <thead>
            <tr>
              <th className="rowhead">#</th>
              {columns.map((c, ci) => (
                <th
                  key={c.id}
                  className={[c.field ? '' : 'custom', dragId === c.id ? 'dragging' : '', drop?.id === c.id && dragId !== c.id ? `drop-${drop.side}` : ''].join(' ')}
                  title={c.field ? 'Filled by voice. Click to rename. Drag ⋮⋮ to move.' : `Custom column. Fill by hand, or say "${c.label} <value>". Drag ⋮⋮ to move.`}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    const box = e.currentTarget.getBoundingClientRect();
                    const side = e.clientX < box.left + box.width / 2 ? 'before' : 'after';
                    if (drop?.id !== c.id || drop.side !== side) setDrop({ id: c.id, side });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId && drop) dropColumn(dragId, drop.id, drop.side);
                    setDragId(null); setDrop(null);
                  }}
                >
                  <div className="th-inner">
                    <span
                      className="th-grip"
                      draggable
                      aria-hidden
                      onDragStart={(e) => { setDragId(c.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.label); const th = e.currentTarget.closest('th'); if (th) e.dataTransfer.setDragImage(th, 12, 17); }}
                      onDragEnd={() => { setDragId(null); setDrop(null); }}
                    >⋮⋮</span>
                    <input
                      className="th-label"
                      aria-label={`Column name ${c.label}. Alt plus arrow keys move it.`}
                      value={c.label}
                      onChange={(e) => renameColumn(c.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
                        e.preventDefault();
                        moveColumn(c.id, ci + (e.key === 'ArrowLeft' ? -1 : 1));
                        requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`th input[aria-label^="Column name ${CSS.escape(c.label)}."]`)?.focus());
                      }}
                    />
                    <button className="th-del" aria-label={`Delete column ${c.label}`} onClick={() => removeColumn(c)}>×</button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => {
              const tone = statusTone(row.cells.status);
              return (
                <tr key={row.id + (row.injectedAt ?? '')} className={ri === cursor ? 'cursor' : ''}>
                  <td className="rowhead" onClick={() => setCursor(ri)} title="Put the voice cursor on this row">{ri + 1}</td>
                  {columns.map((c, ci) => {
                    const cls = [
                      NUMERIC.has(c.field ?? '') ? 'num' : '',
                      c.field === 'status' ? 'status-cell' : '',
                      c.field === 'status' && tone ? `tone-${tone}` : '',
                      c.field === 'status' && (row.cells.note ?? '').includes('Spec check') ? 'spec-flag' : '',
                      c.field === 'actual' && tone === 'confirm' ? 'tone-confirm' : '',
                      row.injectedAt && Date.now() - row.injectedAt < 3000 ? 'typed' : '',
                    ].join(' ');
                    return (
                      <td key={c.id} className={cls}>
                        <input
                          data-cell={`${ri}-${ci}`}
                          aria-label={`${c.label} row ${ri + 1}`}
                          value={row.cells[c.id] ?? ''}
                          placeholder={ri === cursor && ci === 0 && isBlank(row) ? 'Next voice entry lands here…' : undefined}
                          style={row.injectedAt ? { animationDelay: `${ci * 55}ms` } : undefined}
                          onFocus={() => setCursor(ri)}
                          onChange={(e) => editCell(ri, c.id, e.target.value)}
                          onKeyDown={(e) => onKey(e, ri, ci)}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>
      <p className="muted small" style={{ marginTop: 8 }}>
        Voice fills the highlighted row and moves down. Click any cell or column name to edit it; drag ⋮⋮ to move a column; × deletes it. Custom columns fill by voice too: add "Operator" and say "operator Ramesh"; every row after that carries it, like Inspector.
      </p>
    </section>
  );
}
