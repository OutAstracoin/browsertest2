import type {
  BrowserProfile,
  ChromiumExtension,
  PluginDefinition,
  ScrapeConfig,
  ScriptMonitorConfig,
} from './types';

/**
 * Generates the guest-page initialization script that enforces WebRTC leak policies,
 * deterministic browser fingerprint overrides, and enabled plugin init hooks.
 */
export function buildPrivacyInitScript(
  profile: BrowserProfile,
  plugins: PluginDefinition[] = [],
): string {
  const fp = profile.fingerprint;
  const webrtcMode = profile.webrtcMode;

  const lines: string[] = [
    '(function(){',
    '  "use strict";',
  ];

  // 1. WebRTC Leakage Protection
  if (webrtcMode === 'strict-block') {
    lines.push(`
  try {
    const blockedRTC = function() {
      throw new DOMException('WebRTC blocked by PrismQA strict leak protection', 'NotAllowedError');
    };
    Object.defineProperty(window, 'RTCPeerConnection', { value: blockedRTC, configurable: true });
    Object.defineProperty(window, 'webkitRTCPeerConnection', { value: blockedRTC, configurable: true });
    Object.defineProperty(window, 'mozRTCPeerConnection', { value: blockedRTC, configurable: true });
    if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices = async () => [];
    }
    window.__PRISM_WEBRTC_MODE__ = 'strict-block';
  } catch (_) {}`);
  } else if (webrtcMode === 'proxy-only-ice') {
    lines.push(`
  try {
    const OrigRTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
    if (OrigRTC) {
      const WrappedRTC = function(config, constraints) {
        const safeConfig = Object.assign({}, config || {}, { iceTransportPolicy: 'relay' });
        const pc = new OrigRTC(safeConfig, constraints);
        const origAddEventListener = pc.addEventListener.bind(pc);
        pc.addEventListener = function(type, listener, opts) {
          if (type === 'icecandidate' && typeof listener === 'function') {
            const filtered = function(evt) {
              if (evt && evt.candidate && evt.candidate.candidate && /typ (host|srflx)/.test(evt.candidate.candidate)) {
                return;
              }
              return listener.call(this, evt);
            };
            return origAddEventListener(type, filtered, opts);
          }
          return origAddEventListener(type, listener, opts);
        };
        return pc;
      };
      WrappedRTC.prototype = OrigRTC.prototype;
      Object.defineProperty(window, 'RTCPeerConnection', { value: WrappedRTC, configurable: true });
      if (window.webkitRTCPeerConnection) {
        Object.defineProperty(window, 'webkitRTCPeerConnection', { value: WrappedRTC, configurable: true });
      }
    }
    window.__PRISM_WEBRTC_MODE__ = 'proxy-only-ice';
  } catch (_) {}`);
  } else {
    lines.push(`  window.__PRISM_WEBRTC_MODE__ = 'default';`);
  }

  // 2. Device Fingerprinting Spoofing
  if (fp.enabled) {
    const safePlatform = JSON.stringify(fp.platform);
    const safeLangs = JSON.stringify(fp.languages);
    const safeVendor = JSON.stringify(fp.webglVendor);
    const safeRenderer = JSON.stringify(fp.webglRenderer);
    const seed = Number(fp.seed) || 1337;

    const maxTouchPoints = profile.hasTouch ? 5 : 0;
    lines.push(`
  try {
    Object.defineProperty(navigator, 'platform', { get: () => ${safePlatform}, configurable: true });
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => ${Math.max(1, Math.floor(fp.hardwareConcurrency))}, configurable: true });
    Object.defineProperty(navigator, 'deviceMemory', { get: () => ${Math.max(1, Math.floor(fp.deviceMemory))}, configurable: true });
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => ${maxTouchPoints}, configurable: true });
    Object.defineProperty(navigator, 'languages', { get: () => ${safeLangs}, configurable: true });
    Object.defineProperty(navigator, 'language', { get: () => ${safeLangs}[0] || 'en-US', configurable: true });
    Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
    Object.defineProperty(screen, 'width', { get: () => ${Math.max(320, Math.floor(fp.screenWidth))}, configurable: true });
    Object.defineProperty(screen, 'height', { get: () => ${Math.max(320, Math.floor(fp.screenHeight))}, configurable: true });
    Object.defineProperty(screen, 'availWidth', { get: () => ${Math.max(320, Math.floor(fp.screenWidth))}, configurable: true });
    Object.defineProperty(screen, 'availHeight', { get: () => ${Math.max(320, Math.floor(fp.screenHeight))}, configurable: true });
    window.__PRISM_FP_SEED__ = ${seed};
  } catch (_) {}`);

    if (fp.webglSpoof) {
      lines.push(`
  try {
    const patchWebGL = (Proto) => {
      if (!Proto || !Proto.prototype || !Proto.prototype.getParameter) return;
      const orig = Proto.prototype.getParameter;
      Proto.prototype.getParameter = function(param) {
        if (param === 37445) return ${safeVendor};
        if (param === 37446) return ${safeRenderer};
        return orig.apply(this, arguments);
      };
    };
    patchWebGL(window.WebGLRenderingContext);
    patchWebGL(window.WebGL2RenderingContext);
  } catch (_) {}`);
    }

    if (fp.canvasNoise) {
      lines.push(`
  try {
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function() {
      const ctx = this.getContext('2d');
      if (ctx && this.width > 0 && this.height > 0) {
        try {
          const img = ctx.getImageData(0, 0, Math.min(8, this.width), Math.min(8, this.height));
          img.data[0] = (img.data[0] + (${seed} % 7) + 1) % 256;
          ctx.putImageData(img, 0, 0);
        } catch (_) {}
      }
      return origToDataURL.apply(this, arguments);
    };
  } catch (_) {}`);
    }

    if (fp.audioNoise) {
      lines.push(`
  try {
    if (window.AudioBuffer && AudioBuffer.prototype.getChannelData) {
      const origGetChannelData = AudioBuffer.prototype.getChannelData;
      AudioBuffer.prototype.getChannelData = function() {
        const data = origGetChannelData.apply(this, arguments);
        if (data && data.length > 0) {
          data[0] = data[0] + ((${seed} % 11) * 1e-7);
        }
        return data;
      };
    }
  } catch (_) {}`);
    }
  }

  // 3. Enabled Plugin Page Init Hooks (runs strictly inside isolated guest page)
  for (const plugin of plugins) {
    if (plugin.enabled && plugin.pageInitScript && plugin.pageInitScript.trim()) {
      lines.push(`
  try {
    ${plugin.pageInitScript}
  } catch (err) { console.warn('[PrismPlugin:${plugin.id}]', err); }`);
    }
  }

  lines.push('})();');
  return lines.join('\n');
}

/**
 * Generates host-scoped content script wrappers for enabled unpacked Chromium extensions.
 */
export function buildExtensionInitScripts(extensions: ChromiumExtension[]): string {
  const enabled = extensions.filter((e) => e.enabled && e.contentScriptJs.trim());
  if (enabled.length === 0) return '';
  return enabled
    .map((ext) => {
      const patternsJson = JSON.stringify(ext.hostPatterns.length ? ext.hostPatterns : ['<all_urls>']);
      return `(function(){
  try {
    const patterns = ${patternsJson};
    const href = String(location.href || '');
    const matched = patterns.some(p => p === '<all_urls>' || href.includes(p.replace(/\\*/g, '')));
    if (!matched) return;
    ${ext.contentScriptJs}
  } catch (err) {
    console.warn('[PrismExt:${ext.id}]', err);
  }
})();`;
    })
    .join('\n');
}

/**
 * Generates the in-page runtime telemetry and Script Guard hook injected via CDP.
 */
export function buildRuntimeTelemetryScript(
  scrapeConfig: ScrapeConfig,
  scriptConfig: ScriptMonitorConfig,
): string {
  const cfg = JSON.stringify({
    scrapeEnabled: scrapeConfig.enabled,
    captureStorage: scrapeConfig.captureStorageChanges,
    captureMessaging: scrapeConfig.captureMessaging,
    monitorScripts: scriptConfig.enabled,
    blockDynamicEval: scriptConfig.blockDynamicEval,
    blockWasm: scriptConfig.blockWasm,
    blockInlineScripts: scriptConfig.blockInlineScripts,
    blockBlobWorkers: scriptConfig.blockBlobWorkers,
    blockedUrlPatterns: scriptConfig.blockedUrlPatterns,
  });

  return `(function(){
  if (window.__PRISM_TELEMETRY_INSTALLED__) return;
  window.__PRISM_TELEMETRY_INSTALLED__ = true;
  const CFG = ${cfg};

  function sendStorage(payload) {
    if (!CFG.scrapeEnabled || !CFG.captureStorage) return;
    if (typeof window.__prismStorageTelemetry === 'function') {
      try { window.__prismStorageTelemetry(JSON.stringify(Object.assign({ url: location.href }, payload))); } catch (_) {}
    }
  }

  function sendMessageLog(payload) {
    if (!CFG.scrapeEnabled || !CFG.captureMessaging) return;
    if (typeof window.__prismMessageTelemetry === 'function') {
      try { window.__prismMessageTelemetry(JSON.stringify(Object.assign({ url: location.href }, payload))); } catch (_) {}
    }
  }

  function sendScriptEvent(payload) {
    if (!CFG.monitorScripts) return;
    if (typeof window.__prismScriptEvent === 'function') {
      try { window.__prismScriptEvent(JSON.stringify(Object.assign({ url: location.href }, payload))); } catch (_) {}
    }
  }

  // 1. Storage mutations (localStorage, sessionStorage, IndexedDB, Cache, ServiceWorker)
  try {
    const origSetItem = Storage.prototype.setItem;
    const origRemoveItem = Storage.prototype.removeItem;
    const origClear = Storage.prototype.clear;
    Storage.prototype.setItem = function(key, val) {
      const storageType = this === window.sessionStorage ? 'sessionStorage' : 'localStorage';
      let oldVal = '';
      try { oldVal = this.getItem(String(key)) || ''; } catch (_) {}
      origSetItem.apply(this, arguments);
      sendStorage({ storageType, operation: 'set', key: String(key), oldValue: oldVal.slice(0, 200), newValue: String(val).slice(0, 400) });
    };
    Storage.prototype.removeItem = function(key) {
      const storageType = this === window.sessionStorage ? 'sessionStorage' : 'localStorage';
      origRemoveItem.apply(this, arguments);
      sendStorage({ storageType, operation: 'remove', key: String(key) });
    };
    Storage.prototype.clear = function() {
      const storageType = this === window.sessionStorage ? 'sessionStorage' : 'localStorage';
      origClear.apply(this, arguments);
      sendStorage({ storageType, operation: 'clear', key: '*' });
    };
  } catch (_) {}

  try {
    if (window.IDBObjectStore) {
      ['put', 'add', 'delete', 'clear'].forEach(op => {
        const orig = IDBObjectStore.prototype[op];
        if (typeof orig !== 'function') return;
        IDBObjectStore.prototype[op] = function() {
          const storeName = this.name || 'objectStore';
          const dbName = (this.transaction && this.transaction.db && this.transaction.db.name) || 'indexedDB';
          sendStorage({
            storageType: 'indexedDB',
            operation: op === 'clear' ? 'clear' : op === 'delete' ? 'remove' : 'set',
            key: dbName + '.' + storeName,
            newValue: arguments[0] !== undefined ? String(JSON.stringify(arguments[0])).slice(0, 300) : '',
            detail: 'IDB.' + op
          });
          return orig.apply(this, arguments);
        };
      });
    }
  } catch (_) {}

  try {
    if (window.Cache && Cache.prototype) {
      const origPut = Cache.prototype.put;
      const origAdd = Cache.prototype.add;
      const origDel = Cache.prototype.delete;
      if (origPut) {
        Cache.prototype.put = function(req) {
          const k = typeof req === 'string' ? req : (req && req.url) || 'request';
          sendStorage({ storageType: 'cacheStorage', operation: 'set', key: k, detail: 'Cache.put' });
          return origPut.apply(this, arguments);
        };
      }
      if (origAdd) {
        Cache.prototype.add = function(req) {
          const k = typeof req === 'string' ? req : (req && req.url) || 'request';
          sendStorage({ storageType: 'cacheStorage', operation: 'set', key: k, detail: 'Cache.add' });
          return origAdd.apply(this, arguments);
        };
      }
      if (origDel) {
        Cache.prototype.delete = function(req) {
          const k = typeof req === 'string' ? req : (req && req.url) || 'request';
          sendStorage({ storageType: 'cacheStorage', operation: 'remove', key: k, detail: 'Cache.delete' });
          return origDel.apply(this, arguments);
        };
      }
    }
  } catch (_) {}

  try {
    if (navigator.serviceWorker && navigator.serviceWorker.register) {
      const origReg = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      navigator.serviceWorker.register = function(scriptUrl, opts) {
        sendStorage({ storageType: 'serviceWorker', operation: 'register', key: String(scriptUrl), detail: opts ? JSON.stringify(opts) : '' });
        return origReg(scriptUrl, opts);
      };
    }
  } catch (_) {}

  // 2. Messaging hooks (postMessage, BroadcastChannel, EventSource)
  try {
    const origPost = window.postMessage.bind(window);
    window.postMessage = function(msg, targetOrigin) {
      sendMessageLog({ transport: 'postMessage', direction: 'sent', payload: String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 400) });
      return origPost.apply(window, arguments);
    };
    window.addEventListener('message', function(evt) {
      if (evt && evt.data !== undefined) {
        sendMessageLog({ transport: 'postMessage', direction: 'received', payload: String(typeof evt.data === 'string' ? evt.data : JSON.stringify(evt.data)).slice(0, 400) });
      }
    });
    if (window.BroadcastChannel) {
      const OrigBC = window.BroadcastChannel;
      const origBCPost = OrigBC.prototype.postMessage;
      OrigBC.prototype.postMessage = function(msg) {
        sendMessageLog({ transport: 'broadcastChannel', direction: 'sent', payload: '[' + this.name + '] ' + String(JSON.stringify(msg)).slice(0, 360) });
        return origBCPost.apply(this, arguments);
      };
    }
  } catch (_) {}

  // 3. Script Generation / Compilation / Build Detection & Blocking
  try {
    const origEval = window.eval;
    window.eval = function(code) {
      const str = String(code || '');
      const blocked = Boolean(CFG.blockDynamicEval);
      sendScriptEvent({ kind: 'eval', language: 'JavaScript', lengthBytes: str.length, blocked, snippet: str.slice(0, 200) });
      if (blocked) throw new EvalError('Blocked dynamic eval() by PrismQA Script Guard');
      return origEval.call(window, code);
    };
    const OrigFunction = window.Function;
    const GuardedFunction = function() {
      const body = Array.from(arguments).join(', ');
      const blocked = Boolean(CFG.blockDynamicEval);
      sendScriptEvent({ kind: 'new-function', language: 'JavaScript', lengthBytes: body.length, blocked, snippet: body.slice(0, 200) });
      if (blocked) throw new EvalError('Blocked dynamic new Function() by PrismQA Script Guard');
      return OrigFunction.apply(this, arguments);
    };
    GuardedFunction.prototype = OrigFunction.prototype;
    window.Function = GuardedFunction;
  } catch (_) {}

  try {
    if (window.WebAssembly) {
      ['compile', 'instantiate', 'compileStreaming', 'instantiateStreaming'].forEach(fn => {
        const orig = WebAssembly[fn];
        if (typeof orig !== 'function') return;
        WebAssembly[fn] = function(arg) {
          const len = arg && arg.byteLength ? arg.byteLength : 0;
          const blocked = Boolean(CFG.blockWasm);
          sendScriptEvent({ kind: 'wasm', language: 'WebAssembly', lengthBytes: len, blocked, snippet: 'WebAssembly.' + fn });
          if (blocked) return Promise.reject(new Error('Blocked WebAssembly compilation by PrismQA Script Guard'));
          return orig.apply(WebAssembly, arguments);
        };
      });
    }
  } catch (_) {}

  try {
    if (window.Worker) {
      const OrigWorker = window.Worker;
      window.Worker = function(scriptURL, opts) {
        const u = String(scriptURL || '');
        const isBlob = u.startsWith('blob:');
        const blocked = (isBlob && CFG.blockBlobWorkers) || (CFG.blockedUrlPatterns || []).some(p => p && u.toLowerCase().includes(p.toLowerCase()));
        sendScriptEvent({ kind: 'worker-blob', language: 'JavaScript', lengthBytes: u.length, blocked, snippet: u.slice(0, 200) });
        if (blocked) throw new DOMException('Blocked Worker compilation by PrismQA Script Guard', 'SecurityError');
        return new OrigWorker(scriptURL, opts);
      };
    }
  } catch (_) {}

  try {
    const origAppend = Node.prototype.appendChild;
    Node.prototype.appendChild = function(node) {
      if (node && node.tagName === 'SCRIPT') {
        const src = node.src || '';
        const text = node.textContent || '';
        const isInline = !src;
        const patternMatch = (CFG.blockedUrlPatterns || []).some(p => p && src.toLowerCase().includes(p.toLowerCase()));
        const blocked = (isInline && CFG.blockInlineScripts) || patternMatch;
        sendScriptEvent({
          kind: isInline ? 'inline-script' : 'external-script',
          language: 'JavaScript',
          lengthBytes: src ? src.length : text.length,
          blocked,
          snippet: (src || text).slice(0, 200),
        });
        if (blocked) {
          return node;
        }
      }
      return origAppend.apply(this, arguments);
    };
  } catch (_) {}
})();`;
}
