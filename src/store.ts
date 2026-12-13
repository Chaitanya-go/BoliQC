// One shared store for every view (Desk, Patrol, Voice pill). Auto-saves to the browser.

import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import type { Context, Disposition, DisplayWord, Draft, InspectionRecord, InspectionResult } from './engine';
import { setFactoryDimensions, type FactoryDimension } from './engine';

/** Fields the voice engine knows how to fill. A column linked to a field gets filled by voice. */
export type Field = 'time' | 'inspector' | 'machine' | 'lot' | 'part' | 'dimension' | 'spec' | 'actual' | 'dev' | 'status' | 'note';

export interface Column { id: string; label: string; width: number; field?: Field }

export const DEFAULT_COLUMNS: Column[] = [
  { id: 'time', field: 'time', label: 'Time', width: 74 },
  { id: 'inspector', field: 'inspector', label: 'Inspector', width: 104 },
  { id: 'machine', field: 'machine', label: 'Machine', width: 100 },
  { id: 'lot', field: 'lot', label: 'Lot', width: 76 },
  { id: 'part', field: 'part', label: 'Part', width: 66 },
  { id: 'dimension', field: 'dimension', label: 'Dimension', width: 112 },
  { id: 'spec', field: 'spec', label: 'Spec', width: 130 },
  { id: 'actual', field: 'actual', label: 'Actual', width: 84 },
  { id: 'dev', field: 'dev', label: 'Dev', width: 74 },
  { id: 'status', field: 'status', label: 'Status', width: 112 },
  { id: 'note', field: 'note', label: 'Note', width: 190 },
];

/** Cells are keyed by column id. Built-in fields always use their field name as id. */
export type Cells = Record<string, string>;

export interface Row { id: string; cells: Cells; injectedAt?: number; source?: 'voice' | 'demo' | 'manual' }

export interface Alert { id: string; at: string; level: 'danger' | 'warning'; text: string }

export interface AuditEntry {
  id: string; rowId: string; at: string; transcript: string;
  hash: string; hashSource: 'audio' | 'text'; record: string;
}

export type HeardStatus = InspectionResult['status'] | 'CONFIRMED' | 'CANCELLED' | 'ERROR';

export interface Chip { text: string; tone?: 'value' | 'pass' | 'rework' | 'reject' | 'confirm' | 'defect' }

export interface Heard {
  display: DisplayWord[];
  status: HeardStatus;
  message: string;
  target?: string;
  ms?: number;
  /** What was understood, as little labels: CNC-03 · B409 · Bore Ø · 42.03 mm · PASS */
  chips?: Chip[];
}

export interface SpeechLogEntry { at: string; ts?: number; raw: string; source: Row['source']; status: HeardStatus; message: string }

/** Recent speech is a short-term helper: entries disappear after this long. */
export const SPEECH_LOG_TTL_MS = 10 * 60 * 1000;
/** The audit panel shows this window; older entries stay saved and in the .xlsx export. */
export const AUDIT_PANEL_WINDOW_MS = 30 * 60 * 1000;

export interface Pending { result: InspectionResult; rowId: string }

export interface SarvamUsage { day: string; seconds: number; lines: number }
/** Local date, YYYY-MM-DD. */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Sarvam's published rate is ₹30 per hour of audio; GST (18 %) on top. An estimate: the Sarvam dashboard is the bill. */
export const SARVAM_RUPEES_PER_MIN = (30 / 60) * 1.18;

export interface PatrolContext extends Context {
  inspector?: string;
  /** Values for the shop's own columns ("operator Suresh"), by column id. Like Inspector, every new row carries them. */
  custom?: Record<string, string>;
}

type View = 'desk' | 'patrol';

interface State {
  templateId: string;
  sheets: Record<string, Row[]>;
  columns: Record<string, Column[]>;
  cursor: number;
  view: View;
  lang: 'en-IN' | 'hi-IN';
  /** Speech engine the inspector picked. Sarvam needs the server's key; Chrome is the fallback. */
  engine: 'sarvam' | 'chrome';
  /** Does this server have a Sarvam key? null = not checked yet. Not saved. */
  sttReady: boolean | null;
  /** Sarvam failed during this session, so Chrome is standing in. Not saved. */
  sttFallback: string | null;
  /** Audio sent to Sarvam today (what it bills on). Resets at midnight. */
  sarvamUsage: SarvamUsage;
  ctx: PatrolContext;
  draft: Draft | null;
  alerts: Alert[];
  audit: AuditEntry[];
  speechLog: SpeechLogEntry[];
  heard: Heard | null;
  pending: Pending | null;
  savedAt: number | null;
  listenState: 'idle' | 'hold' | 'locked';
  sheetsLink: { installed: boolean; lastDelivered?: boolean; lastAt?: number };
  /** Light by default: easier to read under bright shop lighting. "auto" follows the computer's setting. */
  theme: 'light' | 'dark' | 'auto';
  /** Spoken questions ("Reading confirm karo…"). Off = question tone + on-screen text only. */
  voicePrompts: boolean;
  /** The factory's own dimensions per template (Dimensions editor). Missing = built-in specs. */
  dims: Record<string, FactoryDimension[]>;
  setDims: (templateId: string, list: FactoryDimension[] | null) => void;

  setTheme: (t: State['theme']) => void;
  setVoicePrompts: (on: boolean) => void;

  setListenState: (s: State['listenState']) => void;
  setSheetsLink: (s: State['sheetsLink']) => void;

  setTemplate: (id: string) => void;
  setView: (v: View) => void;
  setLang: (l: State['lang']) => void;
  setEngine: (e: State['engine']) => void;
  setSttReady: (ready: boolean) => void;
  setSttFallback: (reason: string | null) => void;
  addSarvamUsage: (seconds: number) => void;
  setCursor: (i: number) => void;
  setCtx: (patch: Partial<PatrolContext>) => void;
  setDraft: (d: Draft | null) => void;
  editCell: (rowIndex: number, colId: string, value: string) => void;
  addRow: () => void;
  deleteRow: () => void;
  clearSheet: () => void;
  addColumn: (afterId?: string) => void;
  /** Put a column at a new position (index in the list without it). Exports follow the new order. */
  moveColumn: (id: string, to: number) => void;
  renameColumn: (id: string, label: string) => void;
  deleteColumn: (id: string) => void;
  resetColumns: () => void;
  injectRecord: (rec: InspectionRecord, source: Row['source'], provisional?: boolean, extra?: Cells) => { rowId: string; rowNumber: number };
  replaceRow: (rowId: string, rec: InspectionRecord) => void;
  removeRow: (rowId: string) => void;
  setHeard: (h: Heard | null) => void;
  logSpeech: (e: Omit<SpeechLogEntry, 'at'>) => void;
  setPending: (p: Pending | null) => void;
  addAlert: (a: Omit<Alert, 'id' | 'at'>) => void;
  addAudit: (a: Omit<AuditEntry, 'id' | 'at'>) => void;
  clearSpeechLog: () => void;
  clearAlerts: () => void;
  clearAudit: () => void;
  /** Drop Recent speech entries older than SPEECH_LOG_TTL_MS. Rows and the audit trail are never auto-cleared. */
  pruneSpeechLog: () => void;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const MIN_EMPTY_ROWS = 4;

export const emptyCells = (): Cells => ({});
const blankRow = (): Row => ({ id: uid(), cells: emptyCells() });
export const isBlank = (r: Row) => Object.values(r.cells).every((v) => !v);

function padRows(rows: Row[]): Row[] {
  let trailing = 0;
  for (let i = rows.length - 1; i >= 0 && isBlank(rows[i]); i--) trailing++;
  const out = [...rows];
  while (trailing++ < MIN_EMPTY_ROWS) out.push(blankRow());
  return out;
}

export function recordToCells(rec: InspectionRecord, provisional = false, inspector = ''): Cells {
  const dev = rec.deviation === null || provisional ? '' : `${rec.deviation > 0 ? '+' : ''}${rec.deviation.toFixed(Math.max(2, (rec.actual.split('.')[1] ?? '').length))}`;
  return {
    time: new Date().toTimeString().slice(0, 5),
    inspector,
    machine: rec.machine, lot: rec.lot, part: rec.part, dimension: rec.dimension,
    spec: rec.spec, actual: rec.actual, dev,
    // blank when the inspector said no result and there is no spec to check against
    status: provisional ? 'CONFIRM?' : rec.disposition ? `${rec.disposition}${rec.auto ? ' (auto)' : ''}` : '',
    note: rec.note,
  };
}

export function statusTone(status: string | undefined): 'pass' | 'rework' | 'reject' | 'confirm' | '' {
  const s = (status ?? '').trim().toUpperCase().replace(/\s*\(AUTO\)$/, '');
  if (s === 'PASS' || s === 'OK') return 'pass';
  if (s === 'REWORK') return 'rework';
  if (s === 'FAIL' || s === 'REJECT' || s === 'SCRAP' || s === 'NG') return 'reject';
  if (s.startsWith('CONFIRM')) return 'confirm';
  return '';
}

// localStorage can throw (private mode, blocked storage): fall back to memory so the app still works.
const memory = new Map<string, string>();
const safeStorage: StateStorage = {
  getItem: (k) => { try { return localStorage.getItem(k); } catch { return memory.get(k) ?? null; } },
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { memory.set(k, v); } },
  removeItem: (k) => { try { localStorage.removeItem(k); } catch { memory.delete(k); } },
};

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const updateRows = (fn: (rows: Row[]) => Row[]) =>
        set((s) => ({ sheets: { ...s.sheets, [s.templateId]: padRows(fn(padRows(s.sheets[s.templateId] ?? []))) }, savedAt: Date.now() }));
      const updateCols = (fn: (cols: Column[]) => Column[]) =>
        set((s) => ({ columns: { ...s.columns, [s.templateId]: fn(s.columns[s.templateId] ?? DEFAULT_COLUMNS) }, savedAt: Date.now() }));

      return {
        templateId: 'inprocess',
        sheets: {},
        columns: {},
        cursor: 0,
        view: 'desk',
        lang: 'en-IN',
        engine: 'sarvam',
        sttReady: null,
        sttFallback: null,
        sarvamUsage: { day: today(), seconds: 0, lines: 0 },
        ctx: {},
        draft: null,
        alerts: [],
        audit: [],
        speechLog: [],
        heard: null,
        pending: null,
        savedAt: null,
        listenState: 'idle',
        sheetsLink: { installed: false },
        theme: 'light',
        voicePrompts: true,
        dims: {},

        setDims: (templateId, list) => set((s) => {
          const dims = { ...s.dims };
          if (list) dims[templateId] = list; else delete dims[templateId];
          return { dims, savedAt: Date.now() };
        }),
        setTheme: (theme) => set({ theme }),
        setVoicePrompts: (voicePrompts) => set({ voicePrompts }),
        setListenState: (listenState) => set({ listenState }),
        setSheetsLink: (sheetsLink) => set({ sheetsLink }),
        setTemplate: (id) => set((s) => {
          const rows = padRows(s.sheets[id] ?? []);
          // keep the cursor on reload; when switching template, put it on the first empty row
          const firstEmpty = Math.max(0, rows.findIndex((r) => isBlank(r)));
          const cursor = id === s.templateId ? s.cursor : firstEmpty;
          return { templateId: id, cursor, pending: id === s.templateId ? s.pending : null, draft: null, sheets: { ...s.sheets, [id]: rows } };
        }),
        setView: (view) => set({ view }),
        setLang: (lang) => set({ lang }),
        // picking an engine again also clears a fallback, so Sarvam is retried
        setEngine: (engine) => set({ engine, sttFallback: null }),
        setSttReady: (sttReady) => set({ sttReady }),
        setSttFallback: (sttFallback) => set({ sttFallback }),
        addSarvamUsage: (seconds) => set((st) => {
          const u = st.sarvamUsage.day === today() ? st.sarvamUsage : { day: today(), seconds: 0, lines: 0 };
          return { sarvamUsage: { day: u.day, seconds: u.seconds + seconds, lines: u.lines + 1 } };
        }),
        setCursor: (cursor) => set({ cursor }),
        setCtx: (patch) => set((s) => ({ ctx: { ...s.ctx, ...patch }, savedAt: Date.now() })),
        setDraft: (draft) => set({ draft }),
        editCell: (rowIndex, colId, value) =>
          updateRows((rows) => rows.map((r, i) => (i === rowIndex ? { ...r, cells: { ...r.cells, [colId]: value }, source: r.source ?? 'manual' } : r))),
        addRow: () => updateRows((rows) => { const c = get().cursor; const out = [...rows]; out.splice(c + 1, 0, blankRow()); return out; }),
        deleteRow: () => {
          const c = get().cursor;
          updateRows((rows) => rows.filter((_, i) => i !== c));
          set((s) => ({ cursor: Math.max(0, Math.min(c, (s.sheets[s.templateId]?.length ?? 1) - 1)) }));
        },
        clearSheet: () => { updateRows(() => []); set({ cursor: 0, pending: null, draft: null }); },

        addColumn: (afterId) => updateCols((cols) => {
          const n = cols.filter((c) => !c.field).length + 1;
          const col: Column = { id: `c_${uid()}`, label: `Column ${n}`, width: 110 };
          const at = afterId ? cols.findIndex((c) => c.id === afterId) + 1 : cols.length;
          const out = [...cols];
          out.splice(at || cols.length, 0, col);
          return out;
        }),
        moveColumn: (id, to) => updateCols((cols) => {
          const from = cols.findIndex((c) => c.id === id);
          if (from === -1) return cols;
          const out = [...cols];
          const [col] = out.splice(from, 1);
          out.splice(Math.max(0, Math.min(to, out.length)), 0, col);
          return out;
        }),
        renameColumn: (id, label) => updateCols((cols) => cols.map((c) => (c.id === id ? { ...c, label } : c))),
        deleteColumn: (id) => updateCols((cols) => (cols.length > 1 ? cols.filter((c) => c.id !== id) : cols)),
        resetColumns: () => updateCols(() => DEFAULT_COLUMNS),

        injectRecord: (rec, source, provisional = false, extra = {}) => {
          const rows = padRows(get().sheets[get().templateId] ?? []);
          let idx = rows.findIndex((r, i) => i >= get().cursor && isBlank(r));
          if (idx === -1) idx = rows.length;
          const colIds = new Set(currentColumns(get()).map((c) => c.id));
          const remembered = Object.fromEntries(Object.entries(get().ctx.custom ?? {}).filter(([id, v]) => v && colIds.has(id)));
          const row: Row = { id: uid(), cells: { ...recordToCells(rec, provisional, get().ctx.inspector ?? ''), ...remembered, ...extra }, injectedAt: Date.now(), source };
          const next = [...rows];
          next[idx] = row;
          set((s) => ({ sheets: { ...s.sheets, [s.templateId]: padRows(next) }, cursor: idx + 1, savedAt: Date.now() }));
          return { rowId: row.id, rowNumber: idx + 1 };
        },
        replaceRow: (rowId, rec) =>
          updateRows((rows) => rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, ...recordToCells(rec, false, r.cells.inspector ?? '') }, injectedAt: Date.now() } : r))),
        removeRow: (rowId) => {
          // a discarded provisional row is freed, and the voice cursor goes back to it so no gap is left
          const idx = (get().sheets[get().templateId] ?? []).findIndex((r) => r.id === rowId);
          updateRows((rows) => rows.map((r) => (r.id === rowId ? blankRow() : r)));
          if (idx !== -1 && idx < get().cursor) set({ cursor: idx });
        },

        setHeard: (heard) => set({ heard }),
        logSpeech: (e) => set((s) => ({ speechLog: [{ ...e, at: new Date().toTimeString().slice(0, 8), ts: Date.now() }, ...s.speechLog].slice(0, 25) })),
        pruneSpeechLog: () => {
          const cutoff = Date.now() - SPEECH_LOG_TTL_MS;
          const s = get();
          const kept = s.speechLog.filter((e) => (e.ts ?? 0) > cutoff);
          if (kept.length !== s.speechLog.length) set({ speechLog: kept });
        },
        setPending: (pending) => set({ pending }),
        addAlert: (a) => set((s) => ({ alerts: [{ ...a, id: uid(), at: new Date().toTimeString().slice(0, 5) }, ...s.alerts].slice(0, 30) })),
        addAudit: (a) => set((s) => ({ audit: [{ ...a, id: uid(), at: new Date().toISOString() }, ...s.audit].slice(0, 500), savedAt: Date.now() })),
        clearSpeechLog: () => set({ speechLog: [], savedAt: Date.now() }),
        clearAlerts: () => set({ alerts: [], savedAt: Date.now() }),
        clearAudit: () => set({ audit: [], savedAt: Date.now() }),
      };
    },
    {
      name: 'boliqc-v2',
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({
        templateId: s.templateId, sheets: s.sheets, columns: s.columns, cursor: s.cursor, view: s.view, lang: s.lang, engine: s.engine, sarvamUsage: s.sarvamUsage,
        ctx: s.ctx, alerts: s.alerts, audit: s.audit, savedAt: s.savedAt, speechLog: s.speechLog, heard: s.heard, theme: s.theme, voicePrompts: s.voicePrompts, dims: s.dims,
      }),
    },
  ),
);

// keep the parser's dimension list in step with the editor (and with what was saved last time)
setFactoryDimensions(useStore.getState().dims);
useStore.subscribe((s, prev) => { if (s.dims !== prev.dims) setFactoryDimensions(s.dims); });

export function currentRows(s: Pick<State, 'sheets' | 'templateId'>): Row[] {
  return padRows(s.sheets[s.templateId] ?? []);
}

export function currentColumns(s: Pick<State, 'columns' | 'templateId'>): Column[] {
  return s.columns[s.templateId] ?? DEFAULT_COLUMNS;
}

export type { Disposition };
