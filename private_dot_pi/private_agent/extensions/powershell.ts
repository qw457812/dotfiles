import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  if (process.platform !== "win32") return;

  pi.on("session_start", (_event, ctx) => {
    // Let /tools restore an explicit selection for this branch.
    if (
      ctx.sessionManager
        .getBranch()
        .some((entry) => entry.type === "custom" && entry.customType === "tools-config")
    ) {
      return;
    }

    const active = pi.getActiveTools();
    if (
      !active.includes("powershell") &&
      pi.getAllTools().some((tool) => tool.name === "powershell")
    ) {
      pi.setActiveTools([...active, "powershell"]);
    }
  });
}
