import type { UsageProvider } from "@oh-my-pi/pi-ai";
import {
	buildUsageAmount,
	parseIsoTimestamp,
	throwOnUsageAuthFailure,
	usageStatus,
} from "@oh-my-pi/pi-ai/usage/shared";
import { CLI_URL, decodeAuth, decodeOAuth } from "./auth.js";

const USAGE_URL = "https://www.codebuddy.cn/v2/billing/meter/get-enterprise-user-usage";
const WINDOW_ID = "cycle";

interface CodeBuddyQuota {
	code: number | string;
	data?: { credit: number; limitNum: number; cycleResetTime?: string };
}

export const codebuddyUsage = {
	id: "codebuddy",
	cacheVersion: 2,
	async fetchUsage({ provider, baseUrl, credential, signal }, { fetch, logger }) {
		// A custom gateway may supply its own credential, which must not be sent to CodeBuddy.
		if (baseUrl && (!URL.canParse(baseUrl) || new URL(baseUrl).origin !== CLI_URL)) return null;
		const key = credential.type === "oauth" ? credential.accessToken : credential.apiKey;
		if (!key) return null;
		const { access, orgId, userId } = credential.type === "oauth" ? decodeOAuth(key) : decodeAuth(key);
		const response = await fetch(USAGE_URL, {
			method: "POST",
			redirect: "error",
			signal,
			headers: {
				authorization: `Bearer ${access}`,
				"content-type": "application/json",
				...(orgId ? { "x-enterprise-id": orgId } : {}),
			},
			body: "{}",
		});
		if (!response.ok) {
			throwOnUsageAuthFailure(response, "CodeBuddy");
			logger?.warn("CodeBuddy quota request failed", { provider, status: response.status });
			return null;
		}
		const quota = (await response.json()) as CodeBuddyQuota | null;
		if (!quota?.data || Number(quota.code) !== 0) return null;
		const { credit: used, limitNum: limit, cycleResetTime } = quota.data;
		if (!Number.isFinite(used) || used < 0 || !Number.isFinite(limit) || limit <= 0) return null;
		const resetsAt =
			typeof cycleResetTime === "string" ? parseIsoTimestamp(cycleResetTime.replace(" ", "T")) : undefined;
		const accountId = credential.accountId || userId;
		const amount = buildUsageAmount({ used, limit, remaining: Math.max(0, limit - used), unit: "credits" });
		return {
			provider,
			fetchedAt: Date.now(),
			limits: [
				{
					id: `${provider}:credits`,
					label: "Credits",
					scope: {
						provider,
						...(accountId ? { accountId } : {}),
						...(orgId ? { orgId } : {}),
						windowId: WINDOW_ID,
						shared: true,
					},
					window: { id: WINDOW_ID, label: "Billing cycle", ...(resetsAt !== undefined ? { resetsAt } : {}) },
					amount,
					status: usageStatus(amount.usedFraction),
				},
			],
		};
	},
} satisfies UsageProvider;
