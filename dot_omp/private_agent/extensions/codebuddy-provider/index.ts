import type { Model } from "@oh-my-pi/pi-ai";
import { type OpenAICompletionsOptions, streamOpenAICompletions } from "@oh-my-pi/pi-ai/providers/openai-completions";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { CLI_HEADERS, CLI_URL, decodeAuth, identityHeaders, login, refresh, requestId } from "./auth.js";
import { fetchDynamicModels } from "./models.js";
import { startCodeBuddyStatus } from "./status.js";
import { codebuddyUsage } from "./usage.js";

const PROVIDER = codebuddyUsage.id;
const CREDITS = /\((x(\d+(?:\.\d+)?))(?: credits)?\)$/;
const CATALOG_REFRESH_INTERVAL_MS = 60_000;

export default function (omp: ExtensionAPI) {
	const conversations = new Map<string, string>();
	let catalogRefresh: Promise<void> | undefined;
	let nextCatalogRefresh = 0;

	function refreshCatalog({ modelRegistry }: ExtensionContext) {
		if (catalogRefresh) return catalogRefresh;
		if (Date.now() < nextCatalogRefresh || !modelRegistry.authStorage.keys.source(PROVIDER)) return;
		// OMP's 24-hour startup cache is a fallback, not a current account allowlist.
		catalogRefresh = modelRegistry.refreshDiscoverableProviders([PROVIDER], "online").finally(() => {
			nextCatalogRefresh = Date.now() + CATALOG_REFRESH_INTERVAL_MS;
			catalogRefresh = undefined;
		});
		return catalogRefresh;
	}

	function conversationId(sessionId: string | undefined): string {
		if (!sessionId) return requestId();
		const previous = conversations.get(sessionId);
		if (previous) return previous;
		const id = requestId();
		conversations.set(sessionId, id);
		if (conversations.size > 100) {
			const oldest = conversations.keys().next();
			if (!oldest.done) conversations.delete(oldest.value);
		}
		return id;
	}

	omp.registerProvider(PROVIDER, {
		baseUrl: `${CLI_URL}/v2`,
		api: "openai-completions",
		// OMP can treat an unset config key reference as a literal credential.
		apiKey: process.env.CODEBUDDY_AUTH_TOKEN ? "CODEBUDDY_AUTH_TOKEN" : undefined,
		oauth: { name: "CodeBuddy CN", login, refreshToken: refresh },
		usage: codebuddyUsage,
		fetchDynamicModels,
		stream(model, context, streamOptions) {
			const options = streamOptions as OpenAICompletionsOptions;
			if (!options.apiKey) throw new Error("CodeBuddy credentials are missing. Run /login codebuddy.");
			const auth = decodeAuth(options.apiKey);
			const messageId = requestId();
			const headers = {
				...CLI_HEADERS,
				...identityHeaders(auth),
				"x-agent-runtime": "other",
				"x-conversation-id": conversationId(options.sessionId),
				"x-conversation-request-id": requestId(),
				"x-conversation-message-id": messageId,
				"x-request-id": messageId,
				"x-agent-intent": "craft",
				"x-agent-type": "main",
			};
			return streamOpenAICompletions(model as Model<"openai-completions">, context, {
				...options,
				apiKey: auth.access,
				headers: { ...headers, ...options.headers },
				onPayload(payload, wireModel, signal) {
					if (model.reasoning) {
						// The gateway expects both the DeepSeek toggle and the selected effort.
						const body = payload as Record<string, unknown>;
						const effort = options.disableReasoning ? undefined : options.reasoning;
						if (effort) {
							body.thinking = { type: "enabled" };
							body.reasoning_effort = model.thinking?.effortMap?.[effort] ?? effort;
						} else {
							delete body.reasoning_effort;
							if (!model.thinking?.requiresEffort) body.thinking = { type: "disabled" };
						}
					}
					return options.onPayload?.(payload, wireModel, signal);
				},
			});
		},
	});

	function clearConversation(_: unknown, ctx: { sessionManager: { getSessionId(): string } }) {
		conversations.delete(ctx.sessionManager.getSessionId());
	}
	omp.on("session_start", (_event, ctx) => {
		startCodeBuddyStatus(ctx);
		if (ctx.mode === "tui" && ctx.agent.kind === "main") ctx.setTimeout(() => refreshCatalog(ctx), 0);
	});
	omp.on("session_compact", clearConversation);
	omp.on("session_shutdown", clearConversation);
	omp.on("session_clear", clearConversation);

	omp.registerCommand("codebuddy-models", {
		description: "Select a CodeBuddy model by credit multiplier (lowest first)",
		async handler(_args, ctx) {
			if (!ctx.hasUI) return;
			await refreshCatalog(ctx);
			const choices = ctx.models
				.list()
				.filter(model => model.provider === PROVIDER && model.api === "openai-completions")
				.map(model => {
					const credits = CREDITS.exec(model.name);
					return {
						model,
						rate: credits ? Number(credits[2]) : Infinity,
						label: `${model.id}  ${credits?.[1] ?? "credits unknown"}`,
					};
				})
				.sort((a, b) => a.rate - b.rate || a.model.id.localeCompare(b.model.id));
			if (!choices.length) {
				ctx.ui.notify("No CodeBuddy models available. Run /login codebuddy.", "warning");
				return;
			}
			const selected = await ctx.ui.select(
				"CodeBuddy models (lowest credits first)",
				choices.map(choice => choice.label),
			);
			const choice = choices.find(option => option.label === selected);
			if (!choice) return;
			if (await omp.setModel(choice.model)) {
				ctx.ui.notify(`Switched to ${PROVIDER}/${choice.model.id}`, "info");
			} else {
				ctx.ui.notify("CodeBuddy credentials are unavailable. Run /login codebuddy.", "error");
			}
		},
	});
}
