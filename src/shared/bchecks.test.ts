import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultBCheckScripts,
  runBCheckAgainstMessages,
  sanitizeBCheckScripts,
  validateBCheckScript,
  type BCheckHttpMessage,
} from './bchecks';

describe('BChecks passive security check parser, validator, and runner', () => {
  const sampleMessages: BCheckHttpMessage[] = [
    {
      id: 'msg-1',
      method: 'GET',
      url: 'http://127.0.0.1:3000/sandbox/shop',
      status: 200,
      requestHeaders: { accept: 'text/html' },
      responseHeaders: {
        'content-type': 'text/html',
        'x-powered-by': 'Express 4.21',
        'set-cookie': 'session_id=abc123; Path=/',
      },
      responseBody: '<html><body>Storefront OK</body></html>',
    },
    {
      id: 'msg-2',
      method: 'GET',
      url: 'http://127.0.0.1:3000/api/debug',
      status: 500,
      requestHeaders: { accept: 'application/json' },
      responseHeaders: {
        'content-type': 'application/json',
        'content-security-policy': "default-src 'self'",
      },
      responseBody: '{"error":"TypeError: cannot read property id at handler (app.ts:42:11)"}',
    },
  ];

  it('validates all built-in BChecks templates with zero errors', () => {
    const defaults = createDefaultBCheckScripts();
    assert.ok(defaults.length >= 4);
    for (const item of defaults) {
      const res = validateBCheckScript(item.script);
      assert.equal(res.valid, true, `Expected default BCheck "${item.name}" to be valid`);
      assert.ok(res.parsed);
    }
  });

  it('rejects active send request directives and reports line-level syntax errors', () => {
    const activeScript = `metadata:
    language: v2-beta
    name: "Active Test"

given response then
    send request:
        method: "GET"
    if {base.response.status_code} is "200" then
        report issue:
            severity: high
            confidence: firm
    end if`;
    const activeRes = validateBCheckScript(activeScript);
    assert.equal(activeRes.valid, false);
    assert.ok(activeRes.diagnostics.some((d) => /send request/i.test(d.message)));

    const badRegex = `metadata:
    language: v2-beta
    name: "Bad Regex"

given response then
    if {base.response.body} matches "[unterminated" then
        report issue:
            severity: low
            confidence: firm
    end if`;
    const regexRes = validateBCheckScript(badRegex);
    assert.equal(regexRes.valid, false);
    assert.ok(regexRes.diagnostics.some((d) => d.line === 6 && /Invalid regex/i.test(d.message)));
  });

  it('executes passive BChecks against HTTP messages and interpolates detail variables', () => {
    const defaults = createDefaultBCheckScripts();
    const cspCheck = defaults.find((d) => d.id === 'bcheck-missing-csp-hsts')!;
    const cspRun = runBCheckAgainstMessages(cspCheck.script, sampleMessages);
    assert.equal(cspRun.valid, true);
    assert.equal(cspRun.evaluatedMessages, 2);
    assert.equal(cspRun.findings.length, 1);
    assert.equal(cspRun.findings[0].messageId, 'msg-1');
    assert.ok(cspRun.findings[0].detail.includes('/sandbox/shop'));

    const traceCheck = defaults.find((d) => d.id === 'bcheck-verbose-error-leak')!;
    const traceRun = runBCheckAgainstMessages(traceCheck.script, sampleMessages);
    assert.equal(traceRun.findings.length, 1);
    assert.equal(traceRun.findings[0].messageId, 'msg-2');
    assert.equal(traceRun.findings[0].severity, 'high');
    assert.ok(traceRun.findings[0].matchedEvidence.includes('TypeError:'));
  });

  it('supports define variables, in / not is operators, OR combinators, and sanitizes raw script arrays', () => {
    const customScript = `metadata:
    language: v2-beta
    name: "Custom Define & OR Check"

define:
    needle = "Storefront OK"

given response then
    if {needle} in {base.response.body} or {base.response.status_code} not is "200" then
        report issue:
            severity: medium
            confidence: tentative
            detail: "Matched {needle} on {base.request.method} {base.request.url} ({base.response.status_code})"
            remediation: "Review response."
    end if`;
    const run = runBCheckAgainstMessages(customScript, sampleMessages);
    assert.equal(run.valid, true);
    assert.equal(run.findings.length, 2);
    assert.ok(run.findings[0].detail.includes('Matched Storefront OK on GET'));

    assert.equal(sanitizeBCheckScripts('not-an-array').length >= 4, true);
    const cleaned = sanitizeBCheckScripts([
      null,
      { name: 'Empty script', script: '   ' },
      { script: customScript, enabled: false },
    ]);
    assert.equal(cleaned.length, 1);
    assert.equal(cleaned[0].name, 'Untitled BCheck');
    assert.equal(cleaned[0].enabled, false);
  });
});
