import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { PluginDefinition, PluginRule } from '../shared/types';

interface PluginsPanelProps {
  plugins: PluginDefinition[];
  onSavePlugin: (plugin: PluginDefinition) => Promise<void>;
  onDeletePlugin: (id: string) => Promise<void>;
}

export const PluginsPanel: React.FC<PluginsPanelProps> = ({ plugins, onSavePlugin, onDeletePlugin }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [urlPattern, setUrlPattern] = useState('/sandbox/');
  const [ruleAction, setRuleAction] = useState<PluginRule['action']>('add-header');
  const [headerName, setHeaderName] = useState('X-Custom-Plugin');
  const [headerValue, setHeaderValue] = useState('active');
  const [pageScript, setPageScript] = useState('');

  const handleCreatePlugin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const rule: PluginRule = {
      id: `rule-${Date.now()}`,
      urlPattern: urlPattern.trim() || '/',
      action: ruleAction,
      headerName: headerName.trim() || undefined,
      headerValue: headerValue,
      tagLabel: name.trim().slice(0, 18),
    };

    const plugin: PluginDefinition = {
      id: `plugin-${Date.now()}`,
      name: name.trim(),
      version: '1.0.0',
      description: description.trim() || 'Custom user extension rule',
      author: 'Workspace User',
      enabled: true,
      builtIn: false,
      networkRules: urlPattern.trim() ? [rule] : [],
      pageInitScript: pageScript.trim() || undefined,
    };

    await onSavePlugin(plugin);
    setName('');
    setDescription('');
    setPageScript('');
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border)] pb-4">
        <h1 className="text-xl font-bold text-[var(--ink)]">Plugins & Extensions System</h1>
        <p className="text-sm text-[var(--ink-muted)]">
          Enable proxy-level request/header interceptors and isolated Chromium page-init extensions.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          {plugins.map((plugin) => (
            <div
              key={plugin.id}
              className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-2"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-[var(--ink)]">{plugin.name}</div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    v{plugin.version} · {plugin.author} · {plugin.networkRules.length} network rules
                    {plugin.pageInitScript ? ' · Page Init Hook' : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onSavePlugin({ ...plugin, enabled: !plugin.enabled })}
                    className={`px-3 py-1.5 rounded-[2px] text-xs font-semibold transition-colors ${
                      plugin.enabled
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-[var(--border-strong)] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {plugin.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  {!plugin.builtIn && (
                    <button
                      type="button"
                      aria-label={`Delete plugin ${plugin.name}`}
                      onClick={() => void onDeletePlugin(plugin.id)}
                      className="p-1.5 rounded-[2px] border border-red-200 dark:border-red-900 text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-[var(--ink-muted)]">{plugin.description}</p>
            </div>
          ))}
        </div>

        <section className="lg:col-span-5 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)]">
          <h2 className="text-sm font-bold text-[var(--ink)] mb-3">Create Custom Plugin</h2>
          <form onSubmit={handleCreatePlugin} className="space-y-3">
            <div>
              <label htmlFor="plg-name" className="block text-xs text-slate-500 mb-1">
                Plugin Name
              </label>
              <input
                id="plg-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Staging Auth Header Injector"
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="plg-desc" className="block text-xs text-slate-500 mb-1">
                Description
              </label>
              <input
                id="plg-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What does this plugin inspect or modify?"
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="plg-pattern" className="block text-xs text-slate-500 mb-1">
                  URL Match Pattern
                </label>
                <input
                  id="plg-pattern"
                  type="text"
                  value={urlPattern}
                  onChange={(e) => setUrlPattern(e.target.value)}
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="plg-action" className="block text-xs text-slate-500 mb-1">
                  Proxy Rule Action
                </label>
                <select
                  id="plg-action"
                  value={ruleAction}
                  onChange={(e) => setRuleAction(e.target.value as PluginRule['action'])}
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs"
                >
                  <option value="add-header">Inject Header</option>
                  <option value="remove-header">Strip Header</option>
                  <option value="block">Block Request</option>
                  <option value="tag">Tag Traffic</option>
                </select>
              </div>
            </div>
            {(ruleAction === 'add-header' || ruleAction === 'remove-header') && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label="Rule header name"
                  value={headerName}
                  onChange={(e) => setHeaderName(e.target.value)}
                  placeholder="Header Name"
                  className="rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
                />
                <input
                  type="text"
                  aria-label="Rule header value"
                  value={headerValue}
                  onChange={(e) => setHeaderValue(e.target.value)}
                  placeholder="Header Value"
                  className="rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            )}
            <div>
              <label htmlFor="plg-script" className="block text-xs text-slate-500 mb-1">
                Guest Page Init JS (Runs inside Chromium page)
              </label>
              <textarea
                id="plg-script"
                rows={3}
                value={pageScript}
                onChange={(e) => setPageScript(e.target.value)}
                placeholder="console.log('Custom plugin loaded on', location.href);"
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-slate-950 text-slate-100 p-2.5 text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Install Plugin</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
