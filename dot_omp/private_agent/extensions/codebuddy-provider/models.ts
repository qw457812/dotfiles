import type { ProviderModelConfig } from "@oh-my-pi/pi-coding-agent";
import { CLI_HEADERS, CLI_URL, decodeAuth, identityHeaders, requestData } from "./auth.js";

type Effort = NonNullable<ProviderModelConfig["thinking"]>["efforts"][number];
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"] as readonly Effort[];
const DEFAULT_EFFORTS = EFFORTS.slice(0, 4);
const EXCLUDED_TAGS = { "text-to-image": true, "image-to-image": true, "text-to-video": true, "image-to-video": true };

type ProductModel = {
	id?: string;
	name?: string;
	credits?: string;
	tags?: string[];
	supportsToolCall?: boolean;
	supportsImages?: boolean;
	supportsReasoning?: boolean;
	onlyReasoning?: boolean;
	canDisableThinking?: boolean;
	maxInputTokens?: number;
	maxOutputTokens?: number;
	reasoning?: { canDisableThinking?: boolean; supportedEfforts?: string[]; defaultEffort?: string };
};
type ProductAgent = { name?: string; tags?: string[]; models?: string[] };

function model(
	id: string,
	name: string,
	contextWindow: number,
	maxTokens: number,
	images: boolean,
	reasoning: boolean,
	requiresEffort: boolean,
	efforts: readonly Effort[],
	defaultLevel: Effort | undefined,
): ProviderModelConfig {
	return {
		id,
		name,
		contextWindow,
		maxTokens,
		input: images ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		reasoning,
		thinking: reasoning
			? { mode: "effort", efforts, requiresEffort, ...(defaultLevel ? { defaultLevel } : {}) }
			: undefined,
		compat: {
			supportsDeveloperRole: false,
			supportsReasoningEffort: true,
			// `lowest-effort` would send the lowest tier for a thinking-off request; the
			// gateway reads the off-switch off `reasoning_effort: "none"`.
			thinkingFormat: "openai",
			reasoningDisableMode: "none-effort",
			maxTokensField: "max_tokens",
			stripImageInput: false,
		},
	};
}

export async function fetchDynamicModels(key: string | undefined): Promise<ProviderModelConfig[]> {
	if (!key) return [];
	const auth = decodeAuth(key);
	const { models, agents } = await requestData<{ models?: ProductModel[]; agents?: ProductAgent[] }>(
		`${CLI_URL}/v3/config`,
		{
			headers: { ...CLI_HEADERS, ...identityHeaders(auth), authorization: `Bearer ${auth.access}` },
		},
		undefined,
		5000,
	);
	if (!Array.isArray(models)) throw new Error("CodeBuddy config response is missing models");
	const chat = new Map<string, ProviderModelConfig>();
	for (const entry of models) {
		if (
			!entry.id ||
			!entry.name ||
			entry.supportsToolCall === false ||
			entry.tags?.some(tag => Object.hasOwn(EXCLUDED_TAGS, tag))
		) {
			continue;
		}
		const credits = entry.credits?.trim();
		const supported = entry.reasoning?.supportedEfforts;
		const efforts = supported?.length ? EFFORTS.filter(effort => supported.includes(effort)) : DEFAULT_EFFORTS;
		// OMP clamps a thinking-off request on a reasoning-only model up to this level.
		const declared = entry.reasoning?.defaultEffort;
		const defaultLevel = efforts.find(effort => effort === declared);
		chat.set(
			entry.id,
			model(
				entry.id,
				credits ? `${entry.name} (${credits})` : entry.name,
				entry.maxInputTokens ?? 200_000,
				entry.maxOutputTokens ?? 32_000,
				Boolean(entry.supportsImages),
				Boolean(entry.supportsReasoning || entry.onlyReasoning),
				entry.onlyReasoning || (entry.canDisableThinking ?? entry.reasoning?.canDisableThinking) === false,
				efforts.length ? efforts : DEFAULT_EFFORTS,
				defaultLevel,
			),
		);
	}
	if (!chat.size) throw new Error("CodeBuddy returned no supported chat models");
	const withModels = agents?.filter(agent => agent.models?.length);
	const cli =
		withModels?.find(agent => agent.name === "cli") ??
		withModels?.find(agent => agent.name === "craft") ??
		withModels?.find(agent => agent.tags?.includes("model:craft")) ??
		withModels?.find(agent => agent.tags?.includes("default")) ??
		withModels?.[0];
	const scoped = [...new Set(cli?.models)].flatMap(id => chat.get(id) ?? []);
	return scoped.length ? scoped : [...chat.values()];
}
