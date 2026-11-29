// Forwards readings from the BoliQC app tab to open Google Sheets tabs.
// Prefers the Sheets tab you looked at most recently.

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'ROW') return false;
  chrome.tabs.query({ url: 'https://docs.google.com/spreadsheets/*' }, (tabs) => {
    if (!tabs.length) { sendResponse({ delivered: 0 }); return; }
    tabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    chrome.tabs.sendMessage(tabs[0].id, msg, () => {
      void chrome.runtime.lastError; // Sheets tab opened before the extension was installed: no listener yet
      sendResponse({ delivered: chrome.runtime.lastError ? 0 : 1 });
    });
  });
  return true; // async response
});
