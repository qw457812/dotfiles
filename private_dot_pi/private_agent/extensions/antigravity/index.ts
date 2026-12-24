import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import codemodeContext from "./codemode-context.ts";
import skillsManifest from "./skills-manifest.ts";
import usageFix from "./usage-fix.ts";

export default function (pi: ExtensionAPI) {
  codemodeContext(pi);
  skillsManifest(pi);
  usageFix(pi);
}
