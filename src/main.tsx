import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useStore } from './store';
import { initSheetsLink } from './sheetsLink';
import './styles.css';

// any error outside React (speech callbacks, async code) goes into the on-screen speech log
const report = (msg: string) => {
  try { useStore.getState().logSpeech({ raw: '(error)', source: 'voice', status: 'ERROR', message: msg.slice(0, 300) }); } catch { /* ignore */ }
};
window.addEventListener('error', (e) => report(`${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => report(`Unhandled: ${e.reason?.message ?? e.reason}`));

initSheetsLink();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
