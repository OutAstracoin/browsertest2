# PrismQA Chromium Workbench

A Chromium-based browser testing, HTTP/HTTPS traffic inspection, security/privacy simulation, and automation workbench built with Node.js, Express, React, Vite, Chrome DevTools Protocol (CDP), and Electron.

---

## Architecture Overview

- **Backend Control Server (`server.ts` + `server/routes/*` + `server/workspaceService.ts` + `server/sandbox.ts` + `server/sandboxPages.ts`)**: Hosts modular Express route handlers (`browserRoutes`, `proxyPolicyRoutes`, `securityWorkbenchRoutes`, `automationRoutes`, `scraperRoutes`, `vaultRoutes`, `workspaceRoutes`, `routeHelpers`), the WebSocket event bus (`/ws`), sandbox WebSocket echo server (`/ws-echo`), built-in QA Sandbox web targets (`/sandbox/*`), and orchestrates Chromium + the middleman proxy.
- **Built-in Chromium Engine (`server/chromium.ts` + `server/chromiumTabConfig.ts` + `server/chromiumCdpListeners.ts` + `server/chromiumCdpFetch.ts` + `server/chromiumCollector.ts` + `server/chromiumAutomation.ts`)**: Spawns and controls isolated Chromium browser profiles over raw CDP (`Page`, `Network`, `Fetch`, `Emulation`, `Runtime`, `Debugger`, `Input`), streaming live screenshots/screencasts, managing multi-tab sessions, and enforcing runtime policies.
- **Middleman Proxy Gateway (`server/proxy.ts` + `server/proxyTransport.ts` + `server/proxyMitm.ts` + `server/proxyRequestPipeline.ts` + `server/upstreamProxy.ts` + `server/upstreamHandshakes.ts` + `server/tlsCa.ts`)**: Local HTTP/1.1, HTTP/2, WebSocket, and CONNECT proxy gateway bound to `127.0.0.1` supporting explicit MITM TLS inspection via a local Root CA, upstream proxy routing, custom profile/plugin header injection, Match & Replace rules, OAuth Bearer auto-injection, JA3/JA4 TLS cipher controls, and HTTP mock overrides.
- **Project Storage & Encrypted Vault (`server/projectDb.ts` + `server/projectDbSchema.ts` + `server/vault.ts` + `src/utils/offlineDb.ts`)**: Persists captured HTTP transactions, WebSocket frames, site maps, and annotations into a portable SQLite project database with fast indexed search, while encrypting workspace state on disk with `AES-256-GCM` and `scrypt`.
- **Shared Domain Logic & Modular UI (`src/shared/*`, `src/utils/*`, `src/components/*`)**: Pure TypeScript modules for workspace rules (`rules.ts`, `devices.ts` + `deviceCatalog.ts`, `browserScripts.ts`, `automationScript.ts`, `matchReplace.ts`, `bchecks.ts` + `bchecksParser.ts` + `bchecksEngine.ts` + `bchecksBuiltins.ts`, `tls.ts` + `tlsCatalog.ts` + `tlsDigest.ts` + `certificatePinning.ts`, `securityScan.ts` + `securityHeaderAudit.ts` + `securityJwtAudit.ts`, `oauth.ts` + `oauthCore.ts` + `oauthScopes.ts`, `consoleTerminal.ts` + `consoleReport.ts`, `apiFuzzer.ts` + `apiFuzzerPayloads.ts`, `loadTest.ts` + `loadTestRamp.ts`, `loadTestReport.ts` + `loadTestCsvReport.ts` + `pdfWriter.ts`, `harDiff.ts` + `harDiffCore.ts` + `harDiffSamples.ts`, `graphql.ts` + `graphqlParser.ts`, `scrapeDirMap.ts` + `scrapeDirMapTypes.ts` + `scrapeDirMapReports.ts`), shared server utilities (`scraper.ts` + `scrapeZipExport.ts`), shared client utilities (`clipboard.ts`, `format.ts`, `apiClient.ts`), and lazy-loaded workbench panels (`BrowserViewport` + `BrowserTabStrip` + `BrowserAddressToolbar`, `DeviceEmulationMenu` + `DevicePresetCard`, `InspectorPanel` + `NetworkDetailDrawer` + `HttpCompareModal` + `HttpCompareDiffViews` + `CookieManagerTab` + `ProxyHeadersPanel` + `ProxyHeaderRuleForm` + `RequestInterceptorPanel` + `InterceptedRequestEditor`, `DeviceUserAgentDrawer` + `CustomViewportBar` + `UserAgentSwitcherTab`, `ConsoleTerminalPanel` + `ConsoleTerminalOutput`, `GraphQLInspectorPanel` + `GraphQLAdHocValidator` + `GraphQLOperationDetailPane`, `ScraperPanel` + `ScrapedAssetsTab` + `ScraperTelemetryTabs` + `ScrapeDirectoryMap` + `ScrapeDirMapDetailPane`, `PrivacyPanel` + `DeviceEmulationSection` + `UpstreamProxySection` + `TlsCipherPinningSection` + `TlsCipherCatalogPicker` + `CertificatePinningCard` + `TlsProbeResultCard`, `LoadTestPanel` + `LoadTestTargetsSection` + `LoadTestResultsBreakdown`, `ProjectDbPanel` + `ProjectDbViews` + `ProxyMitmCaCard`, `OAuthVaultPanel` + `OAuthTokenInspector`, `ApiFuzzerPanel` + `ApiFuzzerResultsSection`, `MatchReplacePanel` + `MatchReplaceRulesTable` + `MatchReplaceDryRunTester`, `BChecksPanel` + `BChecksRunnerPane`, `HarDiffPanel` + `HarDiffDetailPane`, `MockRulesPanel` + `MockRuleForm`, `AutomationPanel` + `AutomationStepsEditor`, `SecurityScanPanel` + `SecurityFindingDetailPane`).
- **Electron Desktop Shell (`electron/main.ts`, `electron/preload.ts`)**: Packages the workbench and embedded Node server into a standalone desktop app with context isolation, restricted IPC, and pop-out Chromium windows (`?popout=1`).

---

## Installation & Scripts

### Prerequisites
- Node.js `>= 20`
- Chromium / Chrome installed locally (or set `CHROMIUM_EXECUTABLE_PATH`)
- OpenSSL on `PATH` for the local TLS probe and its tests. The probe generates a temporary localhost certificate and trusts it only for its own connection.
- Optional: `ffmpeg` (or `FFMPEG_PATH`) for `.webm` session video export
- Optional: `GEMINI_API_KEY` in `.env` for AI-assisted Playwright test generation (`server/gemini.ts`)

### Quick Start (Web Workbench)

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000` in your browser. The workbench binds to loopback by default.

### Production Build & Unit Tests

```bash
# Run shared, client utility, and server tests
node --import tsx --test src/shared/*.test.ts src/utils/*.test.ts server/*.test.ts server/routes/*.test.ts

# Verify sessions, vault locks and proxy changes with temporary profiles and loopback fixtures
node --import tsx --test server/*.integration.ts

# Type-check and build frontend bundle
npm run lint
npm run build

# Start production server
npm run start
```

### Electron Desktop App

```bash
# Compile Electron main/preload scripts and run desktop window
npm run electron:dev

# Package unpacked desktop directory or installer via electron-builder
npm run electron:pack
npm run electron:build
```

---

## Complete Feature Reference

### 1. Built-in Multi-Tab Chromium Browser & Throttling (`Browser & Proxy`)
- Interactive Chromium viewport streamed over WebSocket with full mouse/keyboard dispatch.
- Multi-tab bar (`+ New Tab`, switch active tab, close tab) and **Pop-Out Window** (`?popout=1`) to run the viewport in a dedicated browser window.
- Viewport size presets (`1280×800`, `1440×900`, `768×1024`, `390×844`) and live **CPU throttling** (`1x`, `2x`, `4x`, `6x`) + **Network throttling** (`No Throttle`, `4G`, `3G`, `Slow 3G`, `Offline`).
- The sidebar and network menu share the same offline setting. Reconnecting from the sidebar restores the last online speed and keeps the selected CPU rate. Older profiles without a saved speed reconnect without network throttling.
- One-click **Save Session Snapshot** (captures cookies, `localStorage`, and `sessionStorage`) and full **Session Video Recording** (`.webm` capture stored in the Recordings library).

### 2. Middleman Proxy & Upstream Routing (`Privacy & Headers` + `Proxy Plugins`)
- Routes browser traffic through a loopback gateway with HTTP, HTTPS, SOCKS4/4a and SOCKS5 upstream support. **Test Upstream Connection** (`POST /api/proxy/test`) checks connectivity without contacting a public IP service.
- Applying a new upstream route or changing its credentials closes existing proxy connections. Clients reconnect through the updated route. Invalid upstream settings block forwarding. Only the proxy transport may supply `Proxy-Authorization`.
- To inspect a configured proxy, enable it in **Privacy & Headers**, choose **Check type & anonymity**, review the disclosure and select **Allow and check once**. This tests the form values without saving them. Each run requires confirmation. The separate `POST /api/proxy/classify` route requires JSON with `config` and the current `PROXY_CHECK_CONSENT` acknowledgement from `src/shared/rules.ts`.
  - [httpbin](https://httpbin.org/) receives HTTPS requests through the proxy and directly, plus an HTTP request through the proxy. It can see the source IPs and forwarded headers. The checker uses proxy credentials only at the proxy hop and sends no browser cookies or profile headers. Use a trusted proxy since a misconfigured forwarder can expose credentials.
  - A direct HTTPS lookup sends the observed HTTPS exit IP to [proxycheck.io](https://proxycheck.io/api/), which also sees the direct IP. Its allocation estimate is **Residential**, **Hosting / data center**, **Business**, **Wireless** or **Unknown**. Provider flags such as VPN and Tor are separate. A missing or rate-limited lookup leaves the network type unknown.
  - **Transparent** means the direct IP appeared in the proxied origin or headers. **Anonymous** means there was forwarding evidence without the direct IP. **Elite** means both HTTP and HTTPS hid the direct IP and showed no additional proxy indicators. Missing evidence can produce **Unknown**. These observations describe a single check and cannot guarantee anonymity or prove a physical residential connection.
- **Proxy Plugins Engine**: Apply declarative rules (`add-header`, `remove-header`, `block`, `tag`) and inject page init scripts (e.g., CORS auditor, QA cookie banner auto-dismiss, analytics/beacon blocker).

### 3. HTTP Mock Rules Engine (`Mock Rules`)
- Intercept matching requests transparently across **both** the Middleman Proxy and Chromium CDP `Fetch` (including loopback endpoints and HTTPS targets).
- Match requests by HTTP method (`ALL`, `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`) and URL pattern (`Substring Contains`, `Wildcard (*, ?)`, or `Regular Expression`).
- Override response **HTTP status code** (`100`–`599`), **Response Headers**, **JSON/Text Body**, and simulated **Delay (ms)** up to `10,000ms`.
- Includes a live **Dry-Run Match Tester** to preview which enabled rule will fire for any method + URL before executing tests.

### 4. Request Interceptor, Response Waterfall, HTTP Comparison & Replay Exporters (`Browser & Proxy` -> Inspector)
- **Side-by-Side HTTP Comparison Modal (`Compare`)**: Select any two captured network entries via checkboxes (or use the toolbar / detail drawer `Compare` action) to inspect status/latency/size deltas, aligned query parameters, automatically redacted request/response headers, and side-by-side pretty-printed Request & Response bodies with line-by-line diffs, `Differences Only` filtering, `Swap A / B`, and Markdown diff report export.
- **Network Response Time Waterfall (`Table | Waterfall`)**: Interactive Recharts horizontal waterfall timeline plotting request start offsets and durations across captured traffic, highlighting top slowest API bottlenecks (`<100ms`, `100–299ms`, `>=300ms`, and `4xx/5xx` errors) with click-to-inspect details.
- **Request Interceptor** (disabled by default): Pause live matching HTTP/XHR/Fetch requests mid-flight to inspect/edit method, URL, headers, or body before forwarding, dropping, or returning an ad-hoc mock response.
- **One-Click Exports**:
  - Copy any captured request as **cURL (Bash)** with automatic secret redaction options.
  - Export captured or filtered traffic as a **HAR 1.2 Archive**, **Postman v2.1 Collection**, or **Multi-Request Bash Script**.

### 4b. Automated API Security Vulnerability Scan (`Security Scan`)
- Passively audits captured proxy/CDP HTTP traffic, live Chromium cookies, and OAuth Token Vault entries for **OWASP Top 10 / API Security Top 10** risks, **CORS & HTTP security header** issues (e.g., wildcard CORS with credentials, `null` origin, missing `Content-Security-Policy`, `HSTS`, `nosniff`, `X-Frame-Options`, `Server`/`X-Powered-By` leaks, stack-trace disclosures), insecure cookie attributes, and **JWT weaknesses** (`alg: none`/unsigned tokens, missing or expired `exp`, sensitive unencrypted payload claims, overly broad token scope).
- Automatically masks raw credentials and tokens in findings and exports structured audit reports as **JSON** or **Markdown**.

### 4c. Automated API Input Fuzzer (`API Fuzzer`)
- Fuzz captured HTTP endpoints (or the built-in `/api/sandbox/fuzz-target` QA validation endpoint) across selectable **Query Parameters**, **JSON Body Fields**, and **HTTP Headers**.
- Includes structured QA payload dictionaries for **Malformed Payloads** (truncated JSON, invalid braces, embedded NUL byte, nested arrays, unexpected root array, whitespace), **SQL Sanitization Probes** (single/double-quote tautologies, comment termination, stacked/union checks), **Boundary Values** (`-1`, `0`, `Int32 Max`, `9999999999999999` overflow, empty string, oversized 1024-char string, multibyte UTF-8/emoji), and **Custom Payloads**.
- Automatically flags HTTP `5xx` responses, stack-trace/SQL diagnostic leaks, permissive `2xx` acceptance on malformed JSON, and high latency anomalies, with SSRF protection restricting loopback targets strictly to `/api/sandbox/*` and `/sandbox/*`.

### 5. HAR Archive Comparison & Regression Diff (`HAR Diff`)
- Compare two HAR 1.2 sessions (**Baseline A** vs. **Candidate B**) by uploading `.har`/`.json` files, loading the current live workbench capture, or loading the built-in sample regression pair.
- Match endpoints across environments by `Method + Path & Query`, `Method + Path Only`, or `Method + Full Origin & URL`.
- Automatically highlights **Status Regressions** (e.g., `200 → 503`), **Latency Regressions** above configurable `ms` and `%` thresholds, **Header Drift** (with sensitive tokens redacted cleanly), **Added/Removed calls**, and line-by-line **JSON/Text Payload Diffs**.

### 6. GraphQL Inspector (`GraphQL Inspector`)
- Automatically parses outgoing GraphQL queries, mutations, variables, operation names, and responses from captured network logs and validates GraphQL syntax.

### 7. WebSocket Frame Inspector (`WS Frame Inspector`)
- Captures real-time WebSocket lifecycle events (`open`, `closed`) and individual **Text** and **Binary** (`opcode 2`) frames via CDP.
- Decodes binary frames into formatted **Hex + ASCII dumps** and UTF-8 previews; pretty-prints JSON text payloads.

### 8. OAuth Token Vault (`OAuth Token Vault`)
- Store Bearer/OAuth tokens encrypted inside the vault, decode and inspect JWT headers/claims/expiration timestamps locally, and auto-inject headers only for URLs matching each token's pattern.
- Sensitive values are automatically redacted (`[REDACTED ***]`) in network logs and exports.

### 9. Privacy, WebRTC & JA3/JA4 TLS Simulation (`Privacy & Headers`)
- User-Agent presets (Chrome Desktop, Firefox Desktop, Safari iOS, Chrome Android) and custom HTTP headers.
- WebRTC leak protection (`default`, `proxy-only-ice`, `strict-block`) and reproducible browser fingerprint settings (Canvas/Audio noise, WebGL vendor/renderer, timezone, locale, hardware concurrency, device memory, screen dimensions).
- **JA3 / JA4 TLS Fingerprint Presets** (`Chrome 134`, `Firefox 136`, `Safari 18`, or custom TLS `minVersion`/`maxVersion`, cipher list, ECDH curves, signature algorithms, ALPN) backed by a live TLS ClientHello probe (`/api/privacy/tls-probe`).

### 10. Data, Storage & Messaging Scraper (`Data & Storage Scraper`)
- Captures sent/received request/response payloads, `localStorage`, `sessionStorage`, `cookies`, `IndexedDB`, `CacheStorage`, `ServiceWorker` registrations, and `postMessage` / `BroadcastChannel` / WebSocket messages.
- Supports domain/URL exclusion filters (e.g. disable scraping from `example.com`) and appends timestamped audit entries to an external `.txt` log file inside `data/scrapes/`.

### 11. Script Generation / Compilation / Build Guard (`Script Build Guard`)
- Monitors V8 `Debugger.scriptParsed` events, source maps (`bundler-sourcemap`), inline `<script>` injections, `eval()` / `new Function()`, WebAssembly compilation, and `blob:` Workers.
- Allows blocking dynamic eval, WebAssembly compilation, inline scripts, blob workers, or matching external script URL patterns.

### 12. Chromium Extensions Manager (`Chromium Extensions`)
- Create, enable/disable, and delete unpacked Chromium extensions (`Manifest V2/V3` content scripts persisted to `data/extensions/`).

### 13. Macros, Playwright Runner, Challenge Gates & AI Tests (`Macros & AI Tests`)
- Record manual clicks, inputs, and navigations directly inside the live browser viewport into replayable steps or editable automation scripts.
- Supports human-in-the-loop `pauseForChallenge('[data-qa-challenge]')` breakpoints for manual QA challenge completion (or authorized staging bypass headers).
- Optionally generate new Playwright TypeScript suites from recorded steps + network context via `@google/genai`.

### 14. Automated HTTP Load Testing Suite (`Load Testing`)
- Replay captured requests or sandbox targets concurrently with configurable concurrency, request count, timeout, and inter-request delay.
- Tracks real-time RPS, latency percentiles (`min`, `avg`, `p50`, `p95`, `p99`, `max`), HTTP status distribution, and HTTP `429` rate-limit events (`Retry-After`).

### 15. Profiles, Encrypted Vault, Recordings & Export/Import
- Switch isolated Chromium user-data directories (`Default QA Sandbox`, `Mobile Strict Privacy`, `Staging Auth Session`, or custom profiles).
- **Snapshot** and **Restore** require an unlocked vault and the active Chromium profile. Saving settings preserves the latest snapshot. Duplicating a profile copies its settings and leaves the saved session behind.
- Restoring replaces the profile's cookies and applies saved web storage once in the top-level page at the saved origin (scheme, host, and port). Later reloads keep subsequent edits. A local snapshot cannot restore expired server-side sessions.
- Lock/unlock workspace with custom vault passphrase (`Profiles & Vault`), review recorded `.webm` videos (`Recordings`), and export/import plain or passphrase-encrypted workspace bundles (`Export & Import`).
- Setting a custom passphrase removes the browser's offline workspace copy. On a locked startup Chromium waits for unlock. Locking a running workspace keeps tabs open, stops browser automation, closes proxy connections and hides browser controls, traffic and live events until unlock. The local sandbox pages remain available.
- Both import formats preserve persistent proxy header rules and custom device presets. Imports reject invalid profile settings and IDs that would map to the same Chromium directory, including case-only differences.

---

## General Usage Examples

### Example 1: Simulating an API Outage (`503`) with Mock Rules
Use **Mock Rules** to verify how a frontend behaves when a backend dependency fails or slows down—without touching backend code:

1. Open **Mock Rules** in the left sidebar.
2. Under **Create Mock Rule**, fill in:
   - **Rule Name**: `Force Catalog 503`
   - **HTTP Method**: `GET` · **Match Mode**: `Substring Contains`
   - **URL Match Pattern**: `/api/sandbox/catalog`
   - **Override HTTP Status**: `503` · **Response Delay (ms)**: `250`
   - **Response Body Override**: `{"error": "Upstream unavailable", "items": []}`
3. Ensure **Enable rule immediately** is checked and click **Save Mock Rule**.
4. Click **Open Storefront Target** (top-right) to load `/sandbox/shop` inside the Chromium viewport.
5. Inspect the **Network** tab at the bottom of `Browser & Proxy`: you will see `/api/sandbox/catalog` answered with `503`, route `Mock Rule · Force Catalog 503`, header `X-Prism-Mocked: true`, and your JSON payload.
6. Toggle the rule to **Paused** in **Mock Rules** when finished to restore live responses.

### Example 2: Catching Deployment Regressions with HAR Diff
Compare a staging capture against production (or before vs. after a code change):

1. Capture baseline traffic in **Browser & Proxy** (for example by navigating `/sandbox/shop` and `/sandbox/login`), then click **Export HAR** inside the Network inspector—or switch directly to **HAR Diff**.
2. In **HAR Diff**, load your baseline archive into **Baseline Archive (A)** (`Upload .har File`, or `Load Live Capture`).
3. Deploy your changes, capture a second run in Chromium, and load it into **Candidate Archive (B)** (to explore right away without two files, click **Load Sample Pair**).
4. Choose `Method + Path & Query (Cross-Host)` so staging and production hosts align on the same endpoint path, and set thresholds (e.g., `Latency Threshold: 50ms` and `25%`).
5. Click **REGRESSIONS** in the filter bar to isolate endpoints that shifted to `4xx/5xx` or exceeded latency budgets, then select any row to inspect response header drift and color-coded JSON payload diffs.

### Example 3: Testing Authenticated Endpoints with OAuth Token Vault + cURL / Postman Export
Test protected APIs without manually pasting Bearer tokens into every header field:

1. Open **OAuth Token Vault**, click **Generate QA JWT** (or paste a real staging token), set **URL Match Pattern** to `127.0.0.1:3000`, and click **Save Token**.
2. In **Browser & Proxy**, navigate to `/sandbox/lab` and trigger an authenticated call to `/api/sandbox/oauth-whoami` (or test directly from the vault).
3. In the **Network** inspector, select the captured request—`Authorization` values are automatically masked (`[REDACTED ***]`) in logs while having been injected live over the wire.
4. Click **Copy cURL (Bash)** for single-request terminal debugging, or click **Export Postman** / **Export Shell Script** to share sanitized replay collections with your team.

### Example 4: Running a Rate-Limit Load Test Against Captured Traffic
Verify backend rate limits and tail latency under concurrent load:

1. Browse a target workflow in **Browser & Proxy** so endpoints populate in the Network log.
2. Open **Load Testing**, click **Import From Captured Network**, and enable the endpoints you want to stress test (or run the pre-configured `Sandbox Rate-Limit & Catalog Burst` suite).
3. Set **Concurrency** (e.g., `8`) and **Total Requests** (e.g., `40`), then click **Start Load Test**.
4. Monitor real-time RPS, `p50`/`p95`/`p99` latency buckets, and `429 Rate Limited` counts directly inside the dashboard.

### Example 5: Auditing OWASP/CORS/JWT Vulnerabilities & Pinpointing Slow Endpoints
Combine passive security scanning with response waterfall profiling during an interactive QA pass:

1. Navigate through `/sandbox/shop` and `/sandbox/login` in **Browser & Proxy** to record live page loads, API requests, and session cookies.
2. In the bottom **Inspector -> Network** tab, switch the display toggle from **Table** to **Waterfall** to visualize the Recharts timeline (`offsetMs` + `durationMs`), inspect latency tiers (`<100ms`, `100–299ms`, `>=300ms`), and click any **Slowest Endpoints** chip or bar to view its headers and payload.
3. Open **Security Scan** in the left sidebar (or click **Probe Sandbox APIs** to capture additional sandbox targets automatically).
4. Filter findings by **Critical & High**, **CORS & Headers**, **JWT**, or **OWASP Top 10**, review the masked evidence and remediation guidance in the right drawer, and export a **Markdown** or **JSON** security report.

### 6. Fuzzing API Inputs & Comparing Captured HTTP Responses Side by Side
Validate backend input validation and inspect behavioral differences across two captured requests:

1. Open **API Fuzzer** in the left sidebar. Click **Load Sandbox Target** (or pick a previously captured endpoint from **Import Captured Request**).
2. Keep **Malformed**, **SQLi QA Probes**, and **Boundary Values** checked across **Query Param**, **JSON Body Field**, and **HTTP Header**, then click **Start Fuzz Run**.
3. Filter the results table by **Anomalies** to inspect unhandled HTTP `500` overflow errors or parser `SyntaxError` stack leaks versus cleanly handled `4xx` rejections, and click **Export JSON** if needed.
4. Switch back to **Browser & Proxy -> Inspector -> Network**, select any two requests via checkboxes (or click **Compare** in the toolbar / detail drawer) to open the **Side-by-Side HTTP Request & Response Comparison** modal.
5. Toggle **Differences Only** or inspect **Response Body** side-by-side diffs and **Copy Diff Report** to share redacted diagnostics.

