import type { BrowserProfile, ConsoleLogEntry, MacroStep, SavedSessionState } from '../src/shared/types';
import type { CdpCommandClient } from './chromiumCollector';

export interface AutomationActiveTab {
  url: string;
  cdp: CdpCommandClient;
}

export interface AutomationTabHost {
  getActiveTab: () => AutomationActiveTab | undefined;
  getActiveProfile: () => BrowserProfile;
  navigate: (url: string) => Promise<string>;
  dispatchKey: (payload: { type: 'keyDown' | 'keyUp' | 'char'; key: string; code?: string; text?: string }) => Promise<void>;
  captureSingleFrameFallback: () => Promise<void>;
  captureSessionSnapshot: () => Promise<SavedSessionState>;
  emitConsole: (level: ConsoleLogEntry['level'], message: string) => void;
  emitStepStatus: (status: { stepId: string; status: string; description: string }) => void;
  emitChallengePaused: (info: { selector: string; url: string }) => void;
  emitChallengeResumed: (info: { resumed: boolean }) => void;
  emitAutoSessionSaved: (info: { profileId: string; snapshot: SavedSessionState }) => void;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Isolated automation step executor & challenge-pause controller decoupled from
 * ChromiumEngine process/tab lifecycle so it can be unit-tested deterministically.
 */
export class ChromiumAutomationRunner {
  private running = false;
  private aborted = false;
  private challengeResolver: ((resumed: boolean) => void) | null = null;

  public isRunning(): boolean {
    return this.running;
  }

  public isChallengePaused(): boolean {
    return Boolean(this.challengeResolver);
  }

  public resumeChallenge(): void {
    if (this.challengeResolver) {
      const resolver = this.challengeResolver;
      this.challengeResolver = null;
      resolver(true);
    }
  }

  public stop(): void {
    this.aborted = true;
    if (this.challengeResolver) {
      const resolver = this.challengeResolver;
      this.challengeResolver = null;
      resolver(false);
    }
  }

  public async runSteps(
    steps: MacroStep[],
    host: AutomationTabHost,
  ): Promise<{ ok: boolean; completed: number; message: string }> {
    const initialTab = host.getActiveTab();
    if (!initialTab) {
      return { ok: false, completed: 0, message: 'Chromium is not running.' };
    }
    if (this.running) {
      return { ok: false, completed: 0, message: 'An automation run is already in progress.' };
    }

    const sleep = host.sleep || defaultSleep;
    this.running = true;
    this.aborted = false;
    let completed = 0;

    try {
      for (const step of steps) {
        if (!step.enabled) continue;
        if (this.aborted) {
          host.emitConsole('warn', 'Automation run aborted by user.');
          return { ok: false, completed, message: 'Aborted' };
        }

        const tab = host.getActiveTab();
        if (!tab) throw new Error('Active tab closed during automation.');

        host.emitStepStatus({ stepId: step.id, status: 'running', description: step.description });
        host.emitConsole('info', `Executing: ${step.description}`);

        if (step.action === 'goto' && step.value) {
          await host.navigate(step.value);
          await sleep(750);
        } else if (step.action === 'wait') {
          await sleep(Math.min(10000, Math.max(50, Number(step.value) || 300)));
        } else if (step.action === 'click' && step.selector) {
          const ok = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
            expression: `(() => {
              const el = document.querySelector(${JSON.stringify(step.selector)});
              if (!el) return false;
              el.scrollIntoView({ block: 'center' });
              el.click();
              return true;
            })()`,
            returnByValue: true,
          });
          if (!ok.result?.value) {
            throw new Error(`Element not found for click: ${step.selector}`);
          }
          await sleep(250);
        } else if (step.action === 'fill' && step.selector) {
          const ok = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
            expression: `(() => {
              const el = document.querySelector(${JSON.stringify(step.selector)});
              if (!el) return false;
              el.focus();
              el.value = ${JSON.stringify(step.value || '')};
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return true;
            })()`,
            returnByValue: true,
          });
          if (!ok.result?.value) {
            throw new Error(`Input not found for fill: ${step.selector}`);
          }
          await sleep(150);
        } else if (step.action === 'press') {
          await host.dispatchKey({ type: 'keyDown', key: step.value || 'Enter' });
          await host.dispatchKey({ type: 'keyUp', key: step.value || 'Enter' });
        } else if (step.action === 'assertText' && step.selector) {
          const check = await tab.cdp.send<{ result?: { value?: { found: boolean; actual: string } } }>(
            'Runtime.evaluate',
            {
              expression: `(() => {
                const el = document.querySelector(${JSON.stringify(step.selector)});
                if (!el) return { found: false, actual: '' };
                return { found: true, actual: (el.textContent || '').trim() };
              })()`,
              returnByValue: true,
            },
          );
          const actual = check.result?.value?.actual || '';
          if (!check.result?.value?.found || !actual.includes(step.value || '')) {
            throw new Error(`Assertion failed on ${step.selector}: expected "${step.value}", got "${actual}"`);
          }
        } else if (step.action === 'pauseForChallenge') {
          const selector = step.selector || '[data-qa-challenge], .g-recaptcha, .h-captcha, .cf-turnstile';
          const detected = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
            expression: `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
            returnByValue: true,
          });
          const profile = host.getActiveProfile();
          if (detected.result?.value && profile.challengeConfig.autoPauseOnDetection) {
            const alreadyCleared = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
              expression: `Boolean(document.querySelector('#human-check:checked'))`,
              returnByValue: true,
            });
            if (!alreadyCleared.result?.value) {
              host.emitConsole('warn', 'Challenge detected — paused for manual human verification in live viewport.');
              host.emitChallengePaused({ selector, url: tab.url });
              const resumed = await new Promise<boolean>((resolve) => {
                this.challengeResolver = resolve;
              });
              host.emitChallengeResumed({ resumed });
              if (!resumed) {
                return { ok: false, completed, message: 'Aborted during challenge verification.' };
              }
              if (profile.challengeConfig.autoSaveSessionAfterSolve) {
                const snap = await host.captureSessionSnapshot();
                host.emitAutoSessionSaved({ profileId: profile.id, snapshot: snap });
              }
            } else {
              host.emitConsole('info', 'Staging challenge pre-verified via profile bypass configuration.');
            }
          }
        } else if (step.action === 'screenshot') {
          await host.captureSingleFrameFallback();
        }

        await host.captureSingleFrameFallback();
        completed++;
        host.emitStepStatus({ stepId: step.id, status: 'done', description: step.description });
      }

      host.emitConsole('info', `Completed ${completed} automation steps cleanly.`);
      return { ok: true, completed, message: `Completed ${completed} steps.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Automation failed';
      host.emitConsole('error', msg);
      host.emitStepStatus({ stepId: '', status: 'error', description: msg });
      return { ok: false, completed, message: msg };
    } finally {
      this.running = false;
    }
  }
}
