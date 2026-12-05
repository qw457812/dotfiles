import type { ProviderHeaders } from "@earendil-works/pi-ai";
import { CLI_BASE_URL, DEFAULT_DOMAIN, PRODUCT, USER_AGENT, VERSION } from "./constants.js";
import { type ChatModelConfig, type CodebuddyModel, toCodebuddyModel } from "./models.js";
import {
  ensureSuccess,
  enterpriseHeaders,
  readHeader,
  requestJson,
  resolveUserId,
} from "./utils.js";

const PRODUCT_CONFIG_URL = new URL("/v3/config", CLI_BASE_URL).toString();
const LIVE_MODELS_TIMEOUT_MS = 5000;
const EXCLUDED_MODEL_TAGS = new Set([
  "text-to-image",
  "image-to-image",
  "text-to-video",
  "image-to-video",
]);

/** pi-ai thinking levels, ascending. Mirrors pi-ai `EXTENDED_THINKING_LEVELS`. */
const PI_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

type ThinkingLevelMap = NonNullable<ChatModelConfig["thinkingLevelMap"]>;

type CodebuddyProductConfigResponse = {
  code?: number | string;
  msg?: string;
  data?: {
    models?: CodebuddyProductModel[];
    agents?: CodebuddyAgent[];
  };
};

type CodebuddyAgent = {
  name?: string;
  /** Model ids this agent exposes, in picker order. */
  models?: string[];
  tags?: string[];
  modelTags?: string[];
};

type CodebuddyReasoningConfig = {
  /** Whether the gateway lets this model run with thinking turned off. */
  canDisableThinking?: boolean;
  /** Authoritative per-model `reasoning_effort` allowlist. */
  supportedEfforts?: string[];
};

type CodebuddyProductModel = {
  id?: string;
  name?: string;
  credits?: string;
  tags?: string[];
  supportsToolCall?: boolean;
  supportsImages?: boolean;
  supportsReasoning?: boolean;
  onlyReasoning?: boolean;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  canDisableThinking?: boolean;
  reasoning?: CodebuddyReasoningConfig;
};

interface FetchLiveModelsOptions {
  accessToken: string;
  modelHeaders?: ProviderHeaders;
  signal?: AbortSignal;
}

function buildProductConfigHeaders(
  accessToken: string,
  modelHeaders?: ProviderHeaders,
): Record<string, string> {
  const userId = resolveUserId(modelHeaders, accessToken);
  const domain = readHeader(modelHeaders, "X-Domain") || DEFAULT_DOMAIN;
  const enterpriseId = readHeader(modelHeaders, "X-Enterprise-Id");
  const department = readHeader(modelHeaders, "X-Department-Info");

  return {
    Authorization: `Bearer ${accessToken}`,
    "X-User-Id": userId,
    "X-Domain": domain,
    ...enterpriseHeaders({ enterpriseId, department }),
    "X-IDE-Type": "CLI",
    "X-IDE-Name": "CLI",
    "X-IDE-Version": VERSION,
    // The CLI sends no X-Agent-Runtime on /v3/config, unlike on chat requests. It also
    // never writes X-Product-Version (`PRODUCT_VERSION_HEADER`, `writeCount: 0` in the
    // installed bundle) on any route, so it is omitted here too.
    "X-Product": PRODUCT,
    "X-Requested-With": "XMLHttpRequest",
    "User-Agent": USER_AGENT,
    Connection: "close",
  };
}

function isLiveChatModel(
  model: CodebuddyProductModel,
): model is Required<Pick<CodebuddyProductModel, "id" | "name">> & CodebuddyProductModel {
  if (!model.id || !model.name) return false;
  if (model.supportsToolCall === false) return false;
  const tags = model.tags ?? [];
  return !tags.some((tag) => EXCLUDED_MODEL_TAGS.has(tag));
}

/**
 * Ids of the agent whose model list the official CodeBuddy CLI exposes. The agent is
 * named `cli`; `craft` is only a tag, so fall back to tags and then to any agent with models.
 * Returns [] when there is no allowlist, which callers read as "do not scope".
 */
function resolveAgentModelIds(agents: CodebuddyAgent[] | undefined): string[] {
  if (!Array.isArray(agents) || agents.length === 0) return [];
  const hasModels = (agent: CodebuddyAgent | undefined): agent is CodebuddyAgent =>
    Boolean(agent?.models?.length);
  const byName = (name: string) => agents.find((a) => a.name === name && a.models?.length);
  const byTag = (tag: string) =>
    agents.find((a) => a.models?.length && (a.tags ?? []).includes(tag));

  const agent =
    byName("cli") ??
    byName("craft") ??
    byTag("model:craft") ??
    byTag("default") ??
    agents.find(hasModels);
  return agent?.models ?? [];
}

/**
 * pi-ai `thinkingLevelMap`: a `null` entry marks a level unsupported, an absent one
 * leaves it supported under its own name, and `xhigh`/`max` exist only when named.
 *
 * Only levels the gateway declared in `supportedEfforts` are advertised; guessing
 * broader ones would contradict the vendor's own statement of model capability.
 *
 * A disableable model maps `off` to the literal `"none"`: the product gateway reads the
 * off-switch off `reasoning_effort` and ignores a `thinking: { type: "disabled" }` body,
 * because it skips the compatibility translator that would emit one.
 */
function buildThinkingLevelMap(model: CodebuddyProductModel): ThinkingLevelMap | undefined {
  const supported = (model.reasoning?.supportedEfforts ?? []).filter(
    (effort) => typeof effort === "string" && effort.length > 0,
  );
  const canDisable = model.onlyReasoning
    ? false
    : (model.canDisableThinking ?? model.reasoning?.canDisableThinking);

  // No allowlist: leave pi-ai's defaults; omitting `off` keeps thinking disableable.
  if (supported.length === 0) {
    return canDisable === false ? { off: null } : { off: "none" };
  }

  const map: ThinkingLevelMap = { off: canDisable === false ? null : "none" };
  for (const level of PI_THINKING_LEVELS) {
    if (level === "off") continue;
    map[level] = supported.includes(level) ? level : null;
  }
  return map;
}

function toLiveModel(
  model: Required<Pick<CodebuddyProductModel, "id" | "name">> & CodebuddyProductModel,
): CodebuddyModel {
  const reasoning = Boolean(model.supportsReasoning);
  const credits = model.credits?.trim();
  const config: ChatModelConfig = {
    id: model.id,
    name: credits ? `${model.name} (${credits})` : model.name,
    reasoning,
    thinkingLevelMap: reasoning ? buildThinkingLevelMap(model) : undefined,
    input: model.supportsImages ? ["text", "image"] : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: model.maxInputTokens ?? 200000,
    maxTokens: model.maxOutputTokens ?? 32000,
    compat: {
      supportsDeveloperRole: false,
      supportsReasoningEffort: true,
      maxTokensField: "max_tokens",
      thinkingFormat: "openai",
    },
  };
  return toCodebuddyModel(config);
}

export async function fetchLiveModels({
  accessToken,
  modelHeaders,
  signal,
}: FetchLiveModelsOptions): Promise<CodebuddyModel[]> {
  const payload = await requestJson<CodebuddyProductConfigResponse>(PRODUCT_CONFIG_URL, {
    headers: buildProductConfigHeaders(accessToken, modelHeaders),
    signal: signal
      ? AbortSignal.any([AbortSignal.timeout(LIVE_MODELS_TIMEOUT_MS), signal])
      : AbortSignal.timeout(LIVE_MODELS_TIMEOUT_MS),
  });

  ensureSuccess(payload, "Failed to fetch CodeBuddy live models");
  const models = payload.data?.models;
  if (!Array.isArray(models)) {
    throw new Error("CodeBuddy model response is missing models");
  }

  const chatModels = models.filter(isLiveChatModel);

  // Keep the agent's declared order; fall back to the full catalogue if it resolves to nothing.
  const available = new Map(chatModels.map((model) => [model.id, model]));
  const scoped: typeof chatModels = [];
  const seen = new Set<string>();
  for (const id of resolveAgentModelIds(payload.data?.agents)) {
    const model = available.get(id);
    if (!model || seen.has(id)) continue;
    seen.add(id);
    scoped.push(model);
  }

  const providerModels = (scoped.length > 0 ? scoped : chatModels).map(toLiveModel);
  if (providerModels.length === 0) {
    throw new Error("CodeBuddy returned no supported chat models");
  }
  return providerModels;
}
