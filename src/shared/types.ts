export type WebRTCMode = 'default' | 'proxy-only-ice' | 'strict-block';

export type NetworkThrottlePreset = 'none' | '4g' | '3g' | 'slow-3g' | 'offline';
export type CpuThrottleRate = 1 | 2 | 4 | 6;

export interface ThrottlingConfig {
  cpuRate: CpuThrottleRate;
  networkPreset: NetworkThrottlePreset;
}

export type TlsPresetId = 'native' | 'chrome-134' | 'firefox-136' | 'safari-18' | 'custom';

export type CertificatePinType = 'spki-sha256' | 'cert-sha256';
export type CertificatePinMode = 'enforce' | 'report-only';
export type CertificatePinEvaluationStatus = 'no-pin' | 'matched' | 'mismatch-enforced' | 'mismatch-report-only';

export interface CertificatePinRule {
  id: string;
  hostPattern: string;
  pinType: CertificatePinType;
  hashes: string[];
  mode: CertificatePinMode;
  enabled: boolean;
  note?: string;
  createdAt: string;
}

export interface CertificatePinEvaluation {
  hostname: string;
  status: CertificatePinEvaluationStatus;
  matched: boolean;
  enforcedFailure: boolean;
  ruleId?: string;
  hostPattern?: string;
  pinType?: CertificatePinType;
  mode?: CertificatePinMode;
  matchedHash?: string;
  reason: string;
}

export interface TlsFingerprintConfig {
  enabled: boolean;
  preset: TlsPresetId;
  minVersion: 'TLSv1.2' | 'TLSv1.3';
  maxVersion: 'TLSv1.2' | 'TLSv1.3';
  ciphers: string;
  ecdhCurve: string;
  sigalgs: string;
  alpnProtocols: string[];
  certificatePins?: CertificatePinRule[];
}

export interface TlsProbeResult {
  ok: boolean;
  preset: TlsPresetId;
  enabled: boolean;
  negotiatedProtocol: string | null;
  negotiatedCipher: string | null;
  standardCipherName: string | null;
  alpnProtocol: string | false | null;
  ephemeralKeyInfo: string | null;
  authorized: boolean;
  ja3String: string;
  ja3Hash: string;
  ja4String: string;
  testedAt: string;
  peerCertSha256?: string | null;
  peerSpkiSha256?: string | null;
  peerSubject?: string | null;
  pinEvaluation?: CertificatePinEvaluation | null;
  error?: string;
}


export interface FingerprintConfig {
  enabled: boolean;
  canvasNoise: boolean;
  audioNoise: boolean;
  webglSpoof: boolean;
  webglVendor: string;
  webglRenderer: string;
  platform: string;
  hardwareConcurrency: number;
  deviceMemory: number;
  languages: string[];
  screenWidth: number;
  screenHeight: number;
  timezone: string;
  seed: number;
}

export interface CustomHeader {
  id: string;
  name: string;
  value: string;
  enabled: boolean;
}

export type UpstreamProxyProtocol = 'http' | 'https' | 'socks4' | 'socks5';

export interface UpstreamProxyConfig {
  enabled: boolean;
  protocol: UpstreamProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export type ProxyNetworkType = 'residential' | 'hosting' | 'wireless' | 'business' | 'unknown';
export type ProxyAnonymity = 'transparent' | 'anonymous' | 'elite' | 'unknown';

export interface ProxyDiagnostics {
  exitIp: string;
  networkType: ProxyNetworkType;
  provider?: string;
  asn?: string;
  country?: string;
  detections: string[];
  anonymity: ProxyAnonymity;
  evidence: string;
  httpObserved: boolean;
  warnings: string[];
}

export interface ProxyTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  diagnostics?: ProxyDiagnostics;
}

export interface ChallengeConfig {
  autoPauseOnDetection: boolean;
  stagingBypassEnabled: boolean;
  stagingBypassHeader: string;
  stagingBypassToken: string;
  autoSaveSessionAfterSolve: boolean;
}

export interface CookieItem {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export interface SavedSessionState {
  savedAt: string;
  url: string;
  cookies: CookieItem[];
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
}

export type DeviceCategory = 'mobile' | 'tablet' | 'foldable' | 'desktop' | 'bot';

export type DeviceFoldVariant = 'book' | 'clamshell' | 'dual-screen' | 'cover';

export interface UserAgentPreset {
  id: string;
  label: string;
  shortLabel: string;
  category: DeviceCategory;
  browser: string;
  os: string;
  userAgent: string;
  platform: string;
  isMobile: boolean;
}

export interface DevicePreset {
  id: string;
  name: string;
  category: DeviceCategory;
  vendor: string;
  os: string;
  browser: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
  userAgent: string;
  platform: string;
  hardwareConcurrency: number;
  deviceMemory: number;
  webglVendor: string;
  webglRenderer: string;
  tlsPreset: TlsPresetId;
  foldVariant?: DeviceFoldVariant;
  isCustom?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BrowserProfile {
  id: string;
  name: string;
  environment: 'local' | 'staging' | 'production' | 'privacy';
  devicePresetId?: string;
  userAgent: string;
  viewportWidth: number;
  viewportHeight: number;
  deviceScaleFactor?: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  webrtcMode: WebRTCMode;
  fingerprint: FingerprintConfig;
  customHeaders: CustomHeader[];
  upstreamProxy: UpstreamProxyConfig;
  challengeConfig: ChallengeConfig;
  autoSaveSession: boolean;
  offlineMode: boolean;
  throttling?: ThrottlingConfig;
  tlsFingerprint?: TlsFingerprintConfig;
  savedSession?: SavedSessionState;
  updatedAt: string;
}

export interface NetworkLogEntry {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  host: string;
  path: string;
  status: number;
  statusText: string;
  type: 'http' | 'connect' | 'xhr' | 'document' | 'script' | 'asset';
  source: 'proxy' | 'cdp';
  route: string;
  durationMs: number;
  sizeBytes: number;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody?: string;
  responseBodySnippet?: string;
  blocked?: boolean;
  pluginTags?: string[];
  protocol?: 'http/1.1' | 'h2' | 'ws' | 'wss' | 'connect';
  mitmInspected?: boolean;
}

export interface ConsoleLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  source: 'browser' | 'proxy' | 'macro' | 'privacy' | 'vault' | 'terminal';
  message: string;
  detail?: string;
}

export interface ConsoleEvalResult {
  ok: boolean;
  expression: string;
  resultType: string;
  subtype?: string;
  output: string;
  durationMs: number;
  error?: string;
  tabId?: string;
  url?: string;
  timestamp: string;
}

export type TerminalMode = 'js' | 'cli';

export type TerminalEntryKind = 'input' | 'result' | 'cli' | 'error' | 'log';

export interface TerminalEntry {
  id: string;
  timestamp: string;
  kind: TerminalEntryKind;
  level: 'info' | 'warn' | 'error' | 'debug';
  source: ConsoleLogEntry['source'];
  text: string;
  meta?: string;
  resultType?: string;
  durationMs?: number;
}

export type MacroActionType = 'goto' | 'click' | 'fill' | 'press' | 'wait' | 'assertText' | 'pauseForChallenge' | 'screenshot';

export interface MacroStep {
  id: string;
  action: MacroActionType;
  selector?: string;
  value?: string;
  description: string;
  enabled: boolean;
}

export interface AutomationSuite {
  id: string;
  name: string;
  targetUrl: string;
  steps: MacroStep[];
  scriptCode: string;
  generatedPlaywrightCode?: string;
  updatedAt: string;
}

export interface PluginRule {
  id: string;
  urlPattern: string;
  action: 'add-header' | 'remove-header' | 'block' | 'tag';
  headerName?: string;
  headerValue?: string;
  tagLabel?: string;
}

export interface PluginDefinition {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  enabled: boolean;
  builtIn: boolean;
  networkRules: PluginRule[];
  pageInitScript?: string;
}

export interface SessionRecordingMeta {
  id: string;
  title: string;
  profileId: string;
  profileName: string;
  targetUrl: string;
  durationMs: number;
  sizeBytes: number;
  createdAt: string;
  mimeType: string;
  dataUrl?: string;
}

export interface VaultStateSummary {
  initialized: boolean;
  unlocked: boolean;
  hasCustomPassphrase: boolean;
  algorithm: string;
  lastSavedAt: string | null;
}

export type MockMatchType = 'contains' | 'wildcard' | 'regex';

export interface MockRule {
  id: string;
  name: string;
  enabled: boolean;
  method: 'ALL' | 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS';
  matchType: MockMatchType;
  urlPattern: string;
  statusCode: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  delayMs: number;
  updatedAt: string;
}

export type ProxyHeaderScope = 'all' | 'domain';

export interface ProxyHeaderRule {
  id: string;
  name: string;
  value: string;
  scope: ProxyHeaderScope;
  domainPattern: string;
  enabled: boolean;
  overwrite: boolean;
  note?: string;
  updatedAt: string;
}

export interface WorkspaceSnapshot {
  version: number;
  activeProfileId: string;
  profiles: BrowserProfile[];
  suites: AutomationSuite[];
  plugins: PluginDefinition[];
  recordings: SessionRecordingMeta[];
  scrapeConfig?: ScrapeConfig;
  scriptMonitorConfig?: ScriptMonitorConfig;
  extensions?: ChromiumExtension[];
  loadTestSuites?: LoadTestSuite[];
  loadTestHistory?: LoadTestRunSummary[];
  interceptorConfig?: RequestInterceptorConfig;
  oauthTokens?: OAuthTokenEntry[];
  mockRules?: MockRule[];
  proxyHeaderRules?: ProxyHeaderRule[];
  customDevicePresets?: DevicePreset[];
  matchReplaceRules?: MatchReplaceRule[];
  bcheckScripts?: BCheckScript[];
  proxyMitmConfig?: ProxyMitmConfig;
}

export type MatchReplaceTarget =
  | 'request-header'
  | 'request-body'
  | 'request-url'
  | 'response-header'
  | 'response-body';

export interface MatchReplaceRule {
  id: string;
  name: string;
  enabled: boolean;
  target: MatchReplaceTarget;
  urlPattern: string;
  match: string;
  replace: string;
  isRegex: boolean;
  caseSensitive: boolean;
  comment?: string;
  updatedAt: string;
}

export interface BCheckScript {
  id: string;
  name: string;
  enabled: boolean;
  script: string;
  updatedAt: string;
}

export interface ProxyMitmConfig {
  mitmEnabled: boolean;
  http2Enabled: boolean;
  wsProxyEnabled: boolean;
}

export interface ProxyCaInfo {
  commonName: string;
  fingerprintSha256: string;
  validFrom: string;
  validTo: string;
  certPath: string;
  cachedLeafHosts: string[];
  proxyPort?: number;
  mitmConfig?: ProxyMitmConfig;
  mitmEnabled?: boolean;
  http2Enabled?: boolean;
  wsProxyEnabled?: boolean;
}

export interface ProjectDbAnnotation {
  id: string;
  targetType: 'http' | 'ws' | 'sitemap';
  targetId: string;
  label: string;
  color: 'amber' | 'emerald' | 'sky' | 'red' | 'violet';
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSiteMapNode {
  host: string;
  path: string;
  method: string;
  lastStatus: number;
  hitCount: number;
  contentType: string;
  firstSeen: string;
  lastSeen: string;
}

export interface ProjectDbStats {
  dbFileName: string;
  dbSizeBytes: number;
  httpTransactionCount: number;
  wsFrameCount: number;
  siteMapNodeCount: number;
  annotationCount: number;
  ftsIndexedCount: number;
  lastUpdatedAt: string | null;
}

export interface ProjectDbSearchHit extends NetworkLogEntry {
  annotation?: ProjectDbAnnotation;
}

export interface ProjectDbSearchResult {
  queryTimeMs: number;
  totalMatched: number;
  items: ProjectDbSearchHit[];
}

export interface OAuthTokenEntry {
  id: string;
  name: string;
  accessToken: string;
  tokenType: string;
  headerName: string;
  urlPattern: string;
  scope?: string;
  expiresAt?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebSocketFrameEntry {
  id: string;
  connectionId: string;
  timestamp: string;
  direction: 'sent' | 'received';
  url: string;
  opcode: number;
  format: 'text' | 'binary';
  payloadText?: string;
  payloadBase64?: string;
  byteLength: number;
}

export interface WebSocketConnectionInfo {
  id: string;
  url: string;
  status: 'open' | 'closed' | 'error';
  createdAt: string;
  closedAt?: string;
  frameCount: number;
}

export interface RequestInterceptorConfig {
  enabled: boolean;
  urlPattern: string;
  methods: string[];
  resourceTypes?: string[];
}

export interface InterceptedRequest {
  requestId: string;
  tabId: string;
  timestamp: string;
  method: string;
  url: string;
  resourceType: string;
  headers: Record<string, string>;
  postData?: string;
}

export interface InterceptorResolution {
  action: 'forward' | 'drop' | 'mock';
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  postData?: string;
  mockStatus?: number;
  mockHeaders?: Record<string, string>;
  mockBody?: string;
}

export interface ExportBundle {
  schemaVersion: number;
  exportedAt: string;
  encrypted: boolean;
  payload?: WorkspaceSnapshot;
  ciphertext?: {
    salt: string;
    iv: string;
    tag: string;
    data: string;
  };
}

export interface UrlFilterRule {
  id: string;
  pattern: string;
  enabled: boolean;
  note?: string;
}

export type ScrapedAssetCategory =
  | 'document'
  | 'stylesheet'
  | 'script'
  | 'image'
  | 'font'
  | 'media'
  | 'data'
  | 'other';

export interface ScrapeConfig {
  enabled: boolean;
  captureNetworkPayloads: boolean;
  captureStorageChanges: boolean;
  captureMessaging: boolean;
  captureAssets?: boolean;
  assetCategories?: ScrapedAssetCategory[];
  maxAssetSizeKb?: number;
  writeExternalFile: boolean;
  logFileName: string;
  excludedUrlRules: UrlFilterRule[];
}

export interface ScrapedAssetRecord {
  id: string;
  timestamp: string;
  url: string;
  pageUrl: string;
  category: ScrapedAssetCategory;
  mimeType: string;
  fileName: string;
  archivePath: string;
  sizeBytes: number;
  sha256: string;
  source: 'cdp-network' | 'cdp-resource-tree' | 'dom-inline' | 'dom-snapshot';
  isBinary: boolean;
  previewText?: string;
  previewDataUrl?: string;
  status?: number;
}

export interface ScrapeZipExportOptions {
  includeAssets: boolean;
  includeNetwork: boolean;
  includeStorage: boolean;
  includeMessaging: boolean;
  includeScripts: boolean;
  includeLogFile: boolean;
}

export interface ScriptMonitorConfig {
  enabled: boolean;
  blockDynamicEval: boolean;
  blockWasm: boolean;
  blockInlineScripts: boolean;
  blockBlobWorkers: boolean;
  blockedUrlPatterns: string[];
}

export interface ScrapedNetworkRecord {
  id: string;
  timestamp: string;
  direction: 'sent' | 'received' | 'exchange';
  method: string;
  url: string;
  status?: number;
  headers: Record<string, string>;
  bodySnippet?: string;
  sizeBytes: number;
}

export interface StorageChangeRecord {
  id: string;
  timestamp: string;
  storageType: 'localStorage' | 'sessionStorage' | 'cookie' | 'indexedDB' | 'cacheStorage' | 'serviceWorker';
  operation: 'set' | 'remove' | 'clear' | 'snapshot' | 'register' | 'update';
  url: string;
  key: string;
  oldValue?: string;
  newValue?: string;
  detail?: string;
}

export interface MessagingRecord {
  id: string;
  timestamp: string;
  transport: 'websocket' | 'postMessage' | 'broadcastChannel' | 'eventSource';
  direction: 'sent' | 'received';
  url: string;
  payload: string;
  opcode?: string;
}

export interface ScriptCompilationEvent {
  id: string;
  timestamp: string;
  url: string;
  kind: 'external-script' | 'inline-script' | 'eval' | 'new-function' | 'wasm' | 'worker-blob' | 'bundler-sourcemap';
  language: 'JavaScript' | 'WebAssembly';
  lengthBytes: number;
  blocked: boolean;
  sourceMapUrl?: string;
  hash?: string;
  snippet?: string;
}

export interface BrowserTabInfo {
  id: string;
  url: string;
  title: string;
  active: boolean;
}

export interface BrowserRuntimeStatus {
  running: boolean;
  currentUrl: string;
  profileId: string;
  isMacroRecording: boolean;
  isAutomationRunning: boolean;
  challengePaused: boolean;
  activeTabId: string;
  tabs: BrowserTabInfo[];
}

export interface ScreencastFrame {
  data: string;
  width: number;
  height: number;
}

/** Sent on workspace changes without replacing the live event buffers. */
export interface WorkbenchStatePayload {
  vault: VaultStateSummary;
  proxyPort: number;
  browser: BrowserRuntimeStatus;
  workspace: WorkspaceSnapshot | null;
  pendingIntercepts: InterceptedRequest[];
}

/** Full initial state shared by GET /api/state and WebSocket init. */
export interface WorkspaceBootstrapPayload extends WorkbenchStatePayload {
  networkLogs: NetworkLogEntry[];
  consoleLogs: ConsoleLogEntry[];
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  scriptEvents: ScriptCompilationEvent[];
  scrapedAssets: ScrapedAssetRecord[];
  wsFrames: WebSocketFrameEntry[];
  wsConnections: WebSocketConnectionInfo[];
  activeLoadTest: LoadTestRunSummary | null;
  activeFuzzRun: FuzzRunSummary | null;
}

export interface ChromiumExtension {
  id: string;
  name: string;
  version: string;
  manifestVersion: 2 | 3;
  description: string;
  permissions: string[];
  hostPatterns: string[];
  contentScriptJs: string;
  enabled: boolean;
  builtIn: boolean;
  folderName: string;
}

export interface LoadTestRequestTarget {
  id: string;
  name: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  enabled: boolean;
}

export interface LoadTestConfig {
  suiteName: string;
  concurrency: number;
  totalRequests: number;
  rampUpSec?: number;
  timeoutMs: number;
  delayBetweenRequestsMs: number;
  respectProfileHeaders: boolean;
  targets: LoadTestRequestTarget[];
}

export type LoadTestPhase = 'ramping' | 'steady' | 'completed' | 'aborted';

export interface LoadTestSample {
  seq: number;
  timestamp: string;
  elapsedMs?: number;
  targetId: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  sizeBytes: number;
  rateLimited: boolean;
  retryAfter?: string;
  error?: string;
}

export interface LoadTestTimeseriesPoint {
  offsetSec: number;
  label: string;
  rps: number;
  successRps: number;
  rateLimitedRps: number;
  errorRps: number;
  avgMs: number;
  p95Ms: number;
  activeWorkers: number;
  sampleCount: number;
}

export interface LoadTestEndpointStats {
  targetId: string;
  method: string;
  url: string;
  count: number;
  success2xx: number;
  rateLimited429: number;
  errors: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface LoadTestLatencyBucket {
  label: string;
  count: number;
}

export interface LoadTestRunSummary {
  id: string;
  suiteName: string;
  status: 'running' | 'completed' | 'aborted';
  phase?: LoadTestPhase;
  startedAt: string;
  endedAt?: string;
  elapsedMs: number;
  concurrency: number;
  rampUpSec?: number;
  activeWorkers?: number;
  rampUpElapsedMs?: number;
  rampUpProgressPct?: number;
  plannedRequests: number;
  completedRequests: number;
  success2xx: number;
  redirect3xx: number;
  clientError4xx: number;
  rateLimited429: number;
  serverError5xx: number;
  networkErrors: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  requestsPerSec: number;
  peakRps?: number;
  statusCounts: Record<string, number>;
  endpointStats: LoadTestEndpointStats[];
  latencyBuckets: LoadTestLatencyBucket[];
  timeseries?: LoadTestTimeseriesPoint[];
  recentSamples: LoadTestSample[];
}

export interface LoadTestSuite {
  id: string;
  name: string;
  config: LoadTestConfig;
  updatedAt: string;
}

export type FuzzCategory = 'malformed' | 'sqli' | 'boundary' | 'custom';
export type FuzzSurface = 'query' | 'json-body' | 'header';
export type FuzzFindingSeverity = 'anomaly' | 'warning' | 'handled' | 'error';

export interface FuzzPayloadTemplate {
  id: string;
  category: FuzzCategory;
  label: string;
  payload: string;
  rawBodyOverride?: boolean;
  rationale: string;
}

export interface FuzzRunConfig {
  targetName: string;
  method: string;
  targetUrl: string;
  headers: Record<string, string>;
  baseBody?: string;
  queryParamName: string;
  bodyFieldName: string;
  headerTargetName: string;
  categories: FuzzCategory[];
  surfaces: FuzzSurface[];
  customPayloads?: string[];
  concurrency: number;
  timeoutMs: number;
  maxCases: number;
}

export interface FuzzMutationCase {
  id: string;
  category: FuzzCategory;
  surface: FuzzSurface;
  label: string;
  payloadPreview: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  rawBodyOverride?: boolean;
}

export interface FuzzCaseResult {
  id: string;
  timestamp: string;
  category: FuzzCategory;
  surface: FuzzSurface;
  label: string;
  payloadPreview: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  sizeBytes: number;
  severity: FuzzFindingSeverity;
  findings: string[];
  responseSnippet: string;
  error?: string;
}

export interface FuzzRunSummary {
  id: string;
  targetName: string;
  targetUrl: string;
  method: string;
  status: 'running' | 'completed' | 'aborted';
  startedAt: string;
  endedAt?: string;
  plannedCases: number;
  completedCases: number;
  anomalies: number;
  warnings: number;
  handled: number;
  errors: number;
  avgMs: number;
  results: FuzzCaseResult[];
}

