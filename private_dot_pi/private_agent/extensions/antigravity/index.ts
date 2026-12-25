import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import agentsLocalContext from "./agents-local-context.ts";
import codemodeContext from "./codemode-context.ts";
import skillsManifest from "./skills-manifest.ts";
import systemPrompt from "./system-prompt.ts";
import usageFix from "./usage-fix.ts";

export default function (pi: ExtensionAPI) {
  agentsLocalContext(pi);
  codemodeContext(pi);
  skillsManifest(pi);
  systemPrompt(pi);
  usageFix(pi);
}
