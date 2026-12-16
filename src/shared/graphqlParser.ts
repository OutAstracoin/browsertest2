export type GraphQLOperationKind = 'query' | 'mutation' | 'subscription' | 'unknown';

export interface GraphQLValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  operationType: GraphQLOperationKind;
  operationName: string | null;
  definedVariables: string[];
  usedVariables: string[];
  rootFields: string[];
  maxDepth: number;
  fragmentCount: number;
  hasIntrospection: boolean;
}

export interface GraphQLToken {
  type: 'name' | 'punct' | 'string' | 'number';
  value: string;
  pos: number;
}

const OPERATION_KEYWORDS = new Set<GraphQLOperationKind>(['query', 'mutation', 'subscription']);
const DELIMITER_PAIRS: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
const CLOSING_TO_OPEN: Record<string, string> = { '}': '{', ')': '(', ']': '[' };

export function tokenizeGraphQL(source: string): { tokens: GraphQLToken[]; lexError: string | null } {
  const tokens: GraphQLToken[] = [];
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === ',') {
      i++;
      continue;
    }
    if (ch === '#') {
      while (i < len && source[i] !== '\n' && source[i] !== '\r') i++;
      continue;
    }
    if (ch === '.' && source.slice(i, i + 3) === '...') {
      tokens.push({ type: 'punct', value: '...', pos: i });
      i += 3;
      continue;
    }
    if ('{}()[]:=@!$'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === '"') {
      const start = i;
      if (source.slice(i, i + 3) === '"""') {
        i += 3;
        const endIdx = source.indexOf('"""', i);
        if (endIdx === -1) {
          return { tokens, lexError: `Unterminated block string at position ${start}` };
        }
        tokens.push({ type: 'string', value: source.slice(i, endIdx), pos: start });
        i = endIdx + 3;
        continue;
      }
      i++;
      let closed = false;
      let val = '';
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          val += source.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (c === '\n' || c === '\r') {
          return { tokens, lexError: `Unterminated string literal at position ${start}` };
        }
        if (c === '"') {
          closed = true;
          i++;
          break;
        }
        val += c;
        i++;
      }
      if (!closed) {
        return { tokens, lexError: `Unterminated string literal at position ${start}` };
      }
      tokens.push({ type: 'string', value: val, pos: start });
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '-') {
      const start = i;
      i++;
      while (i < len && /[0-9.eE+-]/.test(source[i])) i++;
      tokens.push({ type: 'number', value: source.slice(start, i), pos: start });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[A-Za-z0-9_]/.test(source[i])) i++;
      tokens.push({ type: 'name', value: source.slice(start, i), pos: start });
      continue;
    }

    return { tokens, lexError: `Unexpected character "${ch}" at position ${i}` };
  }

  return { tokens, lexError: null };
}

function validateBalancedDelimiters(tokens: GraphQLToken[], errors: string[]): void {
  const stack: Array<{ ch: string; pos: number }> = [];
  for (const tok of tokens) {
    if (tok.type === 'punct' && tok.value in DELIMITER_PAIRS) {
      stack.push({ ch: tok.value, pos: tok.pos });
    } else if (tok.type === 'punct' && tok.value in CLOSING_TO_OPEN) {
      const last = stack.pop();
      if (!last || last.ch !== CLOSING_TO_OPEN[tok.value]) {
        errors.push(`Unmatched "${tok.value}" at position ${tok.pos}`);
      }
    }
  }
  for (const unclosed of stack) {
    errors.push(`Unclosed "${unclosed.ch}" opened at position ${unclosed.pos}`);
  }
}

function consumeVariableDefinitions(
  tokens: GraphQLToken[],
  startIdx: number,
  definedVariables: Set<string>,
): number {
  let idx = startIdx + 1;
  let parenDepth = 1;
  while (idx < tokens.length && parenDepth > 0) {
    const inner = tokens[idx];
    if (inner.type === 'punct' && inner.value === '(') parenDepth++;
    else if (inner.type === 'punct' && inner.value === ')') parenDepth--;
    else if (inner.type === 'punct' && inner.value === '$' && tokens[idx + 1]?.type === 'name') {
      definedVariables.add(tokens[idx + 1].value);
      idx++;
    }
    idx++;
  }
  return idx;
}

interface SelectionWalkContext {
  errors: string[];
  usedVariables: Set<string>;
  rootFields: string[];
  maxDepth: number;
  hasIntrospection: boolean;
}

function walkSelectionSet(tokens: GraphQLToken[], startIdx: number, ctx: SelectionWalkContext): number {
  let idx = startIdx;
  let braceBalance = 0;
  let expectFieldName = true;
  let parenDepth = 0;

  while (idx < tokens.length) {
    const t = tokens[idx];
    if (t.type === 'punct' && t.value === '{') {
      braceBalance++;
      if (braceBalance > ctx.maxDepth) ctx.maxDepth = braceBalance;
      expectFieldName = true;
      if (tokens[idx + 1]?.type === 'punct' && tokens[idx + 1]?.value === '}') {
        ctx.errors.push(`Empty selection set "{}" at position ${t.pos}`);
      }
      idx++;
      continue;
    }
    if (t.type === 'punct' && t.value === '}') {
      braceBalance--;
      expectFieldName = true;
      idx++;
      if (braceBalance <= 0) break;
      continue;
    }
    if (t.type === 'punct' && t.value === '(') {
      parenDepth++;
      expectFieldName = false;
      idx++;
      continue;
    }
    if (t.type === 'punct' && t.value === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      idx++;
      continue;
    }
    if (t.type === 'punct' && t.value === '$' && tokens[idx + 1]?.type === 'name') {
      ctx.usedVariables.add(tokens[idx + 1].value);
      idx += 2;
      continue;
    }
    if (t.type === 'punct' && t.value === '...') {
      expectFieldName = false;
      idx++;
      if (tokens[idx]?.type === 'name' && tokens[idx]?.value === 'on' && tokens[idx + 1]?.type === 'name') {
        idx += 2;
      } else if (tokens[idx]?.type === 'name') {
        idx += 1;
      }
      continue;
    }
    if (t.type === 'punct' && t.value === '@') {
      idx++;
      if (tokens[idx]?.type === 'name') idx++;
      continue;
    }
    if (parenDepth === 0 && t.type === 'name' && expectFieldName) {
      let fieldName: string;
      if (
        tokens[idx + 1]?.type === 'punct' &&
        tokens[idx + 1]?.value === ':' &&
        tokens[idx + 2]?.type === 'name'
      ) {
        fieldName = tokens[idx + 2].value;
        idx += 3;
      } else {
        fieldName = t.value;
        idx++;
      }
      if (fieldName === '__schema' || fieldName === '__type') {
        ctx.hasIntrospection = true;
      }
      if (braceBalance === 1 && fieldName && !ctx.rootFields.includes(fieldName)) {
        ctx.rootFields.push(fieldName);
      }
      expectFieldName = true;
      continue;
    }
    idx++;
  }
  return idx;
}

export function parseAndValidateGraphQL(
  rawQuery: string,
  variablesObj?: Record<string, unknown> | null,
  explicitOperationName?: string | null,
): GraphQLValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const query = (rawQuery || '').trim();

  if (!query) {
    return {
      valid: false,
      errors: ['GraphQL query document is empty.'],
      warnings: [],
      operationType: 'unknown',
      operationName: explicitOperationName || null,
      definedVariables: [],
      usedVariables: [],
      rootFields: [],
      maxDepth: 0,
      fragmentCount: 0,
      hasIntrospection: false,
    };
  }

  const { tokens, lexError } = tokenizeGraphQL(query);
  if (lexError) {
    errors.push(lexError);
  }

  validateBalancedDelimiters(tokens, errors);

  let operationType: GraphQLOperationKind = 'unknown';
  let operationName: string | null = explicitOperationName || null;
  const definedVariables = new Set<string>();
  const operationNamesSeen = new Set<string>();
  let fragmentCount = 0;
  let rootOperationCount = 0;

  const walkCtx: SelectionWalkContext = {
    errors,
    usedVariables: new Set<string>(),
    rootFields: [],
    maxDepth: 0,
    hasIntrospection: false,
  };

  let idx = 0;
  const peek = (offset = 0) => tokens[idx + offset];

  while (idx < tokens.length) {
    const tok = peek();
    if (!tok) break;

    if (tok.type === 'name' && OPERATION_KEYWORDS.has(tok.value as GraphQLOperationKind)) {
      rootOperationCount++;
      if (operationType === 'unknown') {
        operationType = tok.value as GraphQLOperationKind;
      }
      idx++;
      const next = peek();
      let currentOpName: string | null = null;
      if (next?.type === 'name') {
        currentOpName = next.value;
        if (!operationName) operationName = currentOpName;
        if (operationNamesSeen.has(currentOpName)) {
          errors.push(`Duplicate operation name "${currentOpName}"`);
        }
        operationNamesSeen.add(currentOpName);
        idx++;
      }

      if (peek()?.type === 'punct' && peek()?.value === '(') {
        idx = consumeVariableDefinitions(tokens, idx, definedVariables);
      }

      while (idx < tokens.length && !(peek()?.type === 'punct' && peek()?.value === '{')) {
        const ahead = peek();
        if (
          ahead?.type === 'name' &&
          (OPERATION_KEYWORDS.has(ahead.value as GraphQLOperationKind) || ahead.value === 'fragment')
        ) {
          errors.push(`Operation "${currentOpName || tok.value}" is missing a selection set "{"`);
          break;
        }
        idx++;
      }
    } else if (tok.type === 'name' && tok.value === 'fragment') {
      fragmentCount++;
      idx++;
      if (peek()?.type !== 'name') {
        errors.push(`Fragment definition missing name near position ${tok.pos}`);
      } else {
        idx++;
        if (peek()?.type !== 'name' || peek()?.value !== 'on') {
          errors.push(`Fragment definition missing "on <TypeName>" near position ${tok.pos}`);
        }
      }
    } else if (tok.type === 'punct' && tok.value === '{') {
      if (operationType === 'unknown' && rootOperationCount === 0) {
        operationType = 'query';
        rootOperationCount++;
      }
    } else if (tok.type === 'name' && rootOperationCount === 0) {
      errors.push(`Unexpected token "${tok.value}" outside GraphQL operation definition`);
    }

    if (peek()?.type === 'punct' && peek()?.value === '{') {
      idx = walkSelectionSet(tokens, idx, walkCtx);
      continue;
    }

    idx++;
  }

  if (rootOperationCount === 0 && errors.length === 0) {
    errors.push('No executable GraphQL operation (query, mutation, or subscription) found.');
  }
  if (walkCtx.maxDepth === 0 && errors.length === 0) {
    errors.push('GraphQL operation must include at least one selection set.');
  }

  for (const usedVar of walkCtx.usedVariables) {
    if (!definedVariables.has(usedVar)) {
      errors.push(`Variable "$${usedVar}" is used in operation but not declared in operation signature.`);
    }
  }
  for (const defVar of definedVariables) {
    if (!walkCtx.usedVariables.has(defVar)) {
      warnings.push(`Declared variable "$${defVar}" is never used in selection set.`);
    }
    if (variablesObj && !(defVar in variablesObj)) {
      warnings.push(`Declared variable "$${defVar}" was not provided in request variables JSON.`);
    }
  }

  if (walkCtx.hasIntrospection) {
    warnings.push('Query invokes GraphQL introspection (__schema / __type).');
  }
  if (walkCtx.maxDepth > 6) {
    warnings.push(`Deeply nested selection set (depth ${walkCtx.maxDepth}) — inspect for query complexity limits.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    operationType,
    operationName,
    definedVariables: Array.from(definedVariables),
    usedVariables: Array.from(walkCtx.usedVariables),
    rootFields: walkCtx.rootFields,
    maxDepth: walkCtx.maxDepth,
    fragmentCount,
    hasIntrospection: walkCtx.hasIntrospection,
  };
}
