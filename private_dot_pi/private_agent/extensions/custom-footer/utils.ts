const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function formatRemaining(
  date: string | number,
  { coarse = false }: { coarse?: boolean } = {},
): string {
  const time = typeof date === "number" ? date : new Date(date).getTime();
  if (!Number.isFinite(time)) return "?";

  const diff = time - Date.now();

  if (diff < SECOND_MS) {
    return diff <= 0 ? "0s" : "<1s";
  }

  const days = Math.floor(diff / DAY_MS);
  const hours = Math.floor((diff % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((diff % HOUR_MS) / MINUTE_MS);
  const seconds = Math.floor((diff % MINUTE_MS) / SECOND_MS);

  if (days > 0) {
    return hours > 0 && !coarse ? `${days}d${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 && !coarse ? `${hours}h${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return `${minutes}m`;
  }
  return `${seconds}s`;
}

export function formatDecimal(n: number, digits: number): string {
  return n.toFixed(digits).replace(/\.?0+$/, "");
}

/**
 * Format token counts (similar to web-ui)
 */
export function formatTokens(count: number): string {
  if (count < 1000) return count.toString();
  if (count < 10000) return `${formatDecimal(count / 1000, 1)}k`;
  if (count < 1000000) return `${Math.round(count / 1000)}k`;
  if (count < 10000000) return `${formatDecimal(count / 1000000, 1)}M`;
  return `${Math.round(count / 1000000)}M`;
}
