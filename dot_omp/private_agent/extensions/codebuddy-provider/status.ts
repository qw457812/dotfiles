import type { UsageReport } from "@oh-my-pi/pi-ai";
import type { ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import {
	limitMatchesActiveAccount,
	reportMatchesActiveAccount,
	sessionActiveAccount,
} from "@oh-my-pi/pi-coding-agent/slash-commands/helpers/active-oauth-account";
import { formatDuration } from "@oh-my-pi/pi-utils";
import { codebuddyUsage } from "./usage.js";

const CREDITS = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 2 });
const DAY_MS = 86_400_000;

export function startCodeBuddyStatus(ctx: ExtensionContext): void {
	if (ctx.mode !== "tui" || ctx.agent.kind !== "main") return;
	const { modelRegistry } = ctx;
	const provider = codebuddyUsage.id;
	let reports: UsageReport[] | null = null;
	let nextFetch = 0;
	let fetching = false;
	let displayed: string | undefined;

	// OMP has no extension-facing model-change event, and its native usage segment ignores billing cycles.
	ctx.setInterval(async () => {
		const active = ctx.model?.provider === provider;
		const now = Date.now();
		let text: string | undefined;
		if (active && reports?.length) {
			const identity = sessionActiveAccount(modelRegistry.authStorage, provider, ctx.sessionManager.getSessionId());
			const report = identity
				? reports.find(report => reportMatchesActiveAccount(report, identity))
				: reports.length === 1
					? reports[0]
					: undefined;
			const limit = report?.limits.find(limit => !identity || limitMatchesActiveAccount(report, limit, identity));
			if (limit?.amount.used !== undefined && limit.amount.limit !== undefined) {
				const resetMs = (limit.window?.resetsAt ?? now) - now;
				const reset =
					resetMs >= DAY_MS ? `${Math.floor(resetMs / DAY_MS)}d` : resetMs > 0 ? formatDuration(resetMs) : "";
				const used = ctx.ui.theme.fg("accent", CREDITS.format(limit.amount.used));
				const suffix = `/${CREDITS.format(limit.amount.limit)}${reset ? ` ${reset}` : ""}`;
				text = used + ctx.ui.theme.fg("dim", suffix);
			}
		}
		if (text !== displayed) {
			displayed = text;
			ctx.ui.setStatus("codebuddy-usage", text);
		}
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
}
