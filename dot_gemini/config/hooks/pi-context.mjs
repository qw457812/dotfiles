import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const SOURCES = [
  { key: "codemode", env: "PI_AGY_CODEMODE_FILE" },
  { key: "agentsLocal", env: "PI_AGY_AGENTS_LOCAL_FILE" },
];

const activeSources = SOURCES.map((source) => ({
  key: source.key,
  file: process.env[source.env],
})).filter((source) => Boolean(source.file));

if (activeSources.length === 0) {
  process.stdout.write("{}");
  process.exit(0);
}

try {
  const rawInput = readFileSync(0, "utf8").trim();
  const payload = rawInput ? JSON.parse(rawInput) : {};
  if (typeof payload.invocationNum === "number" && payload.invocationNum !== 0) {
    process.stdout.write("{}");
    process.exit(0);
  }

  const convId = typeof payload.conversationId === "string" ? payload.conversationId : "";
  const statePath =
    convId && typeof payload.artifactDirectoryPath === "string" && payload.artifactDirectoryPath
      ? join(payload.artifactDirectoryPath, "scratch", ".pi-context-hash.json")
      : undefined;

  let state = {};
  if (statePath) {
    try {
      const parsed = JSON.parse(readFileSync(statePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        state = parsed;
      }
    } catch {
      state = {};
    }
  }

  const rawConvState = state[convId];
  const prevHashes =
    rawConvState && typeof rawConvState === "object" && !Array.isArray(rawConvState)
      ? { ...rawConvState }
      : {};
  const nextHashes = { ...prevHashes };
  const injectSteps = [];

  for (const { key, file } of activeSources) {
    let content = "";
    try {
      content = readFileSync(file, "utf8").trim();
    } catch {
      continue;
    }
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
    try {
      mkdirSync(dirname(statePath), { recursive: true });
      writeFileSync(statePath, JSON.stringify({ ...state, [convId]: nextHashes }), "utf8");
    } catch {
      // Still inject even if the dedupe state file cannot be persisted.
    }
  }

  process.stdout.write(JSON.stringify({ injectSteps }));
} catch {
  process.stdout.write("{}");
}
