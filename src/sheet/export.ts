// Real exports: a genuine .xlsx file (with status colours + audit sheet) and TSV for Google Sheets.
// Both follow the sheet's current columns, including renamed, custom and deleted ones.

import { isBlank, statusTone, type AuditEntry, type Column, type Row } from '../store';

const FILLS: Record<string, string> = { pass: 'FFE2F3E5', rework: 'FFFDEBD3', reject: 'FFFBE1E0', confirm: 'FFFFF4BF' };
const NUMERIC_FIELDS = new Set(['actual', 'dev', 'part']);

export function toTSV(rows: Row[], columns: Column[]): string {
  const filled = rows.filter((r) => !isBlank(r));
  const clean = (v: string | undefined) => (v ?? '').replace(/[\t\n\r]+/g, ' ');
  return [columns.map((c) => clean(c.label)), ...filled.map((r) => columns.map((c) => clean(r.cells[c.id])))]
    .map((line) => line.join('\t'))
    .join('\n');
}

export async function copyTSV(rows: Row[], columns: Column[]): Promise<boolean> {
  const text = toTSV(rows, columns);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // clipboard blocked: fall back to a hidden textarea
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export async function downloadXLSX(rows: Row[], columns: Column[], audit: AuditEntry[], sheetName: string) {
  const buf = await buildWorkbook(rows, columns, audit, sheetName);
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `BoliQC_${sheetName.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Builds a real .xlsx workbook (inspection sheet + audit trail) and returns its bytes. */
export async function buildWorkbook(rows: Row[], columns: Column[], audit: AuditEntry[], sheetName: string): Promise<ArrayBuffer> {
  const mod = await import('exceljs');
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BoliQC';
  wb.created = new Date();

  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.label, key: c.id, width: Math.round(c.width / 7) + 2 }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  for (const r of rows.filter((x) => !isBlank(x))) {
    const values: Record<string, string | number> = {};
    for (const c of columns) {
      const v = r.cells[c.id] ?? '';
      const n = Number(v);
      values[c.id] = c.field && NUMERIC_FIELDS.has(c.field) && v !== '' && Number.isFinite(n) ? n : v;
    }
    const row = ws.addRow(values);
    for (const c of columns) {
      if (c.field === 'status') {
        const tone = statusTone(r.cells[c.id]);
        if (tone) {
          const cell = row.getCell(c.id);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILLS[tone] } };
          cell.font = { bold: true };
        }
      }
      if (c.field === 'actual') {
        const d = ((r.cells[c.id] ?? '').split('.')[1] ?? '').length;
        if (d) row.getCell(c.id).numFmt = `0.${'0'.repeat(d)}`;
      }
      if (c.field === 'dev' && r.cells[c.id]) row.getCell(c.id).numFmt = '+0.000;-0.000;0.000';
    }
  }

  const as = wb.addWorksheet('Audit trail');
  as.columns = [
    { header: 'Timestamp (UTC)', key: 'at', width: 26 },
    { header: 'Record', key: 'record', width: 44 },
    { header: 'Spoken transcript', key: 'transcript', width: 60 },
    { header: 'Hash source', key: 'hashSource', width: 12 },
    { header: 'SHA-256', key: 'hash', width: 68 },
  ];
  as.getRow(1).font = { bold: true };
  [...audit].reverse().forEach((a) => as.addRow(a));

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
