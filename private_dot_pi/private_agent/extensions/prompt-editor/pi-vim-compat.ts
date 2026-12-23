type LayoutHost = {
  buildVisualLineMap?: (width: number) => unknown[];
  getVisualLayout?: (width: number) => { rows: unknown[] };
};

export function installPiVimLayoutCompat(prototype: object): void {
  const editor = prototype as LayoutHost;
  const getVisualLayout = editor.getVisualLayout;
  if (typeof getVisualLayout !== "function") {
    throw new Error("prompt-editor: Pi Editor layout runtime is incompatible");
  }
  if (typeof editor.buildVisualLineMap === "function") return;
  Object.defineProperty(prototype, "buildVisualLineMap", {
    configurable: true,
    writable: true,
    value(this: LayoutHost, width: number) {
      return getVisualLayout.call(this, width).rows;
    },
  });
}
