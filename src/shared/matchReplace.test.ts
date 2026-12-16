import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRequestMatchReplace,
  applyResponseMatchReplace,
  validateMatchReplaceRule,
} from './matchReplace';
import type { MatchReplaceRule } from './types';

describe('Match & Replace rules engine', () => {
  const baseRule = (overrides: Partial<MatchReplaceRule>): MatchReplaceRule => ({
    id: 'mr-1',
    name: 'Test Rule',
    enabled: true,
    target: 'response-body',
    urlPattern: '',
    match: 'foo',
    replace: 'bar',
    isRegex: false,
    caseSensitive: false,
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  });

  it('validates regex syntax and blocks header CRLF injection', () => {
    assert.equal(validateMatchReplaceRule(baseRule({ name: '' })).valid, false);
    assert.equal(validateMatchReplaceRule(baseRule({ isRegex: true, match: '[unclosed' })).valid, false);
    assert.equal(
      validateMatchReplaceRule(
        baseRule({ target: 'request-header', match: '', replace: 'X-Bad: a\r\nEvil: 1' }),
      ).valid,
      false,
    );
    assert.equal(
      validateMatchReplaceRule(
        baseRule({ target: 'request-header', match: '', replace: 'X-QA-Mode: staging' }),
      ).valid,
      true,
    );
  });

  it('rewrites request URLs, adds/mutates request headers, and modifies request bodies', () => {
    const rules: MatchReplaceRule[] = [
      baseRule({
        id: 'r-url',
        name: 'Force v2 API',
        target: 'request-url',
        match: '/v1/',
        replace: '/v2/',
      }),
      baseRule({
        id: 'r-add-hdr',
        name: 'Add QA Trace Header',
        target: 'request-header',
        match: '',
        replace: 'X-QA-Trace: enabled',
      }),
      baseRule({
        id: 'r-body',
        name: 'Toggle Debug Flag',
        target: 'request-body',
        isRegex: true,
        match: '"debug":\\s*false',
        replace: '"debug": true',
      }),
    ];

    const out = applyRequestMatchReplace(
      {
        url: 'http://127.0.0.1:3000/api/v1/orders',
        headers: { 'Content-Type': 'application/json', 'Content-Length': '18' },
        body: '{"debug": false}',
      },
      rules,
    );

    assert.equal(out.modified, true);
    assert.equal(out.url, 'http://127.0.0.1:3000/api/v2/orders');
    assert.equal(out.headers['X-QA-Trace'], 'enabled');
    assert.equal(out.body, '{"debug": true}');
    assert.equal(out.headers['Content-Length'], undefined);
    assert.deepEqual(out.appliedRules, ['Force v2 API', 'Add QA Trace Header', 'Toggle Debug Flag']);
  });

  it('rewrites response headers and text response bodies while skipping binary responses', () => {
    const rules: MatchReplaceRule[] = [
      baseRule({
        id: 'res-hdr',
        name: 'Mask X-Powered-By',
        target: 'response-header',
        isRegex: true,
        match: '^x-powered-by:.*$',
        replace: 'x-powered-by: prismqa-redacted',
      }),
      baseRule({
        id: 'res-body',
        name: 'Banner Override',
        target: 'response-body',
        urlPattern: '/sandbox/shop',
        match: 'Demo Store',
        replace: 'QA Store [Modified]',
      }),
    ];

    const textOut = applyResponseMatchReplace(
      {
        url: 'http://127.0.0.1:3000/sandbox/shop',
        headers: { 'x-powered-by': 'Express', 'content-length': '22', 'content-encoding': 'gzip' },
        body: '<h1>Demo Store</h1>',
        isTextBody: true,
      },
      rules,
    );
    assert.equal(textOut.modified, true);
    assert.equal(textOut.headers['x-powered-by'], 'prismqa-redacted');
    assert.equal(textOut.body, '<h1>QA Store [Modified]</h1>');
    assert.equal(textOut.headers['content-length'], undefined);
    assert.equal(textOut.headers['content-encoding'], undefined);

    const binOut = applyResponseMatchReplace(
      {
        url: 'http://127.0.0.1:3000/sandbox/shop',
        headers: { 'content-type': 'image/png' },
        body: 'Demo Store',
        isTextBody: false,
      },
      rules,
    );
    assert.equal(binOut.body, 'Demo Store');
  });
});
