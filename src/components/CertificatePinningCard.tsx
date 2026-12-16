import React, { useMemo, useState } from 'react';
import { KeyRound, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import {
  parseAndValidatePinHashes,
  validatePinHostPattern,
} from '../shared/certificatePinning';
import type {
  CertificatePinMode,
  CertificatePinRule,
  CertificatePinType,
} from '../shared/types';

interface CertificatePinningCardProps {
  pins: CertificatePinRule[];
  onUpdatePins: (nextPins: CertificatePinRule[]) => void;
}

export const CertificatePinningCard: React.FC<CertificatePinningCardProps> = ({
  pins,
  onUpdatePins,
}) => {
  const [pinHost, setPinHost] = useState('');
  const [pinType, setPinType] = useState<CertificatePinType>('spki-sha256');
  const [pinMode, setPinMode] = useState<CertificatePinMode>('enforce');
  const [pinHashesInput, setPinHashesInput] = useState('');
  const [pinNote, setPinNote] = useState('');
  const [pinFormError, setPinFormError] = useState<string | null>(null);

  const activePinCount = useMemo(() => pins.filter((p) => p.enabled).length, [pins]);

  const handleAddPin = (e: React.FormEvent) => {
    e.preventDefault();
    const hostCheck = validatePinHostPattern(pinHost);
    if (!hostCheck.valid) {
      setPinFormError(hostCheck.error || 'Invalid host pattern.');
      return;
    }
    const hashCheck = parseAndValidatePinHashes(pinHashesInput, pinType);
    if (!hashCheck.valid) {
      setPinFormError(hashCheck.errors[0] || 'Invalid SHA-256 pin hash.');
      return;
    }

    const nextRule: CertificatePinRule = {
      id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      hostPattern: hostCheck.normalized,
      pinType,
      hashes: hashCheck.hashes,
      mode: pinMode,
      enabled: true,
      note: pinNote.trim() ? pinNote.trim().slice(0, 160) : undefined,
      createdAt: new Date().toISOString(),
    };

    onUpdatePins([...pins, nextRule]);
    setPinHost('');
    setPinHashesInput('');
    setPinNote('');
    setPinFormError(null);
  };

  const handleTogglePinEnabled = (ruleId: string) => {
    onUpdatePins(
      pins.map((rule) => (rule.id === ruleId ? { ...rule, enabled: !rule.enabled } : rule)),
    );
  };

  const handleTogglePinMode = (ruleId: string) => {
    onUpdatePins(
      pins.map((rule) =>
        rule.id === ruleId
          ? { ...rule, mode: rule.mode === 'enforce' ? 'report-only' : 'enforce' }
          : rule,
      ),
    );
  };

  const handleDeletePin = (ruleId: string) => {
    onUpdatePins(pins.filter((rule) => rule.id !== ruleId));
  };

  return (
    <div className="border border-[var(--border-strong)] bg-[var(--surface-deep)] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)] font-mono">
              Certificate Pinning Rules (SPKI &amp; Leaf SHA-256)
            </h3>
            <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
              Enforced on top of standard CA &amp; hostname verification via Node{' '}
              <code className="font-mono">checkServerIdentity</code> for Middleman Proxy HTTPS requests and live loopback probes.
            </p>
          </div>
        </div>
        <span
          data-testid="active-pin-count"
          className="px-2 py-1 border border-[var(--border)] bg-[var(--surface)] font-mono text-[10px] uppercase text-[var(--ink-muted)] tabular-nums"
        >
          {activePinCount} Active · {pins.length} Configured
        </span>
      </div>

      {/* Add Certificate Pin Form */}
      <form data-testid="add-pin-form" onSubmit={handleAddPin} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="pin-host-input" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
              Host Pattern (Exact or Wildcard)
            </label>
            <input
              id="pin-host-input"
              data-testid="pin-host-input"
              type="text"
              value={pinHost}
              onChange={(e) => {
                setPinHost(e.target.value);
                if (pinFormError) setPinFormError(null);
              }}
              placeholder="localhost or *.api.example.com"
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
            />
          </div>

          <div>
            <label htmlFor="pin-type-select" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
              Pin Digest Type
            </label>
            <select
              id="pin-type-select"
              data-testid="pin-type-select"
              value={pinType}
              onChange={(e) => {
                setPinType(e.target.value as CertificatePinType);
                if (pinFormError) setPinFormError(null);
              }}
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
            >
              <option value="spki-sha256">SPKI SHA-256 (Public Key Pin)</option>
              <option value="cert-sha256">Leaf Cert SHA-256 (DER Fingerprint)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pin-mode-select" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
              Mismatch Action
            </label>
            <select
              id="pin-mode-select"
              data-testid="pin-mode-select"
              value={pinMode}
              onChange={(e) => setPinMode(e.target.value as CertificatePinMode)}
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
            >
              <option value="enforce">Enforce (Abort TLS Handshake)</option>
              <option value="report-only">Report Only (Log Mismatch)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <label htmlFor="pin-hashes-input" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
              SHA-256 Pin Hash(es) — Primary &amp; Optional Backup Pins (comma or newline separated)
            </label>
            <textarea
              id="pin-hashes-input"
              data-testid="pin-hashes-input"
              rows={2}
              value={pinHashesInput}
              onChange={(e) => {
                setPinHashesInput(e.target.value);
                if (pinFormError) setPinFormError(null);
              }}
              placeholder={
                pinType === 'spki-sha256'
                  ? 'sha256/47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU= (or 64-char hex)'
                  : 'AA:BB:CC:... (64-char hex with or without colons)'
              }
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
            />
          </div>

          <div className="flex flex-col justify-between gap-2">
            <div>
              <label htmlFor="pin-note-input" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
                Note (optional)
              </label>
              <input
                id="pin-note-input"
                data-testid="pin-note-input"
                type="text"
                value={pinNote}
                onChange={(e) => setPinNote(e.target.value)}
                placeholder="Primary + rotation backup"
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              data-testid="add-pin-btn"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-[var(--accent)] bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 font-mono text-xs uppercase font-semibold text-[var(--accent)]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Certificate Pin</span>
            </button>
          </div>
        </div>

        {pinFormError && (
          <div
            role="alert"
            data-testid="pin-form-error"
            className="flex items-center gap-2 border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-mono text-red-400"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{pinFormError}</span>
          </div>
        )}
      </form>

      {/* Configured Pin Rules List */}
      <div
        data-testid="certificate-pin-list"
        className="border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
      >
        {pins.length === 0 ? (
          <div className="p-4 text-xs font-mono text-[var(--ink-faint)]">
            No certificate pins configured for this profile. Add a rule above (for example, host{' '}
            <code className="text-[var(--ink-muted)]">localhost</code>) and click{' '}
            <strong className="text-[var(--ink-muted)]">Run Live TLS Probe</strong> to verify enforcement.
          </div>
        ) : (
          pins.map((rule) => (
            <div
              key={rule.id}
              data-testid={`pin-rule-${rule.id}`}
              className={`p-3 flex flex-wrap items-start justify-between gap-3 ${
                rule.enabled ? '' : 'opacity-60'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label={`Enable certificate pin for ${rule.hostPattern}`}
                    data-testid={`pin-toggle-${rule.id}`}
                    checked={rule.enabled}
                    onChange={() => handleTogglePinEnabled(rule.id)}
                  />
                  <span className="font-mono text-xs font-bold text-[var(--ink)]">{rule.hostPattern}</span>
                  <span className="px-1.5 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                    {rule.pinType === 'spki-sha256' ? 'SPKI SHA-256' : 'CERT SHA-256'}
                  </span>
                  <button
                    type="button"
                    data-testid={`pin-mode-toggle-${rule.id}`}
                    onClick={() => handleTogglePinMode(rule.id)}
                    title="Click to toggle between Enforce and Report-Only mode"
                    className={`px-1.5 py-0.5 border font-mono text-[10px] uppercase ${
                      rule.mode === 'enforce'
                        ? 'border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                    }`}
                  >
                    {rule.mode === 'enforce' ? 'Enforce' : 'Report Only'}
                  </button>
                  <span className="font-mono text-[10px] text-[var(--ink-faint)]">
                    {rule.hashes.length} {rule.hashes.length === 1 ? 'pin' : 'pins'}
                  </span>
                </div>
                <div className="pl-6 space-y-0.5">
                  {rule.hashes.map((hash) => (
                    <div key={hash} className="font-mono text-[11px] text-[var(--ink-muted)] break-all">
                      {hash}
                    </div>
                  ))}
                  {rule.note && (
                    <div className="text-[11px] text-[var(--ink-faint)]">Note: {rule.note}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Delete certificate pin for ${rule.hostPattern}`}
                data-testid={`pin-delete-${rule.id}`}
                onClick={() => handleDeletePin(rule.id)}
                className="p-1.5 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-red-400 hover:border-red-500/40"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
