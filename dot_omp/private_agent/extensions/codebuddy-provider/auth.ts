import type { OAuthCredentials, OAuthLoginCallbacks } from "@oh-my-pi/pi-ai/oauth/types";
import { setTimeout as sleep } from "node:timers/promises";

export const CLI_URL = "https://copilot.tencent.com";
const ACCOUNT_URL = "https://www.codebuddy.cn";
const DEFAULT_DOMAIN = "www.codebuddy.cn";
const ANONYMOUS = "anonymous";
export const KEY_PREFIX = "codebuddy-oauth:";
const VERSION = "2.188.1";
const AGENT_HEADERS = {
	"user-agent": `CLI/${VERSION} CodeBuddy/${VERSION}`,
	"x-product": "SaaS",
	"x-requested-with": "XMLHttpRequest",
};
export const CLI_HEADERS = {
	...AGENT_HEADERS,
	"x-ide-type": "CLI",
	"x-ide-name": "CLI",
	"x-ide-version": VERSION,
};
const AUTH_HEADERS = { ...AGENT_HEADERS, accept: "application/json, text/plain, */*" };
const PUBLIC_AUTH_HEADERS = {
	...AUTH_HEADERS,
	"x-no-authorization": "true",
	"x-no-user-id": "true",
	"x-no-enterprise-id": "true",
	"x-no-department-info": "true",
	"x-no-tenant-id": "true",
};

type CodeBuddyCredentials = OAuthCredentials & {
	domain?: string;
	userId?: string;
	department?: string;
	authHost?: string;
};
type RequestAuth = { access: string; domain?: string; userId?: string; orgId?: string; department?: string };
type RequestFetch = NonNullable<OAuthLoginCallbacks["fetch"]>;
type Token = {
	accessToken?: string;
	access_token?: string;
	refreshToken?: string;
	refresh_token?: string;
	expiresAt?: number | string;
	expiresIn?: number | string;
	domain?: string;
};
type Account = {
	uid?: string;
	id?: string;
	email?: string;
	nickname?: string;
	label?: string;
	name?: string;
	enterpriseId?: string;
	enterprise_id?: string;
	enterpriseName?: string;
	enterprise_name?: string;
	departmentFullName?: string;
	department_full_name?: string;
	deptFullName?: string;
	lastLogin?: boolean;
};

export const requestId = () => crypto.randomUUID().replaceAll("-", "");

function claims(access: string): { sub?: string; email?: string; preferred_username?: string } {
	const payload = access.split(".", 2)[1];
	if (payload) {
		try {
			return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) ?? {};
		} catch {
			// Manually supplied access tokens may be opaque.
		}
	}
	return {};
}

// OMP discovery reads the stored access value directly, so it must carry the routing fields.
export function encodeAuth({ access, domain, userId, orgId, department }: CodeBuddyCredentials): string {
	return KEY_PREFIX + JSON.stringify({ access, domain, userId, orgId, department } satisfies RequestAuth);
}

export function decodeOAuth(key: string): RequestAuth {
	if (!key.startsWith(KEY_PREFIX)) throw new Error("Invalid CodeBuddy OAuth credential format");
	let parsed: unknown;
	try {
		parsed = JSON.parse(key.slice(KEY_PREFIX.length));
	} catch {
		throw new Error("Invalid CodeBuddy OAuth credential format");
	}
	const auth = parsed as Partial<RequestAuth> | null;
	if (typeof auth?.access !== "string" || !auth.access) {
		throw new Error("Invalid CodeBuddy OAuth credential format");
	}
	return auth as RequestAuth;
}

export function decodeAuth(key: string): RequestAuth {
	if (key.startsWith(KEY_PREFIX)) return decodeOAuth(key);
	// The CLI's API-key path accepts any bearer, so no prefix is required here.
	if (!key) throw new Error("CodeBuddy credential is empty");
	return { access: key };
}

export function identityHeaders(auth: RequestAuth): Record<string, string> {
	return {
		"x-user-id": auth.userId || claims(auth.access).sub || ANONYMOUS,
		"x-domain": auth.domain || DEFAULT_DOMAIN,
		...(auth.orgId ? { "x-enterprise-id": auth.orgId, "x-tenant-id": auth.orgId } : {}),
		...(auth.department ? { "x-department-info": auth.department } : {}),
	};
}

class CodeBuddyError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code?: number,
	) {
		super(message);
	}
}

export async function requestData<T>(
	url: string,
	init: RequestInit,
	fetcher: RequestFetch = fetch,
	timeoutMs = 15_000,
): Promise<T> {
	const timeout = AbortSignal.timeout(timeoutMs);
	const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
	signal.throwIfAborted();
	const response = await fetcher(url, { ...init, signal, redirect: "error" });
	const text = await response.text();
	let payload: { code?: number | string; message?: string; msg?: string; data?: T } | null = null;
	try {
		payload = JSON.parse(text);
	} catch {
		if (response.ok) throw new Error("CodeBuddy returned invalid JSON");
	}
	const code = payload?.code == null ? undefined : Number(payload.code);
	if (!response.ok || (code !== undefined && code !== 0 && code !== 200)) {
		throw new CodeBuddyError(
			payload?.message ||
				payload?.msg ||
				`CodeBuddy request failed (HTTP ${response.status}, code ${code ?? "n/a"})`,
			response.status,
			code,
		);
	}
	if (payload?.data == null) throw new Error("CodeBuddy response is missing data");
	return payload.data;
}

async function tryHosts<T>(
	hosts: readonly string[],
	request: (host: string) => Promise<T>,
	signal?: AbortSignal,
): Promise<T> {
	let lastError: unknown;
	for (const host of new Set(hosts)) {
		signal?.throwIfAborted();
		try {
			return await request(host);
		} catch (error) {
			lastError = error;
		}
	}
	signal?.throwIfAborted();
	throw lastError;
}

function tokenCredentials(token: Token, previous?: CodeBuddyCredentials): CodeBuddyCredentials {
	const access = token.accessToken || token.access_token;
	if (!access) throw new Error("CodeBuddy response is missing the access token");
	const epoch = Number(token.expiresAt);
	const ttl = Number(token.expiresIn);
	const now = Date.now();
	const expires = epoch > 0 ? (epoch > 10_000_000_000 ? epoch : epoch * 1000) : now + (ttl > 0 ? ttl : 86_400) * 1000;
	const jwt = claims(access);
	return {
		...previous,
		access,
		refresh: token.refreshToken || token.refresh_token || previous?.refresh || "",
		expires: expires - Math.min(300_000, Math.max(0, (expires - now) / 2)),
		domain: token.domain || previous?.domain || DEFAULT_DOMAIN,
		userId: previous?.userId || jwt.sub,
		accountId: previous?.accountId || jwt.sub,
		email: previous?.email || jwt.email || jwt.preferred_username,
	};
}

async function fetchAccount(
	host: string,
	auth: RequestAuth,
	signal?: AbortSignal,
	fetcher?: RequestFetch,
): Promise<Account> {
	const { accounts, Accounts } = await requestData<{ accounts?: Account[]; Accounts?: Account[] }>(
		`${host}/v2/plugin/accounts`,
		{
			headers: {
				...AUTH_HEADERS,
				authorization: `Bearer ${auth.access}`,
				"x-domain": auth.domain || DEFAULT_DOMAIN,
			},
			signal,
		},
		fetcher,
	);
	const entries = accounts ?? Accounts;
	const active = entries?.find(entry => entry.lastLogin) ?? entries?.[0];
	if (!active) throw new Error("CodeBuddy account list is empty");
	return active;
}

async function withAccount(
	credentials: CodeBuddyCredentials,
	signal?: AbortSignal,
	fetcher?: RequestFetch,
): Promise<CodeBuddyCredentials> {
	try {
		const account = await tryHosts(
			[ACCOUNT_URL, credentials.authHost === CLI_URL ? CLI_URL : ACCOUNT_URL],
			host => fetchAccount(host, credentials, signal, fetcher),
			signal,
		);
		const userId = account.uid || account.id || credentials.userId;
		return {
			...credentials,
			userId,
			accountId: userId || credentials.accountId,
			email: account.email || credentials.email || account.nickname || account.label || account.name,
			orgName: account.enterpriseName || account.enterprise_name,
			orgId: account.enterpriseId || account.enterprise_id,
			department: account.departmentFullName || account.department_full_name || account.deptFullName,
		};
	} catch {
		signal?.throwIfAborted();
		// A failed profile lookup must not discard a newly issued refresh token.
		return credentials;
	}
}

export async function login(callbacks: OAuthLoginCallbacks): Promise<OAuthCredentials> {
	const { signal, fetch: fetcher } = callbacks;
	const { host, state, url } = await tryHosts(
		[CLI_URL, ACCOUNT_URL],
		async host => {
			const data = await requestData<{ state?: string; authUrl?: string; auth_url?: string; url?: string }>(
				`${host}/v2/plugin/auth/state?platform=CLI`,
				{
					method: "POST",
					headers: { ...PUBLIC_AUTH_HEADERS, "content-type": "application/json", "x-request-id": requestId() },
					body: "{}",
					signal,
				},
				fetcher,
			);
			if (!data.state) throw new Error("CodeBuddy response is missing the authorization state");
			const state = encodeURIComponent(data.state);
			const url = new URL(data.authUrl || data.auth_url || data.url || `/login?state=${state}`, host);
			if (url.protocol !== "https:") throw new Error("CodeBuddy returned a non-HTTPS authorization URL");
			return { host, state, url: url.href };
		},
		signal,
	);
	callbacks.onAuth({ url, instructions: "Complete CodeBuddy authorization in your browser." });
	callbacks.onProgress?.("Waiting for CodeBuddy authorization…");
	const token = await pollStage<Token>(
		`${host}/v2/plugin/auth/token?state=${state}`,
		{ headers: PUBLIC_AUTH_HEADERS },
		fetcher,
		signal,
		TOKEN_PENDING,
		data => Boolean(data.accessToken || data.access_token),
	);
	const access = token.accessToken || token.access_token || "";
	// Second login stage: the token can land while the account record is still pending.
	await pollStage<unknown>(
		`${host}/v2/plugin/login/account?state=${state}`,
		{
			headers: {
				...AUTH_HEADERS,
				authorization: `Bearer ${access}`,
				"x-domain": token.domain || DEFAULT_DOMAIN,
				// Identity is what this stage creates, so the CLI suppresses it here.
				"x-no-user-id": "true",
				"x-no-enterprise-id": "true",
				"x-no-department-info": "true",
				"x-no-tenant-id": "true",
			},
		},
		fetcher,
		signal,
		ACCOUNT_PENDING,
		// `requestData` rejects every non-success code, so any body it returns means the
		// record landed; its fields are re-read from /accounts.
		() => true,
	);
	const credentials = await withAccount({ ...tokenCredentials(token), authHost: host }, signal, fetcher);
	signal?.throwIfAborted();
	return { ...credentials, access: encodeAuth(credentials) };
}

const TOKEN_PENDING = 11217;
const ACCOUNT_PENDING = 12151;

/**
 * Poll one login stage until the gateway answers with usable data, retrying while it
 * reports `pending` or a transient failure. Deadline and cancellation surface as
 * CodeBuddy errors rather than raw `AbortError`s.
 */
async function pollStage<T>(
	url: string,
	init: RequestInit,
	fetcher: RequestFetch | undefined,
	signal: AbortSignal | undefined,
	pendingCode: number,
	done: (data: T) => boolean,
): Promise<T> {
	const timeout = AbortSignal.timeout(5 * 60_000);
	const pollSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
	try {
		for (;;) {
			pollSignal.throwIfAborted();
			let data: T;
			try {
				data = await requestData<T>(url, { ...init, signal: pollSignal }, fetcher);
			} catch (error) {
				pollSignal.throwIfAborted();
				if (error instanceof CodeBuddyError) {
					const retryable =
						error.code === pendingCode || error.status === 408 || error.status === 429 || error.status >= 500;
					if (!retryable) throw error;
				} else if (!(error instanceof TypeError) && !(error instanceof Error && error.name === "TimeoutError")) {
					throw error;
				}
				await sleep(1000, undefined, { signal: pollSignal });
				continue;
			}
			if (done(data)) return data;
			await sleep(1000, undefined, { signal: pollSignal });
		}
	} catch (error) {
		if (signal?.aborted) throw new Error("CodeBuddy authorization cancelled");
		if (timeout.aborted) throw new Error("CodeBuddy authorization timed out. Please try again");
		throw error;
	}
}

export async function refresh(stored: CodeBuddyCredentials, signal?: AbortSignal): Promise<OAuthCredentials> {
	const { access, userId, domain, orgId, department } = decodeOAuth(stored.access);
	const credentials = { ...stored, access, userId, domain, orgId, department };
	if (!credentials.refresh) throw new Error("CodeBuddy refresh token is missing");
	const firstHost = credentials.authHost === ACCOUNT_URL ? ACCOUNT_URL : CLI_URL;
	return tryHosts(
		[firstHost, CLI_URL, ACCOUNT_URL],
		async host => {
			const token = await requestData<Token>(`${host}/v2/plugin/auth/token/refresh`, {
				method: "POST",
				headers: {
					...AUTH_HEADERS,
					authorization: `Bearer ${credentials.access}`,
					"content-type": "application/json",
					"x-domain": credentials.domain || DEFAULT_DOMAIN,
					"x-user-id": credentials.userId || ANONYMOUS,
					"x-refresh-token": credentials.refresh,
					"x-auth-refresh-source": "plugin",
					"x-request-id": requestId(),
				},
				body: "{}",
				signal,
			});
			// `refreshToken(credentials)` hands over no callbacks, so unlike `login` this
			// profile lookup runs on the global fetch.
			const rotated = await withAccount({ ...tokenCredentials(token, credentials), authHost: host }, signal);
			return { ...rotated, access: encodeAuth(rotated) };
		},
		signal,
	);
}
