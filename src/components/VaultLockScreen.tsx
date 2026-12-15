import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import type { VaultStateSummary } from '../shared/types';

interface VaultLockScreenProps {
  vault: VaultStateSummary;
  onUnlock: (passphrase: string) => Promise<void>;
  onReset: () => Promise<void>;
}

export const VaultLockScreen: React.FC<VaultLockScreenProps> = ({ vault, onUnlock, onReset }) => {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onUnlock(passphrase);
      setPassphrase('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid passphrase');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setError(null);
    setBusy(true);
    try {
      await onReset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset vault');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
      <div className="w-full max-w-md p-6 panel-chrome space-y-4">
        <div className="flex items-center gap-2.5 text-[var(--ink)]">
          <Lock className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" />
          <h1 className="font-brand text-lg font-extrabold uppercase tracking-tight">Unlock PrismQA Local Vault</h1>
        </div>
        <p className="text-xs text-[var(--ink-muted)]">
          Your browser profiles, saved sessions, and test suites are encrypted with {vault.algorithm}. Enter your
          passphrase to decrypt and launch the workbench.
        </p>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label htmlFor="unlock-pass" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Vault Passphrase
            </label>
            <input
              id="unlock-pass"
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-sm font-mono text-[var(--ink)]"
              required
              disabled={busy}
            />
          </div>
          {error && <p className="font-mono text-xs text-red-500">{error}</p>}
          <div className="flex items-center justify-between gap-2">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] font-mono text-xs font-bold uppercase"
            >
              {busy ? 'Unlocking...' : 'Unlock Vault'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReset()}
              className="font-mono text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
            >
              Reset to Default Workspace
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
