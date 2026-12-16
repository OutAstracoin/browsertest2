import React from 'react';
import {
  Globe,
  Code2,
  Shield,
  Layers,
  Puzzle,
  Film,
  ArrowLeftRight,
  Lock,
  Unlock,
  Sun,
  Moon,
  WifiOff,
  Wifi,
  Database,
  FileCode2,
  Blocks,
  Activity,
  Braces,
  Radio,
  KeyRound,
  Sliders,
  GitCompare,
  ShieldAlert,
  Terminal,
  Zap,
  Replace,
  FileSearch,
  HardDrive,
} from 'lucide-react';
import type { WorkbenchTab } from './TopBar';
import type { BrowserProfile, VaultStateSummary } from '../shared/types';

interface SidebarNavProps {
  activeTab: WorkbenchTab;
  onSelectTab: (tab: WorkbenchTab) => void;
  profiles: BrowserProfile[];
  activeProfile: BrowserProfile;
  onActivateProfile: (id: string) => void;
  proxyPort: number;
  vault: VaultStateSummary;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onToggleOfflineMode: () => void;
  networkCount: number;
  consoleCount: number;
  matchReplaceCount: number;
  bchecksCount: number;
  mockRulesCount: number;
  graphqlCount: number;
  wsFramesCount: number;
  oauthTokensCount: number;
  securityFindingsCount: number;
  fuzzAnomaliesCount: number;
  scrapeCount: number;
  scriptEventsCount: number;
  extensionsCount: number;
  loadTestCount: number;
  recordingsCount: number;
}

const NAV_ITEMS: Array<{ id: WorkbenchTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'browser', label: 'Browser & Proxy', icon: Globe },
  { id: 'matchreplace', label: 'Match & Replace', icon: Replace },
  { id: 'bchecks', label: 'BChecks Editor', icon: FileSearch },
  { id: 'projectdb', label: 'Project DB & Proxy', icon: HardDrive },
  { id: 'console', label: 'Console Terminal', icon: Terminal },
  { id: 'security', label: 'Security Scan', icon: ShieldAlert },
  { id: 'fuzzer', label: 'API Fuzzer', icon: Zap },
  { id: 'mockrules', label: 'Mock Rules', icon: Sliders },
  { id: 'hardiff', label: 'HAR Diff', icon: GitCompare },
  { id: 'graphql', label: 'GraphQL Inspector', icon: Braces },
  { id: 'websocket', label: 'WS Frame Inspector', icon: Radio },
  { id: 'oauth', label: 'OAuth Token Vault', icon: KeyRound },
  { id: 'scraper', label: 'Data & Storage Scraper', icon: Database },
  { id: 'scripts', label: 'Script Build Guard', icon: FileCode2 },
  { id: 'extensions', label: 'Chromium Extensions', icon: Blocks },
  { id: 'automation', label: 'Macros & AI Tests', icon: Code2 },
  { id: 'loadtest', label: 'Load Testing', icon: Activity },
  { id: 'privacy', label: 'Privacy & Headers', icon: Shield },
  { id: 'profiles', label: 'Profiles & Vault', icon: Layers },
  { id: 'plugins', label: 'Proxy Plugins', icon: Puzzle },
  { id: 'recordings', label: 'Recordings', icon: Film },
  { id: 'export', label: 'Export & Import', icon: ArrowLeftRight },
];

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeTab,
  onSelectTab,
  profiles,
  activeProfile,
  onActivateProfile,
  proxyPort,
  vault,
  darkMode,
  onToggleDarkMode,
  onToggleOfflineMode,
  networkCount,
  consoleCount,
  matchReplaceCount,
  bchecksCount,
  mockRulesCount,
  graphqlCount,
  wsFramesCount,
  oauthTokensCount,
  securityFindingsCount,
  fuzzAnomaliesCount,
  scrapeCount,
  scriptEventsCount,
  extensionsCount,
  loadTestCount,
  recordingsCount,
}) => {
  return (
    <aside className="w-full lg:w-[280px] shrink-0 bg-[var(--sidebar-bg)] border-b-2 lg:border-b-0 lg:border-r-2 border-[var(--border-strong)] flex flex-col justify-between">
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="p-3.5 border-b border-[var(--border)]">
          <label
            htmlFor="sidebar-profile-select"
            className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-faint)] font-bold mb-2"
          >
            <span className="inline-block w-1.5 h-1.5 bg-[var(--accent)] shrink-0" aria-hidden="true" />
            <span>Active Browser Profile</span>
          </label>
          <select
            id="sidebar-profile-select"
            value={activeProfile.id}
            onChange={(e) => onActivateProfile(e.target.value)}
            className="w-full bg-[var(--surface)] border border-[var(--border-strong)] px-2.5 py-2 text-[11px] font-mono text-[var(--ink)] rounded-none focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-mono text-[var(--ink-muted)] tabular-nums">
            <span className="bg-[var(--surface)] px-1.5 py-0.5 border border-dashed border-[var(--border-strong)]">
              PROXY :{proxyPort || '—'}
            </span>
            <span className="bg-[var(--surface)] px-1.5 py-0.5 border border-dashed border-[var(--border-strong)]">
              {activeProfile.viewportWidth}×{activeProfile.viewportHeight}
            </span>
          </div>
        </div>

        <div className="p-3.5 flex-1 min-h-0 flex flex-col">
          <div className="hidden lg:flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-faint)] font-bold mb-2.5">
            <span className="inline-block w-1.5 h-1.5 bg-[var(--accent)] shrink-0" aria-hidden="true" />
            <span>Navigation</span>
          </div>

          <nav
            aria-label="Workbench navigation"
            className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-y-auto pb-1 lg:pb-0 lg:pr-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              let countText: string | null = null;
              if (item.id === 'browser' && networkCount > 0) countText = String(networkCount);
              else if (item.id === 'matchreplace' && matchReplaceCount > 0) countText = String(matchReplaceCount);
              else if (item.id === 'bchecks' && bchecksCount > 0) countText = String(bchecksCount);
              else if (item.id === 'console' && consoleCount > 0) countText = String(consoleCount);
              else if (item.id === 'mockrules' && mockRulesCount > 0) countText = String(mockRulesCount);
              else if (item.id === 'graphql' && graphqlCount > 0) countText = String(graphqlCount);
              else if (item.id === 'websocket' && wsFramesCount > 0) countText = String(wsFramesCount);
              else if (item.id === 'oauth' && oauthTokensCount > 0) countText = String(oauthTokensCount);
              else if (item.id === 'security' && securityFindingsCount > 0) countText = String(securityFindingsCount);
              else if (item.id === 'fuzzer' && fuzzAnomaliesCount > 0) countText = String(fuzzAnomaliesCount);
              else if (item.id === 'scraper' && scrapeCount > 0) countText = String(scrapeCount);
              else if (item.id === 'scripts' && scriptEventsCount > 0) countText = String(scriptEventsCount);
              else if (item.id === 'extensions' && extensionsCount > 0) countText = String(extensionsCount);
              else if (item.id === 'loadtest' && loadTestCount > 0) countText = String(loadTestCount);
              else if (item.id === 'recordings' && recordingsCount > 0) countText = String(recordingsCount);

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center justify-between gap-2.5 px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-[var(--surface-elevated)] border-[var(--accent)] text-[var(--ink)] font-semibold'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]/70 hover:border-[var(--border)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--accent)]' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </span>
                  {countText && (
                    <span
                      className={`font-mono tabular-nums text-[10px] px-1.5 py-0.5 border ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-bold'
                          : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] border-[var(--border)]'
                      }`}
                    >
                      {countText}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="hidden lg:block border-t-2 border-[var(--border-strong)] p-3.5 bg-[var(--surface-deep)] space-y-2.5">
        <div
          className={`flex items-center justify-between text-[11px] font-mono px-2 py-1.5 border ${
            vault.unlocked
              ? 'bg-emerald-500/5 border-emerald-500/25 text-emerald-600 dark:text-emerald-400'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-bold">
            {vault.unlocked ? (
              <Unlock className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
            )}
            <span>{vault.unlocked ? 'Vault Encrypted' : 'Vault Locked'}</span>
          </span>
          <span className="tabular-nums text-[10px] text-[var(--ink-muted)]">AES-256</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onToggleOfflineMode}
            className={`flex items-center justify-center gap-1.5 px-2 py-2 border text-[11px] font-mono uppercase whitespace-nowrap transition-colors ${
              activeProfile.offlineMode
                ? 'border-amber-500/60 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {activeProfile.offlineMode ? (
              <WifiOff className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Wifi className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{activeProfile.offlineMode ? 'Offline' : 'Online'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="flex items-center justify-center gap-1.5 px-2 py-2 border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--ink-muted)] hover:text-[var(--ink)] text-[11px] font-mono uppercase whitespace-nowrap transition-colors"
          >
            {darkMode ? <Sun className="w-3 h-3" aria-hidden="true" /> : <Moon className="w-3 h-3" aria-hidden="true" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
