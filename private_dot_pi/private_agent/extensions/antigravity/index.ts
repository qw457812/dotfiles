import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import piContext from "./pi-context.ts";
import skillsManifest from "./skills-manifest.ts";
import systemPrompt from "./system-prompt.ts";

export default function (pi: ExtensionAPI) {
  piContext(pi);
  skillsManifest(pi);
  systemPrompt(pi);
}
