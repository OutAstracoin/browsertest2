import { GoogleGenAI, Type } from '@google/genai';
import type { BrowserProfile, MacroStep, NetworkLogEntry } from '../src/shared/types';

function getAiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateAutomatedTestSuite(input: {
  goal: string;
  targetUrl: string;
  recordedSteps: MacroStep[];
  recentNetwork: NetworkLogEntry[];
  profile: BrowserProfile;
}): Promise<{
  suiteName: string;
  playwrightCode: string;
  steps: MacroStep[];
}> {
  const ai = getAiClient();

  const networkSummary = input.recentNetwork.slice(0, 15).map((n) => `${n.method} ${n.path} -> ${n.status}`);
  const stepSummary = input.recordedSteps.map(
    (s, i) => `${i + 1}. ${s.action} selector=${s.selector || 'none'} value=${s.value || 'none'} (${s.description})`,
  );

  const prompt = [
    `Generate an automated Playwright TypeScript E2E test and structured macro steps for a Chromium QA workbench.`,
    `Target URL: ${input.targetUrl}`,
    `User Goal: ${input.goal || 'Verify end-to-end user journey and HTTP responses'}`,
    `Active Profile: ${input.profile.name} (${input.profile.viewportWidth}x${input.profile.viewportHeight}, WebRTC: ${input.profile.webrtcMode})`,
    stepSummary.length ? `Recorded Manual Steps:\n${stepSummary.join('\n')}` : 'No recorded steps yet; infer clean steps from the goal.',
    networkSummary.length ? `Observed Network Traffic:\n${networkSummary.join('\n')}` : '',
    `Rules:`,
    `- Return valid JSON matching the schema.`,
    `- playwrightCode must import { test, expect } from '@playwright/test' and include assertions.`,
    `- steps must only use action values: goto, click, fill, press, wait, assertText, pauseForChallenge, screenshot.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are a senior QA automation engineer. Produce concise, deterministic Playwright TypeScript E2E tests and executable macro steps.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suiteName: { type: Type.STRING },
          playwrightCode: { type: Type.STRING },
          steps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                action: { type: Type.STRING },
                selector: { type: Type.STRING },
                value: { type: Type.STRING },
                description: { type: Type.STRING },
              },
              required: ['action', 'description'],
            },
          },
        },
        required: ['suiteName', 'playwrightCode', 'steps'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    suiteName?: string;
    playwrightCode?: string;
    steps?: Array<{ action: string; selector?: string; value?: string; description: string }>;
  };

  const allowedActions = new Set([
    'goto',
    'click',
    'fill',
    'press',
    'wait',
    'assertText',
    'pauseForChallenge',
    'screenshot',
  ]);

  const normalizedSteps: MacroStep[] = (parsed.steps || []).map((s, idx) => ({
    id: `ai-step-${Date.now()}-${idx + 1}`,
    action: (allowedActions.has(s.action) ? s.action : 'wait') as MacroStep['action'],
    selector: s.selector || undefined,
    value: s.value || undefined,
    description: s.description || `Step ${idx + 1}`,
    enabled: true,
  }));

  return {
    suiteName: parsed.suiteName || 'AI Generated E2E Suite',
    playwrightCode: parsed.playwrightCode || '',
    steps: normalizedSteps,
  };
}
