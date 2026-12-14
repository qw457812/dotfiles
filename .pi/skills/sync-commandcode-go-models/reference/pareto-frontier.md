# Pareto frontier — Go models

Run `AA_API_KEY=... node scripts/pareto-frontier.mjs` from the skill directory. It prints Y = AA v5 Intelligence, X = `0.899*cacheRead + 0.025*cacheWrite + 0.07*input + 0.006*output` at Command Code Go prices. Only models whose score exceeds every cheaper scored model stay on the frontier. Done when it exits 0 with a non-empty frontier.

The token mix is the 2026-05-09 row of Cursor's [Developer Habits Report](https://cursor.com/insights/developer-habits): 89.9% cache reads, 2.5% cache writes, 7% ordinary input, and 0.6% output. It is close to Synthetic's 90/9/1 shape, but all four token classes are measured directly rather than inferred. Models without a cache-write price fall back to their ordinary input rate.

This isolates the token-mix assumption; it is not a Synthetic price quote. JSON output includes AA's `performance_v3` object; the legacy `performance` field is deprecated and returns nulls.

Snapshot 2026-12-14, cheapest to strongest.

Promotional frontier:

1. `meta/muse-ember-1.1:free` — 41.0, $0.0000/1M (free until 2026-12-15)
2. `minimax/minimax-m4` — 47.0, $0.1396/1M

Sustainable frontier:

1. `meta/muse-ember-1.1` — 41.0, $0.0105/1M
2. `minimax/minimax-m4` — 47.0, $0.1396/1M

While the free tier lasts, Muse Ember 1.1 is the default for ordinary work. After it expires, paid Muse Ember 1.1 remains the baseline. MiniMax M4 is the high-score frontier pick: it matches Kimi K3.1 Pro's AA score of 47 at a lower cost on this basis. Re-run after a promotion expires rather than treating it as a durable frontier point.
