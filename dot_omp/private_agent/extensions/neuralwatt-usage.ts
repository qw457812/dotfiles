import type { UsageReport } from "@oh-my-pi/pi-ai";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

const provider = "neuralwatt";
const creditsLimitId = "neuralwatt:credits";
const statusKey = "neuralwatt-credits";
const USD = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function (omp: ExtensionAPI) {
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
