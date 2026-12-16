import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Binary, Copy, FileCode2, Radio, Search, Trash2 } from 'lucide-react';
import type { WebSocketConnectionInfo, WebSocketFrameEntry } from '../shared/types';
import { decodeWebSocketBinaryBase64, formatWebSocketTextPayload } from '../shared/websocket';
import { copyTextToClipboard } from '../utils/clipboard';

interface WebSocketInspectorPanelProps {
  compact?: boolean;
  frames: WebSocketFrameEntry[];
  connections: WebSocketConnectionInfo[];
  onClearFrames: () => void;
  onOpenSandboxLab?: () => void;
  onNotify: (msg: string) => void;
}

export const WebSocketInspectorPanel: React.FC<WebSocketInspectorPanelProps> = ({
  compact = false,
  frames,
  connections,
  onClearFrames,
  onOpenSandboxLab,
  onNotify,
}) => {
  const [connFilter, setConnFilter] = useState<string>('ALL');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'sent' | 'received'>('ALL');
  const [formatFilter, setFormatFilter] = useState<'ALL' | 'text' | 'binary'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [binaryViewMode, setBinaryViewMode] = useState<'hex' | 'utf8' | 'base64'>('hex');

  const filteredFrames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return frames.filter((f) => {
      if (connFilter !== 'ALL' && f.connectionId !== connFilter) return false;
      if (directionFilter !== 'ALL' && f.direction !== directionFilter) return false;
      if (formatFilter !== 'ALL' && f.format !== formatFilter) return false;
      if (!q) return true;
      const body = f.payloadText || f.payloadBase64 || '';
      return f.url.toLowerCase().includes(q) || body.toLowerCase().includes(q);
    });
  }, [frames, connFilter, directionFilter, formatFilter, search]);

  const selectedFrame = useMemo(() => {
    if (filteredFrames.length === 0) return null;
    if (selectedFrameId) {
      const found = filteredFrames.find((f) => f.id === selectedFrameId);
      if (found) return found;
    }
    return filteredFrames[0];
  }, [filteredFrames, selectedFrameId]);

  const decodedBinary = useMemo(() => {
    if (!selectedFrame || selectedFrame.format !== 'binary') return null;
    return decodeWebSocketBinaryBase64(selectedFrame.payloadBase64 || '');
  }, [selectedFrame]);

  const decodedText = useMemo(() => {
    if (!selectedFrame || selectedFrame.format !== 'text') return null;
    return formatWebSocketTextPayload(selectedFrame.payloadText || '');
  }, [selectedFrame]);

  const handleCopyPayload = async (content: string) => {
    const ok = await copyTextToClipboard(content);
    onNotify(ok ? 'Copied WebSocket frame payload.' : 'Copy unavailable in this context.');
  };

  return (
    <div className={compact ? 'divide-y divide-[var(--border)]' : 'space-y-5'}>
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[var(--border-strong)] pb-4">
          <div>
            <h1 className="font-brand text-xl font-extrabold uppercase tracking-tight text-[var(--ink)]">
              WebSocket Frame Inspector
            </h1>
            <p className="text-xs font-mono text-[var(--ink-muted)] mt-1">
              Inspect live WebSocket handshakes, UTF-8/JSON text frames, and binary frames with hex + ASCII decoding.
            </p>
          </div>
          {onOpenSandboxLab && (
            <button
              type="button"
              onClick={onOpenSandboxLab}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs text-[var(--ink)] uppercase whitespace-nowrap"
            >
              <Radio className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Open WS Echo Lab</span>
            </button>
          )}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className={`${compact ? 'p-2.5 bg-[var(--surface-deep)]' : 'p-3.5 border-2 border-[var(--border-strong)] bg-[var(--surface)]'} flex flex-wrap items-center justify-between gap-2`}>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter WebSocket connection"
            value={connFilter}
            onChange={(e) => setConnFilter(e.target.value)}
            className="border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] rounded-none max-w-[230px]"
          >
            <option value="ALL">All Connections ({connections.length})</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                [{c.status.toUpperCase()}] {c.url} ({c.frameCount})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter WebSocket direction"
            value={directionFilter}
            onChange={(e) => setDirectionFilter(e.target.value as 'ALL' | 'sent' | 'received')}
            className="border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] rounded-none"
          >
            <option value="ALL">All Directions</option>
            <option value="sent">Sent (↑ Client → Server)</option>
            <option value="received">Received (↓ Server → Client)</option>
          </select>

          <select
            aria-label="Filter WebSocket frame format"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as 'ALL' | 'text' | 'binary')}
            className="border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] rounded-none"
          >
            <option value="ALL">Text + Binary</option>
            <option value="text">Text Frames (Opcode 1)</option>
            <option value="binary">Binary Frames (Opcode 2)</option>
          </select>

          <div className="relative">
            <Search className="w-3 h-3 text-[var(--ink-faint)] absolute left-2 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search WebSocket frames"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search payload..."
              className="pl-6 pr-2 py-1 w-40 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)]"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {compact && onOpenSandboxLab && (
            <button
              type="button"
              onClick={onOpenSandboxLab}
              className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)] uppercase"
            >
              Open WS Lab
            </button>
          )}
          <button
            type="button"
            onClick={onClearFrames}
            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)]"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Frames List + Detail Hex/JSON Pane */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)] ${
          compact ? '' : 'border-2 border-[var(--border-strong)] bg-[var(--surface)]'
        }`}
      >
        <div className={`${compact ? 'max-h-72' : 'max-h-[540px]'} lg:col-span-6 overflow-auto`}>
          {filteredFrames.length === 0 ? (
            <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)] space-y-2">
              <div>No WebSocket frames captured yet.</div>
              <div className="text-[11px]">
                Navigate to /sandbox/lab and trigger "Send WebSocket Ping" or "Send WebSocket Binary" to inspect live frames.
              </div>
            </div>
          ) : (
            <table className="w-full text-left border-collapse font-mono text-[11px]">
              <thead className="sticky top-0 bg-[var(--sidebar-bg)] border-b-2 border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)]">
                <tr>
                  <th className="py-2 px-2.5 font-bold">Dir</th>
                  <th className="py-2 px-2.5 font-bold">Format</th>
                  <th className="py-2 px-2.5 font-bold">Payload Preview</th>
                  <th className="py-2 px-2.5 font-bold text-right">Bytes</th>
                  <th className="py-2 px-2.5 font-bold text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredFrames.map((frame) => {
                  const isSelected = selectedFrame?.id === frame.id;
                  const previewText =
                    frame.format === 'binary'
                      ? `[Binary opcode ${frame.opcode}] ${decodeWebSocketBinaryBase64(frame.payloadBase64 || '').utf8Preview.slice(0, 60)}`
                      : formatWebSocketTextPayload(frame.payloadText || '').preview;
                  return (
                    <tr
                      key={frame.id}
                      onClick={() => setSelectedFrameId(frame.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[var(--accent-dim)]' : 'hover:bg-[var(--accent-dim)]/40'
                      }`}
                    >
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {frame.direction === 'sent' ? (
                          <span className="inline-flex items-center gap-1 text-sky-400 font-bold">
                            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                            <span>OUT</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                            <ArrowDownLeft className="w-3 h-3" aria-hidden="true" />
                            <span>IN</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[10px] uppercase ${
                            frame.format === 'binary'
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
                              : 'border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)]'
                          }`}
                        >
                          {frame.format === 'binary' ? (
                            <Binary className="w-2.5 h-2.5" aria-hidden="true" />
                          ) : (
                            <FileCode2 className="w-2.5 h-2.5" aria-hidden="true" />
                          )}
                          <span>{frame.format}</span>
                        </span>
                      </td>
                      <td className="py-2 px-2.5 max-w-[220px] truncate text-[var(--ink)]">{previewText}</td>
                      <td className="py-2 px-2.5 text-right tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                        {frame.byteLength}B
                      </td>
                      <td className="py-2 px-2.5 text-right tabular-nums text-[var(--ink-faint)] whitespace-nowrap">
                        {new Date(frame.timestamp).toLocaleTimeString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className={`${compact ? 'max-h-72' : 'max-h-[540px]'} lg:col-span-6 overflow-auto p-3.5 bg-[var(--surface-deep)] space-y-3 font-mono text-xs`}>
          {!selectedFrame ? (
            <div className="p-6 text-center text-[var(--ink-muted)]">Select a WebSocket frame to inspect its payload.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-[var(--ink)] truncate">
                  {selectedFrame.direction === 'sent' ? 'Sent Frame' : 'Received Frame'} · Opcode {selectedFrame.opcode} ({selectedFrame.format}) · {selectedFrame.byteLength} bytes
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyPayload(
                      selectedFrame.format === 'binary'
                        ? binaryViewMode === 'hex'
                          ? decodedBinary?.hexDump || ''
                          : binaryViewMode === 'utf8'
                            ? decodedBinary?.utf8Preview || ''
                            : selectedFrame.payloadBase64 || ''
                        : decodedText?.formatted || selectedFrame.payloadText || '',
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[10px] uppercase"
                >
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy</span>
                </button>
              </div>

              <div className="text-[11px] text-[var(--ink-muted)] truncate" title={selectedFrame.url}>
                Endpoint: {selectedFrame.url}
              </div>

              {selectedFrame.format === 'binary' && decodedBinary ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    {(['hex', 'utf8', 'base64'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setBinaryViewMode(mode)}
                        className={`px-2.5 py-1 border text-[10px] uppercase ${
                          binaryViewMode === mode
                            ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {mode === 'hex' ? 'Hex + ASCII' : mode === 'utf8' ? 'UTF-8 Preview' : 'Base64'}
                      </button>
                    ))}
                  </div>
                  <pre
                    data-testid="ws-binary-inspector"
                    className="p-2.5 border border-[var(--border)] bg-[var(--surface)] text-[11px] text-[var(--ink)] overflow-x-auto whitespace-pre"
                  >
                    {binaryViewMode === 'hex'
                      ? decodedBinary.hexDump
                      : binaryViewMode === 'utf8'
                        ? decodedBinary.utf8Preview || '(non-printable binary stream)'
                        : selectedFrame.payloadBase64 || ''}
                  </pre>
                </div>
              ) : (
                <div>
                  <div className="text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                    {decodedText?.isJson ? 'Formatted JSON Payload' : 'Text Payload'}
                  </div>
                  <pre
                    data-testid="ws-text-inspector"
                    className="p-2.5 border border-[var(--border)] bg-[var(--surface)] text-[11px] text-[var(--ink)] overflow-x-auto whitespace-pre-wrap break-all"
                  >
                    {decodedText?.formatted || selectedFrame.payloadText || ''}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
