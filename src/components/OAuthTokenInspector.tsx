import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { workbenchApi } from '../services/workbenchApi';
import {
  decodeJwtPreview,
  inspectOAuthTokenScopes,
  maskOAuthToken,
  OAUTH_PERMISSION_PRESETS,
  validateOAuthPermissions,
  type OAuthScopeSource,
} from '../shared/oauth';
import type { OAuthTokenEntry } from '../shared/types';

export interface OAuthTokenInspectorProps {
  token: OAuthTokenEntry;
}

const SCOPE_SOURCE_LABELS: Record<OAuthScopeSource, string> = {
  metadata: 'Vault Scope',
  'jwt:scope': 'JWT scope',
  'jwt:scp': 'JWT scp',
  'jwt:permissions': 'JWT permissions',
  'jwt:roles': 'JWT roles',
};

export const OAuthTokenInspector: React.FC<OAuthTokenInspectorProps> = ({ token }) => {
  const [revealSecret, setRevealSecret] = useState(false);
  const [verifyOutput, setVerifyOutput] = useState<string | null>(null);
  const [requiredScopesInput, setRequiredScopesInput] = useState('sandbox:read sandbox:write');

  useEffect(() => {
    setVerifyOutput(null);
  }, [token.id]);

  const decodedJwt = useMemo(() => decodeJwtPreview(token.accessToken), [token.accessToken]);

  const scopeInspection = useMemo(() => inspectOAuthTokenScopes(token), [token]);

  const permissionValidation = useMemo(
    () => validateOAuthPermissions(token, requiredScopesInput),
    [token, requiredScopesInput],
  );

  const handleVerifyTokenEndpoint = async () => {
    try {
      const scheme = token.tokenType.trim();
      const val = scheme ? `${scheme} ${token.accessToken.trim()}` : token.accessToken.trim();
      const data = await workbenchApi.probeSandboxOAuthWhoami(token.headerName || 'Authorization', val);
      setVerifyOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setVerifyOutput(err instanceof Error ? err.message : 'Verification request failed');
    }
  };

  return (
    <div className="p-4 border border-[var(--border-strong)] bg-[var(--surface-deep)] space-y-3 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-bold text-[var(--ink)]">
          Inspecting: {token.name}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRevealSecret((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[10px] uppercase"
          >
            {revealSecret ? <EyeOff className="w-3 h-3" aria-hidden="true" /> : <Eye className="w-3 h-3" aria-hidden="true" />}
            <span>{revealSecret ? 'Mask Secret' : 'Reveal Secret'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleVerifyTokenEndpoint()}
            className="px-2.5 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-bold text-[10px] uppercase"
          >
            Test WhoAmI Endpoint
          </button>
        </div>
      </div>

      <div className="p-2 border border-[var(--border)] bg-[var(--surface)] text-[11px] break-all text-[var(--ink-muted)]">
        {token.headerName}: {token.tokenType}{' '}
        {revealSecret ? token.accessToken : maskOAuthToken(token.accessToken)}
      </div>

      {/* Scope & Claims Audit */}
      <div
        data-testid="oauth-scope-audit"
        className="pt-3 border-t border-[var(--border)] space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink)]">
            Scope Inspection &amp; Claims Audit
          </div>
          <div className="text-[10px] text-[var(--ink-muted)] tabular-nums">
            {scopeInspection.effectiveScopes.length} effective scope
            {scopeInspection.effectiveScopes.length === 1 ? '' : 's'}
            {' · '}Metadata: {scopeInspection.metadataScopes.length}
            {' · '}JWT Claims: {scopeInspection.jwtScopes.length}
          </div>
        </div>

        {scopeInspection.isJwt && (
          <div className="text-[11px] text-[var(--ink-muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Alg: <strong className="text-[var(--ink)]">{scopeInspection.algorithm || 'unknown'}</strong></span>
            {scopeInspection.subject && (
              <>
                <span aria-hidden="true">·</span>
                <span>Sub: <strong className="text-[var(--ink)]">{scopeInspection.subject}</strong></span>
              </>
            )}
            {scopeInspection.issuer && (
              <>
                <span aria-hidden="true">·</span>
                <span>Iss: <strong className="text-[var(--ink)]">{scopeInspection.issuer}</strong></span>
              </>
            )}
            {scopeInspection.audience.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>Aud: <strong className="text-[var(--ink)]">{scopeInspection.audience.join(', ')}</strong></span>
              </>
            )}
          </div>
        )}

        {scopeInspection.notices.length > 0 && (
          <div className="space-y-1.5" data-testid="oauth-audit-notices">
            {scopeInspection.notices.map((notice) => {
              const isError = notice.severity === 'error';
              const isWarning = notice.severity === 'warning';
              return (
                <div
                  key={notice.code}
                  className={`px-2.5 py-1.5 border-l-2 text-[11px] flex items-start gap-2 ${
                    isError
                      ? 'border-red-500 bg-red-500/10 text-red-500'
                      : isWarning
                        ? 'border-amber-500 bg-amber-500/10 text-amber-500'
                        : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)]'
                  }`}
                >
                  {isError ? (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : isWarning ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span className="leading-snug">{notice.message}</span>
                </div>
              );
            })}
          </div>
        )}

        {scopeInspection.drift.hasDrift && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-[var(--surface)] border border-amber-500/35 p-2.5">
            <div>
              <div className="text-[10px] uppercase text-amber-500 font-bold">Only in Vault Scope</div>
              <div className="text-[var(--ink)] mt-0.5">
                {scopeInspection.drift.onlyInMetadata.length > 0
                  ? scopeInspection.drift.onlyInMetadata.join(', ')
                  : 'None'}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-amber-500 font-bold">Only in JWT Claims</div>
              <div className="text-[var(--ink)] mt-0.5">
                {scopeInspection.drift.onlyInJwt.length > 0
                  ? scopeInspection.drift.onlyInJwt.join(', ')
                  : 'None'}
              </div>
            </div>
          </div>
        )}

        {scopeInspection.effectiveScopes.length > 0 ? (
          <div className="border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
            <table className="w-full text-left text-[11px] font-mono">
              <thead className="bg-[var(--sidebar-bg)] text-[10px] uppercase text-[var(--ink-muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="py-1.5 px-2.5 font-bold">Scope</th>
                  <th className="py-1.5 px-2.5 font-bold">Resource / Action</th>
                  <th className="py-1.5 px-2.5 font-bold">Source</th>
                  <th className="py-1.5 px-2.5 font-bold text-right">Access Level</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {scopeInspection.effectiveScopes.map((sc) => (
                  <tr key={sc.name}>
                    <td className="py-1.5 px-2.5 font-bold text-[var(--ink)]">{sc.name}</td>
                    <td className="py-1.5 px-2.5 text-[var(--ink-muted)]">
                      {sc.resource && sc.action ? `${sc.resource} / ${sc.action}` : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-[var(--ink-muted)]">
                      {sc.sources.map((src) => SCOPE_SOURCE_LABELS[src]).join(' · ')}
                    </td>
                    <td
                      className={`py-1.5 px-2.5 text-right font-bold uppercase ${
                        sc.risk === 'privileged'
                          ? 'text-red-500'
                          : sc.risk === 'write'
                            ? 'text-amber-500'
                            : 'text-emerald-500'
                      }`}
                    >
                      {sc.isWildcard ? 'Wildcard' : sc.risk}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-2.5 border border-dashed border-[var(--border)] text-[11px] text-[var(--ink-muted)]">
            No scopes found in token metadata or JWT claims.
          </div>
        )}
      </div>

      {/* Interactive Permission Validator */}
      <div
        data-testid="oauth-permission-validator"
        className="pt-3 border-t border-[var(--border)] space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="oauth-required-scopes"
            className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink)]"
          >
            Permission Validator
          </label>
          <div className="flex flex-wrap items-center gap-1">
            {OAUTH_PERMISSION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setRequiredScopesInput(preset.scopes)}
                className="px-2 py-0.5 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[10px] uppercase text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <input
          id="oauth-required-scopes"
          data-testid="oauth-required-scopes"
          type="text"
          value={requiredScopesInput}
          onChange={(e) => setRequiredScopesInput(e.target.value)}
          placeholder="Enter required scopes separated by spaces or commas (e.g. sandbox:read admin:delete)"
          className="w-full border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
        />

        <div
          data-testid="oauth-validation-verdict"
          className={`px-3 py-2 border flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            permissionValidation.effectiveStatus === 'pass'
              ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-500'
              : permissionValidation.effectiveStatus === 'expired'
                ? 'border-amber-500/45 bg-amber-500/10 text-amber-500'
                : permissionValidation.effectiveStatus === 'fail'
                  ? 'border-red-500/45 bg-red-500/10 text-red-500'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {permissionValidation.effectiveStatus === 'pass' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : permissionValidation.effectiveStatus === 'expired' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : permissionValidation.effectiveStatus === 'fail' ? (
              <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="font-bold uppercase shrink-0">
              {permissionValidation.effectiveStatus === 'pass'
                ? 'PASS'
                : permissionValidation.effectiveStatus === 'expired'
                  ? 'EXPIRED'
                  : permissionValidation.effectiveStatus === 'fail'
                    ? 'FAIL'
                    : 'READY'}
            </span>
            <span className="text-[var(--ink)] truncate">{permissionValidation.summary}</span>
          </div>
          {permissionValidation.checks.length > 0 && (
            <span className="font-bold tabular-nums shrink-0">
              {permissionValidation.grantedCount} / {permissionValidation.checks.length} granted
            </span>
          )}
        </div>

        {permissionValidation.checks.length > 0 && (
          <div
            data-testid="oauth-validation-rows"
            className="border border-[var(--border)] bg-[var(--surface)] overflow-x-auto"
          >
            <table className="w-full text-left text-[11px] font-mono">
              <thead className="bg-[var(--sidebar-bg)] text-[10px] uppercase text-[var(--ink-muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="py-1.5 px-2.5 font-bold">Required Permission</th>
                  <th className="py-1.5 px-2.5 font-bold">Result</th>
                  <th className="py-1.5 px-2.5 font-bold text-right">Match Rule</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {permissionValidation.checks.map((row) => (
                  <tr key={row.permission}>
                    <td className="py-1.5 px-2.5 font-bold text-[var(--ink)]">{row.permission}</td>
                    <td
                      className={`py-1.5 px-2.5 font-bold uppercase ${
                        row.status === 'granted' ? 'text-emerald-500' : 'text-red-500'
                      }`}
                    >
                      {row.status === 'granted' ? 'GRANTED' : 'MISSING'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right text-[var(--ink-muted)]">
                      {row.matchType === 'exact'
                        ? 'Exact match'
                        : row.matchType === 'wildcard'
                          ? `Wildcard via ${row.matchedBy}`
                          : 'Not granted'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {decodedJwt?.isJwt ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[var(--border)]">
          <div>
            <div className="text-[10px] uppercase text-[var(--ink-muted)] mb-1">JWT Header</div>
            <pre className="p-2 border border-[var(--border)] bg-[var(--surface)] text-[11px] whitespace-pre-wrap break-all text-[var(--ink)]">
              {JSON.stringify(decodedJwt.header, null, 2)}
            </pre>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              JWT Claims {decodedJwt.expiresAtIso ? `· Exp ${decodedJwt.expiresAtIso}` : ''}
            </div>
            <pre className="p-2 border border-[var(--border)] bg-[var(--surface)] text-[11px] whitespace-pre-wrap break-all text-[var(--ink)]">
              {JSON.stringify(decodedJwt.payload, null, 2)}
            </pre>
          </div>
        </div>
      ) : (
        <div className="text-[11px] text-[var(--ink-muted)] pt-2 border-t border-[var(--border)]">
          Opaque bearer token (not a 3-part JWT). Scope: {token.scope || 'none specified'}
        </div>
      )}

      {verifyOutput && (
        <div>
          <div className="text-[10px] uppercase text-emerald-500 font-bold mb-1">
            Sandbox /api/sandbox/oauth-whoami Verification Response
          </div>
          <pre
            data-testid="oauth-whoami-result"
            className="p-2 border border-emerald-500/40 bg-[var(--surface)] text-[11px] text-[var(--ink)] overflow-x-auto"
          >
            {verifyOutput}
          </pre>
        </div>
      )}
    </div>
  );
};
