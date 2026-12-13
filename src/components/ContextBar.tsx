import { currentColumns, useStore } from '../store';

const MISSING_TEXT: Record<string, string> = {
  machine: 'machine number', lot: 'lot number', value: 'the reading', dimension: 'the dimension (bore, OD, length)',
};

/**
 * Who is inspecting what, right now. Set once by voice ("machine teen, batch 409")
 * or typed here; every reading after that uses it until it changes.
 */
export function ContextBar() {
  const ctx = useStore((s) => s.ctx);
  const draft = useStore((s) => s.draft);
  const setCtx = useStore.getState().setCtx;
  const ownCols = useStore((s) => currentColumns(s)).filter((c) => !c.field && c.label.trim());

  return (
    <div className="ctxbar" aria-label="Current patrol context">
      <label>Inspector<input value={ctx.inspector ?? ''} placeholder="Name" onChange={(e) => setCtx({ inspector: e.target.value })} /></label>
      <label>Machine<input value={ctx.machine ?? ''} placeholder="CNC-03" onChange={(e) => setCtx({ machine: e.target.value.toUpperCase() || undefined })} /></label>
      <label>Lot<input value={ctx.lot ?? ''} placeholder="B409" onChange={(e) => setCtx({ lot: e.target.value.toUpperCase() || undefined })} /></label>
      {ownCols.map((c) => (
        <label key={c.id}>{c.label}<input value={ctx.custom?.[c.id] ?? ''} placeholder="—" onChange={(e) => setCtx({ custom: { ...(ctx.custom ?? {}), [c.id]: e.target.value } })} /></label>
      ))}
      <label>Part<input value={ctx.part ?? ''} placeholder="—" inputMode="numeric" onChange={(e) => setCtx({ part: e.target.value ? Number(e.target.value) || undefined : undefined })} /></label>
      {draft?.missing && (
        <span className="waiting">Waiting for {MISSING_TEXT[draft.missing]} — say just that</span>
      )}
    </div>
  );
}
