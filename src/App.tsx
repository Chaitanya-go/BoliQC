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
