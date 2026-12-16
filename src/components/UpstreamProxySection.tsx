import React, { useState } from 'react';
import { parseUpstreamProxyUrl } from '../shared/rules';
import type { UpstreamProxyConfig, UpstreamProxyProtocol } from '../shared/types';
import { ProxyChecker, type ProxyCheckerProps } from './ProxyChecker';

interface UpstreamProxySectionProps {
  upstreamProxy: UpstreamProxyConfig;
  proxyPort: number;
  onChangeUpstreamProxy: (next: UpstreamProxyConfig) => void;
  onTestUpstreamProxy: ProxyCheckerProps['onTest'];
}

const STANDARD_PROXY_PORTS = new Set([8080, 8888, 8443, 1080, 3128]);

export const UpstreamProxySection: React.FC<UpstreamProxySectionProps> = ({
  upstreamProxy,
  proxyPort,
  onChangeUpstreamProxy,
  onTestUpstreamProxy,
}) => {
  const [proxyUrlInput, setProxyUrlInput] = useState('');
  const [proxyUrlError, setProxyUrlError] = useState<string | null>(null);

  const handleProtocolChange = (nextProtocol: UpstreamProxyProtocol) => {
    const suggestedPort =
      nextProtocol === 'https' ? 8443 : nextProtocol === 'http' ? 8080 : 1080;
    const nextPort = STANDARD_PROXY_PORTS.has(upstreamProxy.port)
      ? suggestedPort
      : upstreamProxy.port;
    onChangeUpstreamProxy({
      ...upstreamProxy,
      protocol: nextProtocol,
      port: nextPort,
    });
  };

  const handleParseProxyUrl = () => {
    const parsed = parseUpstreamProxyUrl(proxyUrlInput);
    if (!parsed.valid || !parsed.config) {
      setProxyUrlError(parsed.error || 'Invalid proxy URL.');
      return;
    }
    setProxyUrlError(null);
    onChangeUpstreamProxy({
      enabled: true,
      protocol: parsed.config.protocol,
      host: parsed.config.host,
      port: parsed.config.port,
      username: parsed.config.username || '',
      password: parsed.config.password || '',
    });
    setProxyUrlInput('');
  };

  return (
    <section
      data-testid="upstream-proxy-section"
      className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-bold text-[var(--ink)]">
          Middleman &amp; External Proxy Routing
        </h2>
        <span className="text-xs font-mono text-slate-500 tabular-nums">
          Local Relay 127.0.0.1:{proxyPort}
        </span>
      </div>

      <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
        <input
          type="checkbox"
          data-testid="upstream-proxy-enabled"
          checked={upstreamProxy.enabled}
          onChange={(e) =>
            onChangeUpstreamProxy({ ...upstreamProxy, enabled: e.target.checked })
          }
        />
        <span>Route Middleman Proxy Traffic Through External Upstream Proxy (HTTP / HTTPS / SOCKS4 / SOCKS5)</span>
      </label>

      {/* Quick Paste Proxy URL */}
      <div className="space-y-1">
        <label htmlFor="up-url-quick" className="block text-xs text-slate-500">
          Quick Parse Proxy URL (optional)
        </label>
        <div className="flex items-center gap-2">
          <input
            id="up-url-quick"
            data-testid="upstream-proxy-url-input"
            type="text"
            placeholder="e.g. socks5://user:pass@127.0.0.1:1080 or https://proxy.local:8443"
            value={proxyUrlInput}
            onChange={(e) => {
              setProxyUrlInput(e.target.value);
              if (proxyUrlError) setProxyUrlError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleParseProxyUrl();
              }
            }}
            className="flex-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          />
          <button
            type="button"
            data-testid="parse-upstream-proxy-btn"
            onClick={handleParseProxyUrl}
            className="px-3 py-1.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--ink)] whitespace-nowrap"
          >
            Parse URL
          </button>
        </div>
        {proxyUrlError && (
          <p data-testid="upstream-proxy-url-error" className="text-[11px] font-mono text-red-500">
            {proxyUrlError}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
        <div className="sm:col-span-2">
          <label htmlFor="up-proto" className="block text-xs text-slate-500 mb-1">
            Proxy Protocol
          </label>
          <select
            id="up-proto"
            data-testid="upstream-proxy-protocol"
            value={upstreamProxy.protocol || 'http'}
            onChange={(e) => handleProtocolChange(e.target.value as UpstreamProxyProtocol)}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          >
            <option value="http">HTTP</option>
            <option value="https">HTTPS (TLS)</option>
            <option value="socks4">SOCKS4 / 4a</option>
            <option value="socks5">SOCKS5</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="up-host" className="block text-xs text-slate-500 mb-1">
            External Proxy Host
          </label>
          <input
            id="up-host"
            data-testid="upstream-proxy-host"
            type="text"
            value={upstreamProxy.host}
            onChange={(e) =>
              onChangeUpstreamProxy({ ...upstreamProxy, host: e.target.value })
            }
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
        <div className="sm:col-span-1">
          <label htmlFor="up-port" className="block text-xs text-slate-500 mb-1">
            Port
          </label>
          <input
            id="up-port"
            data-testid="upstream-proxy-port"
            type="number"
            min={1}
            max={65535}
            value={upstreamProxy.port}
            onChange={(e) =>
              onChangeUpstreamProxy({ ...upstreamProxy, port: Number(e.target.value) || 8080 })
            }
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono tabular-nums"
          />
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="up-user" className="block text-xs text-slate-500 mb-1">
            {upstreamProxy.protocol === 'socks4' ? 'User ID (Optional)' : 'Username (Optional)'}
          </label>
          <input
            id="up-user"
            data-testid="upstream-proxy-username"
            type="text"
            value={upstreamProxy.username || ''}
            onChange={(e) =>
              onChangeUpstreamProxy({ ...upstreamProxy, username: e.target.value })
            }
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="up-pass" className="block text-xs text-slate-500 mb-1">
            Password {upstreamProxy.protocol === 'socks4' ? '(Unused by SOCKS4)' : '(Optional)'}
          </label>
          <input
            id="up-pass"
            data-testid="upstream-proxy-password"
            type="password"
            disabled={upstreamProxy.protocol === 'socks4'}
            value={upstreamProxy.password || ''}
            onChange={(e) =>
              onChangeUpstreamProxy({ ...upstreamProxy, password: e.target.value })
            }
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono disabled:opacity-50"
          />
        </div>
      </div>

      <p className="text-[11px] text-[var(--ink-muted)]">
        {upstreamProxy.protocol === 'socks5'
          ? 'SOCKS5 tunnels HTTP and HTTPS traffic with remote DNS resolution and RFC 1929 username/password authentication.'
          : upstreamProxy.protocol === 'socks4'
            ? 'SOCKS4/4a tunnels IPv4 and domain requests (with optional User ID). Use SOCKS5 for password authentication or IPv6.'
            : upstreamProxy.protocol === 'https'
              ? 'HTTPS proxy establishes an encrypted TLS connection to the upstream proxy server with strict certificate verification.'
              : 'HTTP proxy forwards requests and HTTPS CONNECT tunnels with optional Basic Proxy-Authorization.'}
      </p>

      <ProxyChecker config={upstreamProxy} onTest={onTestUpstreamProxy} />
    </section>
  );
};
