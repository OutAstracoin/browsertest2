import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type {
  BCheckScript,
  BrowserProfile,
  ChromiumExtension,
  ConsoleLogEntry,
  MatchReplaceRule,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  ProxyMitmConfig,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScriptMonitorConfig,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkbenchStatePayload,
  WorkspaceBootstrapPayload,
  WorkspaceSnapshot,
} from '../src/shared/types';
import type { ChromiumEngine } from './chromium';
import type { ExtensionStore } from './extensions';
import type { ApiFuzzRunner } from './fuzzer';
import type { LoadTestRunner } from './loadTester';
import type { ProjectDatabaseEngine } from './projectDb';
import type { SessionVideoRecorder } from './recorder';
import type { ScrapeLogger } from './scraper';
import type { LocalCertificateAuthority } from './tlsCa';
import type { EncryptedVaultStore } from './vault';
import type { WorkspaceService } from './workspaceService';

/**
 * Typed HTTP error allowing route handlers and domain services to surface
 * explicit 4xx/5xx statuses to Express error handling without ad-hoc try/catch blocks.
 */
export class HttpError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function resolveErrorStatus(err: unknown, fallbackStatus = 500): number {
  if (err instanceof HttpError) return err.status;
  if (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
  ) {
    const code = (err as { status: number }).status;
    if (code >= 400 && code <= 599) return code;
  }
  return fallbackStatus;
}

export function resolveErrorMessage(err: unknown, fallbackMessage = 'Internal server error'): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallbackMessage;
}

export interface WorkbenchContext {
  vault: EncryptedVaultStore;
  workspaceService: WorkspaceService;
  chromium: ChromiumEngine;
  scrapeLogger: ScrapeLogger;
  extensionStore: ExtensionStore;
  recorder: SessionVideoRecorder;
  loadTester: LoadTestRunner;
  fuzzRunner: ApiFuzzRunner;
  ca: LocalCertificateAuthority;
  projectDb: ProjectDatabaseEngine;
  proxyPort: number;
  networkBuffer: NetworkLogEntry[];
  consoleBuffer: ConsoleLogEntry[];
  wsFramesBuffer: WebSocketFrameEntry[];
  wsConnectionsMap: Map<string, WebSocketConnectionInfo>;
  getActiveSnapshot: () => WorkspaceSnapshot;
  getActiveProfile: () => BrowserProfile;
  getPlugins: () => PluginDefinition[];
  getScrapeConfig: () => ScrapeConfig;
  getScriptConfig: () => ScriptMonitorConfig;
  getInterceptorConfig: () => RequestInterceptorConfig;
  getOAuthTokens: () => OAuthTokenEntry[];
  getMockRules: () => MockRule[];
  getProxyHeaderRules: () => ProxyHeaderRule[];
  getMatchReplaceRules: () => MatchReplaceRule[];
  getBCheckScripts: () => BCheckScript[];
  getProxyMitmConfig: () => ProxyMitmConfig;
  getExtensions: () => ChromiumExtension[];
  getStatePayload: () => WorkbenchStatePayload;
  getBootstrapPayload: () => WorkspaceBootstrapPayload;
  disconnectProxyClients: () => void;
  syncAllRuntimePolicies: (snapshot?: WorkspaceSnapshot) => Promise<void>;
  broadcastWs: (message: { type: string; payload: unknown }) => void;
}

/**
 * Wraps async Express 4 route handlers so any unhandled rejection is forwarded
 * with its proper HTTP status (HttpError or fallback) instead of hanging or crashing Node.
 */
export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void> | void,
  fallbackErrorStatus = 500,
): RequestHandler {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (err) {
      if (res.headersSent) {
        next(err);
        return;
      }
      const status = resolveErrorStatus(err, fallbackErrorStatus);
      const message = resolveErrorMessage(err, 'Internal server error');
      res.status(status).json({ error: message });
    }
  };
}
