import { defineConfig } from "oxfmt";

export default defineConfig({
  ignorePatterns: [
    "package.json",
    "models-store.json",
    "prompts/",
    "skills/",
    "keybindings.json",
    "AGENTS.md",
    "**/README.md",
    "extensions/prompt-editor/pi-vim.generated.ts",
    "extensions/answer.ts",
    "extensions/btw.ts",
    "extensions/files.ts",
    "extensions/goal.ts",
    "extensions/handoff.ts",
    "extensions/import-repro.ts",
    "extensions/jev-router.ts",
    "extensions/notify.ts",
    "extensions/review.ts",
    "extensions/session-breakdown.ts",
    "extensions/todos.ts",
    "extensions/tools.ts",
    "extensions/tps.ts",
    "extensions/trust-github-repos.ts",
    "extensions/webfetch/html-markdown.ts",
  ],
});
