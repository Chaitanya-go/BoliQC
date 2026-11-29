// Runs on the BoliQC app tab (localhost). Relays each logged reading to the extension,
// and tells the app the extension is installed so it can show "Sheets link: on".
(() => {
  const hello = () => window.postMessage({ source: 'boliqc-ext', type: 'HELLO', version: chrome.runtime.getManifest().version }, '*');

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'boliqc-app') return;
    if (e.data.type === 'PING') { hello(); return; }
    if (e.data.type === 'ROW') {
      chrome.runtime.sendMessage({ type: 'ROW', tsv: e.data.tsv, summary: e.data.summary }, (res) => {
        window.postMessage({ source: 'boliqc-ext', type: 'ROW_ACK', delivered: res?.delivered ?? 0 }, '*');
      });
    }
  });

  hello();
})();
