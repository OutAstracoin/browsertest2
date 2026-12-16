import { useEffect, useRef, useState } from 'react';
import { Activity, Globe } from 'lucide-react';
import { PROXY_CHECK_CONSENT } from '../shared/rules';
import type { ProxyDiagnostics, ProxyTestResult, UpstreamProxyConfig } from '../shared/types';

export interface ProxyCheckerProps {
  config: UpstreamProxyConfig;
  onTest: (config: UpstreamProxyConfig, consent?: typeof PROXY_CHECK_CONSENT) => Promise<ProxyTestResult>;
}

const networkLabels = {
  residential: 'Residential', hosting: 'Hosting / data center', business: 'Business', wireless: 'Wireless', unknown: 'Unknown',
};
const anonymityLabels = {
  elite: 'Elite', anonymous: 'Anonymous', transparent: 'Transparent', unknown: 'Unknown',
};

function DiagnosticResult({ info }: { info: ProxyDiagnostics }) {
  const operator = [info.provider, info.asn, info.country].filter(Boolean).join(' · ');
  return (
    <div data-testid="proxy-diagnostics" className="space-y-2 border border-[var(--border-strong)] bg-[var(--surface-deep)] p-3 text-xs">
      <dl className="grid gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-[var(--ink-muted)]">Network type</dt>
          <dd className="font-semibold">{networkLabels[info.networkType]}</dd>
        </div>
        <div>
          <dt className="text-[var(--ink-muted)]">Observed anonymity</dt>
          <dd className="font-semibold">{anonymityLabels[info.anonymity]}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[var(--ink-muted)]">HTTPS exit IP</dt>
          <dd className="font-mono break-all">{info.exitIp}</dd>
        </div>
      </dl>
      {operator && <p className="break-words">{operator}</p>}
      {info.detections.length > 0 && <p>Flagged by proxycheck.io · {info.detections.join(' · ').toUpperCase()}</p>}
      <p>{info.evidence}</p>
      {info.warnings.map((warning) => (
        <p key={warning} className="text-amber-700 dark:text-amber-400">{warning}</p>
      ))}
      <p className="text-[11px] text-[var(--ink-muted)]">
        {info.httpObserved ? 'HTTP and HTTPS' : 'HTTPS only'} · One sample. Network labels are estimates and anonymity can vary by destination.
      </p>
    </div>
  );
}

const buttonClass = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed';

export function ProxyChecker({ config, onTest }: ProxyCheckerProps) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [result, setResult] = useState<ProxyTestResult | null>(null);
  const revision = useRef(0);

  useEffect(() => {
    setConfirming(false);
    setPending(null);
    setResult(null);
    return () => { revision.current++; };
  }, [config.enabled, config.host, config.port, config.protocol, config.username, config.password]);

  async function run(consent?: typeof PROXY_CHECK_CONSENT) {
    const current = ++revision.current;
    setConfirming(false);
    setResult(null);
    setPending(consent ? 'Checking HTTPS exit, network type and anonymity…' : 'Testing upstream proxy connection…');
    try {
      const response = await onTest(config, consent);
      if (current === revision.current) setResult(response);
    } catch {
      if (current === revision.current) setResult({ ok: false, latencyMs: 0, message: 'Proxy checker unavailable. Try again.' });
    } finally {
      if (current === revision.current) setPending(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} data-testid="test-upstream-proxy-btn"
          disabled={!!pending} onClick={() => void run()}>
          <Activity className="w-3.5 h-3.5" aria-hidden="true" />
          Test Upstream Connection
        </button>
        <button type="button" className={buttonClass} data-testid="classify-upstream-proxy-btn"
          disabled={!config.enabled || !!pending} aria-expanded={confirming}
          onClick={() => setConfirming(!confirming)}>
          <Globe className="w-3.5 h-3.5" aria-hidden="true" />
          Check type &amp; anonymity
        </button>
      </div>
      {confirming && (
        <div className="space-y-2 border border-[var(--border-strong)] bg-[var(--surface-deep)] p-3 text-xs leading-relaxed">
          <p>
            This check contacts <strong>httpbin.org</strong> directly over HTTPS and through your proxy over HTTP and HTTPS.
            It can see your direct IP, exit IP and forwarded headers. The proxy uses the credentials entered above, if any.
            A direct HTTPS request to <strong>proxycheck.io</strong> shares your exit IP and reveals your direct IP.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} data-testid="confirm-proxy-check"
              onClick={() => void run(PROXY_CHECK_CONSENT)}>Allow and check once</button>
            <button type="button" className={buttonClass} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      )}
      <div role="status" aria-live="polite" className="space-y-2">
        {(pending || result) && (
          <p data-testid="upstream-proxy-test-msg"
            className={`text-xs font-mono ${pending ? 'text-[var(--ink-muted)]' : result?.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
            {pending || result?.message}
          </p>
        )}
        {result?.diagnostics && <DiagnosticResult info={result.diagnostics} />}
      </div>
    </div>
  );
}
