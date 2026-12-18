# Pareto frontier — Go models

Every sync invocation ends with this refresh. Run `node scripts/pareto-frontier.mjs` from this skill's directory. It prints Y = AA v5 Intelligence, X = `0.899*cacheRead + 0.025*cacheWrite + 0.07*input + 0.006*output` at Command Code Go prices. Only models whose score exceeds every cheaper scored model stay on the frontier.

Scores come from AA's `artificial_analysis_intelligence_index` first. When AA has no score (or no entry) for a Go model, the Go catalogue's own `intelligenceIndex` is used and the row is marked `scoreSource: "go"`. Matching is deterministic: explicit `AA_ALIASES` (Go id → AA slug) in the script, then exact slug, then a unique tier-stripped name. A model with neither score stays in `unscored`; do not add fuzzy matching or guess a slug. Add an alias only for the same model published under a different AA slug/name *and* missing a Go `intelligenceIndex`; remove aliases the script warns are stale.

Done when the script exits 0 with a non-empty frontier and the snapshot below is rewritten from that same run. A failed run fails this step: report the frontier step as blocked rather than substituting a snapshot. Any `:free` entry whose promotion has expired is marked do-not-use rather than presented as usable.

The token mix is the 2026-05-09 row of Cursor's [Developer Habits Report](https://cursor.com/insights/developer-habits): 89.9% cache reads, 2.5% cache writes, 7% ordinary input, and 0.6% output. It is close to Synthetic's 90/9/1 shape, but all four token classes are measured directly rather than inferred. Models without a cache-write price fall back to their ordinary input rate. This isolates the token-mix assumption; it is not a Synthetic price quote. JSON output includes AA's `performance_v3` object; the legacy `performance` field is deprecated and returns nulls.

Snapshot 2026-12-18 (AA v5; 35 of 68 Go models scored — 32 AA, 3 Go-catalogue fallback), cheapest to strongest.

Promotional frontier:

1. `reflection/beam-contributor:free` — 18, $0.0000/1M (undated free tier; usable while the promotion lasts)
2. `meta/muse-ember-1.1` — 41, $0.0105/1M
3. `minimax/minimax-m4` — 47, $0.1396/1M

Sustainable frontier:

1. `meta/muse-ember-1.1` — 41, $0.0105/1M
2. `minimax/minimax-m4` — 47, $0.1396/1M

Paid Muse Ember 1.1 is the default for ordinary work. MiniMax M4 is the high-score frontier pick: it matches Kimi K3.1 Pro's AA score of 47 at a lower cost on this basis. `subquadratic/subq-savant-1.4:free` expired at 2026-12-17 08:00 UTC and left the Go catalog — do not use; its paid model remains available. `stealth/crux-alpha:free` runs until 2026-12-22 00:00 UTC but is unscored, so it is not on the frontier. Re-run after a promotion expires rather than treating it as a durable frontier point.
