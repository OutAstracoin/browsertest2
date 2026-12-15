import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FastForward,
  PauseCircle,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { buildCurlBashCommand } from '../shared/curl';
import {
  EDITABLE_HTTP_METHODS,
  formatHeadersMapToText,
  hasInterceptEdits,
  INTERCEPT_METHODS,
  parseHeadersTextToMap,
  validateInterceptorResolution,
} from '../shared/interceptor';
import type {
  InterceptedRequest,
  InterceptorResolution,
  RequestInterceptorConfig,
} from '../shared/types';

interface RequestInterceptorPanelProps {
  config: RequestInterceptorConfig;
  pendingIntercepts: InterceptedRequest[];
  copiedId: string | null;
  onUpdateConfig: (cfg: RequestInterceptorConfig) => Promise<void>;
  onResolveIntercept: (requestId: string, resolution: InterceptorResolution) => Promise<void>;
  onForwardAll: () => Promise<void>;
  onDropAll: () => Promise<void>;
  onCopyCurl: (curlCmd: string, id: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

const DEFAULT_MOCK_HEADERS_TEXT = 'Content-Type: application/json\nX-Mock-Source: prismqa-interceptor';
const DEFAULT_MOCK_BODY = '{\n  "intercepted": true,\n  "mocked": true\n}';

const RESOURCE_SCOPE_PRESETS: Array<{ id: string; label: string; types: string[] }> = [
  { id: 'all', label: 'All Resources', types: [] },
  { id: 'api', label: 'XHR & Fetch', types: ['XHR', 'Fetch'] },
  { id: 'document', label: 'Documents', types: ['Document'] },
  { id: 'script', label: 'Scripts', types: ['Script'] },
];

function resolveResourceScopeId(resourceTypes?: string[]): string {
  if (!resourceTypes || resourceTypes.length === 0) return 'all';
  const normalized = resourceTypes.map((r) => r.toLowerCase()).sort().join(',');
  for (const preset of RESOURCE_SCOPE_PRESETS) {
    if (preset.types.map((r) => r.toLowerCase()).sort().join(',') === normalized) {
      return preset.id;
    }
  }
  return 'all';
}

export const RequestInterceptorPanel: React.FC<RequestInterceptorPanelProps> = ({
  config,
  pendingIntercepts,
  copiedId,
  onUpdateConfig,
  onResolveIntercept,
  onForwardAll,
  onDropAll,
  onCopyCurl,
  onNotify,
}) => {
  // Rule filter draft state
  const [urlPatternDraft, setUrlPatternDraft] = useState(config.urlPattern);
  const [methodsDraft, setMethodsDraft] = useState<string[]>(config.methods);
  const [resourceScopeId, setResourceScopeId] = useState<string>(() => resolveResourceScopeId(config.resourceTypes));

  // Selected request & editor draft state
  const [selectedInterceptId, setSelectedInterceptId] = useState<string | null>(null);
  const [editMethod, setEditMethod] = useState('GET');
  const [editUrl, setEditUrl] = useState('');
  const [editHeadersText, setEditHeadersText] = useState('');
  const [editBody, setEditBody] = useState('');
  const [mockMode, setMockMode] = useState(false);
  const [mockStatus, setMockStatus] = useState('200');
  const [mockHeadersText, setMockHeadersText] = useState(DEFAULT_MOCK_HEADERS_TEXT);
  const [mockBody, setMockBody] = useState(DEFAULT_MOCK_BODY);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState<'forward' | 'drop' | null>(null);

  useEffect(() => {
    setUrlPatternDraft(config.urlPattern);
    setMethodsDraft(config.methods);
    setResourceScopeId(resolveResourceScopeId(config.resourceTypes));
  }, [config.urlPattern, config.methods, config.resourceTypes]);

  const activeIntercept = useMemo(() => {
    if (pendingIntercepts.length === 0) return null;
    if (selectedInterceptId) {
      const found = pendingIntercepts.find((item) => item.requestId === selectedInterceptId);
      if (found) return found;
    }
    return pendingIntercepts[0];
  }, [pendingIntercepts, selectedInterceptId]);

  const loadItemIntoEditor = (item: InterceptedRequest) => {
    setEditMethod(item.method);
    setEditUrl(item.url);
    setEditHeadersText(formatHeadersMapToText(item.headers));
    setEditBody(item.postData || '');
    setMockMode(false);
    setMockStatus('200');
    setMockHeadersText(DEFAULT_MOCK_HEADERS_TEXT);
    setMockBody(DEFAULT_MOCK_BODY);
    setValidationError(null);
  };

  useEffect(() => {
    if (!activeIntercept) {
      setSelectedInterceptId(null);
      setValidationError(null);
      return;
    }
    setSelectedInterceptId(activeIntercept.requestId);
    loadItemIntoEditor(activeIntercept);
  }, [activeIntercept?.requestId]);

  const isDirty = useMemo(() => {
    if (!activeIntercept) return false;
    return hasInterceptEdits(activeIntercept, {
      method: editMethod,
      url: editUrl,
      headersText: editHeadersText,
      body: editBody,
    });
  }, [activeIntercept, editMethod, editUrl, editHeadersText, editBody]);

  const buildDraftConfig = (enabled: boolean): RequestInterceptorConfig => {
    const preset = RESOURCE_SCOPE_PRESETS.find((p) => p.id === resourceScopeId);
    return {
      enabled,
      urlPattern: urlPatternDraft.trim(),
      methods: methodsDraft,
      ...(preset && preset.types.length > 0 ? { resourceTypes: preset.types } : {}),
    };
  };

  const handleToggleInterceptor = async () => {
    try {
      await onUpdateConfig(buildDraftConfig(!config.enabled));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to toggle Request Interceptor.');
    }
  };

  const handleSaveFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onUpdateConfig(buildDraftConfig(config.enabled));
      onNotify('Saved Request Interceptor filter rules.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save interceptor rules.');
    }
  };

  const toggleDraftMethod = (method: string) => {
    setMethodsDraft((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method],
    );
  };

  const handleResolveActive = async (action: 'forward' | 'drop' | 'mock') => {
    if (!activeIntercept) return;
    setValidationError(null);

    let candidate: InterceptorResolution;
    if (action === 'drop') {
      candidate = { action: 'drop' };
    } else if (action === 'mock') {
      candidate = {
        action: 'mock',
        mockStatus: Number(mockStatus),
        mockHeaders: parseHeadersTextToMap(mockHeadersText),
        mockBody,
      };
    } else {
      candidate = {
        action: 'forward',
        method: editMethod,
        url: editUrl,
        headers: parseHeadersTextToMap(editHeadersText),
        postData: editBody,
      };
    }

    const checked = validateInterceptorResolution(candidate);
    if (!checked.ok) {
      setValidationError(checked.error);
      return;
    }

    setResolvingId(activeIntercept.requestId);
    try {
      await onResolveIntercept(activeIntercept.requestId, checked.value);
      if (action === 'drop') {
        onNotify(`Dropped ${activeIntercept.method} ${activeIntercept.url}`);
      } else if (action === 'mock') {
        onNotify(`Fulfilled ${activeIntercept.url} with mock ${checked.value.mockStatus} response.`);
      } else {
        onNotify(`Forwarded ${editMethod} ${editUrl}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to resolve paused request.';
      setValidationError(msg);
      onNotify(msg);
    } finally {
      setResolvingId(null);
    }
  };

  const handleBulkAction = async (mode: 'forward' | 'drop') => {
    setBulkBusy(mode);
    try {
      if (mode === 'forward') {
        await onForwardAll();
      } else {
        await onDropAll();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Failed to ${mode} all paused requests.`);
    } finally {
      setBulkBusy(null);
    }
  };

  return (
    <div className="divide-y divide-[var(--border)]">
      {/* Interceptor Rule Controls */}
      <form
        onSubmit={handleSaveFilter}
        className="p-2.5 bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={config.enabled}
            onClick={() => void handleToggleInterceptor()}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border font-mono text-[11px] font-bold uppercase whitespace-nowrap transition-colors ${
              config.enabled
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
            }`}
          >
            <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{config.enabled ? 'Disable Interceptor' : 'Enable Interceptor'}</span>
          </button>

          <div className="flex items-center gap-1">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
            <input
              type="text"
              aria-label="Interceptor URL filter pattern"
              value={urlPatternDraft}
              onChange={(e) => setUrlPatternDraft(e.target.value)}
              placeholder="URL filter (e.g. /api/sandbox/*)"
              className="w-44 border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            aria-label="Intercepted resource type scope"
            value={resourceScopeId}
            onChange={(e) => setResourceScopeId(e.target.value)}
            className="border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 font-mono text-[11px] text-[var(--ink)] rounded-none"
          >
            {RESOURCE_SCOPE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1" role="group" aria-label="Intercepted HTTP methods">
            {INTERCEPT_METHODS.map((m) => {
              const active = methodsDraft.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleDraftMethod(m)}
                  className={`px-2 py-1 border font-mono text-[10px] uppercase transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)] uppercase whitespace-nowrap"
          >
            Apply Filter
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={pendingIntercepts.length === 0 || bulkBusy !== null}
            onClick={() => void handleBulkAction('drop')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-40 font-mono text-[11px] text-red-500 uppercase whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">Drop All</span>
          </button>
          <button
            type="button"
            disabled={pendingIntercepts.length === 0 || bulkBusy !== null}
            onClick={() => void handleBulkAction('forward')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] disabled:opacity-40 font-mono text-[11px] text-[var(--ink)] uppercase whitespace-nowrap"
          >
            <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">Forward All ({pendingIntercepts.length})</span>
          </button>
        </div>
      </form>

      {/* Paused Queue & Request Editor */}
      {pendingIntercepts.length === 0 || !activeIntercept ? (
        <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)] space-y-1.5">
          <div className="font-bold text-[var(--ink)]">
            {config.enabled
              ? 'Request Interceptor is armed — waiting for matching browser requests'
              : 'Request Interceptor is disabled by default (pass-through mode)'}
          </div>
          <div>
            {config.enabled
              ? 'Trigger an action or navigate inside the Chromium viewport to pause, inspect, edit, mock, or drop outbound requests.'
              : 'Click "Enable Interceptor" above to pause matching browser requests before they reach the network.'}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
          {/* Paused Requests Queue */}
          <div
            className="lg:col-span-4 max-h-88 overflow-auto divide-y divide-[var(--border)]"
            role="list"
            aria-label="Paused browser requests"
          >
            {pendingIntercepts.map((item) => {
              const selected = item.requestId === activeIntercept.requestId;
              return (
                <button
                  key={item.requestId}
                  type="button"
                  role="listitem"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => setSelectedInterceptId(item.requestId)}
                  className={`w-full text-left p-3 font-mono text-[11px] transition-colors ${
                    selected ? 'bg-[var(--accent-dim)]' : 'hover:bg-[var(--surface-deep)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-[var(--accent)]">{item.method}</span>
                    <span className="text-[10px] text-[var(--ink-faint)] tabular-nums">
                      {item.resourceType || 'Other'} · {new Date(item.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-[var(--ink)] truncate" title={item.url}>
                    {item.url}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Request / Mock Response Editor */}
          <div className="lg:col-span-8 p-3 space-y-3 bg-[var(--surface-deep)] text-xs font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                <span>
                  Paused Request · {activeIntercept.resourceType || 'Other'} · Tab {activeIntercept.tabId}
                </span>
                {isDirty && !mockMode && (
                  <span className="px-1.5 py-0.5 border border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] text-[10px] font-bold uppercase">
                    Modified
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {isDirty && !mockMode && (
                  <button
                    type="button"
                    onClick={() => loadItemIntoEditor(activeIntercept)}
                    className="inline-flex items-center gap-1 px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)] text-[11px] uppercase"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void onCopyCurl(
                      buildCurlBashCommand({
                        method: editMethod,
                        url: editUrl,
                        headers: parseHeadersTextToMap(editHeadersText),
                        body: editBody,
                      }),
                      `int-${activeIntercept.requestId}`,
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] text-[11px] uppercase"
                >
                  {copiedId === `int-${activeIntercept.requestId}` ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                      <span>Copied cURL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      <span>Copy cURL</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMockMode((v) => !v);
                    setValidationError(null);
                  }}
                  aria-pressed={mockMode}
                  className={`px-2.5 py-1 border text-[11px] uppercase ${
                    mockMode
                      ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                      : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {mockMode ? 'Mock Mode: On' : 'Mock Response'}
                </button>

                <button
                  type="button"
                  disabled={resolvingId === activeIntercept.requestId}
                  onClick={() => void handleResolveActive('drop')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-red-500/40 bg-red-500/10 text-red-500 hover:bg-red-500/20 disabled:opacity-40 text-[11px] font-bold uppercase"
                >
                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Drop</span>
                </button>

                <button
                  type="button"
                  disabled={resolvingId === activeIntercept.requestId}
                  onClick={() => void handleResolveActive(mockMode ? 'mock' : 'forward')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-ink)] text-[11px] font-bold uppercase"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{mockMode ? 'Send Mock Response' : 'Forward Request'}</span>
                </button>
              </div>
            </div>

            {validationError && (
              <div
                role="alert"
                className="px-2.5 py-1.5 border border-red-500/40 bg-red-500/10 text-red-400 text-[11px]"
              >
                {validationError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-3">
                <label
                  htmlFor="int-method"
                  className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                >
                  Method
                </label>
                <select
                  id="int-method"
                  value={editMethod}
                  onChange={(e) => {
                    setEditMethod(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-[11px] text-[var(--ink)] rounded-none"
                >
                  {EDITABLE_HTTP_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-9">
                <label
                  htmlFor="int-url"
                  className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                >
                  Target URL
                </label>
                <input
                  id="int-url"
                  type="text"
                  value={editUrl}
                  onChange={(e) => {
                    setEditUrl(e.target.value);
                    setValidationError(null);
                  }}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {mockMode ? (
              <div className="space-y-2 pt-1 border-t border-[var(--border)]">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="int-mock-status"
                      className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                    >
                      Mock Status
                    </label>
                    <input
                      id="int-mock-status"
                      type="number"
                      min={100}
                      max={599}
                      value={mockStatus}
                      onChange={(e) => {
                        setMockStatus(e.target.value);
                        setValidationError(null);
                      }}
                      className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--ink)] tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label
                      htmlFor="int-mock-headers"
                      className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                    >
                      Mock Response Headers (Name: Value)
                    </label>
                    <textarea
                      id="int-mock-headers"
                      rows={2}
                      value={mockHeadersText}
                      onChange={(e) => setMockHeadersText(e.target.value)}
                      className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="int-mock-body"
                    className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Mock Response Body (JSON / Text)
                  </label>
                  <textarea
                    id="int-mock-body"
                    rows={3}
                    value={mockBody}
                    onChange={(e) => setMockBody(e.target.value)}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="int-headers"
                    className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Request Headers (Name: Value)
                  </label>
                  <textarea
                    id="int-headers"
                    rows={4}
                    value={editHeadersText}
                    onChange={(e) => setEditHeadersText(e.target.value)}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="int-body"
                    className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Request Body
                  </label>
                  <textarea
                    id="int-body"
                    rows={4}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    placeholder="No request body"
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
