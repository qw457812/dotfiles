import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import cliVersion from "./cli-version.ts";
import v1Generate from "./v1-generate.ts";

export default function (pi: ExtensionAPI) {
  v1Generate(pi);
  cliVersion(pi);
}
