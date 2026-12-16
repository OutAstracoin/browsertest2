import { HttpError } from '../context';

export type BulkRuleAction = 'enable-all' | 'disable-all' | 'clear';

const VALID_BULK_ACTIONS = new Set<BulkRuleAction>(['enable-all', 'disable-all', 'clear']);

/**
 * Validates and narrows an untrusted request bulk-action string.
 * Throws a 400 HttpError if the action is missing or unsupported.
 */
export function parseBulkRuleAction(
  raw: unknown,
  errorMessage = 'Unsupported bulk action.',
): BulkRuleAction {
  const action = typeof raw === 'string' ? raw.trim() : '';
  if (!VALID_BULK_ACTIONS.has(action as BulkRuleAction)) {
    throw new HttpError(400, errorMessage);
  }
  return action as BulkRuleAction;
}

/**
 * Immutably applies a bulk toggle/clear action to a collection of enableable rules.
 */
export function applyBulkRuleAction<T extends { enabled: boolean; updatedAt: string }>(
  list: readonly T[] | undefined,
  action: BulkRuleAction,
  now = new Date().toISOString(),
): T[] {
  const items = list || [];
  if (action === 'clear') return [];
  const enabled = action === 'enable-all';
  return items.map((item) => ({
    ...item,
    enabled,
    updatedAt: now,
  }));
}
