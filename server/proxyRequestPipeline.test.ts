import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultProfiles } from '../src/shared/defaults';
import type { OAuthTokenEntry, PluginDefinition, ProxyHeaderRule } from '../src/shared/types';
import {
  buildProxyTargetRoute,
  evaluateProxyHttpPolicies,
  parseProxyRequestUrl,
} from './proxyRequestPipeline';

test('parseProxyRequestUrl parses absolute proxy URLs and origin-form paths', () => {
  const abs = parseProxyRequestUrl('https://api.example.com/v1/items?page=2');
  assert.equal(abs?.host, 'api.example.com');
  assert.equal(abs?.pathname, '/v1/items');

  const rel = parseProxyRequestUrl('/sandbox/shop', '127.0.0.1:3000');
  assert.equal(rel?.toString(), 'http://127.0.0.1:3000/sandbox/shop');

  assert.equal(parseProxyRequestUrl('http://[::1'), null);
});

test('evaluateProxyHttpPolicies applies profile, OAuth, persistent header, and plugin rules while redacting secrets', () => {
  const profile = createDefaultProfiles()[0];
  profile.userAgent = 'PrismTestUA/2.0';
  profile.customHeaders = [{ id: 'ch1', name: 'X-Profile', value: 'p1', enabled: true }];

  const oauthTokens: OAuthTokenEntry[] = [
    {
      id: 'tok1',
      name: 'API Token',
      urlPattern: 'api.example.com',
      tokenType: 'Bearer',
      headerName: 'Authorization',
      accessToken: 'secret-token-value',
      enabled: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  const proxyHeaderRules: ProxyHeaderRule[] = [
    {
      id: 'ph1',
      name: 'X-Env',
      value: 'qa',
      scope: 'all',
      domainPattern: '',
      enabled: true,
      overwrite: true,
      updatedAt: new Date().toISOString(),
    },
  ];
  const plugins: PluginDefinition[] = [
    {
      id: 'pl1',
      name: 'Tag Plugin',
      version: '1.0.0',
      author: 'PrismQA',
      description: 'Adds tag header',
      enabled: true,
      builtIn: false,
      networkRules: [
        {
          id: 'nr1',
          urlPattern: '/v1/',
          action: 'add-header',
          headerName: 'X-Plugin',
          headerValue: 'active',
          tagLabel: 'V1-API',
        },
      ],
    },
  ];

  const evaluated = evaluateProxyHttpPolicies({
    targetUrl: 'https://api.example.com/v1/users',
    incomingHeaders: {
      accept: 'application/json',
      'proxy-authorization': 'Basic bGVha2Vk',
    },
    profile,
    plugins,
    oauthTokens,
    proxyHeaderRules,
  });

  assert.equal(evaluated.blocked, false);
  assert.equal(evaluated.forwardHeaders['user-agent'], 'PrismTestUA/2.0');
  assert.equal(evaluated.forwardHeaders['X-Profile'], 'p1');
  assert.equal(evaluated.forwardHeaders['X-Env'], 'qa');
  assert.equal(evaluated.forwardHeaders['X-Plugin'], 'active');
  assert.equal(evaluated.forwardHeaders['Authorization'], 'Bearer secret-token-value');
  assert.equal(evaluated.forwardHeaders['proxy-authorization'], undefined);
  assert.notEqual(evaluated.redactedHeaders['Authorization'], 'Bearer secret-token-value');
  assert.deepEqual(evaluated.tags, ['V1-API', 'OAuth:API Token', 'Hdr:X-Env']);
});

test('buildProxyTargetRoute switches between direct, HTTP forward proxy, and SOCKS5 tunnel', () => {
  const httpUrl = new URL('http://example.com/path?a=1');
  const direct = buildProxyTargetRoute(httpUrl, {
    enabled: false,
    protocol: 'http',
    host: '',
    port: 8080,
    username: '',
    password: '',
  });
  assert.equal(direct.useUpstream, false);
  assert.equal(direct.useTunnelForHttp, false);
  assert.equal(direct.targetHostname, 'example.com');
  assert.equal(direct.requestPath, '/path?a=1');

  const httpUpstream = buildProxyTargetRoute(httpUrl, {
    enabled: true,
    protocol: 'http',
    host: 'proxy.corp.test',
    port: 8080,
    username: 'alice',
    password: 'pw',
  });
  assert.equal(httpUpstream.useTunnelForHttp, false);
  assert.equal(httpUpstream.targetHostname, 'proxy.corp.test');
  assert.equal(httpUpstream.requestPath, 'http://example.com/path?a=1');
  assert.match(httpUpstream.proxyAuthorization || '', /^Basic /);

  const socksUpstream = buildProxyTargetRoute(httpUrl, {
    enabled: true,
    protocol: 'socks5',
    host: 'socks.corp.test',
    port: 1080,
    username: '',
    password: '',
  });
  assert.equal(socksUpstream.useTunnelForHttp, true);
  assert.equal(socksUpstream.targetHostname, 'example.com');
  assert.equal(socksUpstream.requestPath, '/path?a=1');
});
