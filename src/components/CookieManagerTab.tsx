import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { CookieItem } from '../shared/types';

interface CookieManagerTabProps {
  cookies: CookieItem[];
  search: string;
  onAddCookie: (cookie: CookieItem) => Promise<void>;
  onDeleteCookie: (name: string, domain: string, path: string) => Promise<void>;
}

export const CookieManagerTab: React.FC<CookieManagerTabProps> = ({
  cookies,
  search,
  onAddCookie,
  onDeleteCookie,
}) => {
  const [cookieName, setCookieName] = useState('');
  const [cookieValue, setCookieValue] = useState('');
  const [cookieDomain, setCookieDomain] = useState('127.0.0.1');
  const [cookiePath, setCookiePath] = useState('/');

  const filteredCookies = useMemo(() => {
    if (!search.trim()) return cookies;
    const q = search.toLowerCase();
    return cookies.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.value.toLowerCase().includes(q) ||
        c.domain.toLowerCase().includes(q),
    );
  }, [cookies, search]);

  const handleCreateCookie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookieName.trim()) return;
    await onAddCookie({
      name: cookieName.trim(),
      value: cookieValue,
      domain: cookieDomain.trim() || '127.0.0.1',
      path: cookiePath.trim() || '/',
      sameSite: 'Lax',
    });
    setCookieName('');
    setCookieValue('');
  };

  return (
    <div className="p-3 space-y-3">
      <form onSubmit={handleCreateCookie} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
        <div>
          <label htmlFor="ck-name" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
            Cookie Name
          </label>
          <input
            id="ck-name"
            type="text"
            value={cookieName}
            onChange={(e) => setCookieName(e.target.value)}
            placeholder="session_override"
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="ck-value" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
            Value
          </label>
          <input
            id="ck-value"
            type="text"
            value={cookieValue}
            onChange={(e) => setCookieValue(e.target.value)}
            placeholder="qa-token-123"
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="ck-domain" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
            Domain
          </label>
          <input
            id="ck-domain"
            type="text"
            value={cookieDomain}
            onChange={(e) => setCookieDomain(e.target.value)}
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="ck-path" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
            Path
          </label>
          <input
            id="ck-path"
            type="text"
            value={cookiePath}
            onChange={(e) => setCookiePath(e.target.value)}
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Set Cookie</span>
        </button>
      </form>

      <div className="max-h-56 overflow-auto border border-[var(--border)]">
        {filteredCookies.length === 0 ? (
          <div className="p-6 text-center font-mono text-xs text-[var(--ink-muted)]">
            No cookies stored in the active Chromium profile yet.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-[11px] font-mono">
            <thead className="bg-[var(--sidebar-bg)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)]">
              <tr>
                <th className="py-2 px-3 font-bold">Name</th>
                <th className="py-2 px-3 font-bold">Value</th>
                <th className="py-2 px-3 font-bold">Domain · Path</th>
                <th className="py-2 px-3 font-bold">Flags</th>
                <th className="py-2 px-3 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredCookies.map((c) => (
                <tr key={`${c.name}-${c.domain}-${c.path}`}>
                  <td className="py-2 px-3 font-bold text-[var(--ink)]">{c.name}</td>
                  <td className="py-2 px-3 max-w-[200px] truncate text-[var(--ink-muted)]">{c.value}</td>
                  <td className="py-2 px-3 text-[var(--ink-muted)]">
                    {c.domain} · {c.path}
                  </td>
                  <td className="py-2 px-3 text-[var(--ink-muted)]">
                    {[c.httpOnly ? 'HttpOnly' : '', c.secure ? 'Secure' : '', c.sameSite || 'Lax']
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => void onDeleteCookie(c.name, c.domain, c.path)}
                      aria-label={`Delete cookie ${c.name}`}
                      className="text-red-500 hover:underline text-[11px]"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
