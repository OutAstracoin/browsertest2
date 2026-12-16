import type { NetworkLogEntry } from './types';
import {
  parseAndValidateGraphQL,
  type GraphQLOperationKind,
  type GraphQLValidationResult,
} from './graphqlParser';

export { parseAndValidateGraphQL, type GraphQLOperationKind, type GraphQLValidationResult };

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

function parseVariablesInput(raw: unknown): {
  variables: Record<string, unknown> | null;
  variablesError?: string;
} {
  if (raw === undefined || raw === null) {
    return { variables: null };
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { variables: parsed as Record<string, unknown> };
      }
      return { variables: null, variablesError: 'Variables must be a JSON object' };
    } catch (err) {
      return {
        variables: null,
        variablesError: err instanceof Error ? err.message : 'Invalid variables JSON',
      };
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return { variables: raw as Record<string, unknown> };
  }
  return { variables: null, variablesError: 'Variables must be a JSON object' };
}

function buildTrafficItem(params: {
  entry: NetworkLogEntry;
  query: string;
  operationName: string | null;
  variables: Record<string, unknown> | null;
  variablesError?: string;
  responseErrors: string[];
  batchIndex: number;
  batchSize: number;
}): ParsedGraphQLTrafficItem {
  const { entry, query, operationName, variables, variablesError, responseErrors, batchIndex, batchSize } = params;
  const validation = parseAndValidateGraphQL(query, variables, operationName);
  if (variablesError) {
    validation.valid = false;
    validation.errors = [`Variables JSON error: ${variablesError}`, ...validation.errors];
  }
  return {
    id: `gql-${entry.id}-${batchIndex}`,
    networkLogId: entry.id,
    timestamp: entry.timestamp,
    method: entry.method,
    url: entry.url,
    status: entry.status,
    durationMs: entry.durationMs,
    sizeBytes: entry.sizeBytes,
    batchIndex,
    batchSize,
    operationName: validation.operationName,
    operationType: validation.operationType,
    query,
    variables,
    ...(variablesError ? { variablesError } : {}),
    validation,
    responseSnippet: entry.responseBodySnippet,
    responseErrors,
    sourceEntry: entry,
  };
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
        const { variables, variablesError } = varsParam ? parseVariablesInput(varsParam) : { variables: null };
        return [
          buildTrafficItem({
            entry,
            query: queryParam,
            operationName: opName,
            variables,
            variablesError,
            responseErrors,
            batchIndex: 0,
            batchSize: 1,
          }),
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
    return [
      buildTrafficItem({
        entry,
        query: body,
        operationName: null,
        variables: null,
        responseErrors,
        batchIndex: 0,
        batchSize: 1,
      }),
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
        const { variables, variablesError } = parseVariablesInput(record.variables);

        items.push(
          buildTrafficItem({
            entry,
            query: queryStr,
            operationName: opName,
            variables,
            variablesError,
            responseErrors,
            batchIndex: index,
            batchSize: payloads.length,
          }),
        );
      });

      return items;
    } catch {
      if (isGraphqlUrl) {
        return [
          buildTrafficItem({
            entry,
            query: body,
            operationName: null,
            variables: null,
            responseErrors,
            batchIndex: 0,
            batchSize: 1,
          }),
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
