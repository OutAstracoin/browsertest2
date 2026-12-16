import React from 'react';
import type { BCheckRunResult, BCheckSeverity } from '../shared/bchecks';

export interface BCheckFixtureDraft {
  method: string;
  url: string;
  status: string;
  responseHeaders: string;
  responseBody: string;
}

export const SAMPLE_VULNERABLE_FIXTURE: BCheckFixtureDraft = {
  method: 'GET',
  url: 'https://staging.example.test/api/v1/account',
  status: '200',
  responseHeaders:
    'content-type: application/json\nx-powered-by: Express 4.19\nset-cookie: sid=demo_session_123; Path=/',
  responseBody:
    '{"error":"TypeError: Cannot read properties of undefined (reading \'id\')\\n    at handleAccount (/srv/app/account.js:42:11)"}',
};

export const SAMPLE_HARDENED_FIXTURE: BCheckFixtureDraft = {
  method: 'GET',
  url: 'https://staging.example.test/api/v1/health',
  status: '200',
  responseHeaders:
    'content-type: application/json\ncontent-security-policy: default-src \'self\'\nx-content-type-options: nosniff\nset-cookie: sid=demo_hardened; Path=/; HttpOnly; Secure; SameSite=Strict',
  responseBody: '{"status":"ok"}',
};

function severityClasses(sev: BCheckSeverity): string {
  if (sev === 'high') return 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-300';
  if (sev === 'medium') return 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300';
  if (sev === 'low') return 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300';
  return 'border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink-muted)]';
}

interface BChecksRunnerPaneProps {
  runnerMode: 'fixture' | 'traffic';
  onRunnerModeChange: (mode: 'fixture' | 'traffic') => void;
  fixture: BCheckFixtureDraft;
  onFixtureChange: (next: BCheckFixtureDraft) => void;
  capturedCount: number;
  runResult: BCheckRunResult | null;
  runError: string | null;
}

export const BChecksRunnerPane: React.FC<BChecksRunnerPaneProps> = ({
  runnerMode,
  onRunnerModeChange,
  fixture,
  onFixtureChange,
  capturedCount,
  runResult,
  runError,
}) => {
  const updateFixture = (patch: Partial<BCheckFixtureDraft>) => {
    onFixtureChange({ ...fixture, ...patch });
  };

  return (
    <div className="xl:col-span-4 bg-[var(--surface)] border border-[var(--border-strong)] p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
        <span className="font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
          Test Script Runner
        </span>
        <div className="inline-flex border border-[var(--border-strong)]">
          <button
            type="button"
            data-testid="bcheck-mode-fixture"
            onClick={() => onRunnerModeChange('fixture')}
            className={`px-2 py-1 font-mono text-[10px] uppercase ${
              runnerMode === 'fixture'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                : 'bg-[var(--surface-deep)] text-[var(--ink-muted)]'
            }`}
          >
            HTTP Fixture
          </button>
          <button
            type="button"
            data-testid="bcheck-mode-traffic"
            onClick={() => onRunnerModeChange('traffic')}
            className={`px-2 py-1 font-mono text-[10px] uppercase border-l border-[var(--border-strong)] ${
              runnerMode === 'traffic'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                : 'bg-[var(--surface-deep)] text-[var(--ink-muted)]'
            }`}
          >
            Proxy Traffic ({capturedCount})
          </button>
        </div>
      </div>

      {runnerMode === 'fixture' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-[var(--ink-faint)]">Fixture Presets:</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => onFixtureChange({ ...SAMPLE_VULNERABLE_FIXTURE })}
                className="px-2 py-0.5 border border-[var(--border)] bg-[var(--surface-deep)] hover:border-[var(--accent)] font-mono text-[10px] text-[var(--ink-muted)]"
              >
                Insecure Sample
              </button>
              <button
                type="button"
                onClick={() => onFixtureChange({ ...SAMPLE_HARDENED_FIXTURE })}
                className="px-2 py-0.5 border border-[var(--border)] bg-[var(--surface-deep)] hover:border-[var(--accent)] font-mono text-[10px] text-[var(--ink-muted)]"
              >
                Hardened Sample
              </button>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-1.5">
            <input
              type="text"
              aria-label="Fixture method"
              value={fixture.method}
              onChange={(e) => updateFixture({ method: e.target.value })}
              className="col-span-3 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]"
            />
            <input
              type="text"
              aria-label="Fixture status code"
              value={fixture.status}
              onChange={(e) => updateFixture({ status: e.target.value })}
              className="col-span-3 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2 py-1 font-mono text-[11px] text-[var(--ink)] tabular-nums"
            />
            <input
              type="text"
              aria-label="Fixture URL"
              value={fixture.url}
              onChange={(e) => updateFixture({ url: e.target.value })}
              className="col-span-6 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Response Headers
            </label>
            <textarea
              rows={3}
              value={fixture.responseHeaders}
              onChange={(e) => updateFixture({ responseHeaders: e.target.value })}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 font-mono text-[11px] text-[var(--ink)]"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Response Body
            </label>
            <textarea
              rows={3}
              value={fixture.responseBody}
              onChange={(e) => updateFixture({ responseBody: e.target.value })}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 font-mono text-[11px] text-[var(--ink)]"
            />
          </div>
        </div>
      ) : (
        <div className="p-3 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink-muted)]">
          Evaluates this BCheck passively against up to 150 indexed HTTP transactions stored in the local Project DB / live proxy capture buffer.
        </div>
      )}

      {runError && (
        <div role="alert" className="px-2.5 py-2 border border-red-500/60 bg-red-500/10 font-mono text-xs text-red-600 dark:text-red-300">
          {runError}
        </div>
      )}

      {/* Findings Output */}
      <div className="space-y-2 border-t border-[var(--border)] pt-3" data-testid="bcheck-findings">
        <div className="flex items-center justify-between font-mono text-[10px] uppercase text-[var(--ink-muted)]">
          <span className="font-bold">Execution Findings</span>
          {runResult && (
            <span className="tabular-nums">
              {runResult.findings.length} hit(s) / {runResult.evaluatedMessages} msg(s) · {runResult.durationMs}ms
            </span>
          )}
        </div>

        {!runResult ? (
          <div className="p-4 border border-dashed border-[var(--border-strong)] text-center font-mono text-[11px] text-[var(--ink-faint)]">
            Click &ldquo;Run BCheck&rdquo; to evaluate the active script and inspect findings.
          </div>
        ) : !runResult.valid ? (
          <div className="p-3 border border-red-500/60 bg-red-500/10 font-mono text-[11px] text-red-700 dark:text-red-300">
            Execution halted: resolve syntax diagnostics before running.
          </div>
        ) : runResult.findings.length === 0 ? (
          <div className="p-3 border border-emerald-600/40 bg-emerald-600/10 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
            Zero issues flagged across {runResult.evaluatedMessages} evaluated HTTP message(s).
          </div>
        ) : (
          <div className="space-y-2 max-h-[300px] overflow-auto">
            {runResult.findings.map((finding) => (
              <div
                key={finding.id}
                data-testid="bcheck-finding-card"
                className="border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-1.5 py-0.5 border font-mono text-[10px] font-bold uppercase ${severityClasses(
                      finding.severity,
                    )}`}
                  >
                    {finding.severity} · {finding.confidence}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                    {finding.method} {finding.status}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-[var(--ink)] break-all">{finding.url}</div>
                <p className="text-[11px] text-[var(--ink-muted)]">{finding.detail}</p>
                <div className="px-2 py-1 bg-[var(--surface)] border border-[var(--border)] font-mono text-[10px] text-[var(--ink)] break-all">
                  Evidence: {finding.matchedEvidence}
                </div>
                <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                  Remediation: {finding.remediation}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
