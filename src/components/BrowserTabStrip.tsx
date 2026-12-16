import React from 'react';
import { AppWindow, Plus, X } from 'lucide-react';
import type { BrowserTabInfo } from '../shared/types';

interface BrowserTabStripProps {
  tabs: BrowserTabInfo[];
  isPopout: boolean;
  onActivateTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCreateTab: (url?: string) => void;
}

export const BrowserTabStrip: React.FC<BrowserTabStripProps> = ({
  tabs,
  isPopout,
  onActivateTab,
  onCloseTab,
  onCreateTab,
}) => {
  return (
    <div className="px-2.5 h-[38px] border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex items-center justify-between gap-2 overflow-x-auto">
      <div className="flex items-end gap-1.5 h-full min-w-0 overflow-x-auto" role="tablist" aria-label="Chromium browser tabs">
        {tabs.map((tab, idx) => (
          <div
            key={tab.id}
            role="tab"
            aria-selected={tab.active}
            className={`group flex items-center gap-2 px-3.5 py-1.5 border-2 border-b-0 font-mono text-[11px] max-w-[200px] shrink-0 transition-colors ${
              tab.active
                ? 'bg-[var(--surface)] border-[var(--border-strong)] border-t-2 border-t-[var(--accent)] text-[var(--ink)] font-bold'
                : 'bg-[var(--surface-elevated)]/60 border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-elevated)]'
            }`}
          >
            <button
              type="button"
              onClick={() => onActivateTab(tab.id)}
              className="truncate text-left flex-1 focus-visible:outline-none"
              title={tab.url}
            >
              {tab.title && tab.title !== 'about:blank' ? tab.title : `Tab ${idx + 1}`}
            </button>
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={() => onCloseTab(tab.id)}
                aria-label={`Close tab ${tab.title || idx + 1}`}
                className="p-0.5 hover:bg-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => onCreateTab('/sandbox/shop')}
          aria-label="Open new browser tab"
          data-testid="new-browser-tab-btn"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 mb-1 border border-dashed border-[var(--border-strong)] font-mono text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
          <span>New Tab</span>
        </button>
      </div>

      {!isPopout && (
        <a
          href="/?popout=1"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="open-new-window-link"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border)] bg-[var(--surface-elevated)] font-mono text-[10px] uppercase text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)] whitespace-nowrap shrink-0 transition-colors"
        >
          <AppWindow className="w-3 h-3" aria-hidden="true" />
          <span>Open in New Window</span>
        </a>
      )}
    </div>
  );
};
