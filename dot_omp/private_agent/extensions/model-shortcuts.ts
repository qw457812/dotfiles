/**
 * model-shortcuts.ts - quick model switch commands
 *
 *   /<alias> [level]  e.g. /sol high
 *
 * The requested level is applied after `setModel`, so it wins over whatever the
 * model switch itself resolved. Without an argument, a max-level provider's model
 * lands on its top effort.
 */
import type { Effort, Model } from "@oh-my-pi/pi-ai";
import { ThinkingLevel } from "@oh-my-pi/pi-agent-core";
import type { AutocompleteItem } from "@oh-my-pi/pi-coding-agent/autocomplete/autocomplete";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@oh-my-pi/pi-coding-agent";

type ModelTarget = { provider: string; id: string };

const ALIASES: Record<string, ModelTarget | readonly ModelTarget[]> = {
	astra: { provider: "openai-codex", id: "gpt-6.2-astra" },
	sol: { provider: "openai-codex", id: "gpt-6.2-sol" },
	terra: { provider: "openai-codex", id: "gpt-6.1-terra" },
	luna: { provider: "openai-codex", id: "gpt-6-luna" },
	glm: [
		{ provider: "codebuddy", id: "glm-5.3" },
		{ provider: "commandcode", id: "zai-org/GLM-5.3" },
		{ provider: "neuralwatt", id: "glm-5.3" },
	],
	ds: [
		{ provider: "neuralwatt", id: "deepseek-v4.1-flash" },
		{ provider: "codebuddy", id: "deepseek-v4.1-flash" },
		{ provider: "commandcode", id: "deepseek/deepseek-v4.1-flash" },
		{ provider: "coralbricks", id: "deepseek-v4.1-flash-fast" },
	],
	mimo: [
		{ provider: "commandcode", id: "xiaomi/mimo-v2.6-pro" },
		{ provider: "neuralwatt", id: "mimo-v2.6-pro" },
		{ provider: "xiaomi", id: "mimo-v2.6-pro" },
	],
	minimax: { provider: "codebuddy", id: "minimax-m4" },
	kimi: [
		{ provider: "commandcode", id: "moonshotai/Kimi-K3.1-Pro" },
		{ provider: "neuralwatt", id: "kimi-k3.1-pro" },
	],
	ember: { provider: "commandcode", id: "meta/muse-ember" },
	flex: { provider: "neuralwatt", id: "kimi-k3.1-pro-flex" },
};

/** Efforts, least to most intensive; `ThinkingLevel` also carries `off` and `inherit`. */
const EFFORT_LEVELS: readonly Effort[] = [
	ThinkingLevel.Minimal,
	ThinkingLevel.Low,
	ThinkingLevel.Medium,
	ThinkingLevel.High,
	ThinkingLevel.XHigh,
	ThinkingLevel.Max,
];

const ALL_LEVELS: readonly ThinkingLevel[] = [ThinkingLevel.Off, ...EFFORT_LEVELS];

function label(target: ModelTarget): string {
	return `${target.provider}/${target.id}`;
}

async function selectModel(
	ctx: ExtensionCommandContext,
	alias: string,
	targets: readonly ModelTarget[],
): Promise<ModelTarget | undefined> {
	if (targets.length === 1) return targets[0];

	const selected = await ctx.ui.select(
		`Select /${alias} model`,
		targets.map(target => label(target)),
	);
	return targets.find(target => label(target) === selected);
}

async function switchModel(omp: ExtensionAPI, ctx: ExtensionCommandContext, target: ModelTarget, args: string) {
	const name = label(target);
	const model = ctx.modelRegistry.find(target.provider, target.id);
	if (!model) {
		ctx.ui.notify(`Model not found: ${name}`, "error");
		return;
	}

	const arg = args.trim();
	const level = arg ? (arg as ThinkingLevel) : undefined;
	if (level && !ALL_LEVELS.includes(level)) {
		ctx.ui.notify(`Invalid thinking level "${arg}". Valid: ${ALL_LEVELS.join(", ")}`, "error");
		return;
	}

	if (!(await omp.setModel(model))) {
		ctx.ui.notify(`No API key for ${name}`, "error");
		return;
	}

	if (!level) {
		const raised = applyMaxLevelDefault(omp, model);
		const effective = omp.getThinkingLevel();
		ctx.ui.notify(`Switched to ${name}${raised && effective ? ` (${effective})` : ""}`, "info");
		return;
	}

	omp.setThinkingLevel(level);
	const effective = omp.getThinkingLevel();
	const suffix = effective === level ? level : `${level} -> ${effective ?? "off"}, clamped`;
	ctx.ui.notify(`Switched to ${name} (${suffix})`, "info");
}

/** Providers whose models land on their top effort when a `/<alias>` switches to them. */
const MAX_LEVEL_PROVIDERS: Record<string, true> = {
	commandcode: true,
	zai: true,
	deepseek: true,
	xiaomi: true,
	neuralwatt: true,
	synthetic: true,
	codebuddy: true,
	coralbricks: true,
	"charm-hyper": true,
};

function topLevel(model: Model): ThinkingLevel | undefined {
	const efforts: readonly Effort[] = model.reasoning ? (model.thinking?.efforts ?? []) : [];
	return EFFORT_LEVELS.filter(level => efforts.includes(level)).at(-1);
}

/**
 * Scoped to this extension's own switches; no event covers the model picker or
 * cycling. An explicit level argument skips this, and a manual `/effort` holds
 * until the next `/<alias>`.
 */
function applyMaxLevelDefault(omp: ExtensionAPI, model: Model): boolean {
	if (!MAX_LEVEL_PROVIDERS[model.provider]) return false;
	const top = topLevel(model);
	if (top === undefined || omp.getThinkingLevel() === top) return false;
	omp.setThinkingLevel(top);
	return true;
}

function supportedLevels(modelRegistry: ExtensionContext["modelRegistry"], targets: readonly ModelTarget[]) {
	const levels = new Set<ThinkingLevel>();
	for (const target of targets) {
		const model: Model | undefined = modelRegistry.find(target.provider, target.id);
		if (!model?.reasoning) continue;
		for (const effort of model.thinking?.efforts ?? []) levels.add(effort);
		levels.add(ThinkingLevel.Off);
	}
	return levels.size > 0 ? levels : new Set<ThinkingLevel>(ALL_LEVELS);
}

function getThinkingLevelCompletions(
	modelRegistry: ExtensionContext["modelRegistry"],
	targets: readonly ModelTarget[],
	prefix: string,
): AutocompleteItem[] | null {
	const levels = supportedLevels(modelRegistry, targets);
	const typed = prefix.trimStart();
	const completions = ALL_LEVELS.filter(level => levels.has(level) && level.startsWith(typed));
	if (completions.length === 0) return null;
	return completions.map(level => ({ value: level, label: level }));
}

export default function (omp: ExtensionAPI) {
	let modelRegistry: ExtensionContext["modelRegistry"] | undefined;
	omp.on("session_start", (_event, ctx) => {
		modelRegistry = ctx.modelRegistry;
	});

	for (const [alias, configured] of Object.entries(ALIASES)) {
		const targets: readonly ModelTarget[] = "provider" in configured ? [configured] : configured;
		const labels = targets.map(label);
		omp.registerCommand(alias, {
			description:
				targets.length === 1 ? `Switch to ${labels[0]} [level]` : `Select model (${labels.join(", ")}) [level]`,
			getArgumentCompletions: prefix =>
				modelRegistry ? getThinkingLevelCompletions(modelRegistry, targets, prefix) : null,
			handler: async (args, ctx) => {
				const target = await selectModel(ctx, alias, targets);
				if (target) await switchModel(omp, ctx, target, args);
			},
		});
	}
}
