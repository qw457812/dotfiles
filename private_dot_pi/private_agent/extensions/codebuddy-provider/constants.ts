// ── Provider ────────────────────────────────────────────────────────────────
export const PROVIDER = "codebuddy";

// ── Base URLs ───────────────────────────────────────────────────────────────
export const CLI_BASE_URL = "https://copilot.tencent.com";
export const ACCOUNT_BASE_URL = "https://www.codebuddy.cn";
export const CHAT_BASE_URL = "https://copilot.tencent.com/v2";
export const DEFAULT_DOMAIN = "www.codebuddy.cn";

// ── Auth API paths ---------------------------------─────────────────────────
export const AUTH_STATE_PATH = "/v2/plugin/auth/state";
export const AUTH_TOKEN_PATH = "/v2/plugin/auth/token";
export const AUTH_REFRESH_PATH = "/v2/plugin/auth/token/refresh";
export const ACCOUNTS_PATH = "/v2/plugin/accounts";
export const LOGIN_ACCOUNT_PATH = "/v2/plugin/login/account";

// ── Expiry buffer ───────────────────────────────────────────────────────────
export const EXPIRY_BUFFER_MS = 5 * 60 * 1000; // 5-minute buffer before token expiry

// ── HTTP / polling ──────────────────────────────────────────────────────────
export const HTTP_TIMEOUT_MS = 15000;
export const POLL_INTERVAL_MS = 1000;
export const POLL_TIMEOUT_MS = 5 * 60 * 1000;
export const SUCCESS_CODES = new Set([0, 200]);
export const PENDING_CODES = new Set([11217]);
export const ACCOUNT_PENDING_CODES = new Set([12151]);

// ── Product metadata ────────────────────────────────────────────────────────
// Tracks the installed CodeBuddy CLI (`package.json` version, matching `platformVersion`
// and `X-IDE-Version` defaults); the gateway checks the UA shape only, so a stale
// value is log drift rather than a functional break.
export const VERSION = "2.188.1";
export const USER_AGENT = `CLI/${VERSION} CodeBuddy/${VERSION}`;
// `product.json`'s `deploymentType` (`el.PRODUCT` write site), falling back to "SaaS" in
// the `ProductEndpointHttpInterceptor` when the configuration omits it.
export const PRODUCT = "SaaS";
// The CLI resolves `CODEBUDDY_AGENT_RUNTIME` through `normalizeAgentRuntime`, whose
// allowlist is `["local-agent","cloud-agent","agent-agent"]`; any other value, and
// the ambient default when the variable is unset, is reported as "other".
export const AGENT_RUNTIME = "other";
