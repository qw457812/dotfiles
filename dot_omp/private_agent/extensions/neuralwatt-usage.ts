import type { UsageLimit, UsageReport } from "@oh-my-pi/pi-ai";
import { throwOnUsageAuthFailure } from "@oh-my-pi/pi-ai/usage/shared";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

interface NeuralwattQuota {
	balance?: { credits_used_usd: number; total_credits_usd: number };
	daily_free_energy?: { kwh_used: number; kwh_included: number; reset_at: string } | null;
}

const provider = "neuralwatt";
const creditsLimitId = "neuralwatt:usd-credits";
const statusKey = "neuralwatt-credits";
const USD = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function (omp: ExtensionAPI) {
	omp.registerProvider(provider, {
		usage: {
			id: provider,
			cacheVersion: 4,
			async fetchUsage({ baseUrl, credential, signal }, { fetch, logger }) {
				if (!baseUrl || !credential.apiKey) return null;
				const url = new URL(baseUrl);
				url.pathname = `${url.pathname.replace(/\/+$/, "")}/quota`;
				const response = await fetch(url, {
					headers: { Authorization: `Bearer ${credential.apiKey}` },
					signal,
				});
				if (!response.ok) {
					throwOnUsageAuthFailure(response, "Neuralwatt");
					logger?.warn("Neuralwatt quota request failed", { provider, status: response.status });
					return null;
				}
				const quota = (await response.json()) as NeuralwattQuota | null;
				const limits: UsageLimit[] = [];
				const daily = quota?.daily_free_energy;
				if (
					daily &&
					Number.isFinite(daily.kwh_used) &&
					Number.isFinite(daily.kwh_included) &&
					daily.kwh_included > 0
				) {
					const resetsAt = Date.parse(daily.reset_at);
					const usedWh = daily.kwh_used * 1000;
					const limitWh = daily.kwh_included * 1000;
					limits.push({
						id: "neuralwatt:free-energy:daily",
						label: "Daily free energy (account promo)",
						scope: { provider, windowId: "daily", shared: true },
						window: { id: "daily", label: "Daily", resetsAt: Number.isFinite(resetsAt) ? resetsAt : undefined },
						amount: {
							used: usedWh,
							limit: limitWh,
							usedFraction: daily.kwh_used / daily.kwh_included,
							unit: "unknown",
						},
						status: daily.kwh_used >= daily.kwh_included ? "warning" : undefined,
						notes: [`${usedWh.toFixed(1)} / ${limitWh.toFixed(1)} Wh`],
					});
				}
				const balance = quota?.balance;
				if (
					balance &&
					Number.isFinite(balance.credits_used_usd) &&
					Number.isFinite(balance.total_credits_usd) &&
					balance.total_credits_usd > 0
				) {
					limits.push({
						id: creditsLimitId,
						label: "USD credits",
						scope: { provider, shared: true },
						amount: { used: balance.credits_used_usd, limit: balance.total_credits_usd, unit: "usd" },
					});
				}
				return limits.length ? { provider, fetchedAt: Date.now(), limits } : null;
			},
		},
	});

	omp.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui" || ctx.agent.kind !== "main") return;
		const { modelRegistry } = ctx;
		let reports: UsageReport[] | null = null;
		let nextFetch = 0;
		let fetching = false;
		let displayed: string | undefined;

		// OMP has no extension-facing model-change event; a 1s poll keeps showing/hiding in step
		// with model switches, while the reports themselves stay on OMP's own cache.
		ctx.setInterval(async () => {
			const active = ctx.model?.provider === provider;
			let text: string | undefined;
			if (active && reports?.length) {
				const amount = reports
					.filter(report => report.provider === provider)
					.flatMap(report => report.limits)
					.find(limit => limit.id === creditsLimitId)?.amount;
				if (amount?.limit !== undefined && amount.limit > 0) {
					text =
						ctx.ui.theme.fg("accent", `$${USD.format(amount.used ?? 0)}`) +
						ctx.ui.theme.fg("dim", `/$${USD.format(amount.limit)}`);
				}
			}
			if (text !== displayed) {
				displayed = text;
				ctx.ui.setStatus(statusKey, text);
			}
			const now = Date.now();
			if (!active || fetching || now < nextFetch) return;
			fetching = true;
			nextFetch = now + 60_000;
			try {
				reports = await modelRegistry.authStorage.usage.reports({
					provider,
					baseUrlResolver: id => modelRegistry.getProviderBaseUrl(id),
				});
			} finally {
				fetching = false;
			}
		}, 1000);
	});
}
