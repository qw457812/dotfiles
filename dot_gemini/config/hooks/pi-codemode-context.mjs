import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const file = process.env.PI_AGY_CODEMODE_FILE;
if (!file) {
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

  const content = readFileSync(file, "utf8").trim();
  if (!content) {
    process.stdout.write("{}");
    process.exit(0);
  }

  const hash = createHash("sha256").update(content).digest("hex");
  const convId = typeof payload.conversationId === "string" ? payload.conversationId : "";
  const statePath =
    convId && typeof payload.artifactDirectoryPath === "string" && payload.artifactDirectoryPath
      ? join(payload.artifactDirectoryPath, "scratch", ".pi-codemode-hash.json")
      : undefined;

  let state = {};
  if (statePath) {
    try {
      state = JSON.parse(readFileSync(statePath, "utf8"));
      if (state && typeof state === "object" && state[convId] === hash) {
        process.stdout.write("{}");
        process.exit(0);
      }
    } catch {
      state = {};
    }
  }

  if (statePath) {
    try {
      mkdirSync(dirname(statePath), { recursive: true });
      writeFileSync(statePath, JSON.stringify({ ...state, [convId]: hash }), "utf8");
    } catch {
      // Still inject even if the dedupe state file cannot be persisted.
    }
  }

  process.stdout.write(
    JSON.stringify({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: content,
          },
        },
      ],
    }),
  );
} catch {
  process.stdout.write("{}");
}
