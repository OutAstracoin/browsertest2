import React from 'react';
import { Video, Square } from 'lucide-react';

export type WorkbenchTab =
  | 'browser'
  | 'console'
  | 'matchreplace'
  | 'bchecks'
  | 'projectdb'
  | 'security'
  | 'fuzzer'
  | 'mockrules'
  | 'hardiff'
  | 'graphql'
  | 'websocket'
  | 'oauth'
  | 'scraper'
  | 'scripts'
  | 'extensions'
  | 'automation'
  | 'loadtest'
  | 'privacy'
  | 'profiles'
  | 'plugins'
  | 'recordings'
  | 'export';

interface TopBarProps {
  activeTab: WorkbenchTab;
  onSelectTab: (tab: WorkbenchTab) => void;
  isVideoRecording: boolean;
  recordingDurationSec: number;
  onToggleVideoRecording: () => void;
}

const TOP_LINKS: Array<{ id: WorkbenchTab; label: string }> = [
  { id: 'browser', label: 'Browser' },
  { id: 'scraper', label: 'Data Scraper' },
  { id: 'scripts', label: 'Script Guard' },
  { id: 'automation', label: 'Automation' },
  { id: 'loadtest', label: 'Load Test' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  isVideoRecording,
  recordingDurationSec,
  onToggleVideoRecording,
}) => {
  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <header className="h-14 shrink-0 bg-[var(--surface)] border-b-2 border-[var(--border-strong)] px-4 lg:px-5 flex lg:grid lg:grid-cols-[260px_1fr_auto] items-center justify-between gap-5 relative z-10">
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('browser')}
          className="font-brand text-xl font-extrabold tracking-tight uppercase text-[var(--ink)] inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        >
          <span className="inline-block w-2.5 h-2.5 bg-[var(--accent)] rotate-45 shrink-0" aria-hidden="true" />
          <span>PrismQA</span>
        </button>
      </div>

      <nav aria-label="Primary sections" className="hidden md:flex items-center gap-2 overflow-x-auto h-full">
        {TOP_LINKS.map((link) => {
          const active = activeTab === link.id;
          return (
            <button
              key={link.id}
              type="button"
              onClick={() => onSelectTab(link.id)}
              className={`px-4 py-2 text-[11px] font-mono font-bold uppercase tracking-[0.08em] rounded-[2px] border whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[var(--surface-elevated)] text-[var(--ink)] border-[var(--accent)] border-b-2'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border)]'
              }`}
            >
              {link.label}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onToggleVideoRecording}
          className={`inline-flex items-center gap-2 px-4 py-2 border border-white/20 text-white text-[11px] font-mono font-bold uppercase tracking-[0.08em] whitespace-nowrap shrink-0 shadow-[2px_2px_0px_rgba(0,0,0,0.4)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
            isVideoRecording ? 'bg-[#b91c1c] hover:bg-[#991b1b]' : 'bg-[#ef4444] hover:bg-[#dc2626]'
          }`}
        >
          {isVideoRecording ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span className="tabular-nums">Stop Video ({formatTime(recordingDurationSec)})</span>
            </>
          ) : (
            <>
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Record Session</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
