import React, { useMemo, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Plus, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { decodeJwtPreview, isOAuthTokenExpired, maskOAuthToken } from '../shared/oauth';
import type { OAuthTokenEntry } from '../shared/types';

interface OAuthVaultPanelProps {
  tokens: OAuthTokenEntry[];
  onSaveToken: (token: Partial<OAuthTokenEntry>) => Promise<void>;
  onDeleteToken: (id: string) => Promise<void>;
  onOpenSandboxLab: () => void;
  onNotify: (msg: string) => void;
}

function createSampleQaJwt(): string {
  const encodeB64Url = (obj: unknown) => {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const header = encodeB64Url({ alg: 'HS256', typ: 'JWT', kid: 'prismqa-test-key' });
  const payload = encodeB64Url({
    sub: 'qa-automation-runner',
    iss: 'prismqa-local-vault',
    scope: 'sandbox:read sandbox:write',
    iat: nowSec,
    exp: nowSec + 3600,
  });
  return `${header}.${payload}.prismqa_demo_signature`;
}

export const OAuthVaultPanel: React.FC<OAuthVaultPanelProps> = ({
  tokens,
  onSaveToken,
  onDeleteToken,
  onOpenSandboxLab,
  onNotify,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [tokenType, setTokenType] = useState('Bearer');
  const [headerName, setHeaderName] = useState('Authorization');
  const [urlPattern, setUrlPattern] = useState('127.0.0.1:3000');
  const [scope, setScope] = useState('sandbox:read sandbox:write');
  const [expiresAt, setExpiresAt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(tokens[0]?.id || null);
  const [revealSecret, setRevealSecret] = useState(false);
  const [verifyOutput, setVerifyOutput] = useState<string | null>(null);

  const selectedToken = useMemo(
    () => tokens.find((t) => t.id === selectedId) || tokens[0] || null,
    [tokens, selectedId],
  );

  const decodedJwt = useMemo(() => {
    return selectedToken ? decodeJwtPreview(selectedToken.accessToken) : null;
  }, [selectedToken]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setAccessToken('');
    setTokenType('Bearer');
    setHeaderName('Authorization');
    setUrlPattern('127.0.0.1:3000');
    setScope('sandbox:read sandbox:write');
    setExpiresAt('');
    setEnabled(true);
  };

  const handleLoadForEdit = (tok: OAuthTokenEntry) => {
    setEditingId(tok.id);
    setName(tok.name);
    setAccessToken(tok.accessToken);
    setTokenType(tok.tokenType);
    setHeaderName(tok.headerName);
    setUrlPattern(tok.urlPattern);
    setScope(tok.scope || '');
    setExpiresAt(tok.expiresAt || '');
    setEnabled(tok.enabled);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !accessToken.trim()) return;
    await onSaveToken({
      id: editingId || undefined,
      name: name.trim(),
      accessToken: accessToken.trim(),
      tokenType: tokenType.trim() || 'Bearer',
      headerName: headerName.trim() || 'Authorization',
      urlPattern: urlPattern.trim() || '*',
      scope: scope.trim() || undefined,
      expiresAt: expiresAt.trim() || undefined,
      enabled,
    });
    onNotify(editingId ? `Updated OAuth token "${name.trim()}".` : `Saved OAuth token "${name.trim()}" to encrypted vault.`);
    resetForm();
  };

  const handleVerifyTokenEndpoint = async (tok: OAuthTokenEntry) => {
    try {
      const scheme = tok.tokenType.trim();
      const val = scheme ? `${scheme} ${tok.accessToken.trim()}` : tok.accessToken.trim();
      const res = await fetch('/api/sandbox/oauth-whoami', {
        headers: {
          [tok.headerName || 'Authorization']: val,
        },
      });
      const data = await res.json();
      setVerifyOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setVerifyOutput(err instanceof Error ? err.message : 'Verification request failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[var(--border-strong)] pb-4">
        <div>
          <h1 className="font-brand text-xl font-extrabold uppercase tracking-tight text-[var(--ink)]">
            OAuth Token Vault
          </h1>
          <p className="text-xs font-mono text-[var(--ink-muted)] mt-1">
            Store encrypted bearer tokens, inspect decoded JWT claims, and auto-inject credentials into matching proxy requests.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSandboxLab}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs text-[var(--ink)] uppercase whitespace-nowrap"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
          <span>Open Auth Test Lab</span>
        </button>
      </div>

      <div className="px-4 py-2.5 border border-emerald-500/35 bg-emerald-500/5 font-mono text-xs text-[var(--ink-muted)] flex items-center gap-2.5">
        <KeyRound className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
        <span>
          Tokens persist inside your AES-256-GCM encrypted workspace vault and are automatically redacted ([REDACTED ***]) in Network logs, HAR archives, Postman collections, and shell scripts.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Add / Edit OAuth Token Form */}
        <section className="lg:col-span-5 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">
              {editingId ? 'Edit Vault Token' : 'Store OAuth / Bearer Token'}
            </h2>
            <button
              type="button"
              onClick={() => {
                if (!name.trim()) setName('Sandbox QA JWT');
                setAccessToken(createSampleQaJwt());
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)] whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3 text-[var(--accent)]" aria-hidden="true" />
              <span>Generate Sample JWT</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label htmlFor="oauth-name" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Token Label
              </label>
              <input
                id="oauth-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Staging API Bearer"
                required
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="oauth-pattern" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  URL / Host Pattern
                </label>
                <input
                  id="oauth-pattern"
                  type="text"
                  value={urlPattern}
                  onChange={(e) => setUrlPattern(e.target.value)}
                  placeholder="127.0.0.1:3000 or *"
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="oauth-type" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Scheme / Prefix
                </label>
                <input
                  id="oauth-type"
                  type="text"
                  value={tokenType}
                  onChange={(e) => setTokenType(e.target.value)}
                  placeholder="Bearer"
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="oauth-header" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Header Name
                </label>
                <input
                  id="oauth-header"
                  type="text"
                  value={headerName}
                  onChange={(e) => setHeaderName(e.target.value)}
                  placeholder="Authorization"
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="oauth-scope" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Scopes (Optional)
                </label>
                <input
                  id="oauth-scope"
                  type="text"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                  placeholder="read write"
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label htmlFor="oauth-secret" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Access Token / JWT Value
              </label>
              <textarea
                id="oauth-secret"
                rows={3}
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="Paste raw bearer token or JWT..."
                required
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] p-2.5 text-xs font-mono"
              />
            </div>

            <label className="flex items-center gap-2 font-mono text-xs text-[var(--ink)] cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Auto-inject header on matching outbound browser & proxy requests</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-xs font-bold uppercase"
              >
                {editingId ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{editingId ? 'Update Token' : 'Save Token to Vault'}</span>
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-xs text-[var(--ink)] uppercase"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Stored Tokens & JWT Claims Inspector */}
        <section className="lg:col-span-7 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">
              Stored Credentials ({tokens.length})
            </h2>
          </div>

          {tokens.length === 0 ? (
            <div className="p-8 border border-dashed border-[var(--border-strong)] text-center font-mono text-xs text-[var(--ink-muted)]">
              No OAuth tokens stored yet. Add a token or generate a sample JWT on the left to enable automatic header injection.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="divide-y divide-[var(--border)] border border-[var(--border)] max-h-60 overflow-auto">
                {tokens.map((tok) => {
                  const expired = isOAuthTokenExpired(tok);
                  const active = selectedToken?.id === tok.id;
                  return (
                    <div
                      key={tok.id}
                      className={`p-3 flex flex-wrap items-center justify-between gap-3 font-mono text-xs ${
                        active ? 'bg-[var(--accent-dim)]' : 'bg-[var(--surface-deep)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(tok.id);
                          setVerifyOutput(null);
                        }}
                        className="text-left flex-1 min-w-[180px]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[var(--ink)]">{tok.name}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 border uppercase ${
                              tok.enabled
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                                : 'border-[var(--border)] text-[var(--ink-faint)]'
                            }`}
                          >
                            {tok.enabled ? 'Auto-Inject' : 'Paused'}
                          </span>
                          {expired && (
                            <span className="text-[10px] px-1.5 py-0.5 border border-red-500/40 bg-red-500/10 text-red-500 uppercase">
                              Expired
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                          {tok.headerName}: {tok.tokenType} {maskOAuthToken(tok.accessToken)} · Match: {tok.urlPattern}
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onSaveToken({ ...tok, enabled: !tok.enabled }).then(() =>
                              onNotify(`${!tok.enabled ? 'Enabled' : 'Disabled'} OAuth auto-injection for "${tok.name}".`),
                            )
                          }
                          className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[10px] uppercase"
                        >
                          {tok.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLoadForEdit(tok)}
                          className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[10px] uppercase"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete token ${tok.name}`}
                          onClick={() => void onDeleteToken(tok.id)}
                          className="p-1.5 border border-red-500/30 text-red-500 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {selectedToken && (
                <div className="p-4 border border-[var(--border-strong)] bg-[var(--surface-deep)] space-y-3 font-mono text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-[var(--ink)]">
                      Inspecting: {selectedToken.name}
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
                        onClick={() => void handleVerifyTokenEndpoint(selectedToken)}
                        className="px-2.5 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-bold text-[10px] uppercase"
                      >
                        Test WhoAmI Endpoint
                      </button>
                    </div>
                  </div>

                  <div className="p-2 border border-[var(--border)] bg-[var(--surface)] text-[11px] break-all text-[var(--ink-muted)]">
                    {selectedToken.headerName}: {selectedToken.tokenType}{' '}
                    {revealSecret ? selectedToken.accessToken : maskOAuthToken(selectedToken.accessToken)}
                  </div>

                  {decodedJwt?.isJwt ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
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
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      Opaque bearer token (not a 3-part JWT). Scope: {selectedToken.scope || 'none specified'}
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
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
