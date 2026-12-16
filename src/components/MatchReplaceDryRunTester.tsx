import React, { useMemo, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import {
  applyRequestMatchReplace,
  applyResponseMatchReplace,
} from '../shared/matchReplace';
import type { MatchReplaceRule } from '../shared/types';
import { formatHeadersBlock, parseHeadersBlock } from '../utils/format';

export interface MatchReplaceDryRunTesterProps {
  rules: MatchReplaceRule[];
}

export const MatchReplaceDryRunTester: React.FC<MatchReplaceDryRunTesterProps> = ({ rules }) => {
  const [testPhase, setTestPhase] = useState<'request' | 'response'>('response');
  const [testUrl, setTestUrl] = useState('http://127.0.0.1:3000/sandbox/shop');
  const [testHeadersRaw, setTestHeadersRaw] = useState(
    'content-type: text/html; charset=utf-8\nx-powered-by: Express 4.19\ncache-control: no-store',
  );
  const [testBody, setTestBody] = useState(
    '<h1>PrismQA Demo Storefront</h1>\n<p>Live proxy rewrite verification fixture.</p>',
  );

  const dryRunResult = useMemo(() => {
    const headers = parseHeadersBlock(testHeadersRaw);
    if (testPhase === 'request') {
      const res = applyRequestMatchReplace({ url: testUrl, headers, body: testBody }, rules);
      return {
        url: res.url,
        headersText: formatHeadersBlock(res.headers),
        body: res.body,
        appliedRules: res.appliedRules,
        modified: res.modified,
      };
    }
    const res = applyResponseMatchReplace({ url: testUrl, headers, body: testBody, isTextBody: true }, rules);
    return {
      url: testUrl,
      headersText: formatHeadersBlock(res.headers),
      body: res.body,
      appliedRules: res.appliedRules,
      modified: res.modified,
    };
  }, [testPhase, testUrl, testHeadersRaw, testBody, rules]);

  return (
    <div
      className="bg-[var(--surface)] border border-[var(--border-strong)] p-4 space-y-3"
      data-testid="mr-live-test"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
          <span className="font-mono text-[11px] font-bold uppercase text-[var(--ink)]">
            Live Rewrite Dry-Run Tester
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex border border-[var(--border-strong)]">
            <button
              type="button"
              onClick={() => setTestPhase('request')}
              className={`px-2.5 py-1 font-mono text-[10px] uppercase ${
                testPhase === 'request'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                  : 'bg-[var(--surface-deep)] text-[var(--ink-muted)]'
              }`}
            >
              Request Phase
            </button>
            <button
              type="button"
              onClick={() => setTestPhase('response')}
              className={`px-2.5 py-1 font-mono text-[10px] uppercase border-l border-[var(--border-strong)] ${
                testPhase === 'response'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                  : 'bg-[var(--surface-deep)] text-[var(--ink-muted)]'
              }`}
            >
              Response Phase
            </button>
          </div>
          <span
            data-testid="mr-dryrun-status"
            className={`px-2 py-0.5 border font-mono text-[10px] uppercase font-bold ${
              dryRunResult.modified
                ? 'border-emerald-600 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                : 'border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink-muted)]'
            }`}
          >
            {dryRunResult.modified
              ? `${dryRunResult.appliedRules.length} Rule(s) Matched`
              : 'No Active Rule Matched'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
            Input Sample ({testPhase})
          </div>
          <input
            type="text"
            aria-label="Dry-run test URL"
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
          />
          <textarea
            aria-label="Dry-run headers"
            rows={3}
            value={testHeadersRaw}
            onChange={(e) => setTestHeadersRaw(e.target.value)}
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 font-mono text-[11px] text-[var(--ink)]"
          />
          <textarea
            aria-label="Dry-run body"
            rows={3}
            value={testBody}
            onChange={(e) => setTestBody(e.target.value)}
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 font-mono text-[11px] text-[var(--ink)]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
              Rewritten Output Preview
            </span>
            {dryRunResult.appliedRules.length > 0 && (
              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                Applied: {dryRunResult.appliedRules.join(', ')}
              </span>
            )}
          </div>
          <div
            data-testid="mr-dryrun-output"
            className="border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2.5 font-mono text-[11px] text-[var(--ink)] space-y-2 min-h-[168px]"
          >
            <div className="text-[var(--ink-muted)] break-all">
              <span className="text-[var(--ink-faint)]">URL: </span>
              {dryRunResult.url}
            </div>
            <pre className="whitespace-pre-wrap break-words border-t border-[var(--border)] pt-2 text-[11px] text-[var(--ink)]">
              {dryRunResult.headersText || '(no headers)'}
            </pre>
            <pre className="whitespace-pre-wrap break-words border-t border-[var(--border)] pt-2 text-[11px] text-emerald-700 dark:text-emerald-300">
              {dryRunResult.body || '(empty body)'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
