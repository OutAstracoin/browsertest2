import React, { useEffect, useState } from 'react';
import { Play, Plus, Trash2, Sparkles, Copy, Download, Save } from 'lucide-react';
import { macroStepsToPlaywrightCode, parseAutomationScript, stepsToAutomationScript } from '../shared/rules';
import type { AutomationSuite, BrowserProfile, MacroActionType, MacroStep } from '../shared/types';

interface AutomationPanelProps {
  suites: AutomationSuite[];
  activeProfile: BrowserProfile;
  recordedSteps: MacroStep[];
  isAutomationRunning: boolean;
  lastStepStatus: { stepId: string; status: string; description: string } | null;
  onClearRecordedSteps: () => void;
  onSaveSuite: (suite: AutomationSuite) => Promise<void>;
  onRunSuite: (steps: MacroStep[], scriptCode: string) => Promise<{ ok: boolean; message: string }>;
  onGenerateAiTest: (goal: string, steps: MacroStep[]) => Promise<{
    suiteName: string;
    playwrightCode: string;
    steps: MacroStep[];
  }>;
}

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

export const AutomationPanel: React.FC<AutomationPanelProps> = ({
  suites,
  activeProfile,
  recordedSteps,
  isAutomationRunning,
  lastStepStatus,
  onClearRecordedSteps,
  onSaveSuite,
  onRunSuite,
  onGenerateAiTest,
}) => {
  const [selectedSuiteId, setSelectedSuiteId] = useState(suites[0]?.id || '');
  const [name, setName] = useState(suites[0]?.name || 'Custom E2E Suite');
  const [targetUrl, setTargetUrl] = useState(suites[0]?.targetUrl || '/sandbox/shop');
  const [steps, setSteps] = useState<MacroStep[]>(suites[0]?.steps || []);
  const [scriptCode, setScriptCode] = useState(suites[0]?.scriptCode || '');
  const [editorMode, setEditorMode] = useState<'steps' | 'script' | 'playwright'>('steps');
  const [aiGoal, setAiGoal] = useState('Verify storefront catalog loads, add item to cart, and complete checkout');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [playwrightCode, setPlaywrightCode] = useState(
    suites[0]?.generatedPlaywrightCode ||
      macroStepsToPlaywrightCode(suites[0]?.name || 'E2E Test', suites[0]?.targetUrl || '/sandbox/shop', suites[0]?.steps || [], activeProfile),
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const found = suites.find((s) => s.id === selectedSuiteId) || suites[0];
    if (found) {
      setSelectedSuiteId(found.id);
      setName(found.name);
      setTargetUrl(found.targetUrl);
      setSteps(found.steps);
      setScriptCode(found.scriptCode);
      setPlaywrightCode(
        found.generatedPlaywrightCode ||
          macroStepsToPlaywrightCode(found.name, found.targetUrl, found.steps, activeProfile),
      );
    }
  }, [selectedSuiteId, suites, activeProfile]);

  const handleMergeRecorded = () => {
    if (recordedSteps.length === 0) return;
    const merged = [...steps, ...recordedSteps];
    setSteps(merged);
    setScriptCode(stepsToAutomationScript(merged));
    setPlaywrightCode(macroStepsToPlaywrightCode(name, targetUrl, merged, activeProfile));
    onClearRecordedSteps();
    setStatusMsg(`Imported ${recordedSteps.length} recorded macro steps.`);
  };

  const handleAddStep = () => {
    const next: MacroStep = {
      id: `step-${Date.now()}`,
      action: 'click',
      selector: '[data-testid="checkout-btn"]',
      description: 'Click element',
      enabled: true,
    };
    const updated = [...steps, next];
    setSteps(updated);
    setScriptCode(stepsToAutomationScript(updated));
  };

  const handleUpdateStep = (id: string, patch: Partial<MacroStep>) => {
    const updated = steps.map((s) => (s.id === id ? { ...s, ...patch } : s));
    setSteps(updated);
    setScriptCode(stepsToAutomationScript(updated));
  };

  const handleDeleteStep = (id: string) => {
    const updated = steps.filter((s) => s.id !== id);
    setSteps(updated);
    setScriptCode(stepsToAutomationScript(updated));
  };

  const handleSave = async () => {
    const effectiveSteps = editorMode === 'script' ? parseAutomationScript(scriptCode) : steps;
    const suite: AutomationSuite = {
      id: selectedSuiteId || `suite-${Date.now()}`,
      name: name.trim() || 'Untitled Suite',
      targetUrl,
      steps: effectiveSteps,
      scriptCode,
      generatedPlaywrightCode: playwrightCode,
      updatedAt: new Date().toISOString(),
    };
    await onSaveSuite(suite);
    setStatusMsg('Automation suite saved to encrypted vault.');
  };

  const handleRun = async () => {
    setStatusMsg('Running automation against live Chromium...');
    const effectiveSteps = editorMode === 'script' ? parseAutomationScript(scriptCode) : steps;
    const res = await onRunSuite(effectiveSteps, scriptCode);
    setStatusMsg(res.message);
  };

  const handleGenerateAi = async () => {
    setAiGenerating(true);
    setStatusMsg(null);
    try {
      const sourceSteps = recordedSteps.length > 0 ? recordedSteps : steps;
      const result = await onGenerateAiTest(aiGoal, sourceSteps);
      setName(result.suiteName);
      setPlaywrightCode(result.playwrightCode);
      if (result.steps.length > 0) {
        setSteps(result.steps);
        setScriptCode(stepsToAutomationScript(result.steps));
      }
      setEditorMode('playwright');
      setStatusMsg('Generated Playwright test suite and runnable macro steps with Gemini.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'AI generation failed');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleDownloadSpec = () => {
    const blob = new Blob([playwrightCode], { type: 'text/typescript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.spec.ts`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink)]">Macros, Scripting & AI Test Cases</h1>
          <p className="text-sm text-[var(--ink-muted)]">
            Edit recorded browser interactions, write custom automation scripts, and generate Playwright suites.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Save Suite</span>
          </button>
          <button
            type="button"
            disabled={isAutomationRunning}
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[2px] bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>{isAutomationRunning ? 'Running...' : 'Run in Chromium'}</span>
          </button>
        </div>
      </div>

      {/* Recorded Macro Buffer Banner */}
      {recordedSteps.length > 0 && (
        <div className="p-3 rounded-[2px] border border-blue-200 dark:border-blue-800 bg-[var(--accent-dim)] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-blue-900 dark:text-blue-200">
            {recordedSteps.length} live user interaction{recordedSteps.length === 1 ? '' : 's'} captured from Chromium
            recorder.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleMergeRecorded}
              className="px-3 py-1.5 rounded-[2px] bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold hover:bg-blue-700"
            >
              Import into Suite
            </button>
            <button
              type="button"
              onClick={onClearRecordedSteps}
              className="px-3 py-1.5 rounded-[2px] border border-blue-300 dark:border-blue-700 text-xs text-blue-800 dark:text-blue-200"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Suite Selector + AI Generator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="suite-select" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                Saved Suite
              </label>
              <select
                id="suite-select"
                value={selectedSuiteId}
                onChange={(e) => setSelectedSuiteId(e.target.value)}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-2 text-xs"
              >
                {suites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="suite-name" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                Suite Title
              </label>
              <input
                id="suite-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ai-test-goal" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
              AI Automated Test Case Goal
            </label>
            <textarea
              id="ai-test-goal"
              rows={2}
              value={aiGoal}
              onChange={(e) => setAiGoal(e.target.value)}
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
            />
          </div>

          <button
            type="button"
            disabled={aiGenerating}
            onClick={() => void handleGenerateAi()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[2px] bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{aiGenerating ? 'Generating Test Suite...' : 'Generate Playwright Test with AI'}</span>
          </button>

          {(statusMsg || lastStepStatus) && (
            <div className="text-xs text-slate-600 dark:text-slate-300 font-mono pt-1">
              {statusMsg || `${lastStepStatus?.status}: ${lastStepStatus?.description}`}
            </div>
          )}
        </div>

        {/* Editor Area */}
        <div className="lg:col-span-7 border-2 border-[var(--border-strong)] bg-[var(--surface)] overflow-hidden">
          <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--surface-deep)]/70 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-[2px] bg-slate-200/70 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setEditorMode('steps')}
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
                onClick={() => setEditorMode('script')}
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
                onClick={() => {
                  setPlaywrightCode(macroStepsToPlaywrightCode(name, targetUrl, steps, activeProfile));
                  setEditorMode('playwright');
                }}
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
                onClick={handleAddStep}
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
                  onClick={() => {
                    void navigator.clipboard.writeText(playwrightCode);
                    setStatusMsg('Copied Playwright test to clipboard.');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSpec}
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
                    onChange={(e) => handleUpdateStep(step.id, { action: e.target.value as MacroActionType })}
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
                    onChange={(e) => handleUpdateStep(step.id, { selector: e.target.value })}
                    placeholder="CSS selector"
                    className="col-span-4 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] px-2 py-1 text-xs font-mono"
                  />
                  <input
                    type="text"
                    aria-label={`Step ${idx + 1} value`}
                    value={step.value || ''}
                    onChange={(e) => handleUpdateStep(step.id, { value: e.target.value })}
                    placeholder="Value / URL / ms"
                    className="col-span-3 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] px-2 py-1 text-xs font-mono"
                  />
                  <button
                    type="button"
                    aria-label={`Remove step ${idx + 1}`}
                    onClick={() => handleDeleteStep(step.id)}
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
                onChange={(e) => setScriptCode(e.target.value)}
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
                onChange={(e) => setPlaywrightCode(e.target.value)}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-slate-950 text-emerald-300 p-3 font-mono text-xs leading-relaxed"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
