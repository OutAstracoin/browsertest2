import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpError } from '../context';
import { applyBulkRuleAction, parseBulkRuleAction } from './routeHelpers';

describe('routeHelpers bulk rule utilities', () => {
  describe('parseBulkRuleAction', () => {
    it('accepts supported bulk actions with whitespace trimming', () => {
      assert.equal(parseBulkRuleAction('enable-all'), 'enable-all');
      assert.equal(parseBulkRuleAction(' disable-all '), 'disable-all');
      assert.equal(parseBulkRuleAction('clear'), 'clear');
    });

    it('throws 400 HttpError for invalid or missing actions', () => {
      for (const bad of ['', null, undefined, 42, 'delete-all', '__proto__']) {
        assert.throws(
          () => parseBulkRuleAction(bad, 'Custom error message'),
          (err: unknown) =>
            err instanceof HttpError &&
            err.status === 400 &&
            err.message === 'Custom error message',
        );
      }
    });
  });

  describe('applyBulkRuleAction', () => {
    const sample = [
      { id: 'r1', name: 'Rule 1', enabled: false, updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'r2', name: 'Rule 2', enabled: true, updatedAt: '2026-01-01T00:00:00.000Z' },
    ];

    it('immutably enables all items and stamps updatedAt', () => {
      const now = '2026-05-01T12:00:00.000Z';
      const result = applyBulkRuleAction(sample, 'enable-all', now);
      assert.equal(result.length, 2);
      assert.ok(result.every((r) => r.enabled === true && r.updatedAt === now));
      // Ensure original input was not mutated
      assert.equal(sample[0].enabled, false);
    });

    it('immutably disables all items', () => {
      const now = '2026-05-01T12:00:00.000Z';
      const result = applyBulkRuleAction(sample, 'disable-all', now);
      assert.ok(result.every((r) => r.enabled === false && r.updatedAt === now));
      assert.equal(sample[1].enabled, true);
    });

    it('clears the list and handles undefined input gracefully', () => {
      assert.deepEqual(applyBulkRuleAction(sample, 'clear'), []);
      assert.deepEqual(applyBulkRuleAction(undefined, 'enable-all'), []);
    });
  });
});
