import { currentRows, type Row } from '../store';

/** Rows of the active sheet with blank rows padded at the bottom (stable for useMemo). */
export function padded(sheet: Row[] | undefined): Row[] {
  return currentRows({ sheets: { x: sheet ?? [] }, templateId: 'x' });
}
