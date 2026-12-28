import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

interface FooterStats {
  usage: string;
  context: string;
  quota: string | null;
  version: string;
  elapsed: string;
  model: string;
  provider?: string;
}

function join(...parts: (string | null)[]) {
  return parts.filter(Boolean).join(" ");
}

export function layoutStats(width: number, stats: FooterStats): string[] {
  if (width < 2) return [];

  const { usage, context, quota, version, elapsed, model, provider } = stats;
  const all = join(usage, context, quota);
  const modelWidth = visibleWidth(model);
  const available = width - modelWidth - 2;

  // Move usage, then quota, off the model row before separating context from the model.
  const { above, beside } = [
    { above: "", beside: all },
    { above: usage, beside: join(context, quota) },
    { above: join(usage, quota), beside: context },
  ].find((row) => visibleWidth(row.beside) <= available) ?? { above: all, beside: "" };

  function withMetadata(line: string, limit: number) {
    const remaining = limit - visibleWidth(line) - 1;
    const both = `${version} ${elapsed}`;
    if (visibleWidth(both) <= remaining) return `${line} ${both}`;
    if (visibleWidth(elapsed) <= remaining) return `${line} ${elapsed}`;
    return line;
  }

  const lines = above ? wrapTextWithAnsi(above, width) : [];
  if (lines.length) {
    const last = lines.length - 1;
    lines[last] = withMetadata(lines[last], width);
  }

  if (modelWidth > width) return [...lines, ...wrapTextWithAnsi(model, width)];

  const left = above ? beside : withMetadata(beside, available);
  const room = width - visibleWidth(left);
  const qualified = provider ? `${provider} ${model}` : model;
  const right = visibleWidth(qualified) + (left ? 2 : 0) <= room ? qualified : model;
  lines.push(left + " ".repeat(room - visibleWidth(right)) + right);
  return lines;
}
