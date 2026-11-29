// Talks to the optional BoliQC Chrome extension (chrome-extension/ folder).
// Without the extension nothing listens and these messages are simply ignored.

import { currentColumns, useStore, type Row } from './store';

export function initSheetsLink() {
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'boliqc-ext') return;
    if (e.data.type === 'HELLO') useStore.getState().setSheetsLink({ installed: true });
    if (e.data.type === 'ROW_ACK') useStore.getState().setSheetsLink({ installed: true, lastDelivered: e.data.delivered > 0, lastAt: Date.now() });
  });
  window.postMessage({ source: 'boliqc-app', type: 'PING' }, '*');
}

/** Send a freshly logged row (in the sheet's current column order) to the extension. */
export function sendRowToSheets(row: Row, summary: string) {
  const cols = currentColumns(useStore.getState());
  const tsv = cols.map((c) => (row.cells[c.id] ?? '').replace(/[\t\n\r]+/g, ' ')).join('\t');
  window.postMessage({ source: 'boliqc-app', type: 'ROW', tsv, summary }, '*');
}
