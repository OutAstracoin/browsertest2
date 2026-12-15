import type { NetworkLogEntry } from './types';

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

export interface ParsedGraphQLTrafficItem {
  id: string;
  networkLogId: string;
  timestamp: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  sizeBytes: number;
  batchIndex: number;
  batchSize: number;
  operationName: string | null;
  operationType: GraphQLOperationKind;
  query: string;
  variables: Record<string, unknown> | null;
  variablesError?: string;
  validation: GraphQLValidationResult;
  responseSnippet?: string;
  responseErrors: string[];
  sourceEntry: NetworkLogEntry;
}

interface Token {
  type: 'name' | 'punct' | 'string' | 'number';
  value: string;
  pos: number;
}

function tokenizeGraphQL(source: string): { tokens: Token[]; lexError: string | null } {
  const tokens: Token[] = [];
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

  // Structural bracket/brace balancing
  const stack: Array<{ ch: string; pos: number }> = [];
  const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
  const closingToOpen: Record<string, string> = { '}': '{', ')': '(', ']': '[' };

  for (const tok of tokens) {
    if (tok.type === 'punct' && tok.value in pairs) {
      stack.push({ ch: tok.value, pos: tok.pos });
    } else if (tok.type === 'punct' && tok.value in closingToOpen) {
      const last = stack.pop();
      if (!last || last.ch !== closingToOpen[tok.value]) {
        errors.push(`Unmatched "${tok.value}" at position ${tok.pos}`);
      }
    }
  }
  for (const unclosed of stack) {
    errors.push(`Unclosed "${unclosed.ch}" opened at position ${unclosed.pos}`);
  }

  let operationType: GraphQLOperationKind = 'unknown';
  let operationName: string | null = explicitOperationName || null;
  const definedVariables = new Set<string>();
  const usedVariables = new Set<string>();
  const rootFields: string[] = [];
  const operationNamesSeen = new Set<string>();
  let fragmentCount = 0;
  let hasIntrospection = false;
  let maxDepth = 0;

  let idx = 0;
  let selectionDepth = 0;
  let rootOperationCount = 0;

  const peek = (offset = 0) => tokens[idx + offset];

  // Walk top-level definitions and track selection sets
  while (idx < tokens.length) {
    const tok = peek();
    if (!tok) break;

    if (tok.type === 'name' && (tok.value === 'query' || tok.value === 'mutation' || tok.value === 'subscription')) {
      rootOperationCount++;
      if (operationType === 'unknown') {
        operationType = tok.value;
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

      // Optional variable definitions: ($a: Int, $b: String!)
      if (peek()?.type === 'punct' && peek()?.value === '(') {
        idx++;
        let parenDepth = 1;
        while (idx < tokens.length && parenDepth > 0) {
          const inner = peek()!;
          if (inner.type === 'punct' && inner.value === '(') parenDepth++;
          else if (inner.type === 'punct' && inner.value === ')') parenDepth--;
          else if (inner.type === 'punct' && inner.value === '$' && peek(1)?.type === 'name') {
            definedVariables.add(peek(1)!.value);
            idx++;
          }
          idx++;
        }
      }

      // Directives before '{'
      while (idx < tokens.length && !(peek()?.type === 'punct' && peek()?.value === '{')) {
        if (peek()?.type === 'name' && (peek()!.value === 'query' || peek()!.value === 'mutation' || peek()!.value === 'subscription' || peek()!.value === 'fragment')) {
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
    } else if (tok.type === 'name' && rootOperationCount === 0 && selectionDepth === 0) {
      errors.push(`Unexpected token "${tok.value}" outside GraphQL operation definition`);
    }

    // Parse selection block if at '{'
    if (peek()?.type === 'punct' && peek()?.value === '{') {
      let braceBalance = 0;
      let expectFieldName = true;
      let currentFieldAliasOrName: string | null = null;
      let parenDepth = 0;

      while (idx < tokens.length) {
        const t = tokens[idx];
        if (t.type === 'punct' && t.value === '{') {
          braceBalance++;
          selectionDepth = braceBalance;
          if (selectionDepth > maxDepth) maxDepth = selectionDepth;
          expectFieldName = true;
          currentFieldAliasOrName = null;
          if (tokens[idx + 1]?.type === 'punct' && tokens[idx + 1]?.value === '}') {
            errors.push(`Empty selection set "{}" at position ${t.pos}`);
          }
          idx++;
          continue;
        }
        if (t.type === 'punct' && t.value === '}') {
          braceBalance--;
          selectionDepth = braceBalance;
          expectFieldName = true;
          currentFieldAliasOrName = null;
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
          usedVariables.add(tokens[idx + 1].value);
          idx += 2;
          continue;
        }
        if (t.type === 'punct' && t.value === '...') {
          expectFieldName = false;
          idx++;
          // Skip `on TypeName` or fragment name
          if (tokens[idx]?.type === 'name' && tokens[idx]?.value === 'on' && tokens[idx + 1]?.type === 'name') {
            idx += 2;
          } else if (tokens[idx]?.type === 'name') {
            idx += 1;
          }
          continue;
        }
        if (t.type === 'punct' && t.value === '@') {
          // Directive
          idx++;
          if (tokens[idx]?.type === 'name') idx++;
          continue;
        }
        if (parenDepth === 0 && t.type === 'name' && expectFieldName) {
          // Check if alias: `alias: fieldName`
          if (tokens[idx + 1]?.type === 'punct' && tokens[idx + 1]?.value === ':' && tokens[idx + 2]?.type === 'name') {
            currentFieldAliasOrName = tokens[idx + 2].value;
            idx += 3;
          } else {
            currentFieldAliasOrName = t.value;
            idx++;
          }
          if (currentFieldAliasOrName === '__schema' || currentFieldAliasOrName === '__type') {
            hasIntrospection = true;
          }
          if (braceBalance === 1 && currentFieldAliasOrName && !rootFields.includes(currentFieldAliasOrName)) {
            rootFields.push(currentFieldAliasOrName);
          }
          // Next token could be arguments '(' or nested '{' or sibling field name
          expectFieldName = true;
          continue;
        }
        idx++;
      }
      continue;
    }

    idx++;
  }

  if (rootOperationCount === 0 && errors.length === 0) {
    errors.push('No executable GraphQL operation (query, mutation, or subscription) found.');
  }

  if (maxDepth === 0 && errors.length === 0) {
    errors.push('GraphQL operation must include at least one selection set.');
  }

  // Variable consistency checks
  for (const usedVar of usedVariables) {
    if (!definedVariables.has(usedVar)) {
      errors.push(`Variable "$${usedVar}" is used in operation but not declared in operation signature.`);
    }
  }
  for (const defVar of definedVariables) {
    if (!usedVariables.has(defVar)) {
      warnings.push(`Declared variable "$${defVar}" is never used in selection set.`);
    }
    if (variablesObj && !(defVar in variablesObj)) {
      warnings.push(`Declared variable "$${defVar}" was not provided in request variables JSON.`);
    }
  }

  if (hasIntrospection) {
    warnings.push('Query invokes GraphQL introspection (__schema / __type).');
  }
  if (maxDepth > 6) {
    warnings.push(`Deeply nested selection set (depth ${maxDepth}) — inspect for query complexity limits.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    operationType,
    operationName,
    definedVariables: Array.from(definedVariables),
    usedVariables: Array.from(usedVariables),
    rootFields,
    maxDepth,
    fragmentCount,
    hasIntrospection,
  };
}

function getHeaderCaseInsensitive(headers: Record<string, string>, target: string): string {
  const lower = target.toLowerCase();
  for (const [k, v] of Object.entries(headers || {})) {
    if (k.toLowerCase() === lower) return v;
  }
  return '';
}

function extractResponseGraphQLErrors(snippet?: string): string[] {
  if (!snippet) return [];
  try {
    const parsed = JSON.parse(snippet) as { errors?: Array<{ message?: string }> };
    if (Array.isArray(parsed?.errors)) {
      return parsed.errors
        .map((e) => (typeof e?.message === 'string' ? e.message : JSON.stringify(e)))
        .filter(Boolean);
    }
  } catch {
    // Non-JSON or truncated response snippet
  }
  return [];
}

export function extractGraphQLFromNetworkEntry(entry: NetworkLogEntry): ParsedGraphQLTrafficItem[] {
  const contentType = getHeaderCaseInsensitive(entry.requestHeaders, 'content-type').toLowerCase();
  const isGraphqlUrl = /graphql/i.test(entry.path) || /graphql/i.test(entry.url);
  const body = (entry.requestBody || '').trim();
  const responseErrors = extractResponseGraphQLErrors(entry.responseBodySnippet);

  // 1. GraphQL over GET (?query=...)
  if (entry.method === 'GET') {
    try {
      const parsedUrl = new URL(entry.url);
      const queryParam = parsedUrl.searchParams.get('query');
      if (queryParam) {
        const opName = parsedUrl.searchParams.get('operationName');
        const varsParam = parsedUrl.searchParams.get('variables');
        let variables: Record<string, unknown> | null = null;
        let variablesError: string | undefined;
        if (varsParam) {
          try {
            variables = JSON.parse(varsParam) as Record<string, unknown>;
          } catch (err) {
            variablesError = err instanceof Error ? err.message : 'Invalid variables JSON';
          }
        }
        const validation = parseAndValidateGraphQL(queryParam, variables, opName);
        if (variablesError) {
          validation.valid = false;
          validation.errors = [`Variables JSON error: ${variablesError}`, ...validation.errors];
        }
        return [
          {
            id: `gql-${entry.id}-0`,
            networkLogId: entry.id,
            timestamp: entry.timestamp,
            method: entry.method,
            url: entry.url,
            status: entry.status,
            durationMs: entry.durationMs,
            sizeBytes: entry.sizeBytes,
            batchIndex: 0,
            batchSize: 1,
            operationName: validation.operationName,
            operationType: validation.operationType,
            query: queryParam,
            variables,
            variablesError,
            validation,
            responseSnippet: entry.responseBodySnippet,
            responseErrors,
            sourceEntry: entry,
          },
        ];
      }
    } catch {
      // Ignore malformed URL
    }
    return [];
  }

  if (!body) return [];

  // 2. application/graphql raw query body
  if (contentType.includes('application/graphql')) {
    const validation = parseAndValidateGraphQL(body, null, null);
    return [
      {
        id: `gql-${entry.id}-0`,
        networkLogId: entry.id,
        timestamp: entry.timestamp,
        method: entry.method,
        url: entry.url,
        status: entry.status,
        durationMs: entry.durationMs,
        sizeBytes: entry.sizeBytes,
        batchIndex: 0,
        batchSize: 1,
        operationName: validation.operationName,
        operationType: validation.operationType,
        query: body,
        variables: null,
        validation,
        responseSnippet: entry.responseBodySnippet,
        responseErrors,
        sourceEntry: entry,
      },
    ];
  }

  // 3. JSON body ({ query, operationName, variables } or batch array)
  if (contentType.includes('json') || body.startsWith('{') || body.startsWith('[')) {
    try {
      const parsed = JSON.parse(body) as unknown;
      const payloads = Array.isArray(parsed) ? parsed : [parsed];
      const items: ParsedGraphQLTrafficItem[] = [];

      payloads.forEach((payload, index) => {
        if (!payload || typeof payload !== 'object') return;
        const record = payload as Record<string, unknown>;
        if (typeof record.query !== 'string' && !isGraphqlUrl) return;

        const queryStr = typeof record.query === 'string' ? record.query : '';
        const opName = typeof record.operationName === 'string' ? record.operationName : null;
        let variables: Record<string, unknown> | null = null;
        let variablesError: string | undefined;

        if (record.variables !== undefined && record.variables !== null) {
          if (typeof record.variables === 'string') {
            try {
              variables = JSON.parse(record.variables) as Record<string, unknown>;
            } catch (err) {
              variablesError = err instanceof Error ? err.message : 'Invalid variables JSON string';
            }
          } else if (typeof record.variables === 'object' && !Array.isArray(record.variables)) {
            variables = record.variables as Record<string, unknown>;
          } else {
            variablesError = 'Variables must be a JSON object';
          }
        }

        const validation = parseAndValidateGraphQL(queryStr, variables, opName);
        if (variablesError) {
          validation.valid = false;
          validation.errors = [`Variables JSON error: ${variablesError}`, ...validation.errors];
        }

        items.push({
          id: `gql-${entry.id}-${index}`,
          networkLogId: entry.id,
          timestamp: entry.timestamp,
          method: entry.method,
          url: entry.url,
          status: entry.status,
          durationMs: entry.durationMs,
          sizeBytes: entry.sizeBytes,
          batchIndex: index,
          batchSize: payloads.length,
          operationName: validation.operationName,
          operationType: validation.operationType,
          query: queryStr,
          variables,
          variablesError,
          validation,
          responseSnippet: entry.responseBodySnippet,
          responseErrors,
          sourceEntry: entry,
        });
      });

      return items;
    } catch {
      if (isGraphqlUrl) {
        const validation = parseAndValidateGraphQL(body, null, null);
        return [
          {
            id: `gql-${entry.id}-0`,
            networkLogId: entry.id,
            timestamp: entry.timestamp,
            method: entry.method,
            url: entry.url,
            status: entry.status,
            durationMs: entry.durationMs,
            sizeBytes: entry.sizeBytes,
            batchIndex: 0,
            batchSize: 1,
            operationName: validation.operationName,
            operationType: validation.operationType,
            query: body,
            variables: null,
            validation,
            responseSnippet: entry.responseBodySnippet,
            responseErrors,
            sourceEntry: entry,
          },
        ];
      }
    }
  }

  return [];
}

export function extractGraphQLTraffic(logs: NetworkLogEntry[]): ParsedGraphQLTrafficItem[] {
  const results: ParsedGraphQLTrafficItem[] = [];
  for (const entry of logs) {
    results.push(...extractGraphQLFromNetworkEntry(entry));
  }
  return results;
}
