import React, { useState } from 'react';
import { Download, Trash2, Film } from 'lucide-react';
import type { SessionRecordingMeta } from '../shared/types';

interface RecordingsPanelProps {
  recordings: SessionRecordingMeta[];
  onDeleteRecording: (id: string) => Promise<void>;
}

export const RecordingsPanel: React.FC<RecordingsPanelProps> = ({ recordings, onDeleteRecording }) => {
  const [selectedId, setSelectedId] = useState<string>(recordings[0]?.id || '');
  const active = recordings.find((r) => r.id === selectedId) || recordings[0] || null;

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border)] pb-4">
        <h1 className="text-xl font-bold text-[var(--ink)]">Session Video Recordings</h1>
        <p className="text-sm text-[var(--ink-muted)]">
          Review and download .webm session videos captured directly from the live Chromium testing viewport.
        </p>
      </div>

      {recordings.length === 0 ? (
        <div className="p-12 border-2 border-[var(--border-strong)] bg-[var(--surface)] text-center space-y-2">
          <Film className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
          <div className="text-sm font-semibold text-[var(--ink)]">No session videos recorded yet</div>
          <p className="text-xs text-slate-500">
            Click Record Session in the top bar while running manual or automated tests to save a video clip.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-2">
            {recordings.map((rec) => {
              const isSelected = active?.id === rec.id;
              return (
                <div
                  key={rec.id}
                  className={`p-3.5 rounded-[2px] border transition-colors ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                      : 'border-[var(--border-strong)] bg-[var(--surface)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(rec.id)}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-xs font-bold text-[var(--ink)] truncate">{rec.title}</div>
                      <div className="text-[11px] text-[var(--ink-muted)] mt-1 tabular-nums">
                        {rec.profileName} · {(rec.durationMs / 1000).toFixed(1)}s · {Math.round(rec.sizeBytes / 1024)} KB
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {rec.dataUrl && (
                        <a
                          href={rec.dataUrl}
                          download={`${rec.id}.webm`}
                          aria-label={`Download ${rec.title}`}
                          className="p-1.5 rounded-[2px] border border-[var(--border-strong)] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete recording ${rec.title}`}
                        onClick={() => void onDeleteRecording(rec.id)}
                        className="p-1.5 rounded-[2px] border border-red-200 dark:border-red-900 text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-7 p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)]">
            {active?.dataUrl ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--ink)]">{active.title}</span>
                  <span className="text-slate-500 font-mono">{active.targetUrl}</span>
                </div>
                <video
                  key={active.id}
                  src={active.dataUrl}
                  controls
                  className="w-full rounded-[2px] border border-[var(--border)] bg-black max-h-[420px]"
                />
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">Select a recording to inspect playback.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
