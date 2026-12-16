import React, { useMemo, useState } from 'react';
import { Lock, Unlock, Plus, Copy, Trash2, Save, RotateCcw, WifiOff } from 'lucide-react';
import {
  DEVICE_PRESETS,
  applyDevicePresetToProfile,
  findDevicePresetById,
  resolveProfileDeviceMetrics,
  summarizeUserAgent,
} from '../shared/devices';
import type { BrowserProfile, DevicePreset, VaultStateSummary } from '../shared/types';

interface ProfilesVaultPanelProps {
  profiles: BrowserProfile[];
  customDevicePresets?: DevicePreset[];
  activeProfileId: string;
  vault: VaultStateSummary;
  offlineSyncTime: string | null;
  onActivateProfile: (id: string) => Promise<void>;
  onCreateOrUpdateProfile: (profile: BrowserProfile) => Promise<void>;
  onDeleteProfile: (id: string) => Promise<void>;
  onSaveSession: () => Promise<void>;
  onRestoreSession: (id: string) => Promise<void>;
  onSetVaultPassphrase: (passphrase: string) => Promise<void>;
  onLockVault: () => Promise<void>;
}

export const ProfilesVaultPanel: React.FC<ProfilesVaultPanelProps> = ({
  profiles,
  customDevicePresets = [],
  activeProfileId,
  vault,
  offlineSyncTime,
  onActivateProfile,
  onCreateOrUpdateProfile,
  onDeleteProfile,
  onSaveSession,
  onRestoreSession,
  onSetVaultPassphrase,
  onLockVault,
}) => {
  const [newName, setNewName] = useState('');
  const [newEnv, setNewEnv] = useState<BrowserProfile['environment']>('staging');
  const [newDeviceId, setNewDeviceId] = useState<string>('inherit');
  const [passphraseInput, setPassphraseInput] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const groupedDevices = useMemo(
    () => ({
      custom: customDevicePresets,
      mobile: DEVICE_PRESETS.filter((d) => d.category === 'mobile'),
      tablet: DEVICE_PRESETS.filter((d) => d.category === 'tablet'),
      foldable: DEVICE_PRESETS.filter((d) => d.category === 'foldable'),
      desktop: DEVICE_PRESETS.filter((d) => d.category === 'desktop'),
      bot: DEVICE_PRESETS.filter((d) => d.category === 'bot'),
    }),
    [customDevicePresets],
  );

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const base = profiles.find((p) => p.id === activeProfileId) || profiles[0];
    let created: BrowserProfile = {
      ...structuredClone(base),
      id: `profile-${Date.now()}`,
      name: newName.trim(),
      environment: newEnv,
      savedSession: undefined,
      updatedAt: new Date().toISOString(),
    };
    const chosenPreset = findDevicePresetById(newDeviceId, customDevicePresets);
    if (chosenPreset) {
      created = applyDevicePresetToProfile(created, chosenPreset, {
        syncUserAgent: true,
        syncFingerprint: true,
      });
    }
    await onCreateOrUpdateProfile(created);
    await onActivateProfile(created.id);
    setNewName('');
    setNewDeviceId('inherit');
    setFeedback(
      chosenPreset
        ? `Created and activated "${created.name}" with ${chosenPreset.name} preset.`
        : `Created and activated profile "${created.name}".`,
    );
  };

  const handleDuplicate = async (profile: BrowserProfile) => {
    const dup: BrowserProfile = {
      ...structuredClone(profile),
      id: `profile-${Date.now()}`,
      name: `${profile.name} (Copy)`,
      savedSession: undefined,
      updatedAt: new Date().toISOString(),
    };
    await onCreateOrUpdateProfile(dup);
    setFeedback(`Duplicated "${profile.name}".`);
  };

  const handleSetPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onSetVaultPassphrase(passphraseInput);
      setPassphraseInput('');
      setFeedback('Vault encrypted with custom AES-256-GCM passphrase.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to set passphrase');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border)] pb-4">
        <h1 className="text-xl font-bold text-[var(--ink)]">
          Browser Profiles, Encrypted Local Vault & Offline Cache
        </h1>
        <p className="text-sm text-[var(--ink-muted)]">
          Switch isolated Chromium browser profiles, manage saved authentication sessions, and protect local test data
          with AES-256-GCM encryption.
        </p>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-[2px] border border-blue-200 dark:border-blue-800 bg-[var(--accent-dim)] text-xs text-blue-900 dark:text-blue-200">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profiles List & Creator */}
        <section className="lg:col-span-7 space-y-4">
          <form
            onSubmit={handleCreateProfile}
            className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[180px]">
              <label htmlFor="new-profile-name" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                New Profile Name
              </label>
              <input
                id="new-profile-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. QA Regression User"
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="new-profile-env" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                Environment
              </label>
              <select
                id="new-profile-env"
                value={newEnv}
                onChange={(e) => setNewEnv(e.target.value as BrowserProfile['environment'])}
                className="rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
              >
                <option value="local">Local Sandbox</option>
                <option value="staging">Staging</option>
                <option value="production">Production</option>
                <option value="privacy">Strict Privacy</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-profile-device" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                Device Preset
              </label>
              <select
                id="new-profile-device"
                value={newDeviceId}
                onChange={(e) => setNewDeviceId(e.target.value)}
                className="rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs max-w-[200px]"
              >
                <option value="inherit">Inherit from active</option>
                {groupedDevices.custom.length > 0 && (
                  <optgroup label="Saved Custom Presets">
                    {groupedDevices.custom.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.width}×{d.height} @{d.deviceScaleFactor}x)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Mobile Devices">
                  {groupedDevices.mobile.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.width}×{d.height})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Tablets">
                  {groupedDevices.tablet.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.width}×{d.height})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Foldable Devices">
                  {groupedDevices.foldable.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.width}×{d.height})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Desktop & Laptops">
                  {groupedDevices.desktop.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.width}×{d.height})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Bots & Crawlers">
                  {groupedDevices.bot.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.width}×{d.height})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Create Profile</span>
            </button>
          </form>

          <div className="space-y-3">
            {profiles.map((p) => {
              const isActive = p.id === activeProfileId;
              const m = resolveProfileDeviceMetrics(p);
              return (
                <div
                  key={p.id}
                  className={`p-4 rounded-[2px] border transition-colors ${
                    isActive
                      ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                      : 'border-[var(--border-strong)] bg-[var(--surface)]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-[var(--ink)]">{p.name}</div>
                      <div className="text-xs text-[var(--ink-muted)] mt-0.5 tabular-nums">
                        {p.environment} · {m.width}×{m.height} @{m.deviceScaleFactor}x{m.hasTouch ? ' · Touch' : ''} ·{' '}
                        {summarizeUserAgent(p.userAgent)} · WebRTC {p.webrtcMode}
                        {p.savedSession ? ` · Session saved (${p.savedSession.cookies.length} cookies)` : ' · No saved session'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isActive ? (
                        <button
                          type="button"
                          onClick={() => void onActivateProfile(p.id)}
                          className="px-3 py-1.5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
                        >
                          Switch To
                        </button>
                      ) : (
                        <span className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
                          Active
                        </span>
                      )}

                      {isActive && (
                        <button
                          type="button"
                          onClick={() => void onSaveSession()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Snapshot</span>
                        </button>
                      )}

                      {p.savedSession && isActive && (
                        <button
                          type="button"
                          onClick={() => void onRestoreSession(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Restore</span>
                        </button>
                      )}

                      <button
                        type="button"
                        aria-label={`Duplicate ${p.name}`}
                        onClick={() => void handleDuplicate(p)}
                        className="p-1.5 rounded-[2px] border border-[var(--border-strong)] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      {profiles.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Delete ${p.name}`}
                          onClick={() => void onDeleteProfile(p.id)}
                          className="p-1.5 rounded-[2px] border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Encrypted Local Database & Offline Sync */}
        <section className="lg:col-span-5 space-y-4">
          <div className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--ink)]">
                Local Database Encryption
              </h2>
              <span className="inline-flex items-center gap-1 text-xs font-mono text-emerald-600 dark:text-emerald-400">
                {vault.unlocked ? <Unlock className="w-3.5 h-3.5" aria-hidden="true" /> : <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{vault.algorithm}</span>
              </span>
            </div>

            <p className="text-xs text-[var(--ink-muted)]">
              Profiles, saved auth cookies, automation suites, and plugin rules are stored in an encrypted local vault
              file using scrypt key derivation and authenticated AES-256-GCM encryption.
            </p>

            <form onSubmit={handleSetPassphrase} className="space-y-3">
              <div>
                <label htmlFor="vault-passphrase-set" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                  {vault.hasCustomPassphrase ? 'Change Vault Passphrase' : 'Set Custom Vault Passphrase'}
                </label>
                <input
                  id="vault-passphrase-set"
                  type="password"
                  value={passphraseInput}
                  onChange={(e) => setPassphraseInput(e.target.value)}
                  placeholder="Minimum 4 characters"
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[2px] bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90"
                >
                  Save Passphrase
                </button>
                {vault.hasCustomPassphrase && (
                  <button
                    type="button"
                    onClick={() => void onLockVault()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[2px] border border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-semibold"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Lock Vault Now</span>
                  </button>
                )}
              </div>
            </form>
          </div>

          <div className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
              <WifiOff className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Offline Browser Cache (IndexedDB)</span>
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
              {vault.hasCustomPassphrase
                ? 'Offline mirroring is disabled because this vault uses a custom passphrase.'
                : 'The browser keeps a local copy of workspace settings for offline use. Setting a vault passphrase removes this copy.'}
            </p>
            {!vault.hasCustomPassphrase && (
              <div className="text-xs font-mono text-slate-500 tabular-nums">
                Last local mirror · {offlineSyncTime ? new Date(offlineSyncTime).toLocaleTimeString() : 'Not synced'}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
