import assert from 'node:assert/strict';
import test from 'node:test';
import { extractGraphQLTraffic, parseAndValidateGraphQL } from './graphql';
import type { NetworkLogEntry } from './types';

test('parseAndValidateGraphQL parses valid query with variables, depth, and fields', () => {
  const res = parseAndValidateGraphQL(
    `
    # Fetch catalog items
    query GetCatalog($category: String!) {
      catalog(category: $category) {
        id
        name
        pricing {
          amount
        }
      }
    }
  `,
    { category: 'Hardware' },
  );

  assert.equal(res.valid, true);
  assert.equal(res.operationType, 'query');
  assert.equal(res.operationName, 'GetCatalog');
  assert.deepEqual(res.definedVariables, ['category']);
  assert.deepEqual(res.usedVariables, ['category']);
  assert.deepEqual(res.rootFields, ['catalog']);
  assert.equal(res.maxDepth, 3);
  assert.equal(res.errors.length, 0);
});

test('parseAndValidateGraphQL detects syntax errors, unbalanced braces, and undeclared variables', () => {
  const res = parseAndValidateGraphQL(
    `mutation CreateOrder($sku: String!) {
      createOrder(sku: $sku, coupon: $missingVar) {
        orderId
    `,
    { sku: 'PRB-01' },
  );

  assert.equal(res.valid, false);
  assert.equal(res.operationType, 'mutation');
  assert.ok(res.errors.some((e) => e.includes('Unclosed "{"')));
  assert.ok(res.errors.some((e) => e.includes('$missingVar')));
});

test('parseAndValidateGraphQL warns on introspection queries and unused variables', () => {
  const res = parseAndValidateGraphQL(`
    query Introspect($unused: Int) {
      __schema {
        types {
          name
        }
      }
    }
  `);

  assert.equal(res.valid, true);
  assert.equal(res.hasIntrospection, true);
  assert.ok(res.warnings.some((w) => w.includes('introspection')));
  assert.ok(res.warnings.some((w) => w.includes('$unused')));
});

test('extractGraphQLTraffic parses POST JSON, batch payloads, and GET query params', () => {
  const base: Omit<NetworkLogEntry, 'id' | 'method' | 'url' | 'path' | 'requestBody'> = {
    timestamp: new Date().toISOString(),
    host: '127.0.0.1:3000',
    status: 200,
    statusText: 'OK',
    type: 'xhr',
    source: 'proxy',
    route: 'Middleman Direct',
    durationMs: 14,
    sizeBytes: 256,
    requestHeaders: { 'content-type': 'application/json' },
    responseHeaders: { 'content-type': 'application/json' },
    responseBodySnippet: '{"data":{"ok":true}}',
  };

  const logs: NetworkLogEntry[] = [
    {
      ...base,
      id: 'gql-post',
      method: 'POST',
      url: 'http://127.0.0.1:3000/api/sandbox/graphql',
      path: '/api/sandbox/graphql',
      requestBody: JSON.stringify({
        operationName: 'CreateOrder',
        query: 'mutation CreateOrder($sku: String!) { createOrder(sku: $sku) { orderId status } }',
        variables: { sku: 'PRB-01' },
      }),
    },
    {
      ...base,
      id: 'gql-get',
      method: 'GET',
      url: 'http://127.0.0.1:3000/api/sandbox/graphql?query=query%20Ping%20%7B%20health%20%7D',
      path: '/api/sandbox/graphql?query=query%20Ping%20%7B%20health%20%7D',
      requestHeaders: {},
    },
    {
      ...base,
      id: 'rest-skip',
      method: 'GET',
      url: 'http://127.0.0.1:3000/api/sandbox/catalog',
      path: '/api/sandbox/catalog',
      requestHeaders: {},
    },
  ];

  const extracted = extractGraphQLTraffic(logs);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].operationType, 'mutation');
  assert.equal(extracted[0].operationName, 'CreateOrder');
  assert.equal(extracted[0].validation.valid, true);
  assert.equal(extracted[1].operationType, 'query');
  assert.equal(extracted[1].operationName, 'Ping');
});

test('extractGraphQLTraffic handles batch arrays, application/graphql, invalid variables, and GraphQL response errors', () => {
  const base: Omit<NetworkLogEntry, 'id' | 'method' | 'url' | 'path' | 'requestBody' | 'requestHeaders' | 'responseBodySnippet'> = {
    timestamp: new Date().toISOString(),
    host: '127.0.0.1:3000',
    status: 200,
    statusText: 'OK',
    type: 'xhr',
    source: 'proxy',
    route: 'Middleman Direct',
    durationMs: 9,
    sizeBytes: 180,
    responseHeaders: { 'content-type': 'application/json' },
  };

  const extracted = extractGraphQLTraffic([
    {
      ...base,
      id: 'gql-batch',
      method: 'POST',
      url: 'http://127.0.0.1:3000/graphql',
      path: '/graphql',
      requestHeaders: { 'content-type': 'application/json' },
      requestBody: JSON.stringify([
        { query: 'query First { viewer { id } }' },
        { query: 'query Second($id: ID!) { item(id: $id) { name } }', variables: '{bad-json' },
      ]),
      responseBodySnippet: JSON.stringify({ errors: [{ message: 'Unauthorized field' }] }),
    },
    {
      ...base,
      id: 'gql-raw',
      method: 'POST',
      url: 'http://127.0.0.1:3000/graphql',
      path: '/graphql',
      requestHeaders: { 'content-type': 'application/graphql' },
      requestBody: 'query RawDoc { primary: catalog { ...ItemFields } } fragment ItemFields on Item { id }',
      responseBodySnippet: '{"data":{"primary":[]}}',
    },
  ]);

  assert.equal(extracted.length, 3);
  assert.equal(extracted[0].batchSize, 2);
  assert.equal(extracted[0].batchIndex, 0);
  assert.deepEqual(extracted[0].responseErrors, ['Unauthorized field']);
  assert.equal(extracted[1].batchIndex, 1);
  assert.equal(extracted[1].validation.valid, false);
  assert.ok(extracted[1].variablesError);
  assert.equal(extracted[2].validation.valid, true);
  assert.equal(extracted[2].validation.fragmentCount, 1);
  assert.ok(extracted[2].validation.rootFields.includes('catalog'));
});

