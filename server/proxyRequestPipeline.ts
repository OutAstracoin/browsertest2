import type http from 'node:http';
import { injectOAuthTokenHeader, redactAuthorizationHeaders } from '../src/shared/oauth';
import { applyProxyHeaderRules } from '../src/shared/proxyHeaders';
import {
  applyPluginNetworkRules,
  buildProfileExtraHeaders,
  normalizeUpstreamProxyProtocol,
} from '../src/shared/rules';
import type {
  BrowserProfile,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  UpstreamProxyConfig,
} from '../src/shared/types';
import {
  formatUpstreamProxyRouteLabel,
  upstreamProxyAuthorization,
  upstreamProxyHost,
} from './upstreamProxy';

export interface EvaluatedProxyRequestPolicies {
  blocked: boolean;
  headers: Record<string, string>;
  forwardHeaders: Record<string, string>;
  redactedHeaders: Record<string, string>;
  tags: string[];
  matchedOAuthHeaderName?: string;
}

export interface ProxyTargetRoutePlan {
  destHostname: string;
  destPort: number;
  destPath: string;
  isHttpsTarget: boolean;
  useUpstream: boolean;
  upstreamProtocol: UpstreamProxyConfig['protocol'];
  useTunnelForHttp: boolean;
  routeBase: string;
  targetHostname: string;
  targetPort: number;
  requestPath: string;
  proxyAuthorization?: string;
}

export function sanitizeHttpHeaders(
  raw: http.IncomingHttpHeaders | Record<string, string | string[] | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

export function parseProxyRequestUrl(rawUrl: string, hostHeader?: string): URL | null {
  try {
    if (/^https?:\/\//i.test(rawUrl)) {
      return new URL(rawUrl);
    }
    const host = hostHeader || '127.0.0.1:3000';
    return new URL(`http://${host}${rawUrl}`);
  } catch {
    return null;
  }
}

/**
 * Evaluates the ordered proxy request header & blocking policy pipeline:
 * 1) Strip hop-by-hop proxy auth headers
 * 2) Merge profile custom headers + profile User-Agent
 * 3) Inject matching OAuth token header
 * 4) Apply persistent proxy header rules
 * 5) Apply plugin network rules (headers, tags, block decisions)
 */
export function evaluateProxyHttpPolicies(params: {
  targetUrl: string;
  incomingHeaders: http.IncomingHttpHeaders | Record<string, string | string[] | undefined>;
  profile: BrowserProfile;
  plugins: PluginDefinition[];
  oauthTokens: OAuthTokenEntry[];
  proxyHeaderRules: ProxyHeaderRule[];
}): EvaluatedProxyRequestPolicies {
  const baseHeaders = sanitizeHttpHeaders(params.incomingHeaders);
  delete baseHeaders['proxy-connection'];
  delete baseHeaders['proxy-authorization'];

  const profileHeaders = buildProfileExtraHeaders(params.profile);
  const mergedHeaders: Record<string, string> = {
    ...baseHeaders,
    ...profileHeaders,
  };
  if (params.profile.userAgent) {
    mergedHeaders['user-agent'] = params.profile.userAgent;
  }

  const oauthOutcome = injectOAuthTokenHeader(params.targetUrl, mergedHeaders, params.oauthTokens);
  const persistentHeaderOutcome = applyProxyHeaderRules(
    params.targetUrl,
    oauthOutcome.headers,
    params.proxyHeaderRules,
  );
  const ruleOutcome = applyPluginNetworkRules(
    params.targetUrl,
    persistentHeaderOutcome.headers,
    params.plugins,
  );

  const tags = [...ruleOutcome.tags];
  if (oauthOutcome.matchedToken && !tags.includes(`OAuth:${oauthOutcome.matchedToken.name}`)) {
    tags.push(`OAuth:${oauthOutcome.matchedToken.name}`);
  }
  for (const hdrRule of persistentHeaderOutcome.matchedRules) {
    const tag = `Hdr:${hdrRule.name}`;
    if (!tags.includes(tag)) {
      tags.push(tag);
    }
  }

  // Only the configured upstream hop may receive its own Proxy-Authorization header
  const forwardHeaders: Record<string, string> = { ...ruleOutcome.headers };
  for (const name of Object.keys(forwardHeaders)) {
    if (name.toLowerCase() === 'proxy-authorization') {
      delete forwardHeaders[name];
    }
  }

  const matchedOAuthHeaderName = oauthOutcome.matchedToken?.headerName;
  const redactedHeaders = redactAuthorizationHeaders(ruleOutcome.headers, matchedOAuthHeaderName);

  return {
    blocked: ruleOutcome.blocked,
    headers: ruleOutcome.headers,
    forwardHeaders,
    redactedHeaders,
    tags,
    matchedOAuthHeaderName,
  };
}

/**
 * Computes direct vs HTTP-proxy vs tunneled (SOCKS4/SOCKS5/HTTPS) routing parameters
 * for an outgoing proxy request.
 */
export function buildProxyTargetRoute(
  parsedUrl: URL,
  upstream: UpstreamProxyConfig,
): ProxyTargetRoutePlan {
  const useUpstream = upstream.enabled;
  const upstreamProtocol = normalizeUpstreamProxyProtocol(upstream.protocol);
  const routeBase = useUpstream
    ? `Middleman -> ${formatUpstreamProxyRouteLabel(upstream)}`
    : 'Middleman Direct';

  const destHostname = parsedUrl.hostname;
  const destPort = parsedUrl.port
    ? Number(parsedUrl.port)
    : parsedUrl.protocol === 'https:'
      ? 443
      : 80;
  const destPath = parsedUrl.pathname + parsedUrl.search;
  const isHttpsTarget = parsedUrl.protocol === 'https:';
  const useTunnelForHttp =
    useUpstream &&
    (upstreamProtocol === 'socks4' || upstreamProtocol === 'socks5' || isHttpsTarget);

  let targetHostname = destHostname;
  let targetPort = destPort;
  let requestPath = destPath;
  let proxyAuthorization: string | undefined;

  if (useUpstream && !useTunnelForHttp) {
    targetHostname = upstreamProxyHost(upstream);
    targetPort = upstream.port;
    requestPath = parsedUrl.toString();
    proxyAuthorization = upstreamProxyAuthorization(upstream) || undefined;
  }

  return {
    destHostname,
    destPort,
    destPath,
    isHttpsTarget,
    useUpstream,
    upstreamProtocol,
    useTunnelForHttp,
    routeBase,
    targetHostname,
    targetPort,
    requestPath,
    proxyAuthorization,
  };
}
