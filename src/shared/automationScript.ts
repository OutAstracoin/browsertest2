import type { BrowserProfile, MacroStep } from './types';

function escapeSingleQuoted(value: string): string {
  return value.replace(/'/g, "\\'");
}

/**
 * Parses editable PrismQA automation DSL lines (`await goto(...)`, `await click(...)`, etc.)
 * into structured MacroStep entries.
 */
export function parseAutomationScript(scriptCode: string): MacroStep[] {
  const lines = scriptCode.split(/\r?\n/);
  const steps: MacroStep[] = [];
  let idx = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;

    const gotoMatch = line.match(/^await\s+goto\((['"`])(.*?)\1\);?$/);
    if (gotoMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'goto',
        value: gotoMatch[2],
        description: `Navigate to ${gotoMatch[2]}`,
        enabled: true,
      });
      continue;
    }

    const clickMatch = line.match(/^await\s+click\((['"`])(.*?)\1\);?$/);
    if (clickMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'click',
        selector: clickMatch[2],
        description: `Click ${clickMatch[2]}`,
        enabled: true,
      });
      continue;
    }

    const fillMatch = line.match(/^await\s+fill\((['"`])(.*?)\1\s*,\s*(['"`])(.*?)\3\);?$/);
    if (fillMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'fill',
        selector: fillMatch[2],
        value: fillMatch[4],
        description: `Fill ${fillMatch[2]} with "${fillMatch[4]}"`,
        enabled: true,
      });
      continue;
    }

    const pressMatch = line.match(/^await\s+press\((['"`])(.*?)\1\);?$/);
    if (pressMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'press',
        value: pressMatch[2],
        description: `Press key ${pressMatch[2]}`,
        enabled: true,
      });
      continue;
    }

    const waitMatch = line.match(/^await\s+wait\((\d+)\);?$/);
    if (waitMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'wait',
        value: waitMatch[1],
        description: `Wait ${waitMatch[1]}ms`,
        enabled: true,
      });
      continue;
    }

    const assertMatch = line.match(/^await\s+assertText\((['"`])(.*?)\1\s*,\s*(['"`])(.*?)\3\);?$/);
    if (assertMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'assertText',
        selector: assertMatch[2],
        value: assertMatch[4],
        description: `Assert ${assertMatch[2]} contains "${assertMatch[4]}"`,
        enabled: true,
      });
      continue;
    }

    const challengeMatch = line.match(/^await\s+pauseForChallenge\((?:(['"`])(.*?)\1)?\);?$/);
    if (challengeMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'pauseForChallenge',
        selector: challengeMatch[2] || '[data-qa-challenge]',
        description: 'Pause for manual challenge verification if present',
        enabled: true,
      });
      continue;
    }

    const shotMatch = line.match(/^await\s+screenshot\((?:(['"`])(.*?)\1)?\);?$/);
    if (shotMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'screenshot',
        value: shotMatch[2] || 'capture',
        description: `Capture screenshot ${shotMatch[2] || 'capture'}`,
        enabled: true,
      });
    }
  }

  return steps;
}

/**
 * Serializes enabled MacroSteps into PrismQA's editable automation DSL.
 */
export function stepsToAutomationScript(steps: MacroStep[]): string {
  return steps
    .filter((s) => s.enabled)
    .map((s) => {
      switch (s.action) {
        case 'goto':
          return `await goto('${escapeSingleQuoted(s.value || '')}');`;
        case 'click':
          return `await click('${escapeSingleQuoted(s.selector || '')}');`;
        case 'fill':
          return `await fill('${escapeSingleQuoted(s.selector || '')}', '${escapeSingleQuoted(s.value || '')}');`;
        case 'press':
          return `await press('${escapeSingleQuoted(s.value || 'Enter')}');`;
        case 'wait':
          return `await wait(${Number(s.value) || 300});`;
        case 'assertText':
          return `await assertText('${escapeSingleQuoted(s.selector || '')}', '${escapeSingleQuoted(s.value || '')}');`;
        case 'pauseForChallenge':
          return `await pauseForChallenge('${escapeSingleQuoted(s.selector || '[data-qa-challenge]')}');`;
        case 'screenshot':
          return `await screenshot('${escapeSingleQuoted(s.value || 'step')}');`;
        default:
          return `// Unknown step`;
      }
    })
    .join('\n');
}

/**
 * Generates a standalone Playwright TypeScript test file from MacroSteps and a BrowserProfile.
 */
export function macroStepsToPlaywrightCode(
  suiteName: string,
  targetUrl: string,
  steps: MacroStep[],
  profile: BrowserProfile,
  extraHeaders: Record<string, string>,
): string {
  const safeName = suiteName.replace(/['`]/g, '');
  const headerLines = Object.keys(extraHeaders).length
    ? `    extraHTTPHeaders: ${JSON.stringify(extraHeaders, null, 6).replace(/\n/g, '\n    ')},\n`
    : '';

  const stepLines = steps
    .filter((s) => s.enabled)
    .map((s) => {
      const sel = escapeSingleQuoted(s.selector || '');
      const val = escapeSingleQuoted(s.value || '');
      switch (s.action) {
        case 'goto':
          return `  await page.goto('${val || targetUrl}');`;
        case 'click':
          return `  await page.locator('${sel}').click();`;
        case 'fill':
          return `  await page.locator('${sel}').fill('${val}');`;
        case 'press':
          return `  await page.keyboard.press('${val || 'Enter'}');`;
        case 'wait':
          return `  await page.waitForTimeout(${Number(s.value) || 300});`;
        case 'assertText':
          return `  await expect(page.locator('${sel}')).toContainText('${val}');`;
        case 'pauseForChallenge':
          return `  // Pause if staging challenge is active\n  if (await page.locator('${sel || '[data-qa-challenge]'}').isVisible()) {\n    await page.pause();\n  }`;
        case 'screenshot':
          return `  await page.screenshot({ path: 'artifacts/${val || 'capture'}.png' });`;
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n');

  const dprLine =
    profile.deviceScaleFactor && profile.deviceScaleFactor !== 1
      ? `  deviceScaleFactor: ${profile.deviceScaleFactor},\n`
      : '';
  const mobileLine = profile.isMobile ? `  isMobile: true,\n` : '';
  const touchLine = profile.hasTouch ? `  hasTouch: true,\n` : '';

  return `import { test, expect } from '@playwright/test';

test.use({
  userAgent: ${JSON.stringify(profile.userAgent)},
  viewport: { width: ${profile.viewportWidth}, height: ${profile.viewportHeight} },
${dprLine}${mobileLine}${touchLine}${headerLines}});

test('${safeName}', async ({ page }) => {
${stepLines || `  await page.goto('${targetUrl}');`}
});
`;
}
