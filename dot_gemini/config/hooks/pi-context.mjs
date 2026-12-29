import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

function readJsonObjectIfExists(filePath, label) {
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid ${label}: expected a JSON object`);
  }
  return parsed;
}

const contextFile = process.env.PI_AGY_CONTEXT_FILE;
if (!contextFile) {
  process.stdout.write("{}");
  process.exit(0);
}

const rawInput = readFileSync(0, "utf8").trim();
const payload = rawInput ? JSON.parse(rawInput) : {};
if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
  throw new Error("Invalid hook payload: expected a JSON object");
}
if (typeof payload.invocationNum === "number" && payload.invocationNum !== 0) {
  process.stdout.write("{}");
  process.exit(0);
}

const entries = readJsonObjectIfExists(contextFile, "context file");
if (entries === undefined) {
  process.stdout.write("{}");
  process.exit(0);
}

const convId = typeof payload.conversationId === "string" ? payload.conversationId : "";
const statePath =
  convId && typeof payload.artifactDirectoryPath === "string" && payload.artifactDirectoryPath
    ? join(payload.artifactDirectoryPath, "scratch", ".pi-context-hash.json")
    : undefined;

const state = statePath ? (readJsonObjectIfExists(statePath, "context hash state") ?? {}) : {};

const rawConvState = state[convId];
if (
  rawConvState !== undefined &&
  (!rawConvState ||
    typeof rawConvState !== "object" ||
    Array.isArray(rawConvState) ||
    Object.values(rawConvState).some((hash) => typeof hash !== "string"))
) {
  throw new Error(`Invalid context hash state for conversation "${convId}"`);
}

const prevHashes = rawConvState ? { ...rawConvState } : {};
const nextHashes = { ...prevHashes };
const injectSteps = [];

for (const [key, value] of Object.entries(entries)) {
  if (typeof value !== "string") {
    throw new Error(`Invalid context entry "${key}": expected a string`);
  }
  const content = value.trim();
  if (!content) continue;

  const hash = createHash("sha256").update(content).digest("hex");
  if (prevHashes[key] === hash) continue;

  nextHashes[key] = hash;
  injectSteps.push({
    systemMessage: {
      systemMessage: content,
    },
  });
}

if (injectSteps.length === 0) {
  process.stdout.write("{}");
  process.exit(0);
}

if (statePath) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify({ ...state, [convId]: nextHashes }), "utf8");
}

process.stdout.write(JSON.stringify({ injectSteps }));
