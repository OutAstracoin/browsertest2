import React, { useEffect, useState } from 'react';
import { Play, Sparkles, Save } from 'lucide-react';
import { macroStepsToPlaywrightCode, parseAutomationScript, stepsToAutomationScript } from '../shared/rules';
import type { AutomationSuite, BrowserProfile, MacroStep } from '../shared/types';
import { triggerClientDownload } from '../utils/apiClient';
import { copyTextToClipboard } from '../utils/clipboard';
import { AutomationStepsEditor, type AutomationEditorMode } from './AutomationStepsEditor';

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
  const [editorMode, setEditorMode] = useState<AutomationEditorMode>('steps');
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
    triggerClientDownload(
      playwrightCode,
      `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.spec.ts`,
      'text/typescript',
    );
  };

  const handleSelectEditorMode = (mode: AutomationEditorMode) => {
    if (mode === 'playwright') {
      setPlaywrightCode(macroStepsToPlaywrightCode(name, targetUrl, steps, activeProfile));
    }
    setEditorMode(mode);
  };

  const handleCopyPlaywright = () => {
    void copyTextToClipboard(playwrightCode).then((ok) => {
      setStatusMsg(ok ? 'Copied Playwright test to clipboard.' : 'Copy unavailable in this context.');
    });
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

        <AutomationStepsEditor
          editorMode={editorMode}
          steps={steps}
          scriptCode={scriptCode}
          playwrightCode={playwrightCode}
          onSelectEditorMode={handleSelectEditorMode}
          onAddStep={handleAddStep}
          onUpdateStep={handleUpdateStep}
          onDeleteStep={handleDeleteStep}
          onScriptCodeChange={setScriptCode}
          onPlaywrightCodeChange={setPlaywrightCode}
          onCopyPlaywright={handleCopyPlaywright}
          onDownloadSpec={handleDownloadSpec}
        />
      </div>
    </div>
  );
};
