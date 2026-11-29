import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildWorkbook, toTSV } from './export';
import { DEFAULT_COLUMNS, recordToCells, type Column, type Row } from '../store';
import { parseUtterance } from '../engine';

const rec = parseUtterance('machine teen batch 409 part 7 length 120.18 rework', 'inprocess').result.record!;
const custom: Column = { id: 'c_op', label: 'Operator', width: 100 };
// user renamed "Machine", deleted "Note", added "Operator"
const columns: Column[] = [
  ...DEFAULT_COLUMNS.filter((c) => c.id !== 'note').map((c) => (c.id === 'machine' ? { ...c, label: 'M/C No' } : c)),
  custom,
];
const rows: Row[] = [
  { id: 'a', cells: { ...recordToCells(rec, false, 'Ramesh'), c_op: 'Suresh' } },
  { id: 'b', cells: {} },
];

describe('export', () => {
  it('TSV follows the edited columns and skips blank rows', () => {
    const lines = toTSV(rows, columns).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('Time\tInspector\tM/C No\tLot\tPart\tDimension\tSpec\tActual\tDev\tStatus\tOperator');
    expect(lines[1]).toContain('Ramesh\tCNC-03\tB409\t7\tLength\t120.00 ±0.10 mm\t120.18\t+0.18\tREWORK\tSuresh');
  });

  it('builds a real .xlsx that Excel can read back, with numbers and colours', async () => {
    const audit = [{ id: '1', rowId: 'a', at: '2026-11-29T09:32:17.000Z', transcript: 'length 120.18', hash: 'abc', hashSource: 'text' as const, record: 'CNC-03 B409 P7 Length 120.18 REWORK' }];
    const buf = await buildWorkbook(rows, columns, audit, 'In-process CNC patrol');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet('In-process CNC patrol')!;
    expect(ws.getRow(1).getCell(3).value).toBe('M/C No');
    expect(ws.getRow(2).getCell(8).value).toBe(120.18);           // Actual stored as a number
    expect(ws.getRow(2).getCell(10).value).toBe('REWORK');
    expect((ws.getRow(2).getCell(10).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFDEBD3');
    expect(ws.getRow(2).getCell(11).value).toBe('Suresh');
    expect(wb.getWorksheet('Audit trail')!.getRow(2).getCell(5).value).toBe('abc');
  });
});
