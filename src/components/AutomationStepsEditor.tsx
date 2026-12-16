import React from 'react';
import { Copy, Download, Plus, Trash2 } from 'lucide-react';
import type { MacroActionType, MacroStep } from '../shared/types';

export type AutomationEditorMode = 'steps' | 'script' | 'playwright';

const ACTION_OPTIONS: MacroActionType[] = [
  'goto',
  'click',
  'fill',
  'press',
  'wait',
  'assertText',
  'pauseForChallenge',
  'screenshot',
];

interface AutomationStepsEditorProps {
  editorMode: AutomationEditorMode;
  steps: MacroStep[];
  scriptCode: string;
  playwrightCode: string;
  onSelectEditorMode: (mode: AutomationEditorMode) => void;
  onAddStep: () => void;
  onUpdateStep: (id: string, patch: Partial<MacroStep>) => void;
  onDeleteStep: (id: string) => void;
  onScriptCodeChange: (value: string) => void;
  onPlaywrightCodeChange: (value: string) => void;
  onCopyPlaywright: () => void;
  onDownloadSpec: () => void;
}

export const AutomationStepsEditor: React.FC<AutomationStepsEditorProps> = ({
  editorMode,
  steps,
  scriptCode,
  playwrightCode,
  onSelectEditorMode,
  onAddStep,
  onUpdateStep,
  onDeleteStep,
  onScriptCodeChange,
  onPlaywrightCodeChange,
  onCopyPlaywright,
  onDownloadSpec,
}) => {
  return (
    <div className="lg:col-span-7 border-2 border-[var(--border-strong)] bg-[var(--surface)] overflow-hidden">
      <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--surface-deep)]/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-[2px] bg-slate-200/70 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => onSelectEditorMode('steps')}
            className={`px-3 py-1 rounded-md text-xs font-medium ${
              editorMode === 'steps'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            Macro Steps ({steps.length})
          </button>
          <button
            type="button"
            onClick={() => onSelectEditorMode('script')}
            className={`px-3 py-1 rounded-md text-xs font-medium ${
              editorMode === 'script'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            Script DSL
          </button>
          <button
            type="button"
            onClick={() => onSelectEditorMode('playwright')}
            className={`px-3 py-1 rounded-md text-xs font-medium ${
              editorMode === 'playwright'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            Playwright Spec
          </button>
        </div>

        {editorMode === 'steps' && (
          <button
            type="button"
            onClick={onAddStep}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Step</span>
          </button>
        )}

        {editorMode === 'playwright' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCopyPlaywright}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy</span>
            </button>
            <button
              type="button"
              onClick={onDownloadSpec}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>.spec.ts</span>
            </button>
          </div>
        )}
      </div>

      {editorMode === 'steps' && (
        <div className="p-3 space-y-2 max-h-96 overflow-auto">
          {steps.map((step, idx) => (
            <div
              key={step.id}
              className="grid grid-cols-12 gap-2 items-center p-2 rounded-[2px] border border-[var(--border)] bg-slate-50/50 dark:bg-slate-950/40"
            >
              <span className="col-span-1 text-xs font-mono text-slate-400 tabular-nums">#{idx + 1}</span>
              <select
                aria-label={`Step ${idx + 1} action`}
                value={step.action}
                onChange={(e) => onUpdateStep(step.id, { action: e.target.value as MacroActionType })}
                className="col-span-3 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] px-2 py-1 text-xs font-mono"
              >
                {ACTION_OPTIONS.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label={`Step ${idx + 1} selector`}
                value={step.selector || ''}
                onChange={(e) => onUpdateStep(step.id, { selector: e.target.value })}
                placeholder="CSS selector"
                className="col-span-4 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] px-2 py-1 text-xs font-mono"
              />
              <input
                type="text"
                aria-label={`Step ${idx + 1} value`}
                value={step.value || ''}
                onChange={(e) => onUpdateStep(step.id, { value: e.target.value })}
                placeholder="Value / URL / ms"
                className="col-span-3 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] px-2 py-1 text-xs font-mono"
              />
              <button
                type="button"
                aria-label={`Remove step ${idx + 1}`}
                onClick={() => onDeleteStep(step.id)}
                className="col-span-1 flex justify-center text-red-500 hover:text-red-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {editorMode === 'script' && (
        <div className="p-3">
          <label htmlFor="automation-script-editor" className="sr-only">
            Automation Script Editor
          </label>
          <textarea
            id="automation-script-editor"
            rows={13}
            value={scriptCode}
            onChange={(e) => onScriptCodeChange(e.target.value)}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-slate-950 text-slate-100 p-3 font-mono text-xs leading-relaxed"
          />
        </div>
      )}

      {editorMode === 'playwright' && (
        <div className="p-3">
          <label htmlFor="playwright-code-preview" className="sr-only">
            Generated Playwright Test Code
          </label>
          <textarea
            id="playwright-code-preview"
            rows={13}
            value={playwrightCode}
            onChange={(e) => onPlaywrightCodeChange(e.target.value)}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-slate-950 text-emerald-300 p-3 font-mono text-xs leading-relaxed"
          />
        </div>
      )}
    </div>
  );
};
