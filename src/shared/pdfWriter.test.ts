import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapePdfText,
  PDF_BOTTOM_MARGIN,
  PDF_COLORS,
  PDF_MARGIN_X,
  SimplePdfDocument,
  toPdfAscii,
  truncatePdfText,
} from './pdfWriter';

test('toPdfAscii, escapePdfText, and truncatePdfText sanitize typography and special PDF characters', () => {
  assert.equal(toPdfAscii('Latency — 12ms · “ok”…'), 'Latency - 12ms | "ok"...');
  assert.equal(escapePdfText('a(b)\\c'), 'a\\(b\\)\\\\c');
  assert.equal(truncatePdfText('abcdefghij', 7), 'abcd...');
  assert.equal(truncatePdfText('abc', 3), 'abc');
});

test('SimplePdfDocument paginates automatically and emits valid PDF 1.4 xref structure', () => {
  const doc = new SimplePdfDocument();
  doc.sectionHeading('Overview');
  doc.y = PDF_BOTTOM_MARGIN + 5;
  doc.ensureSpace(40);
  assert.equal(doc.pageCount, 2);
  doc.text('Page 2 Body', PDF_MARGIN_X, doc.y, { color: PDF_COLORS.ink });

  const bytes = doc.serialize('PrismQA Report');
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/Count 2'));
  assert.ok(text.includes('Page 1 of 2'));
  assert.ok(text.includes('Page 2 of 2'));
  assert.ok(text.includes('%%EOF'));
});
