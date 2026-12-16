import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CONSOLE_EXPRESSION_LENGTH,
  escapeCsvCell,
  formatCdpEvaluation,
  formatTerminalTranscript,
  getTerminalAutocompleteSuggestions,
  maskSensitiveCookieValue,
  parseTerminalInput,
  splitCommandArgs,
  truncateConsoleOutput,
  validateConsoleExpression,
} from './consoleTerminal';

test('parseTerminalInput distinguishes JS expressions, explicit :cli commands, and cli mode', () => {
  assert.deepEqual(parseTerminalInput('   ', 'js'), { kind: 'empty' });
  assert.deepEqual(parseTerminalInput('document.title', 'js'), {
    kind: 'js',
    expression: 'document.title',
  });
  assert.deepEqual(parseTerminalInput('clear', 'js'), {
    kind: 'cli',
    command: 'clear',
    args: [],
    rawArgs: '',
  });
  assert.deepEqual(parseTerminalInput(':open "/sandbox/privacy-probe"', 'js'), {
    kind: 'cli',
    command: 'goto',
    args: ['/sandbox/privacy-probe'],
    rawArgs: '"/sandbox/privacy-probe"',
  });
  assert.deepEqual(parseTerminalInput('network 15', 'cli'), {
    kind: 'cli',
    command: 'network',
    args: ['15'],
    rawArgs: '15',
  });
  assert.deepEqual(parseTerminalInput(':eval 1 + 2', 'cli'), {
    kind: 'js',
    expression: '1 + 2',
  });
});

test('splitCommandArgs handles quoted arguments and escaped spaces', () => {
  assert.deepEqual(splitCommandArgs('new "/sandbox/shop?q=hello world" --flag'), [
    'new',
    '/sandbox/shop?q=hello world',
    '--flag',
  ]);
  assert.deepEqual(splitCommandArgs("switch 'tab 2'"), ['switch', 'tab 2']);
});

test('validateConsoleExpression enforces non-empty string, length cap, and bounded timeout', () => {
  assert.equal(validateConsoleExpression('').valid, false);
  assert.equal(validateConsoleExpression(123).valid, false);
  assert.equal(validateConsoleExpression('x'.repeat(MAX_CONSOLE_EXPRESSION_LENGTH + 1)).valid, false);

  const validDefault = validateConsoleExpression('  2 + 2  ');
  assert.equal(validDefault.valid, true);
  if (validDefault.valid) {
    assert.equal(validDefault.expression, '2 + 2');
    assert.equal(validDefault.timeoutMs, 5000);
  }

  const clampedHigh = validateConsoleExpression('1', 999999);
  assert.equal(clampedHigh.valid, true);
  if (clampedHigh.valid) assert.equal(clampedHigh.timeoutMs, 15000);

  const clampedLow = validateConsoleExpression('1', 5);
  assert.equal(clampedLow.valid, true);
  if (clampedLow.valid) assert.equal(clampedLow.timeoutMs, 100);
});

test('formatCdpEvaluation formats primitives, objects, previews, and uncaught exceptions cleanly', () => {
  const numRes = formatCdpEvaluation({ type: 'number', value: 42 });
  assert.equal(numRes.ok, true);
  assert.equal(numRes.resultType, 'number');
  assert.equal(numRes.output, '42');

  const strRes = formatCdpEvaluation({ type: 'string', value: 'QA Storefront' });
  assert.equal(strRes.ok, true);
  assert.equal(strRes.output, '"QA Storefront"');

  const objRes = formatCdpEvaluation({
    type: 'object',
    value: { width: 1280, dpr: 2 },
  });
  assert.equal(objRes.ok, true);
  assert.match(objRes.output, /"width": 1280/);

  const previewRes = formatCdpEvaluation({
    type: 'object',
    subtype: 'array',
    preview: {
      properties: [
        { name: '0', type: 'string', value: 'alpha' },
        { name: '1', type: 'number', value: '7' },
      ],
      overflow: true,
    },
  });
  assert.equal(previewRes.ok, true);
  assert.equal(previewRes.output, '["alpha", 7, …]');

  const errRes = formatCdpEvaluation(undefined, {
    text: 'Uncaught',
    lineNumber: 0,
    columnNumber: 4,
    exception: { type: 'object', subtype: 'error', description: 'ReferenceError: foo is not defined' },
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.resultType, 'error');
  assert.match(errRes.output, /ReferenceError: foo is not defined/);
});

test('maskSensitiveCookieValue redacts credential and HttpOnly cookies unless reveal is true', () => {
  assert.equal(maskSensitiveCookieValue('theme', 'dark'), 'dark');
  const masked = maskSensitiveCookieValue('session_token', 'eyJhbGciOiJIUzI1NiJ9.payload');
  assert.match(masked, /^eyJh••••••\(\d+ch\)$/);
  const maskedHttpOnly = maskSensitiveCookieValue('NID', 'opaque-httponly-cookie-value', false, true);
  assert.match(maskedHttpOnly, /^opaq••••••\(\d+ch\)$/);
  const maskedSecurePrefix = maskSensitiveCookieValue('__Secure-STRP', 'secret-prefix-cookie-val');
  assert.match(maskedSecurePrefix, /^secr••••••\(\d+ch\)$/);
  assert.equal(
    maskSensitiveCookieValue('session_token', 'eyJhbGciOiJIUzI1NiJ9.payload', true, true),
    'eyJhbGciOiJIUzI1NiJ9.payload',
  );
});

test('getTerminalAutocompleteSuggestions and transcript formatting work across modes', () => {
  assert.ok(getTerminalAutocompleteSuggestions(':go', 'js').includes(':goto'));
  assert.ok(getTerminalAutocompleteSuggestions('doc', 'js').includes('document.title'));
  assert.ok(getTerminalAutocompleteSuggestions('coo', 'cli').includes('cookies'));

  const truncated = truncateConsoleOutput('a'.repeat(50), 10);
  assert.match(truncated, /^aaaaaaaaaa\n… \[truncated 40 characters\]$/);

  const sampleEntries = [
    {
      id: '1',
      timestamp: '2026-12-15T18:00:00.000Z',
      kind: 'input' as const,
      level: 'info' as const,
      source: 'terminal' as const,
      text: 'document.title',
    },
    {
      id: '2',
      timestamp: '2026-12-15T18:00:00.015Z',
      kind: 'result' as const,
      level: 'info' as const,
      source: 'terminal' as const,
      text: '"QA Storefront"',
      meta: 'string · 15ms',
    },
  ];
  const txt = formatTerminalTranscript(sampleEntries, 'text');
  assert.match(txt, /> \(terminal\) document\.title/);
  assert.match(txt, /< \(terminal\) \[string · 15ms\] "QA Storefront"/);

  const parsedJson = JSON.parse(
    formatTerminalTranscript(sampleEntries, 'json', {
      activeUrl: 'http://127.0.0.1:3000/sandbox/shop',
      profileName: 'Default QA Sandbox',
    }),
  ) as {
    schemaVersion: string;
    reportTitle: string;
    count: number;
    context: { activeUrl: string; profileName: string };
    summary: { totalEntries: number; inputCount: number; resultCount: number; errorCount: number };
  };
  assert.equal(parsedJson.schemaVersion, '1.0');
  assert.equal(parsedJson.reportTitle, 'PrismQA Console Terminal Debug Report');
  assert.equal(parsedJson.count, 2);
  assert.equal(parsedJson.context.activeUrl, 'http://127.0.0.1:3000/sandbox/shop');
  assert.equal(parsedJson.summary.totalEntries, 2);
  assert.equal(parsedJson.summary.inputCount, 1);
  assert.equal(parsedJson.summary.resultCount, 1);
  assert.equal(parsedJson.summary.errorCount, 0);
});

test('formatTerminalTranscript (csv) outputs RFC 4180 CSV with quote/newline escaping and formula neutralization', () => {
  assert.equal(escapeCsvCell('plain'), 'plain');
  assert.equal(escapeCsvCell('has,comma'), '"has,comma"');
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('+1+2'), "'+1+2");
  assert.equal(escapeCsvCell('-10'), "'-10");
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");

  const csv = formatTerminalTranscript(
    [
      {
        id: 'term-1',
        timestamp: '2026-12-15T18:00:00.000Z',
        kind: 'result',
        level: 'info',
        source: 'terminal',
        resultType: 'string',
        durationMs: 12,
        meta: 'string · 12ms',
        text: 'Hello, "world"\nline 2',
      },
      {
        id: 'term-2',
        timestamp: '2026-12-15T18:00:01.000Z',
        kind: 'error',
        level: 'error',
        source: 'browser',
        meta: 'error · 4ms',
        text: '=HYPERLINK("http://evil")',
      },
    ],
    'csv',
  );

  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'id,timestamp,kind,level,source,resultType,durationMs,meta,text');
  assert.equal(
    lines[1],
    'term-1,2026-12-15T18:00:00.000Z,result,info,terminal,string,12,string · 12ms,"Hello, ""world""\nline 2"',
  );
  assert.equal(
    lines[2],
    'term-2,2026-12-15T18:00:01.000Z,error,error,browser,,,error · 4ms,"\'=HYPERLINK(""http://evil"")"',
  );
});
