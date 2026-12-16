import React from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import type { SecurityCategory, SecurityFinding, SecuritySeverity } from '../shared/securityScan';

export const SEVERITY_BADGE_CLASS: Record<SecuritySeverity, string> = {
  critical: 'border-red-500/70 bg-red-500/15 text-red-500 font-bold',
  high: 'border-orange-500/70 bg-orange-500/15 text-orange-500 font-bold',
  medium: 'border-amber-500/60 bg-amber-500/10 text-amber-500 font-bold',
  low: 'border-sky-500/50 bg-sky-500/10 text-sky-400',
  info: 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)]',
};

export const CATEGORY_LABEL: Record<SecurityCategory, string> = {
  'owasp-top10': 'OWASP Top 10',
  'cors-headers': 'CORS & Headers',
  'jwt-weakness': 'JWT Weakness',
  'cookies-storage': 'Cookie Security',
};

interface SecurityFindingDetailPaneProps {
  finding: SecurityFinding;
}

export const SecurityFindingDetailPane: React.FC<SecurityFindingDetailPaneProps> = ({ finding }) => {
  return (
    <div className="lg:col-span-5 max-h-[420px] overflow-auto p-4 space-y-3.5 bg-[var(--surface-deep)] text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase">
            <span className={`px-2 py-0.5 border ${SEVERITY_BADGE_CLASS[finding.severity]}`}>
              {finding.severity}
            </span>
            <span className="px-2 py-0.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)]">
              {CATEGORY_LABEL[finding.category]}
            </span>
          </div>
          <h2 className="font-brand text-sm font-extrabold text-[var(--ink)]">{finding.title}</h2>
        </div>
        <ShieldAlert className="w-4 h-4 text-[var(--accent)] shrink-0 mt-1" aria-hidden="true" />
      </div>

      <div className="p-2.5 border border-[var(--border)] bg-[var(--surface)] font-mono text-[11px] space-y-1">
        <div>
          <span className="text-[var(--ink-faint)]">STANDARD: </span>
          <span className="text-[var(--ink)] font-bold">{finding.owaspRef}</span>
        </div>
        <div className="break-all">
          <span className="text-[var(--ink-faint)]">TARGET: </span>
          <span className="text-[var(--ink)]">{finding.endpoint}</span>
        </div>
      </div>

      <div>
        <div className="font-mono text-[10px] uppercase font-bold text-[var(--ink-faint)] mb-1">
          Risk Analysis
        </div>
        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{finding.description}</p>
      </div>

      <div>
        <div className="font-mono text-[10px] uppercase font-bold text-[var(--ink-faint)] mb-1">
          Masked Evidence
        </div>
        <pre
          data-testid="security-finding-evidence"
          className="p-2.5 border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[11px] text-[var(--ink)] whitespace-pre-wrap break-all"
        >
          {finding.evidence}
        </pre>
      </div>

      <div className="p-3 border border-emerald-500/30 bg-emerald-500/5 space-y-1">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-emerald-500">
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Recommended Remediation</span>
        </div>
        <p className="text-xs text-[var(--ink)] leading-relaxed">{finding.remediation}</p>
      </div>
    </div>
  );
};
