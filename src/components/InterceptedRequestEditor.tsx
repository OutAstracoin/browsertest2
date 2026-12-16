import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Play, RotateCcw, XCircle } from 'lucide-react';
import { buildCurlBashCommand } from '../shared/curl';
import {
  EDITABLE_HTTP_METHODS,
  formatHeadersMapToText,
  hasInterceptEdits,
  parseHeadersTextToMap,
  validateInterceptorResolution,
} from '../shared/interceptor';
import type { InterceptedRequest, InterceptorResolution } from '../shared/types';

const DEFAULT_MOCK_HEADERS_TEXT = 'Content-Type: application/json\nX-Mock-Source: prismqa-interceptor';
const DEFAULT_MOCK_BODY = '{\n  "intercepted": true,\n  "mocked": true\n}';

interface InterceptedRequestEditorProps {
  activeIntercept: InterceptedRequest;
  copiedId: string | null;
  onResolveIntercept: (requestId: string, resolution: InterceptorResolution) => Promise<void>;
  onCopyCurl: (curlCmd: string, id: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const InterceptedRequestEditor: React.FC<InterceptedRequestEditorProps> = ({
  activeIntercept,
  copiedId,
  onResolveIntercept,
  onCopyCurl,
  onNotify,
}) => {
  const [editMethod, setEditMethod] = useState(activeIntercept.method);
  const [editUrl, setEditUrl] = useState(activeIntercept.url);
  const [editHeadersText, setEditHeadersText] = useState(() => formatHeadersMapToText(activeIntercept.headers));
  const [editBody, setEditBody] = useState(activeIntercept.postData || '');
  const [mockMode, setMockMode] = useState(false);
  const [mockStatus, setMockStatus] = useState('200');
  const [mockHeadersText, setMockHeadersText] = useState(DEFAULT_MOCK_HEADERS_TEXT);
  const [mockBody, setMockBody] = useState(DEFAULT_MOCK_BODY);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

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
    loadItemIntoEditor(activeIntercept);
  }, [activeIntercept.requestId]);

  const isDirty = useMemo(
    () =>
      hasInterceptEdits(activeIntercept, {
        method: editMethod,
        url: editUrl,
        headersText: editHeadersText,
        body: editBody,
      }),
    [activeIntercept, editMethod, editUrl, editHeadersText, editBody],
  );

  const handleResolveActive = async (action: 'forward' | 'drop' | 'mock') => {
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

  return (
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
          <label htmlFor="int-method" className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1">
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
          <label htmlFor="int-url" className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1">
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
              <label htmlFor="int-mock-status" className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1">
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
              <label htmlFor="int-mock-headers" className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1">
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
            <label htmlFor="int-mock-body" className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1">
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
            <label htmlFor="int-headers" className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1">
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
            <label htmlFor="int-body" className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1">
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
  );
};
