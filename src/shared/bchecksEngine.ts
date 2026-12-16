import type { NetworkLogEntry } from './types';
import {
  validateBCheckScript,
  type BCheckCondition,
  type BCheckConfidence,
  type BCheckDiagnostic,
  type BCheckSeverity,
} from './bchecksParser';

export interface BCheckHttpMessage {
  id: string;
  method: string;
  url: string;
  status: number;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody?: string;
  responseBody?: string;
}

export interface BCheckFinding {
  id: string;
  checkName: string;
  severity: BCheckSeverity;
  confidence: BCheckConfidence;
  url: string;
  method: string;
  status: number;
  detail: string;
  remediation: string;
  matchedEvidence: string;
  messageId: string;
}

export interface BCheckRunResult {
  valid: boolean;
  checkName: string;
  evaluatedMessages: number;
  findings: BCheckFinding[];
  diagnostics: BCheckDiagnostic[];
  durationMs: number;
}

function expandVariables(template: string, defines: Record<string, string>, msg?: BCheckHttpMessage): string {
  return template.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (full, key: string) => {
    if (key in defines) return defines[key];
    if (!msg) return full;
    switch (key) {
      case 'base.request.url':
      case 'latest.request.url':
        return msg.url;
      case 'base.request.method':
      case 'latest.request.method':
        return msg.method;
      case 'base.response.status_code':
      case 'latest.response.status_code':
        return String(msg.status);
      default:
        return full;
    }
  });
}

function serializeHeaders(headers: Record<string, string>): string {
  return Object.entries(headers || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

function resolveTargetField(target: string, msg: BCheckHttpMessage): string {
  switch (target) {
    case 'base.response.headers':
    case 'latest.response.headers':
      return serializeHeaders(msg.responseHeaders);
    case 'base.response.body':
    case 'latest.response.body':
      return msg.responseBody || '';
    case 'base.response.status_code':
    case 'latest.response.status_code':
      return String(msg.status);
    case 'base.request.headers':
    case 'latest.request.headers':
      return serializeHeaders(msg.requestHeaders);
    case 'base.request.body':
    case 'latest.request.body':
      return msg.requestBody || '';
    case 'base.request.url':
    case 'latest.request.url':
      return msg.url;
    case 'base.request.method':
    case 'latest.request.method':
      return msg.method;
    default:
      return '';
  }
}

function evaluateCondition(cond: BCheckCondition, msg: BCheckHttpMessage): { matched: boolean; evidence: string } {
  const hay = resolveTargetField(cond.target, msg);
  if (cond.operator === 'in') {
    const idx = hay.toLowerCase().indexOf(cond.pattern.toLowerCase());
    if (idx >= 0) {
      const snippet = hay.slice(Math.max(0, idx - 24), Math.min(hay.length, idx + cond.pattern.length + 40));
      return { matched: true, evidence: snippet.trim() };
    }
    return { matched: false, evidence: '' };
  }
  if (cond.operator === 'is') {
    const ok = hay.trim().toLowerCase() === cond.pattern.trim().toLowerCase();
    return { matched: ok, evidence: ok ? `${cond.target} == ${hay.trim()}` : '' };
  }
  if (cond.operator === 'not_is') {
    const ok = hay.trim().toLowerCase() !== cond.pattern.trim().toLowerCase();
    return { matched: ok, evidence: ok ? `${cond.target} == ${hay.trim() || '(empty)'}` : '' };
  }
  if (cond.operator === 'matches' || cond.operator === 'not_matches') {
    try {
      const re = new RegExp(cond.pattern, 'i');
      const m = hay.match(re);
      if (cond.operator === 'matches') {
        return { matched: Boolean(m), evidence: m ? m[0].slice(0, 140) : '' };
      }
      return {
        matched: !m,
        evidence: !m ? `${cond.target} did not match /${cond.pattern}/i` : '',
      };
    } catch {
      return { matched: false, evidence: '' };
    }
  }
  return { matched: false, evidence: '' };
}

export function networkLogToBCheckMessage(entry: NetworkLogEntry): BCheckHttpMessage {
  return {
    id: entry.id,
    method: entry.method,
    url: entry.url,
    status: entry.status,
    requestHeaders: entry.requestHeaders || {},
    responseHeaders: entry.responseHeaders || {},
    requestBody: entry.requestBody || '',
    responseBody: entry.responseBodySnippet || '',
  };
}

export function runBCheckAgainstMessages(script: string, messages: BCheckHttpMessage[]): BCheckRunResult {
  const start = Date.now();
  const validation = validateBCheckScript(script);
  if (!validation.valid || !validation.parsed) {
    return {
      valid: false,
      checkName: 'Invalid BCheck',
      evaluatedMessages: 0,
      findings: [],
      diagnostics: validation.diagnostics,
      durationMs: Date.now() - start,
    };
  }

  const parsed = validation.parsed;
  const findings: BCheckFinding[] = [];

  for (const msg of messages) {
    const results = parsed.conditions.map((c) => evaluateCondition(c, msg));
    const triggered =
      parsed.combinator === 'or' ? results.some((r) => r.matched) : results.every((r) => r.matched);

    if (triggered) {
      const evidence =
        results
          .filter((r) => r.matched && r.evidence)
          .map((r) => r.evidence)
          .join(' | ') || `${msg.method} ${msg.url}`;
      findings.push({
        id: `bchk-${parsed.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${msg.id}`,
        checkName: parsed.name,
        severity: parsed.issue.severity,
        confidence: parsed.issue.confidence,
        url: msg.url,
        method: msg.method,
        status: msg.status,
        detail: expandVariables(parsed.issue.detail, parsed.defines, msg),
        remediation: expandVariables(parsed.issue.remediation, parsed.defines, msg),
        matchedEvidence: evidence.slice(0, 220),
        messageId: msg.id,
      });
    }
  }

  return {
    valid: true,
    checkName: parsed.name,
    evaluatedMessages: messages.length,
    findings,
    diagnostics: validation.diagnostics,
    durationMs: Date.now() - start,
  };
}
