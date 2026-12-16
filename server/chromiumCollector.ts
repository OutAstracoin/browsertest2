import { resolveMaxAssetSizeBytes } from '../src/shared/scrapeAssets';
import type { CookieItem, SavedSessionState, ScrapeConfig } from '../src/shared/types';

export interface CdpCommandClient {
  send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T>;
}

export interface StorageSnapshotResult {
  url: string;
  cookies: CookieItem[];
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
  indexedDB: string[];
  cacheStorage: string[];
  serviceWorkers: string[];
}

export interface CollectedPageAsset {
  url: string;
  pageUrl: string;
  mimeType: string;
  cdpResourceType?: string;
  data: Buffer;
  source: 'cdp-resource-tree' | 'dom-inline' | 'dom-snapshot';
  suggestedName?: string;
}

export interface PageAssetCollectionResult {
  pageUrl: string;
  assets: CollectedPageAsset[];
}

interface CdpFrameTree {
  frame: { id: string; url: string };
  resources?: Array<{ url: string; type?: string; mimeType?: string; contentSize?: number }>;
  childFrames?: CdpFrameTree[];
}

interface DomAssetEvaluation {
  pageUrl: string;
  html: string;
  inlineStyles: string[];
  inlineScripts: string[];
  inlineSvgs: string[];
  dataUriImages: Array<{ src: string; alt?: string }>;
}

export async function collectStorageSnapshotFromCdp(
  cdp: CdpCommandClient | null,
  pageUrl: string,
  cookies: CookieItem[],
): Promise<StorageSnapshotResult> {
  if (!cdp) {
    return {
      url: 'about:blank',
      cookies,
      localStorage: {},
      sessionStorage: {},
      indexedDB: [],
      cacheStorage: [],
      serviceWorkers: [],
    };
  }

  let evaluated = {
    localStorage: {} as Record<string, string>,
    sessionStorage: {} as Record<string, string>,
    indexedDB: [] as string[],
    cacheStorage: [] as string[],
    serviceWorkers: [] as string[],
  };

  try {
    const res = await cdp.send<{ result?: { value?: typeof evaluated } }>('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const localStorageObj = {};
        const sessionStorageObj = {};
        try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k) localStorageObj[k] = localStorage.getItem(k) || ''; } } catch (_) {}
        try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k) sessionStorageObj[k] = sessionStorage.getItem(k) || ''; } } catch (_) {}
        let idbNames = [];
        try {
          if (indexedDB && indexedDB.databases) {
            const dbs = await indexedDB.databases();
            idbNames = dbs.map(d => (d.name || 'unnamed') + ' (v' + (d.version || 1) + ')');
          }
        } catch (_) {}
        let cacheNames = [];
        try {
          if (window.caches && caches.keys) {
            cacheNames = await caches.keys();
          }
        } catch (_) {}
        let swScopes = [];
        try {
          if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
            const regs = await navigator.serviceWorker.getRegistrations();
            swScopes = regs.map(r => (r.active && r.active.scriptURL) || r.scope || 'registered');
          }
        } catch (_) {}
        return {
          localStorage: localStorageObj,
          sessionStorage: sessionStorageObj,
          indexedDB: idbNames,
          cacheStorage: cacheNames,
          serviceWorkers: swScopes,
        };
      })()`,
    });
    if (res.result?.value) {
      evaluated = res.result.value;
    }
  } catch {
    // Ignore cross-origin / about:blank evaluation errors
  }

  return {
    url: pageUrl,
    cookies,
    ...evaluated,
  };
}

export async function collectPageAssetsFromCdp(
  cdp: CdpCommandClient | null,
  activePageUrl: string,
  scrapeConfig: ScrapeConfig,
): Promise<PageAssetCollectionResult> {
  if (!cdp) {
    return { pageUrl: 'about:blank', assets: [] };
  }

  const pageUrl = activePageUrl || 'about:blank';
  const maxBytes = resolveMaxAssetSizeBytes(scrapeConfig);
  const maxSvgDomChars = Math.min(maxBytes, 20 * 1024 * 1024);
  const maxDataUriChars = Math.min(Math.ceil(maxBytes * 1.4), 30 * 1024 * 1024);
  const collected: CollectedPageAsset[] = [];

  // 1. Collect loaded browser resources via CDP Page.getResourceTree + Page.getResourceContent
  try {
    const treeRes = await cdp.send<{ frameTree?: CdpFrameTree }>('Page.getResourceTree');
    const resourceTargets: Array<{ frameId: string; url: string; type: string; mimeType: string }> = [];

    const walk = (node?: CdpFrameTree) => {
      if (!node) return;
      if (node.frame?.id && node.frame.url && !node.frame.url.startsWith('about:')) {
        resourceTargets.push({
          frameId: node.frame.id,
          url: node.frame.url,
          type: 'Document',
          mimeType: 'text/html',
        });
      }
      for (const r of node.resources || []) {
        if (!r.url || r.url.startsWith('about:')) continue;
        if (typeof r.contentSize === 'number' && r.contentSize > maxBytes) continue;
        resourceTargets.push({
          frameId: node.frame.id,
          url: r.url,
          type: r.type || 'Other',
          mimeType: r.mimeType || 'application/octet-stream',
        });
      }
      for (const child of node.childFrames || []) {
        walk(child);
      }
    };

    walk(treeRes.frameTree);

    const seenResourceUrls = new Set<string>();
    for (const item of resourceTargets.slice(0, 120)) {
      if (seenResourceUrls.has(item.url)) continue;
      seenResourceUrls.add(item.url);
      try {
        const contentRes = await cdp.send<{ content?: string; base64Encoded?: boolean }>(
          'Page.getResourceContent',
          { frameId: item.frameId, url: item.url },
        );
        if (typeof contentRes.content !== 'string') continue;
        const data = contentRes.base64Encoded
          ? Buffer.from(contentRes.content, 'base64')
          : Buffer.from(contentRes.content, 'utf8');
        if (data.length === 0 || data.length > maxBytes) continue;
        collected.push({
          url: item.url,
          pageUrl,
          mimeType: item.mimeType,
          cdpResourceType: item.type,
          data,
          source: 'cdp-resource-tree',
        });
      } catch {
        // Some resources may not have cached content in the renderer
      }
    }
  } catch {
    // Ignore CDP resource tree errors on restricted pages
  }

  // 2. Capture live rendered DOM HTML + inline stylesheets, scripts, SVGs, and embedded data-URI images
  try {
    const domRes = await cdp.send<{ result?: { value?: DomAssetEvaluation } }>('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const html = document.documentElement ? '<!doctype html>\\n' + document.documentElement.outerHTML : '';
        const inlineStyles = Array.from(document.querySelectorAll('style'))
          .map((el) => (el.textContent || '').trim())
          .filter((s) => s.length > 0)
          .slice(0, 20);
        const inlineScripts = Array.from(document.querySelectorAll('script:not([src])'))
          .map((el) => (el.textContent || '').trim())
          .filter((s) => s.length > 0)
          .slice(0, 20);
        const inlineSvgs = Array.from(document.querySelectorAll('svg'))
          .map((el) => el.outerHTML || '')
          .filter((s) => s.length > 0 && s.length <= ${maxSvgDomChars})
          .slice(0, 25);
        const dataUriImages = Array.from(document.querySelectorAll('img[src^="data:image/"]'))
          .map((el) => ({ src: el.getAttribute('src') || '', alt: el.getAttribute('alt') || '' }))
          .filter((i) => i.src.length > 24 && i.src.length <= ${maxDataUriChars})
          .slice(0, 20);
        return { pageUrl: window.location.href, html, inlineStyles, inlineScripts, inlineSvgs, dataUriImages };
      })()`,
    });

    const val = domRes.result?.value;
    if (val) {
      const effectivePageUrl = val.pageUrl || pageUrl;
      if (val.html) {
        const htmlBuf = Buffer.from(val.html, 'utf8');
        if (htmlBuf.length <= maxBytes) {
          collected.push({
            url: `${effectivePageUrl}#rendered-dom`,
            pageUrl: effectivePageUrl,
            mimeType: 'text/html',
            cdpResourceType: 'Document',
            data: htmlBuf,
            source: 'dom-snapshot',
            suggestedName: 'rendered-dom.html',
          });
        }
      }
      val.inlineStyles.forEach((css, idx) => {
        const buf = Buffer.from(css, 'utf8');
        if (buf.length > 0 && buf.length <= maxBytes) {
          collected.push({
            url: `${effectivePageUrl}#inline-style-${idx + 1}`,
            pageUrl: effectivePageUrl,
            mimeType: 'text/css',
            cdpResourceType: 'Stylesheet',
            data: buf,
            source: 'dom-inline',
            suggestedName: `inline-style-${idx + 1}.css`,
          });
        }
      });
      val.inlineScripts.forEach((js, idx) => {
        const buf = Buffer.from(js, 'utf8');
        if (buf.length > 0 && buf.length <= maxBytes) {
          collected.push({
            url: `${effectivePageUrl}#inline-script-${idx + 1}`,
            pageUrl: effectivePageUrl,
            mimeType: 'application/javascript',
            cdpResourceType: 'Script',
            data: buf,
            source: 'dom-inline',
            suggestedName: `inline-script-${idx + 1}.js`,
          });
        }
      });
      val.inlineSvgs.forEach((svg, idx) => {
        const buf = Buffer.from(svg, 'utf8');
        if (buf.length > 0 && buf.length <= maxBytes) {
          collected.push({
            url: `${effectivePageUrl}#inline-svg-${idx + 1}`,
            pageUrl: effectivePageUrl,
            mimeType: 'image/svg+xml',
            cdpResourceType: 'Image',
            data: buf,
            source: 'dom-inline',
            suggestedName: `inline-svg-${idx + 1}.svg`,
          });
        }
      });
      val.dataUriImages.forEach((img, idx) => {
        const match = img.src.match(/^data:(image\/[a-zA-Z0-9.+-]+)(;base64)?,(.*)$/s);
        if (!match) return;
        const mime = match[1].toLowerCase();
        const isB64 = Boolean(match[2]);
        const payload = match[3];
        try {
          const buf = isB64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
          if (buf.length > 0 && buf.length <= maxBytes) {
            collected.push({
              url: `${effectivePageUrl}#data-image-${idx + 1}`,
              pageUrl: effectivePageUrl,
              mimeType: mime,
              cdpResourceType: 'Image',
              data: buf,
              source: 'dom-inline',
            });
          }
        } catch {
          // Skip malformed data URI
        }
      });
    }
  } catch {
    // Ignore DOM evaluation errors on restricted pages
  }

  return { pageUrl, assets: collected };
}

export async function captureSessionSnapshotFromCdp(
  cdp: CdpCommandClient,
  cookies: CookieItem[],
): Promise<SavedSessionState> {
  // Read the URL and both stores from the same document. The tab's requested
  // URL may already have changed while a navigation is still in flight.
  const res = await cdp.send<{
    result?: { value?: Pick<SavedSessionState, 'url' | 'localStorage' | 'sessionStorage'> };
  }>('Runtime.evaluate', {
    expression: `(() => {
      function read(storage) {
        const values = Object.create(null);
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key !== null) values[key] = storage.getItem(key);
        }
        return values;
      }
      return { url: location.href, localStorage: read(localStorage), sessionStorage: read(sessionStorage) };
    })()`,
    returnByValue: true,
  });
  const page = res.result?.value;
  if (!page?.localStorage || !page.sessionStorage || !/^https?:\/\//i.test(page.url)) {
    throw new Error('Cannot capture storage from this page. Wait for an HTTP or HTTPS page to load.');
  }

  return { ...page, savedAt: new Date().toISOString(), cookies };
}

export interface SessionRestoreScript {
  identifier: string;
  origin: string;
}

export async function restoreSessionSnapshotToCdp(
  cdp: CdpCommandClient,
  snapshot: SavedSessionState,
  existingScriptId: string | null,
  cookieOps: {
    clearAllCookies: () => Promise<void>;
    setCookie: (cookie: CookieItem) => Promise<void>;
  },
): Promise<SessionRestoreScript | null> {
  const { origin, protocol } = new URL(snapshot.url);
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('A session must belong to an HTTP or HTTPS page.');
  }
  if (!Array.isArray(snapshot.cookies)) throw new Error('Invalid saved session cookie list.');
  if (existingScriptId) {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: existingScriptId });
  }
  await cookieOps.clearAllCookies();
  for (const c of snapshot.cookies) {
    try {
      await cookieOps.setCookie(c);
    } catch {
      // Skip invalid cookie
    }
  }

  if (Object.keys(snapshot.localStorage || {}).length > 0 || Object.keys(snapshot.sessionStorage || {}).length > 0) {
    const payload = JSON.stringify({
      local: snapshot.localStorage || {},
      session: snapshot.sessionStorage || {},
    });
    const added = await cdp.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
      worldName: 'PrismQA session restore',
      source: `(() => {
        if (window !== window.top || location.origin !== ${JSON.stringify(origin)}) return;
        try {
          const data = JSON.parse(${JSON.stringify(payload)});
          for (const [k, v] of Object.entries(data.local)) localStorage.setItem(k, String(v));
          for (const [k, v] of Object.entries(data.session)) sessionStorage.setItem(k, String(v));
        } catch (_) {}
      })();`,
    });
    return { identifier: added.identifier, origin };
  }

  return null;
}
