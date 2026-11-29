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

export function getTemplate(id: string): Template {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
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
