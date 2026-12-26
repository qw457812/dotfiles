import type { PluginApi } from "@zaly/plugin";

export default function VimPlugin(api: PluginApi) {
  if (!api.ui.interactive) return;

  api.vim.map("H", "^", {
    desc: "First nonblank",
    mode: ["normal", "visual", "operator"],
  });
  api.vim.map("L", "$", {
    desc: "End of line",
    mode: ["normal", "visual", "operator"],
  });

  api.vim.map("U", "<C-r>", { desc: "Redo", mode: "normal" });

  api.vim.map("gj", "J", { desc: "Join lines", mode: ["normal", "visual"] });
}
