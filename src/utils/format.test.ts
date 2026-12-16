import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatBytes, formatHeadersBlock, parseHeadersBlock } from './format';

describe('formatBytes', () => {
  it('formats zero, negative, and non-finite inputs safely', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(-128), '0 B');
    assert.equal(formatBytes(Number.NaN), '0 B');
    assert.equal(formatBytes(Number.POSITIVE_INFINITY), '0 B');
  });

  it('formats B, KB, MB, and GB boundaries cleanly', () => {
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(1024), '1.0 KB');
    assert.equal(formatBytes(1536), '1.5 KB');
    assert.equal(formatBytes(1024 * 1024), '1.00 MB');
    assert.equal(formatBytes(2.5 * 1024 * 1024), '2.50 MB');
    assert.equal(formatBytes(1.5 * 1024 * 1024 * 1024), '1.50 GB');
  });
});

describe('parseHeadersBlock & formatHeadersBlock', () => {
  it('parses colon-delimited header lines, trims whitespace, preserves colons in values, and skips malformed lines', () => {
    const parsed = parseHeadersBlock(
      'content-type: application/json\r\nX-Forwarded-Url: https://example.test:8443/api\nmalformed-line\n:missing-key\n  x-custom :  hello world  ',
    );
    assert.deepEqual(parsed, {
      'content-type': 'application/json',
      'X-Forwarded-Url': 'https://example.test:8443/api',
      'x-custom': 'hello world',
    });
  });

  it('formats header maps back into newline-delimited header blocks', () => {
    assert.equal(
      formatHeadersBlock({
        'content-type': 'application/json',
        'x-test': '1',
      }),
      'content-type: application/json\nx-test: 1',
    );
    assert.equal(formatHeadersBlock({}), '');
  });
});
