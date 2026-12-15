import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  RefreshCw,
  Download,
  Search,
  CheckCircle2,
  AlertTriangle,
  Radar,
  FileText,
} from 'lucide-react';
import {
  exportSecurityReportMarkdown,
  runSecurityVulnerabilityScan,
  type SecurityCategory,
  type SecurityFinding,
  type SecuritySeverity,
} from '../shared/securityScan';
import type { CookieItem, NetworkLogEntry, OAuthTokenEntry } from '../shared/types';

interface SecurityScanPanelProps {
  networkLogs: NetworkLogEntry[];
  cookies: CookieItem[];
  oauthTokens: OAuthTokenEntry[];
  onProbeSandbox: () => Promise<void>;
  onNotify: (msg: string) => void;
}

type CategoryFilter = 'all' | 'critical-high' | SecurityCategory;

const SEVERITY_BADGE_CLASS: Record<SecuritySeverity, string> = {
  critical: 'border-red-500/70 bg-red-500/15 text-red-500 font-bold',
  high: 'border-orange-500/70 bg-orange-500/15 text-orange-500 font-bold',
  medium: 'border-amber-500/60 bg-amber-500/10 text-amber-500 font-bold',
  low: 'border-sky-500/50 bg-sky-500/10 text-sky-400',
  info: 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)]',
};

const CATEGORY_LABEL: Record<SecurityCategory, string> = {
  'owasp-top10': 'OWASP Top 10',
  'cors-headers': 'CORS & Headers',
  'jwt-weakness': 'JWT Weakness',
  'cookies-storage': 'Cookie Security',
};

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const SecurityScanPanel: React.FC<SecurityScanPanelProps> = ({
  networkLogs,
  cookies,
  oauthTokens,
  onProbeSandbox,
  onNotify,
}) => {
  const [scanSalt, setScanSalt] = useState(0);
  const [probing, setProbing] = useState(false);
  const [filterMode, setFilterMode] = useState<CategoryFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);

  const report = useMemo(() => {
    void scanSalt;
    return runSecurityVulnerabilityScan({
      networkLogs,
      cookies,
      oauthTokens,
    });
  }, [networkLogs, cookies, oauthTokens, scanSalt]);

  const filteredFindings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return report.findings.filter((f) => {
      if (filterMode === 'critical-high') {
        if (f.severity !== 'critical' && f.severity !== 'high') return false;
      } else if (filterMode !== 'all' && f.category !== filterMode) {
        return false;
      }
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.ruleId.toLowerCase().includes(q) ||
        f.owaspRef.toLowerCase().includes(q) ||
        f.endpoint.toLowerCase().includes(q) ||
        f.evidence.toLowerCase().includes(q)
      );
    });
  }, [report.findings, filterMode, searchTerm]);

  const selectedFinding: SecurityFinding | null = useMemo(() => {
    if (filteredFindings.length === 0) return null;
    return filteredFindings.find((f) => f.id === selectedFindingId) || filteredFindings[0];
  }, [filteredFindings, selectedFindingId]);

  const handleProbe = async () => {
    setProbing(true);
    try {
      await onProbeSandbox();
      setScanSalt((s) => s + 1);
      onNotify('Probed sandbox API routes & refreshed passive security audit.');
    } finally {
      setProbing(false);
    }
  };

  const handleExportJson = () => {
    triggerDownload(
      JSON.stringify(report, null, 2),
      `prismqa-security-report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
      'application/json',
    );
    onNotify(`Exported JSON security audit (${report.summary.totalFindings} findings).`);
  };

  const handleExportMarkdown = () => {
    const md = exportSecurityReportMarkdown(report);
    triggerDownload(
      md,
      `prismqa-security-report-${new Date().toISOString().replace(/[:.]/g, '-')}.md`,
      'text/markdown',
    );
    onNotify(`Exported Markdown security report (${report.summary.totalFindings} findings).`);
  };

  const { summary } = report;
  const gradeColor =
    summary.grade === 'A'
      ? 'text-emerald-500'
      : summary.grade === 'B'
        ? 'text-sky-400'
        : summary.grade === 'C'
          ? 'text-amber-500'
          : 'text-red-500';

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <section className="panel-chrome p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-faint)] font-bold">
            <span className="text-[var(--accent)]">// </span>Security Audit · Passive Traffic &amp; Token Inspector
          </div>
          <h1 className="font-brand text-xl font-extrabold uppercase tracking-tight text-[var(--ink)]">
            Automated API Security Vulnerability Scan
          </h1>
          <p className="text-xs text-[var(--ink-muted)] max-w-3xl">
            Audits captured proxy/CDP HTTP responses, CORS policies, security headers, cookies, and OAuth Vault JWTs for
            OWASP Top 10 &amp; API Security weaknesses—with automatic credential masking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="security-probe-sandbox-btn"
            disabled={probing}
            onClick={() => void handleProbe()}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--accent)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap disabled:opacity-50"
          >
            <Radar className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{probing ? 'Probing Sandbox...' : 'Probe Sandbox APIs'}</span>
          </button>

          <button
            type="button"
            data-testid="security-rescan-btn"
            onClick={() => {
              setScanSalt((s) => s + 1);
              onNotify(`Re-scanned ${summary.endpointsScanned} request(s), ${summary.cookiesScanned} cookie(s), ${summary.tokensScanned} JWT(s).`);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)] uppercase whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Re-Scan</span>
          </button>

          <button
            type="button"
            data-testid="security-export-json-btn"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)] uppercase whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>JSON</span>
          </button>

          <button
            type="button"
            data-testid="security-export-md-btn"
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)] uppercase whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Markdown</span>
          </button>
        </div>
      </section>

      {/* Summary KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3" aria-label="Security scan summary metrics">
        <div className="panel-chrome p-3.5 flex flex-col justify-between">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-faint)] font-bold">
            Posture Score
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span data-testid="security-grade" className={`text-2xl font-bold ${gradeColor}`}>
              {summary.grade}
            </span>
            <span className="text-xs text-[var(--ink-muted)]">{summary.score}/100</span>
          </div>
        </div>

        <div className="panel-chrome p-3.5 flex flex-col justify-between">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-faint)] font-bold">
            Critical / High
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--ink)]">
            <span className={summary.critical > 0 ? 'text-red-500' : ''}>{summary.critical}</span>
            <span className="text-[var(--ink-faint)] mx-1">/</span>
            <span className={summary.high > 0 ? 'text-orange-500' : ''}>{summary.high}</span>
          </div>
        </div>

        <div className="panel-chrome p-3.5 flex flex-col justify-between">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-faint)] font-bold">
            CORS &amp; Headers
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--ink)]">
            {summary.corsHeaderCount}
          </div>
        </div>

        <div className="panel-chrome p-3.5 flex flex-col justify-between">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-faint)] font-bold">
            JWT Weaknesses
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--ink)]">
            {summary.jwtWeaknessCount}
          </div>
        </div>

        <div className="panel-chrome p-3.5 flex flex-col justify-between col-span-2 md:col-span-1">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-faint)] font-bold">
            Audited Scope
          </div>
          <div className="mt-1 font-mono text-xs tabular-nums text-[var(--ink)]">
            {summary.endpointsScanned} reqs · {summary.cookiesScanned} cookies · {summary.tokensScanned} JWTs
          </div>
        </div>
      </section>

      {/* Filter Toolbar + Split Table / Remediation View */}
      <section className="panel-chrome overflow-hidden">
        <div className="px-3 py-2.5 border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter findings by category">
            {(
              [
                ['all', `All (${summary.totalFindings})`],
                ['critical-high', `Critical & High (${summary.critical + summary.high})`],
                ['cors-headers', `CORS & Headers (${summary.corsHeaderCount})`],
                ['jwt-weakness', `JWT (${summary.jwtWeaknessCount})`],
                ['owasp-top10', `OWASP Top 10 (${summary.owaspCount})`],
                ['cookies-storage', `Cookies (${summary.cookieCount})`],
              ] as Array<[CategoryFilter, string]>
            ).map(([key, label]) => {
              const active = filterMode === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilterMode(key)}
                  className={`px-2.5 py-1 border font-mono text-[11px] uppercase whitespace-nowrap transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                      : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--ink-faint)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search vulnerability findings"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search rule, OWASP, endpoint..."
              className="pl-8 pr-3 py-1.5 w-60 border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {filteredFindings.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" aria-hidden="true" />
            <div className="font-mono text-xs font-bold text-[var(--ink)]">
              {summary.endpointsScanned === 0 && summary.cookiesScanned === 0 && summary.tokensScanned === 0
                ? 'No captured traffic, cookies, or OAuth tokens yet.'
                : 'No vulnerabilities match your active filter.'}
            </div>
            <p className="font-mono text-[11px] text-[var(--ink-muted)] max-w-lg mx-auto">
              Browse inside Browser &amp; Proxy or click &ldquo;Probe Sandbox APIs&rdquo; above to capture live requests and audit CORS, headers, cookies, and JWT claims.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
            <div className="lg:col-span-7 max-h-[420px] overflow-auto">
              <table className="w-full text-left border-collapse font-mono text-[11px]">
                <thead className="sticky top-0 bg-[var(--sidebar-bg)] border-b-2 border-[var(--border-strong)] text-[10px] uppercase tracking-[0.08em] text-[var(--ink-muted)]">
                  <tr>
                    <th className="py-2 px-3 font-bold">Severity</th>
                    <th className="py-2 px-3 font-bold">OWASP / Rule</th>
                    <th className="py-2 px-3 font-bold">Vulnerability &amp; Target</th>
                    <th className="py-2 px-3 font-bold text-right">Hits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredFindings.map((finding) => {
                    const selected = selectedFinding?.id === finding.id;
                    return (
                      <tr
                        key={finding.id}
                        className={`transition-colors ${
                          selected ? 'bg-[var(--accent-dim)]' : 'hover:bg-[var(--accent-dim)]/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 border text-[10px] uppercase ${SEVERITY_BADGE_CLASS[finding.severity]}`}
                          >
                            {finding.severity}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 align-top whitespace-nowrap">
                          <div className="text-[var(--ink)] font-bold">{finding.ruleId}</div>
                          <div className="text-[10px] text-[var(--ink-muted)]">{finding.owaspRef.split(' ')[0]}</div>
                        </td>
                        <td className="py-2.5 px-3 align-top max-w-[300px]">
                          <button
                            type="button"
                            onClick={() => setSelectedFindingId(finding.id)}
                            className="text-left w-full focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                          >
                            <div className="font-semibold text-[var(--ink)] truncate" title={finding.title}>
                              {finding.title}
                            </div>
                            <div className="text-[10px] text-[var(--ink-muted)] truncate mt-0.5" title={finding.endpoint}>
                              {finding.endpoint}
                            </div>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 align-top text-right tabular-nums text-[var(--ink-muted)]">
                          {finding.occurrences}×
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {selectedFinding && (
              <div className="lg:col-span-5 max-h-[420px] overflow-auto p-4 space-y-3.5 bg-[var(--surface-deep)] text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase">
                      <span className={`px-2 py-0.5 border ${SEVERITY_BADGE_CLASS[selectedFinding.severity]}`}>
                        {selectedFinding.severity}
                      </span>
                      <span className="px-2 py-0.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)]">
                        {CATEGORY_LABEL[selectedFinding.category]}
                      </span>
                    </div>
                    <h2 className="font-brand text-sm font-extrabold text-[var(--ink)]">
                      {selectedFinding.title}
                    </h2>
                  </div>
                  <ShieldAlert className="w-4 h-4 text-[var(--accent)] shrink-0 mt-1" aria-hidden="true" />
                </div>

                <div className="p-2.5 border border-[var(--border)] bg-[var(--surface)] font-mono text-[11px] space-y-1">
                  <div>
                    <span className="text-[var(--ink-faint)]">STANDARD: </span>
                    <span className="text-[var(--ink)] font-bold">{selectedFinding.owaspRef}</span>
                  </div>
                  <div className="break-all">
                    <span className="text-[var(--ink-faint)]">TARGET: </span>
                    <span className="text-[var(--ink)]">{selectedFinding.endpoint}</span>
                  </div>
                </div>

                <div>
                  <div className="font-mono text-[10px] uppercase font-bold text-[var(--ink-faint)] mb-1">
                    Risk Analysis
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{selectedFinding.description}</p>
                </div>

                <div>
                  <div className="font-mono text-[10px] uppercase font-bold text-[var(--ink-faint)] mb-1">
                    Masked Evidence
                  </div>
                  <pre
                    data-testid="security-finding-evidence"
                    className="p-2.5 border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[11px] text-[var(--ink)] whitespace-pre-wrap break-all"
                  >
                    {selectedFinding.evidence}
                  </pre>
                </div>

                <div className="p-3 border border-emerald-500/30 bg-emerald-500/5 space-y-1">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-emerald-500">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Recommended Remediation</span>
                  </div>
                  <p className="text-xs text-[var(--ink)] leading-relaxed">{selectedFinding.remediation}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
