import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ChromiumExtension } from '../shared/types';

interface ExtensionsPanelProps {
  extensions: ChromiumExtension[];
  onSaveExtension: (ext: ChromiumExtension) => Promise<void>;
  onDeleteExtension: (id: string) => Promise<void>;
}

export const ExtensionsPanel: React.FC<ExtensionsPanelProps> = ({
  extensions,
  onSaveExtension,
  onDeleteExtension,
}) => {
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [manifestVersion, setManifestVersion] = useState<2 | 3>(3);
  const [description, setDescription] = useState('');
  const [hostPattern, setHostPattern] = useState('<all_urls>');
  const [permissionsText, setPermissionsText] = useState('activeTab, scripting, storage');
  const [contentScriptJs, setContentScriptJs] = useState(
    `document.documentElement.setAttribute('data-prism-custom-ext', 'loaded');`,
  );

  const handleInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id = `ext-${Date.now()}`;
    const folderName = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || id;

    const ext: ChromiumExtension = {
      id,
      name: name.trim(),
      version: version.trim() || '1.0.0',
      manifestVersion,
      description: description.trim() || 'Custom unpacked Chromium extension',
      permissions: permissionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      hostPatterns: hostPattern
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      contentScriptJs: contentScriptJs.trim(),
      enabled: true,
      builtIn: false,
      folderName,
    };

    await onSaveExtension(ext);
    setName('');
    setDescription('');
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border)] pb-4">
        <h1 className="text-xl font-bold text-[var(--ink)]">Chromium Extensions Manager</h1>
        <p className="text-sm text-[var(--ink-muted)]">
          Manage unpacked Manifest V2/V3 Chromium extensions on disk (data/extensions/) and inject enabled content scripts across all active browser tabs.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          {extensions.map((ext) => (
            <div
              key={ext.id}
              className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-2"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--ink)]">{ext.name}</div>
                  <div className="text-xs text-[var(--ink-muted)] font-mono">
                    MV{ext.manifestVersion} · v{ext.version} · folder: data/extensions/{ext.folderName}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid={`toggle-ext-${ext.id}`}
                    onClick={() => void onSaveExtension({ ...ext, enabled: !ext.enabled })}
                    className={`px-3 py-1.5 rounded-[2px] text-xs font-semibold whitespace-nowrap ${
                      ext.enabled
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-[var(--border-strong)] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {ext.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  {!ext.builtIn && (
                    <button
                      type="button"
                      aria-label={`Remove extension ${ext.name}`}
                      onClick={() => void onDeleteExtension(ext.id)}
                      className="p-1.5 rounded-[2px] border border-red-200 dark:border-red-900 text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-[var(--ink-muted)]">{ext.description}</p>
              <div className="text-[11px] font-mono text-slate-500">
                Permissions: {ext.permissions.join(', ') || 'none'} · Hosts: {ext.hostPatterns.join(', ')}
              </div>
            </div>
          ))}
        </div>

        <section className="lg:col-span-5 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)]">
          <h2 className="text-sm font-bold text-[var(--ink)] mb-3">Install Unpacked Extension</h2>
          <form onSubmit={handleInstall} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label htmlFor="ext-name" className="block text-xs text-slate-500 mb-1">
                  Extension Name
                </label>
                <input
                  id="ext-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. QA Header Marker"
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="ext-mv" className="block text-xs text-slate-500 mb-1">
                  Manifest
                </label>
                <select
                  id="ext-mv"
                  value={manifestVersion}
                  onChange={(e) => setManifestVersion(Number(e.target.value) === 2 ? 2 : 3)}
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2 py-1.5 text-xs"
                >
                  <option value={3}>Manifest V3</option>
                  <option value={2}>Manifest V2</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="ext-ver" className="block text-xs text-slate-500 mb-1">
                  Version
                </label>
                <input
                  id="ext-ver"
                  type="text"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="ext-hosts" className="block text-xs text-slate-500 mb-1">
                  Host Match Patterns
                </label>
                <input
                  id="ext-hosts"
                  type="text"
                  value={hostPattern}
                  onChange={(e) => setHostPattern(e.target.value)}
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ext-perms" className="block text-xs text-slate-500 mb-1">
                Manifest Permissions (comma separated)
              </label>
              <input
                id="ext-perms"
                type="text"
                value={permissionsText}
                onChange={(e) => setPermissionsText(e.target.value)}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="ext-desc" className="block text-xs text-slate-500 mb-1">
                Description
              </label>
              <input
                id="ext-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What does this extension inspect or inject?"
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label htmlFor="ext-script" className="block text-xs text-slate-500 mb-1">
                content.js (Runs at document_start across matching tabs)
              </label>
              <textarea
                id="ext-script"
                rows={4}
                value={contentScriptJs}
                onChange={(e) => setContentScriptJs(e.target.value)}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-slate-950 text-slate-100 p-2.5 text-xs font-mono"
              />
            </div>

            <button
              type="submit"
              data-testid="install-extension-btn"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Install Unpacked Extension</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
