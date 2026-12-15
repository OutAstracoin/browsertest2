import type { BrowserProfile, CookieItem, NetworkLogEntry } from './types';

export interface HarNameValuePair {
  name: string;
  value: string;
}

export interface HarCookie {
  name: string;
  value: string;
  path?: string;
  domain?: string;
  expires?: string;
  httpOnly?: boolean;
  secure?: boolean;
}

export interface HarPage {
  startedDateTime: string;
  id: string;
  title: string;
  pageTimings: {
    onContentLoad: number;
    onLoad: number;
  };
  comment?: string;
}

export interface HarEntry {
  pageref: string;
  startedDateTime: string;
  time: number;
  request: {
    method: string;
    url: string;
    httpVersion: string;
    cookies: HarCookie[];
    headers: HarNameValuePair[];
    queryString: HarNameValuePair[];
    postData?: {
      mimeType: string;
      text: string;
    };
    headersSize: number;
    bodySize: number;
  };
  response: {
    status: number;
    statusText: string;
    httpVersion: string;
    cookies: HarCookie[];
    headers: HarNameValuePair[];
    content: {
      size: number;
      mimeType: string;
      text?: string;
    };
    redirectURL: string;
    headersSize: number;
    bodySize: number;
  };
  cache: Record<string, never>;
  timings: {
    send: number;
    wait: number;
    receive: number;
  };
  comment?: string;
}

export interface HarArchive {
  log: {
    version: '1.2';
    creator: {
      name: string;
      version: string;
    };
    pages: HarPage[];
    entries: HarEntry[];
    comment?: string;
  };
}

function getHeader(headers: Record<string, string>, name: string): string {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers || {})) {
    if (k.toLowerCase() === target) return String(v);
  }
  return '';
}

function parseCookieHeader(cookieHeader: string): HarCookie[] {
  if (!cookieHeader) return [];
  return cookieHeader
    .split(';')
    .map((part) => {
      const idx = part.indexOf('=');
      if (idx === -1) return null;
      const name = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      if (!name) return null;
      return { name, value };
    })
    .filter((item): item is HarCookie => item !== null);
}

function parseQueryParams(rawUrl: string): HarNameValuePair[] {
  try {
    const parsed = new URL(rawUrl);
    const out: HarNameValuePair[] = [];
    parsed.searchParams.forEach((value, name) => {
      out.push({ name, value });
    });
    return out;
  } catch {
    return [];
  }
}

export interface BuildHarOptions {
  networkLogs: NetworkLogEntry[];
  activeProfile?: BrowserProfile;
  profiles?: BrowserProfile[];
  liveCookies?: CookieItem[];
  currentUrl?: string;
  includeSavedSessions?: boolean;
}

export function buildHarArchive(options: BuildHarOptions): HarArchive {
  const {
    networkLogs,
    activeProfile,
    profiles = [],
    liveCookies = [],
    currentUrl,
    includeSavedSessions = true,
  } = options;

  const sortedLogs = [...networkLogs].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );

  const startedAt = sortedLogs[0]?.timestamp || new Date().toISOString();
  const pages: HarPage[] = [
    {
      startedDateTime: startedAt,
      id: 'page_1',
      title: activeProfile
        ? `${activeProfile.name} (${currentUrl || activeProfile.savedSession?.url || '/sandbox/shop'})`
        : currentUrl || 'PrismQA Active Session',
      pageTimings: {
        onContentLoad: -1,
        onLoad: -1,
      },
      comment: liveCookies.length > 0 ? `Active profile cookies captured: ${liveCookies.length}` : undefined,
    },
  ];

  if (includeSavedSessions) {
    const sessionProfiles = profiles.filter((p) => p.savedSession);
    sessionProfiles.forEach((profile, index) => {
      const sess = profile.savedSession!;
      pages.push({
        startedDateTime: sess.savedAt || startedAt,
        id: `session_${index + 1}`,
        title: `Saved Session: ${profile.name} (${sess.url})`,
        pageTimings: {
          onContentLoad: -1,
          onLoad: -1,
        },
        comment: JSON.stringify({
          profileId: profile.id,
          environment: profile.environment,
          cookieCount: sess.cookies.length,
          localStorageKeys: Object.keys(sess.localStorage || {}),
          sessionStorageKeys: Object.keys(sess.sessionStorage || {}),
        }),
      });
    });
  }

  const entries: HarEntry[] = sortedLogs.map((entry) => {
    const reqHeaders = Object.entries(entry.requestHeaders || {}).map(([name, value]) => ({
      name,
      value: String(value),
    }));
    const resHeaders = Object.entries(entry.responseHeaders || {}).map(([name, value]) => ({
      name,
      value: String(value),
    }));
    const reqContentType = getHeader(entry.requestHeaders, 'content-type') || 'text/plain';
    const resContentType = getHeader(entry.responseHeaders, 'content-type') || 'application/octet-stream';
    const redirectURL = getHeader(entry.responseHeaders, 'location');
    const cookieHeader = getHeader(entry.requestHeaders, 'cookie');
    const setCookieHeader = getHeader(entry.responseHeaders, 'set-cookie');

    const bodyText = entry.requestBody;
    const bodyBytes = bodyText ? new TextEncoder().encode(bodyText).length : 0;
    const duration = Math.max(0, Number(entry.durationMs) || 0);

    return {
      pageref: 'page_1',
      startedDateTime: entry.timestamp,
      time: duration,
      request: {
        method: entry.method || 'GET',
        url: entry.url,
        httpVersion: 'HTTP/1.1',
        cookies: parseCookieHeader(cookieHeader),
        headers: reqHeaders,
        queryString: parseQueryParams(entry.url),
        ...(bodyText !== undefined && bodyText !== ''
          ? {
              postData: {
                mimeType: reqContentType,
                text: bodyText,
              },
            }
          : {}),
        headersSize: -1,
        bodySize: bodyBytes,
      },
      response: {
        status: Number(entry.status) || 0,
        statusText: entry.statusText || '',
        httpVersion: 'HTTP/1.1',
        cookies: parseCookieHeader(setCookieHeader),
        headers: resHeaders,
        content: {
          size: Math.max(0, Number(entry.sizeBytes) || 0),
          mimeType: resContentType,
          ...(entry.responseBodySnippet ? { text: entry.responseBodySnippet } : {}),
        },
        redirectURL,
        headersSize: -1,
        bodySize: Math.max(0, Number(entry.sizeBytes) || 0),
      },
      cache: {},
      timings: {
        send: 0,
        wait: duration,
        receive: 0,
      },
      comment: [entry.source, entry.route, ...(entry.pluginTags || [])].filter(Boolean).join(' · '),
    };
  });

  return {
    log: {
      version: '1.2',
      creator: {
        name: 'PrismQA Chromium Workbench',
        version: '1.0.0',
      },
      pages,
      entries,
    },
  };
}
