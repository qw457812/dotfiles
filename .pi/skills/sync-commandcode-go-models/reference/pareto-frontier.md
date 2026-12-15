# Pareto frontier — Go models

Every sync invocation ends with this refresh. Run `node scripts/pareto-frontier.mjs` from this skill's directory. It prints Y = AA v5 Intelligence, X = `0.899*cacheRead + 0.025*cacheWrite + 0.07*input + 0.006*output` at Command Code Go prices. Only models whose score exceeds every cheaper scored model stay on the frontier.

Done when the script exits 0 with a non-empty frontier and the snapshot below is rewritten from that same run. A failed run fails this step: report the frontier step as blocked rather than substituting a snapshot. Any `:free` entry whose promotion has expired is marked do-not-use rather than presented as usable.

The token mix is the 2026-05-09 row of Cursor's [Developer Habits Report](https://cursor.com/insights/developer-habits): 89.9% cache reads, 2.5% cache writes, 7% ordinary input, and 0.6% output. It is close to Synthetic's 90/9/1 shape, but all four token classes are measured directly rather than inferred. Models without a cache-write price fall back to their ordinary input rate. This isolates the token-mix assumption; it is not a Synthetic price quote. JSON output includes AA's `performance_v3` object; the legacy `performance` field is deprecated and returns nulls.

Snapshot 2026-12-15 (AA v5; 29 of 70 Go models scored), cheapest to strongest.

Promotional frontier:

1. `meta/muse-ember-1.1:free` — 41, $0.0000/1M (script output only; the free tier expired 2026-12-15 and the model left the live catalog — do not use)
2. `minimax/minimax-m4` — 47, $0.1396/1M

Sustainable frontier:

1. `meta/muse-ember-1.1` — 41, $0.0105/1M
2. `minimax/minimax-m4` — 47, $0.1396/1M

Paid Muse Ember 1.1 is the default for ordinary work. MiniMax M4 is the high-score frontier pick: it matches Kimi K3.1 Pro's AA score of 47 at a lower cost on this basis. Re-run after a promotion expires rather than treating it as a durable frontier point.
