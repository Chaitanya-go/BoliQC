const base = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
type P = { size?: number };

export const MicIcon = ({ size = 16 }: P) => (
  <svg {...base} width={size} height={size}><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8" /></svg>
);
export const MicOffIcon = ({ size = 16 }: P) => (
  <svg {...base} width={size} height={size}><path d="M3 3l18 18M9 9v1a3 3 0 0 0 5 2.2M15 9.3V5a3 3 0 0 0-5.7-1.3M5 10a7 7 0 0 0 11.3 5.5M19 10a7 7 0 0 1-.6 2.8M12 17v4M8 21h8" /></svg>
);
export const LockIcon = ({ size = 16 }: P) => (
  <svg {...base} width={size} height={size}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
);
export const UnlockIcon = ({ size = 16 }: P) => (
  <svg {...base} width={size} height={size}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></svg>
);
export const StopIcon = ({ size = 16 }: P) => (
  <svg {...base} width={size} height={size}><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
);
export const DownloadIcon = () => (<svg {...base}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>);
export const CopyIcon = ({ size = 16 }: P) => (<svg {...base} width={size} height={size}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></svg>);
export const CheckIcon = ({ size = 16 }: P) => (<svg {...base} width={size} height={size}><path d="M5 12l5 5 9-10" /></svg>);
export const PlusIcon = () => (<svg {...base}><path d="M12 5v14M5 12h14" /></svg>);
export const TrashIcon = () => (<svg {...base}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>);
export const PlayIcon = () => (<svg {...base} width={12} height={12}><path d="M7 4l13 8-13 8z" /></svg>);
export const ChevronUpIcon = () => (<svg {...base} width={12} height={12}><path d="M6 15l6-6 6 6" /></svg>);
export const TableIcon = () => (<svg {...base}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 4v16" /></svg>);
export const MonitorIcon = () => (<svg {...base}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>);
export const CpuIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></svg>);
export const ShieldIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></svg>);
export const AlertIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18h.01" /></svg>);
export const WaveIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><path d="M3 12h2M7 8v8M11 5v14M15 8v8M19 11v2" /></svg>);
export const LinkIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>);
export const SpeakerIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" /></svg>);
export const SpeakerOffIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M17 9l5 6M22 9l-5 6" /></svg>);
export const KeyboardIcon = ({ size = 14 }: P) => (<svg {...base} width={size} height={size}><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></svg>);
export const RulerIcon = () => (<svg {...base}><path d="M3 17L17 3l4 4L7 21z" /><path d="M7 13l2 2M10 10l2 2M13 7l2 2" /></svg>);
