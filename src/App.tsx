import { useEffect } from 'react';
import { useStore } from './store';
import { TopBar } from './components/TopBar';
import { Grid } from './components/Grid';
import { SidePanel } from './components/SidePanel';
import { PatrolView } from './components/PatrolView';
import { VoicePill } from './components/VoicePill';
import { DemoBar } from './components/DemoBar';

export default function App() {
  const view = useStore((s) => s.view);
  const theme = useStore((s) => s.theme);

  useEffect(() => {
    if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // make sure the saved sheet has blank rows ready for the voice cursor
  useEffect(() => { useStore.getState().setTemplate(useStore.getState().templateId); }, []);

  // Recent speech expires on its own (rows and the audit trail are never auto-cleared)
  useEffect(() => {
    useStore.getState().pruneSpeechLog();
    const id = setInterval(() => useStore.getState().pruneSpeechLog(), 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="app">
      <TopBar />
      {view === 'desk' ? (
        <main className="main">
          <Grid />
          <SidePanel />
        </main>
      ) : (
        <main><PatrolView /></main>
      )}
      <VoicePill />
      <DemoBar />
    </div>
  );
}
