/**
 * /antigravity-prompt  Open Antigravity's rendered system prompt (from
 * gen_metadata) and hook-injected system messages (from steps) for the
 * current ACP session, or an explicit conversation ID.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const COMMAND = "antigravity-prompt";
const ACP_SESSION_ENTRY_TYPE = "antigravity-acp-session";
const CONVERSATION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SYSTEM_MESSAGE_STEP_TYPE = 101;
const HOOK_SOURCE_PREFIX = "hook_json_";
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

type ProtoField = {
  number: number;
  wireType: number;
  data?: Uint8Array;
};

type ProtoEntry = {
  type?: unknown;
  customType?: unknown;
  data?: unknown;
};

export type InjectedHookMessage = {
  stepIndex: string;
  source: string;
  text: string;
};

export type AntigravitySystemPrompt = {
  conversationId: string;
  stepIndex: string;
  prompt: string;
  injectedMessages: InjectedHookMessage[];
};

function readVarint(data: Uint8Array, start: number): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let index = start;
  while (index < data.length && shift < 35) {
    const byte = data[index++];
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return { value, next: index };
    shift += 7;
  }
  throw new Error("Invalid protobuf varint");
}

function skipVarint(data: Uint8Array, start: number): number {
  for (let offset = 0; offset < 10 && start + offset < data.length; offset++) {
    if ((data[start + offset] & 0x80) === 0) return start + offset + 1;
  }
  throw new Error("Invalid protobuf varint");
}

export function decodeProtoFields(data: Uint8Array): ProtoField[] {
  const fields: ProtoField[] = [];
  let index = 0;
  while (index < data.length) {
    const tag = readVarint(data, index);
    index = tag.next;
    const number = Math.floor(tag.value / 8);
    const wireType = tag.value % 8;
    if (number <= 0) throw new Error("Invalid protobuf field number");
    if (wireType === 0) {
      index = skipVarint(data, index);
      fields.push({ number, wireType });
    } else if (wireType === 1) {
      if (index + 8 > data.length) throw new Error("Truncated protobuf field");
      index += 8;
      fields.push({ number, wireType });
    } else if (wireType === 2) {
      const length = readVarint(data, index);
      index = length.next;
      const end = index + length.value;
      if (end > data.length) throw new Error("Truncated protobuf field");
      fields.push({ number, wireType, data: data.subarray(index, end) });
      index = end;
    } else if (wireType === 5) {
      if (index + 4 > data.length) throw new Error("Truncated protobuf field");
      index += 4;
      fields.push({ number, wireType });
    } else {
      throw new Error(`Unsupported protobuf wire type ${wireType}`);
    }
    if (index > data.length) throw new Error("Truncated protobuf field");
  }
  return fields;
}

export function extractSystemPromptFromGeneratorMetadata(data: Uint8Array): string | undefined {
  const top = decodeProtoFields(data);
  const chatModel = top.find((field) => field.number === 1 && field.wireType === 2)?.data;
  if (!chatModel) return undefined;
  const prompt = decodeProtoFields(chatModel).find(
    (field) => field.number === 1 && field.wireType === 2,
  )?.data;
  if (!prompt || prompt.length === 0) return undefined;
  return UTF8_DECODER.decode(prompt);
}

export function extractHookSystemMessageFromStep(
  data: Uint8Array,
): { source: string; text: string } | undefined {
  const systemMessage = decodeProtoFields(data).find(
    (field) => field.number === 114 && field.wireType === 2,
  )?.data;
  if (!systemMessage) return undefined;
  const fields = decodeProtoFields(systemMessage);
  const sourceBytes = fields.find((field) => field.number === 3 && field.wireType === 2)?.data;
  if (!sourceBytes || sourceBytes.length === 0) return undefined;
  const source = UTF8_DECODER.decode(sourceBytes);
  if (!source.startsWith(HOOK_SOURCE_PREFIX)) return undefined;
  const textBytes = fields.find((field) => field.number === 1 && field.wireType === 2)?.data;
  if (!textBytes || textBytes.length === 0) return undefined;
  return { source, text: UTF8_DECODER.decode(textBytes) };
}

function readInjectedHookMessages(database: DatabaseSync): InjectedHookMessage[] {
  const rows = database
    .prepare(
      "SELECT idx, step_payload FROM steps WHERE step_type = ? AND step_format = 0 ORDER BY idx ASC",
    )
    .all(SYSTEM_MESSAGE_STEP_TYPE) as { idx?: unknown; step_payload?: unknown }[];

  const messages: InjectedHookMessage[] = [];
  for (const row of rows) {
    const stepIndex = String(row.idx ?? "");
    if (!(row.step_payload instanceof Uint8Array)) {
      throw new Error(`Invalid protobuf payload for system message step ${stepIndex}`);
    }
    let extracted: { source: string; text: string } | undefined;
    try {
      extracted = extractHookSystemMessageFromStep(row.step_payload);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to decode system message step ${stepIndex}: ${detail}`, {
        cause: error,
      });
    }
    if (extracted) {
      messages.push({
        stepIndex,
        source: extracted.source,
        text: extracted.text,
      });
    }
  }
  return messages;
}

export function formatAntigravitySystemPrompt(result: AntigravitySystemPrompt): string {
  if (result.injectedMessages.length === 0) return result.prompt;
  const blocks = result.injectedMessages.map(
    ({ stepIndex, source, text }) =>
      `<injected_system_message step="${stepIndex}" source="${source}">\n${text}\n</injected_system_message>`,
  );
  return `${result.prompt}\n\n<!-- Hook-injected system messages -->\n${blocks.join("\n\n")}`;
}

export function findAntigravitySessionId(
  entries: readonly ProtoEntry[],
  cwd?: string,
): string | undefined {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (entry?.type === "compaction" || entry?.type === "branch_summary") return undefined;
    if (entry?.type !== "custom" || entry.customType !== ACP_SESSION_ENTRY_TYPE) continue;
    const data = entry.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) continue;
    const { sessionId, cwd: sessionCwd } = data as { sessionId?: unknown; cwd?: unknown };
    if (typeof sessionId !== "string" || sessionId.length === 0) continue;
    if (typeof sessionCwd === "string" && sessionCwd && cwd && sessionCwd !== cwd) continue;
    return sessionId;
  }
  return undefined;
}

export function readAntigravitySystemPrompt(
  conversationId: string,
  appDataDir = join(homedir(), ".gemini", "antigravity-cli"),
): AntigravitySystemPrompt | undefined {
  if (!CONVERSATION_ID_RE.test(conversationId)) {
    throw new Error(`Invalid Antigravity conversation ID: ${conversationId}`);
  }
  const databasePath = join(appDataDir, "conversations", `${conversationId}.db`);
  if (!existsSync(databasePath)) return undefined;

  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const rows = database
      .prepare("SELECT idx, data FROM gen_metadata ORDER BY CAST(idx AS INTEGER) DESC, rowid DESC")
      .all() as { idx?: unknown; data?: unknown }[];
    for (const row of rows) {
      const stepIndex = String(row.idx ?? "");
      if (!(row.data instanceof Uint8Array)) {
        throw new Error(`Invalid protobuf payload for gen_metadata ${stepIndex}`);
      }
      let prompt: string | undefined;
      try {
        prompt = extractSystemPromptFromGeneratorMetadata(row.data);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to decode gen_metadata ${stepIndex}: ${detail}`, {
          cause: error,
        });
      }
      if (prompt !== undefined) {
        return {
          conversationId,
          stepIndex,
          prompt,
          injectedMessages: readInjectedHookMessages(database),
        };
      }
    }
    return undefined;
  } finally {
    database.close();
  }
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand(COMMAND, {
    description: "Open Antigravity's rendered system prompt and hook injections",
    handler: async (args, ctx) => {
      const requested = args.trim();
      const conversationId =
        requested ||
        findAntigravitySessionId(ctx.sessionManager.getBranch() as ProtoEntry[], ctx.cwd);
      if (!conversationId) {
        ctx.ui.notify(
          `No Antigravity conversation bound to this Pi session. Usage: /${COMMAND} [conversation-id]`,
          "warning",
        );
        return;
      }

      let result: AntigravitySystemPrompt | undefined;
      try {
        result = readAntigravitySystemPrompt(conversationId);
      } catch (error) {
        ctx.ui.notify(
          `Failed to read Antigravity system prompt: ${error instanceof Error ? error.message : String(error)}`,
          "error",
        );
        return;
      }
      if (!result) {
        ctx.ui.notify(
          `No rendered system prompt found for Antigravity conversation ${conversationId}.`,
          "warning",
        );
        return;
      }

      const step = result.stepIndex.replace(/[^A-Za-z0-9_-]/g, "_") || "unknown";
      await openInEditor(
        ctx,
        formatAntigravitySystemPrompt(result),
        `antigravity-system-prompt-${conversationId}-step-${step}.md`,
      );
    },
  });
}

async function openInEditor(
  ctx: ExtensionCommandContext,
  text: string,
  fileName: string,
): Promise<void> {
  const editorCmd = process.env.VISUAL || process.env.EDITOR;
  if (ctx.mode !== "tui" || !editorCmd) {
    ctx.ui.notify("No editor available ($VISUAL/$EDITOR unset or non-TUI)", "warning");
    return;
  }

  await ctx.ui.custom<void>((tui, _theme, _kb, done) => {
    const directory = mkdtempSync(join(tmpdir(), "pi-extension-pager-antigravity-prompt-"));
    const filePath = join(directory, fileName);
    let stopped = false;

    void (async () => {
      try {
        writeFileSync(filePath, text);
        tui.stop();
        stopped = true;

        const [editor, ...editorArgs] = editorCmd.split(" ");
        process.stdout.write(
          `Opening Antigravity system prompt ${filePath} in ${editorCmd}\nPi will resume when the editor exits.\n`,
        );
        await new Promise<void>((resolve) => {
          const child = spawn(editor, [...editorArgs, filePath], {
            stdio: "inherit",
            shell: process.platform === "win32",
            env: process.env,
          });
          child.on("error", () => resolve());
          child.on("close", () => resolve());
        });
      } finally {
        try {
          rmSync(directory, { recursive: true, force: true });
        } catch {
          // Cleanup is best effort.
        }
        if (stopped) {
          tui.start();
          tui.requestRender(true);
        }
        done();
      }
    })();

    return { render: () => [], invalidate: () => {} };
  });
}
