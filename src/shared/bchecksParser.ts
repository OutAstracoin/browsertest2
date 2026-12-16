export type BCheckSeverity = 'high' | 'medium' | 'low' | 'info';
export type BCheckConfidence = 'certain' | 'firm' | 'tentative';
export type BCheckScope = 'response' | 'request' | 'any';

export interface BCheckDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface BCheckCondition {
  target: string;
  operator: 'matches' | 'not_matches' | 'is' | 'not_is' | 'in';
  pattern: string;
  line: number;
}

export interface BCheckIssueTemplate {
  severity: BCheckSeverity;
  confidence: BCheckConfidence;
  detail: string;
  remediation: string;
}

export interface ParsedBCheck {
  language: string;
  name: string;
  description: string;
  author: string;
  tags: string[];
  defines: Record<string, string>;
  scope: BCheckScope;
  combinator: 'and' | 'or';
  conditions: BCheckCondition[];
  issue: BCheckIssueTemplate;
}

export interface BCheckValidationResult {
  valid: boolean;
  diagnostics: BCheckDiagnostic[];
  parsed?: ParsedBCheck;
}

const VALID_SEVERITIES = new Set<BCheckSeverity>(['high', 'medium', 'low', 'info']);
const VALID_CONFIDENCES = new Set<BCheckConfidence>(['certain', 'firm', 'tentative']);
const SUPPORTED_VARIABLES = new Set([
  'base.response.headers',
  'latest.response.headers',
  'base.response.body',
  'latest.response.body',
  'base.response.status_code',
  'latest.response.status_code',
  'base.request.headers',
  'latest.request.headers',
  'base.request.body',
  'latest.request.body',
  'base.request.url',
  'latest.request.url',
  'base.request.method',
  'latest.request.method',
]);

interface BCheckParseState {
  language: string;
  name: string;
  description: string;
  author: string;
  tags: string[];
  defines: Record<string, string>;
  scope: BCheckScope | null;
  combinator: 'and' | 'or';
  conditions: BCheckCondition[];
  severity: BCheckSeverity;
  confidence: BCheckConfidence;
  detail: string;
  remediation: string;
  hasReportIssue: boolean;
}

function unquote(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return trimmed;
}

function pushDiag(
  diagnostics: BCheckDiagnostic[],
  line: number,
  severity: 'error' | 'warning',
  message: string,
): void {
  diagnostics.push({ line, column: 1, severity, message });
}

function parseConditionClause(
  clause: string,
  lineNo: number,
  defines: Record<string, string>,
  diagnostics: BCheckDiagnostic[],
): BCheckCondition | null {
  const clean = clause.trim();
  if (!clean) return null;

  // Form 1: "pattern" in {target}
  const inMatch = clean.match(/^("([^"\\]|\\.)*"|'([^'\\]|\\.)*'|\{[a-zA-Z0-9_]+\})\s+in\s+\{([a-zA-Z0-9_.-]+)\}$/i);
  if (inMatch) {
    const rawLit = inMatch[1].startsWith('{')
      ? defines[inMatch[1].slice(1, -1)] ?? ''
      : unquote(inMatch[1]);
    const target = inMatch[4];
    if (!SUPPORTED_VARIABLES.has(target)) {
      pushDiag(diagnostics, lineNo, 'error', `Unsupported inspection variable "{${target}}".`);
      return null;
    }
    return { target, operator: 'in', pattern: rawLit, line: lineNo };
  }

  // Form 2: {target} (not matches | matches | not is | is) "pattern"
  const exprMatch = clean.match(
    /^\{([a-zA-Z0-9_.-]+)\}\s+(not\s+matches|matches|not\s+is|is)\s+("([^"\\]|\\.)*"|'([^'\\]|\\.)*'|\{[a-zA-Z0-9_]+\}|\d+)$/i,
  );
  if (!exprMatch) {
    pushDiag(
      diagnostics,
      lineNo,
      'error',
      `Unable to parse condition "${clean}". Expected "{base.response.headers} matches \\"...\\"" or "\\"text\\" in {base.response.body}".`,
    );
    return null;
  }

  const target = exprMatch[1];
  const rawOp = exprMatch[2].toLowerCase().replace(/\s+/g, '_');
  const rawPattern = exprMatch[3];
  const pattern = rawPattern.startsWith('{')
    ? defines[rawPattern.slice(1, -1)] ?? ''
    : unquote(rawPattern);

  if (!SUPPORTED_VARIABLES.has(target)) {
    pushDiag(diagnostics, lineNo, 'error', `Unsupported inspection variable "{${target}}".`);
    return null;
  }

  if (rawOp === 'matches' || rawOp === 'not_matches') {
    if (pattern.length > 300) {
      pushDiag(diagnostics, lineNo, 'error', 'Regex pattern exceeds maximum length of 300 characters.');
      return null;
    }
    try {
      // eslint-disable-next-line no-new
      new RegExp(pattern, 'i');
    } catch (err) {
      pushDiag(
        diagnostics,
        lineNo,
        'error',
        `Invalid regex "${pattern}": ${err instanceof Error ? err.message : 'syntax error'}`,
      );
      return null;
    }
  }

  return {
    target,
    operator: rawOp as BCheckCondition['operator'],
    pattern,
    line: lineNo,
  };
}

function parseMetadataLine(
  trimmed: string,
  lineNo: number,
  state: BCheckParseState,
  diagnostics: BCheckDiagnostic[],
): void {
  const kv = trimmed.match(/^([a-z_]+)\s*:\s*(.+)$/i);
  if (!kv) {
    pushDiag(diagnostics, lineNo, 'error', `Invalid metadata entry "${trimmed}". Expected "key: value".`);
    return;
  }
  const key = kv[1].toLowerCase();
  const val = unquote(kv[2]);
  if (key === 'language') state.language = val;
  else if (key === 'name') state.name = val;
  else if (key === 'description') state.description = val;
  else if (key === 'author') state.author = val;
  else if (key === 'tags') {
    state.tags = kv[2]
      .split(',')
      .map((t) => unquote(t))
      .filter(Boolean);
  } else {
    pushDiag(diagnostics, lineNo, 'warning', `Unrecognized metadata key "${key}".`);
  }
}

function parseDefineLine(
  trimmed: string,
  lineNo: number,
  state: BCheckParseState,
  diagnostics: BCheckDiagnostic[],
): void {
  const assign = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
  if (!assign) {
    pushDiag(diagnostics, lineNo, 'error', `Invalid define assignment "${trimmed}". Expected "var_name = \\"value\\"".`);
    return;
  }
  state.defines[assign[1]] = unquote(assign[2]);
}

function parseReportIssueLine(
  trimmed: string,
  lineNo: number,
  state: BCheckParseState,
  diagnostics: BCheckDiagnostic[],
): void {
  const kv = trimmed.match(/^([a-z_]+)\s*:\s*(.+)$/i);
  if (!kv) {
    pushDiag(diagnostics, lineNo, 'error', `Invalid report issue field "${trimmed}".`);
    return;
  }
  const key = kv[1].toLowerCase();
  const val = unquote(kv[2]);
  if (key === 'severity') {
    const lowered = val.toLowerCase() as BCheckSeverity;
    if (!VALID_SEVERITIES.has(lowered)) {
      pushDiag(diagnostics, lineNo, 'error', `Invalid severity "${val}". Use high, medium, low, or info.`);
    } else {
      state.severity = lowered;
    }
  } else if (key === 'confidence') {
    const lowered = val.toLowerCase() as BCheckConfidence;
    if (!VALID_CONFIDENCES.has(lowered)) {
      pushDiag(diagnostics, lineNo, 'error', `Invalid confidence "${val}". Use certain, firm, or tentative.`);
    } else {
      state.confidence = lowered;
    }
  } else if (key === 'detail') {
    state.detail = val;
  } else if (key === 'remediation') {
    state.remediation = val;
  } else {
    pushDiag(diagnostics, lineNo, 'warning', `Unknown report issue property "${key}".`);
  }
}

function validateRequiredFields(
  state: BCheckParseState,
  totalLines: number,
  diagnostics: BCheckDiagnostic[],
): void {
  if (!state.language) {
    pushDiag(diagnostics, 1, 'error', 'Missing required metadata field "language: v2-beta".');
  }
  if (!state.name) {
    pushDiag(diagnostics, 1, 'error', 'Missing required metadata field "name".');
  }
  if (!state.scope) {
    pushDiag(
      diagnostics,
      totalLines,
      'error',
      'Missing required execution block ("given response then", "given request then", or "given any then").',
    );
  }
  if (state.conditions.length === 0) {
    pushDiag(diagnostics, totalLines, 'error', 'BCheck must include at least one "if ... then" inspection condition.');
  }
  if (!state.hasReportIssue) {
    pushDiag(diagnostics, totalLines, 'error', 'Missing required "report issue:" block.');
  }
}

/**
 * Validates and parses a declarative passive BCheck script.
 * Strictly blocks active network-sending directives to keep checks defensive and local-only.
 */
export function validateBCheckScript(script: string): BCheckValidationResult {
  const diagnostics: BCheckDiagnostic[] = [];
  const rawLines = (script || '').split(/\r?\n/);

  let section: 'root' | 'metadata' | 'define' | 'body' | 'report' = 'root';
  const state: BCheckParseState = {
    language: '',
    name: '',
    description: '',
    author: '',
    tags: [],
    defines: {},
    scope: null,
    combinator: 'and',
    conditions: [],
    severity: 'info',
    confidence: 'firm',
    detail: '',
    remediation: '',
    hasReportIssue: false,
  };

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const trimmed = rawLines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Enforce passive-only execution: disallow outbound active request sending directives.
    if (/^send\s+request\b/i.test(trimmed)) {
      pushDiag(
        diagnostics,
        lineNo,
        'error',
        'Active "send request" directives are disabled in passive audit mode. Use "given response then" or "given request then" to audit captured traffic.',
      );
      continue;
    }

    if (trimmed === 'metadata:') {
      section = 'metadata';
      continue;
    }
    if (trimmed === 'define:') {
      section = 'define';
      continue;
    }
    const givenMatch = trimmed.match(/^given\s+(response|request|any)\s+then$/i);
    if (givenMatch) {
      state.scope = givenMatch[1].toLowerCase() as BCheckScope;
      section = 'body';
      continue;
    }
    if (/^given\s+/i.test(trimmed)) {
      pushDiag(
        diagnostics,
        lineNo,
        'error',
        `Unsupported scope declaration "${trimmed}". Use "given response then", "given request then", or "given any then".`,
      );
      continue;
    }

    if (section === 'metadata') {
      parseMetadataLine(trimmed, lineNo, state, diagnostics);
      continue;
    }

    if (section === 'define') {
      parseDefineLine(trimmed, lineNo, state, diagnostics);
      continue;
    }

    if (section === 'body' || section === 'report') {
      if (trimmed === 'report issue:') {
        state.hasReportIssue = true;
        section = 'report';
        continue;
      }

      if (trimmed.startsWith('if ') && trimmed.endsWith(' then')) {
        section = 'body';
        const exprBody = trimmed.slice(3, -5).trim();
        const usesOr = /\s+or\s+/i.test(exprBody);
        const usesAnd = /\s+and\s+/i.test(exprBody);
        if (usesOr && usesAnd) {
          pushDiag(
            diagnostics,
            lineNo,
            'warning',
            'Mixed "and"/"or" operators in a single if statement; evaluating as OR clauses.',
          );
        }
        state.combinator = usesOr ? 'or' : 'and';
        const parts = exprBody.split(usesOr ? /\s+or\s+/i : /\s+and\s+/i);
        for (const part of parts) {
          const parsedCond = parseConditionClause(part, lineNo, state.defines, diagnostics);
          if (parsedCond) state.conditions.push(parsedCond);
        }
        continue;
      }

      if (trimmed === 'end if') {
        section = 'body';
        continue;
      }

      if (section === 'report') {
        parseReportIssueLine(trimmed, lineNo, state, diagnostics);
        continue;
      }

      pushDiag(diagnostics, lineNo, 'error', `Unexpected statement "${trimmed}".`);
    } else {
      pushDiag(
        diagnostics,
        lineNo,
        'error',
        `Unexpected top-level statement "${trimmed}". Scripts must start with "metadata:".`,
      );
    }
  }

  validateRequiredFields(state, rawLines.length, diagnostics);

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  if (hasErrors || !state.scope) {
    return { valid: false, diagnostics };
  }

  return {
    valid: true,
    diagnostics,
    parsed: {
      language: state.language,
      name: state.name,
      description: state.description,
      author: state.author || 'Custom QA Rule',
      tags: state.tags,
      defines: state.defines,
      scope: state.scope,
      combinator: state.combinator,
      conditions: state.conditions,
      issue: {
        severity: state.severity,
        confidence: state.confidence,
        detail: state.detail || state.description || `Check "${state.name}" matched captured HTTP traffic.`,
        remediation:
          state.remediation || 'Review the flagged HTTP headers or payload and enforce secure defaults.',
      },
    },
  };
}
