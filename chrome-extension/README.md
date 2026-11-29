# BoliQC Chrome extension (proof of concept)

Sends every reading you log by voice in the BoliQC app into an open **Google Sheet**, starting at the selected cell. You don't copy-paste or switch windows.

## Install (developer mode)
1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose this `chrome-extension` folder.
3. Reload the BoliQC tab (`http://localhost:3000`). The top bar shows **Sheets link: on**.
4. Open your Google Sheet and click the cell where the next row should start.

## How it works
```
BoliQC app tab ──postMessage──► bridge-app.js ──► background.js ──► inject-sheets.js (Google Sheets tab)
```
- Google Sheets draws its grid on a canvas, so normal form tricks don't work. When the Sheets tab is focused, the extension types each value into Sheets' own cell editor (`execCommand('insertText')`) and moves right with Tab.
- When Sheets isn't focused, which is the usual case while you're speaking into the BoliQC tab, a small card appears on the Sheet: **"1 new reading — click to copy, then Ctrl+V"**. Sheets splits the pasted row across the columns.

## Status
This is a proof of concept. The typing route depends on Google's internal page structure (`.cell-input`), which can change at any time. The copy-and-paste card is the reliable path. It only works with the app on `localhost` / `127.0.0.1`; add your live URL to `manifest.json` to use it there.
