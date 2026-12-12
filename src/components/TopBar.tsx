import { useEffect, useMemo, useState } from 'react';
import { TEMPLATES, getTemplate, formatSpec } from '../engine';
import { currentColumns, useStore } from '../store';
import { copyTSV, downloadXLSX } from '../sheet/export';
import { CheckIcon, CopyIcon, DownloadIcon, LinkIcon, MicIcon, MicOffIcon, MonitorIcon, TableIcon } from './Icons';
import { padded } from './rows';
import { HELP_SEEN_KEY, HelpCard } from './HelpCard';

function useAgo(ts: number | null) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(id); }, []);
  if (!ts) return null;
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`;
}

export function TopBar() {
  const templateId = useStore((s) => s.templateId);
  const view = useStore((s) => s.view);
  const lang = useStore((s) => s.lang);
  const savedAt = useStore((s) => s.savedAt);
  const sheet = useStore((s) => s.sheets[s.templateId]);
  const audit = useStore((s) => s.audit);
  const colState = useStore((s) => s.columns);
  const listen = useStore((s) => s.listenState);
  const link = useStore((s) => s.sheetsLink);
  const theme = useStore((s) => s.theme);
  const engine = useStore((s) => s.engine);
  const sttReady = useStore((s) => s.sttReady);
  const sttFallback = useStore((s) => s.sttFallback);
  const { setTemplate, setView, setLang, setTheme, setEngine } = useStore.getState();
  const sarvamOn = engine === 'sarvam' && sttReady === true && !sttFallback;
  const rows = useMemo(() => padded(sheet), [sheet]);
  const columns = currentColumns({ columns: colState, templateId });
  useStore((s) => s.dims); // spec summary follows the Dimensions editor
  const template = getTemplate(templateId);
  const ago = useAgo(savedAt);
  const [copied, setCopied] = useState(false);
  // the card opens by itself on a browser that has never seen BoliQC (a mentor's first visit)
  const [help, setHelp] = useState(() => { try { return !localStorage.getItem(HELP_SEEN_KEY); } catch { return false; } });

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark">BQ</span>
        <span className="brand-text"><b>BoliQC</b><small>Voice-first shop-floor QC</small></span>
      </div>
      <div className="tpl">
        <select aria-label="Inspection template" value={templateId} onChange={(e) => setTemplate(e.target.value)}>
          {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <span className="tpl-spec" title="Drawing specs used to cross-check the inspector's result">
          {template.specs.slice(0, 3).map((s) => `${s.label} ${formatSpec(s)}`).join(' · ')}
        </span>
      </div>
      <span className="spacer" />
      <span className={`mic-state ${listen}`}>
        {listen === 'idle' ? <MicOffIcon size={14} /> : <MicIcon size={14} />}
        {listen === 'idle' ? 'Mic standby' : listen === 'hold' ? 'Listening' : 'Hands-free'}
      </span>
      {ago && <span className="saved"><CheckIcon size={14} /> Saved {ago}</span>}
      <span className={`link-state ${link.installed ? 'on' : ''}`} title={link.installed ? 'Chrome extension found: readings are sent to your open Google Sheet' : 'Install the BoliQC Chrome extension (chrome-extension folder) to send readings to Google Sheets'}>
        <LinkIcon /> Sheets link: {link.installed ? 'on' : 'off'}
      </span>
      <div className="seg" role="group" aria-label="View">
        <button className={view === 'desk' ? 'on' : ''} onClick={() => setView('desk')}><TableIcon /> Desk view</button>
        <button className={view === 'patrol' ? 'on' : ''} onClick={() => setView('patrol')}><MonitorIcon /> Patrol mode</button>
      </div>
      <div className="seg" role="group" aria-label="Speech engine">
        <button
          className={sarvamOn ? 'on' : ''}
          disabled={sttReady === false}
          onClick={() => setEngine('sarvam')}
          title={sttReady === false
            ? 'Sarvam needs SARVAM_API_KEY on the server (.env.local locally, Vercel env vars when deployed). Using Chrome.'
            : sttFallback ? `Sarvam stopped working (${sttFallback}). Click to try it again.`
            : 'Sarvam: Indian speech recognition (Hindi, English and mixed). Each line goes to Sarvam through our server.'}
        >Sarvam{sttFallback && engine === 'sarvam' ? ' ⚠' : ''}</button>
        <button className={!sarvamOn ? 'on' : ''} onClick={() => setEngine('chrome')} title="Chrome's built-in speech recognition (free, needs internet). Also the automatic fallback.">Chrome</button>
      </div>
      {!sarvamOn && (
        <div className="seg" role="group" aria-label="Chrome speech language">
          <button className={lang === 'en-IN' ? 'on' : ''} onClick={() => setLang('en-IN')} title="Indian English recogniser (best for Hinglish with English numbers)">en-IN</button>
          <button className={lang === 'hi-IN' ? 'on' : ''} onClick={() => setLang('hi-IN')} title="Hindi recogniser (Devanagari output is normalised)">hi-IN</button>
        </div>
      )}
      <button className="help-btn" onClick={() => setHelp(true)} title="What BoliQC does, how to speak to it, and phrases to try">How to use</button>
      {help && <HelpCard onClose={() => setHelp(false)} />}
      <select aria-label="Colour theme" className="theme-select" value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)} title="Light is easiest to read under bright shop lighting">
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="auto">Auto</option>
      </select>
      <button
        onClick={async () => { const ok = await copyTSV(rows, columns); setCopied(ok); setTimeout(() => setCopied(false), 1800); }}
        title="Copies rows as tab-separated text. Paste into Google Sheets with Ctrl+V."
      >
        {copied ? <CheckIcon /> : <CopyIcon />} {copied ? 'Copied' : 'Copy for Sheets'}
      </button>
      <button className="primary" onClick={() => downloadXLSX(rows, columns, audit, template.name)}><DownloadIcon /> .xlsx</button>
    </header>
  );
}
