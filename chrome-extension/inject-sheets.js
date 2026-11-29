// Runs on Google Sheets. Receives a reading as tab-separated values and puts it into the sheet
// starting at the selected cell.
//
// Google Sheets draws its grid on a canvas, so the usual "set input.value" trick does not work.
// Two routes, tried in order:
//   1. Sheets is the focused tab: type into Sheets' own cell editor with execCommand('insertText').
//      One value per cell, moving right with Tab, the same keys a person would press.
//   2. Otherwise: queue the row and show a small card. Clicking it copies the row; Ctrl+V pastes it
//      across the columns (Sheets splits tab-separated text into cells).

(() => {
  const queue = [];
  let card = null;

  function cellEditor() {
    return document.querySelector('.cell-input') || document.querySelector('[contenteditable="true"].cell-input');
  }

  function pressKey(target, key, code, keyCode) {
    for (const type of ['keydown', 'keypress', 'keyup']) {
      target.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true }));
    }
  }

  // Route 1: type values into the active cell editor, Tab between cells, Enter at the end.
  function typeRow(tsv) {
    const editor = cellEditor();
    if (!editor || !document.hasFocus()) return false;
    const values = tsv.split('\t');
    try {
      values.forEach((v, i) => {
        editor.focus();
        if (v) document.execCommand('insertText', false, v);
        pressKey(editor, i === values.length - 1 ? 'Enter' : 'Tab', i === values.length - 1 ? 'Enter' : 'Tab', i === values.length - 1 ? 13 : 9);
      });
      return true;
    } catch {
      return false;
    }
  }

  // Route 2: a small card that copies the row on click.
  function showCard() {
    if (!card) {
      card = document.createElement('div');
      Object.assign(card.style, {
        position: 'fixed', right: '20px', bottom: '24px', zIndex: 2147483647, background: '#1f6f54', color: '#fff',
        font: '13px/1.4 system-ui, sans-serif', padding: '10px 14px', borderRadius: '10px', cursor: 'pointer',
        boxShadow: '0 6px 24px rgba(0,0,0,.25)', maxWidth: '340px',
      });
      card.addEventListener('click', async () => {
        const rows = queue.splice(0).map((r) => r.tsv).join('\n');
        try {
          await navigator.clipboard.writeText(rows);
          card.textContent = 'Copied. Click the first cell of the row and press Ctrl+V.';
        } catch {
          card.textContent = 'Clipboard blocked. Use "Copy for Sheets" in the BoliQC app.';
        }
        setTimeout(() => { card?.remove(); card = null; }, 4000);
      });
      document.body.appendChild(card);
    }
    const last = queue[queue.length - 1];
    card.innerHTML = `<b>BoliQC · ${queue.length} new reading${queue.length > 1 ? 's' : ''}</b><br>${last.summary}<br><u>Click to copy, then Ctrl+V</u>`;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== 'ROW') return;
    if (!typeRow(msg.tsv)) { queue.push(msg); showCard(); }
    sendResponse({ ok: true });
  });
})();
