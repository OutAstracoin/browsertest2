import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultProfiles } from './defaults';
import {
  macroStepsToPlaywrightCode,
  parseAutomationScript,
  stepsToAutomationScript,
} from './automationScript';
import type { MacroStep } from './types';

describe('automationScript DSL and Playwright generator', () => {
  it('round-trips supported automation commands between DSL and MacroStep[]', () => {
    const script = [
      '// Sample QA macro',
      "await goto('http://127.0.0.1:3000/sandbox');",
      "await fill('#email', 'qa@example.test');",
      "await click('button[type=submit]');",
      "await press('Enter');",
      'await wait(250);',
      "await assertText('#status', 'Ready');",
      "await pauseForChallenge('[data-qa-challenge]');",
      "await screenshot('post-login');",
    ].join('\n');

    const parsed = parseAutomationScript(script);
    assert.equal(parsed.length, 8);
    assert.equal(parsed[0].action, 'goto');
    assert.equal(parsed[1].action, 'fill');
    assert.equal(parsed[1].selector, '#email');
    assert.equal(parsed[1].value, 'qa@example.test');
    assert.equal(parsed[4].action, 'wait');
    assert.equal(parsed[4].value, '250');
    assert.equal(parsed[5].action, 'assertText');
    assert.equal(parsed[6].action, 'pauseForChallenge');
    assert.equal(parsed[7].action, 'screenshot');

    const serialized = stepsToAutomationScript(parsed);
    const reparsed = parseAutomationScript(serialized);
    assert.equal(reparsed.length, parsed.length);
    assert.deepEqual(
      reparsed.map((s) => ({ action: s.action, selector: s.selector, value: s.value })),
      parsed.map((s) => ({ action: s.action, selector: s.selector, value: s.value })),
    );
  });

  it('excludes disabled steps and escapes single quotes in Playwright output', () => {
    const steps: MacroStep[] = [
      {
        id: '1',
        action: 'fill',
        selector: "input[name='user']",
        value: "O'Connor",
        description: 'Fill user',
        enabled: true,
      },
      {
        id: '2',
        action: 'click',
        selector: '#skip-me',
        description: 'Disabled step',
        enabled: false,
      },
    ];

    const code = macroStepsToPlaywrightCode(
      "QA 'Suite'",
      'http://127.0.0.1:3000/sandbox',
      steps,
      createDefaultProfiles()[0],
      { 'X-QA-Run': '42' },
    );

    assert.ok(code.includes("test('QA Suite'"));
    assert.ok(code.includes("await page.locator('input[name=\\'user\\']').fill('O\\'Connor');"));
    assert.ok(!code.includes('#skip-me'));
    assert.ok(code.includes('"X-QA-Run": "42"'));
  });
});
