// Inspection templates: which dimensions are checked and their drawing specs.
// Specs are only used to CHECK the inspector's result and to fill Status when he says none.
// kind tells the spec check which way a part can still be saved:
//   external (OD, length): oversize can be machined down -> REWORK, undersize -> FAIL
//   internal (bore, depth): undersize can be opened up    -> REWORK, oversize  -> FAIL

export type DimKind = 'external' | 'internal' | 'neutral';

export interface DimensionSpec { key: string; label: string; nominal: number; tol: number; unit: string; kind: DimKind }

export interface Template {
  id: string;
  name: string;
  short: string;
  description: string;
  specs: DimensionSpec[];
  visual: boolean; // accepts visual defects (scratch, dent, burr...)
}

export const TEMPLATES: Template[] = [
  {
    id: 'inprocess',
    name: 'In-process CNC patrol',
    short: 'Patrol',
    description: 'Hourly patrol checks beside running CNC machines',
    visual: false,
    specs: [
      { key: 'bore', label: 'Bore Ø', nominal: 42.0, tol: 0.05, unit: 'mm', kind: 'internal' },
      { key: 'od', label: 'OD', nominal: 56.0, tol: 0.05, unit: 'mm', kind: 'external' },
      { key: 'length', label: 'Length', nominal: 120.0, tol: 0.1, unit: 'mm', kind: 'external' },
      { key: 'depth', label: 'Depth', nominal: 15.0, tol: 0.05, unit: 'mm', kind: 'internal' },
    ],
  },
  {
    id: 'pdi',
    name: 'Final visual PDI',
    short: 'PDI',
    description: 'Pre-dispatch inspection: visual defects and key dimensions',
    visual: true,
    specs: [
      { key: 'od', label: 'OD', nominal: 56.0, tol: 0.05, unit: 'mm', kind: 'external' },
      { key: 'length', label: 'Length', nominal: 120.0, tol: 0.1, unit: 'mm', kind: 'external' },
    ],
  },
  {
    id: 'iqc',
    name: 'Incoming IQC',
    short: 'IQC',
    description: 'Incoming raw-material bar checks',
    visual: true,
    specs: [
      { key: 'od', label: 'OD', nominal: 60.0, tol: 0.1, unit: 'mm', kind: 'external' },
      { key: 'length', label: 'Length', nominal: 500.0, tol: 1.0, unit: 'mm', kind: 'external' },
      { key: 'hardness', label: 'Hardness', nominal: 220, tol: 20, unit: 'HB', kind: 'neutral' },
    ],
  },
];

// ── factory-defined dimensions ──────────────────────────────────────────────
// Every factory checks different features (keyway, PCD, thread pitch…). The Dimensions editor
// lets them list their own, with the words their inspectors actually say and an optional spec.

/** One row of the Dimensions editor. nominal/tol may be empty: then it is logged without a spec check. */
export interface FactoryDimension {
  key: string;
  label: string;
  /** what inspectors say for it, e.g. ["keyway", "key way", "chabi"] */
  words: string[];
  nominal: number | null;
  tol: number | null;
  unit: string;
  kind: DimKind;
}

let factory: Record<string, FactoryDimension[]> = {};
let version = 0;

/** Replace the factory's dimension lists (one per template). Called by the app store. */
export function setFactoryDimensions(byTemplate: Record<string, FactoryDimension[]>) {
  factory = byTemplate ?? {};
  version++;
}
/** Bumps whenever the factory lists change (lets the parser cache its phrase list). */
export function factoryVersion(): number { return version; }

/** All factory words across templates: [phrase, key]. */
export function factoryPhrases(): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const list of Object.values(factory)) for (const d of list) {
    for (const w of [d.label, ...d.words]) {
      const p = w.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (p) out.push([p, d.key]);
    }
  }
  return out;
}

export function factoryLabel(key: string): string | undefined {
  for (const list of Object.values(factory)) { const d = list.find((x) => x.key === key); if (d) return d.label; }
  return undefined;
}

export function factoryUnit(key: string): string | undefined {
  for (const list of Object.values(factory)) { const d = list.find((x) => x.key === key); if (d) return d.unit; }
  return undefined;
}

/** The built-in specs of a template as editable rows (the editor's starting point). */
export function defaultFactoryDimensions(templateId: string): FactoryDimension[] {
  const t = TEMPLATES.find((x) => x.id === templateId) ?? TEMPLATES[0];
  return t.specs.map((s) => ({ key: s.key, label: s.label, words: [], nominal: s.nominal, tol: s.tol, unit: s.unit, kind: s.kind }));
}

export function slugKey(label: string): string {
  return label.toLowerCase().replace(/ø/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'dim';
}

export function getTemplate(id: string): Template {
  const t = TEMPLATES.find((x) => x.id === id) ?? TEMPLATES[0];
  const own = factory[t.id];
  if (!own) return t;
  const specs = own
    .filter((d) => d.nominal !== null && d.tol !== null && Number.isFinite(d.nominal) && Number.isFinite(d.tol))
    .map((d): DimensionSpec => ({ key: d.key, label: d.label, nominal: d.nominal!, tol: d.tol!, unit: d.unit || 'mm', kind: d.kind }));
  return { ...t, specs };
}

export function decimalsFor(spec: DimensionSpec): number {
  const s = String(spec.tol);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

/** "42.00 ±0.05 mm", "220 ±20 HB": millimetre specs get 2+ decimals, others as many as the tolerance has. */
export function formatSpec(spec: DimensionSpec, tol = spec.tol): string {
  const d = Math.max(spec.unit === 'mm' ? 2 : 0, decimalsFor(spec), String(tol).split('.')[1]?.length ?? 0);
  return `${spec.nominal.toFixed(d)} ±${tol.toFixed(d)} ${spec.unit}`;
}
