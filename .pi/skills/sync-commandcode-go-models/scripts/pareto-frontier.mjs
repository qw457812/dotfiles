// Prints the AA Pareto frontier for Command Code Go models:
// Y = Intelligence Index.
// X = USD per 1M total tokens at Go prices, using Cursor's Spring 2026 agent
// token mix: 89.9% cache reads, 2.5% cache writes, 7% input, 0.6% output.
// Limited-time `:free` models are reported in a separate promotional frontier;
// the sustainable frontier excludes them.
//
// Usage: AA_API_KEY=... node pareto-frontier.mjs [--json] [--include-unscored]
//
// Sources:
//   - https://commandcode.ai/docs/plans/go — models list is server-rendered inside
//     self.__next_f.push chunks; the rendered <table> is a subset, so decode the chunks.
//   - https://artificialanalysis.ai/api/v2/language/models/free — x-api-key header,
//     insufficient quota/401 falls back to the MCP-backed cache in ~/.pi/agent/mcp-auth.json
//     (nothing to do here; exit with an error instead).
//
// X = 0.899*cacheReadCost + 0.025*cacheWriteCost + 0.07*inputCost + 0.006*outputCost.
// Token mix: Cursor Developer Habits Report, "Cache-reads dominate token activity",
// 2026-05-09 row: https://cursor.com/insights/developer-habits
// Prices come from Command Code Go. Unpriced cache writes use the input rate.

const GO_URL = "https://commandcode.ai/docs/plans/go";
const AA_URL = "https://artificialanalysis.ai/api/v2/language/models/free";
const FLAGS = new Set(process.argv.slice(2));

const TOKEN_MIX = {
  cacheRead: 0.899,
  cacheWrite: 0.025,
  input: 0.07,
  output: 0.006,
};

// Go id -> AA slug. Add an entry only when the model is the same model under a
// different slug/name and the Go catalogue carries no intelligenceIndex to fall
// back to. Stale entries are warned on every run.
const AA_ALIASES = {
  "meta/muse-spark-1.3-contributor": "muse-spark-1-3",
  "reflection/beam-contributor:free": "reflection-beam",
  "tencent/hy4-preview": "tencent-hy4",
};

function num(value) {
  if (value === null || value === undefined || value === "$undefined" || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function error(message) {
  console.error(`pareto-frontier: ${message}`);
  process.exit(1);
}

async function fetchText(url) {
  let res;
  try {
    res = await fetch(url, { headers: { "accept-language": "en-US,en;q=0.9,ja;q=0.8" } });
  } catch (e) {
    error(`fetch ${url} failed: ${e.cause?.code || e.message}`);
  }
  if (!res.ok) error(`fetch ${url}: HTTP ${res.status}`);
  return await res.text();
}

/**
 * Returns { models, goCount } where models are the Go-filtered catalog entries.
 * The models array is a page-props object, not a plain array in the stream, so
 * it lives inside self.__next_f.push chunks after '"models":['. Each chunk is
 * decoded JSON text; slice the array by bracket depth. Collect every chunk so a
 * split catalog or an unrelated earlier models array does not truncate the list;
 * entries merge by id.
 */
function parseGoCatalog(html) {
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  const modelsById = new Map();
  for (const match of html.matchAll(re)) {
    let text;
    try {
      text = JSON.parse(match[1]);
    } catch {
      continue; // one malformed chunk must not discard the catalog
    }
    const marker = '"models":[';
    let from = 0;
    for (;;) {
      const start = text.indexOf(marker, from);
      if (start === -1) break;
      const arrayStart = start + marker.length - 1; // at '['
      let depth = 0;
      let inString = false;
      let escaped = false;
      let end = -1;
      for (let i = arrayStart; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') {
          depth--;
          if (depth === 0) { end = i + 1; break; }
        }
      }
      if (end === -1) {
        from = start + marker.length;
        continue;
      }
      let models;
      try {
        models = JSON.parse(text.slice(arrayStart, end));
      } catch {
        from = end;
        continue;
      }
      if (Array.isArray(models)) {
        for (const m of models) if (m && m.id && !modelsById.has(m.id)) modelsById.set(m.id, m);
      }
      from = end;
    }
  }
  const all = [...modelsById.values()];
  const go = all.filter((m) => m && m.minPlanName === "Go");
  if (go.length === 0) error("Go catalog: no models with minPlanName=Go");
  return { models: go, goCount: go.length, total: all.length };
}

async function fetchAA() {
  const apiKey = process.env.AA_API_KEY;
  if (!apiKey) error("AA_API_KEY is required (free tier key, header x-api-key)");
  const out = [];
  let page = 1;
  let body;
  for (;;) {
    const url = `${AA_URL}?page=${page}`;
    let res;
    try {
      res = await fetch(url, { headers: { "x-api-key": apiKey } });
    } catch (e) {
      error(`fetch ${url} failed: ${e.cause?.code || e.message}`);
    }
    if (res.status === 401) error("AA_API_KEY rejected (401) — check the key");
    if (res.status === 429) error("AA rate limit hit (429)");
    if (!res.ok) error(`fetch ${url}: HTTP ${res.status}`);
    body = await res.json();
    out.push(...body.data);
    if (!body.pagination?.has_more) break;
    page += 1;
  }
  return { models: out, version: body.intelligence_index_version };
}

const normalize = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

function matchAA(go, aaModels) {
  const bySlug = new Map(aaModels.map((m) => [m.slug, m]));
  const byName = new Map();
  for (const m of aaModels) {
    const key = normalize(m.name.replace(/\s*\((?:Max|Xhigh|High)\)\s*/gi, ""));
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(m);
  }
  for (const [goId, aaSlug] of Object.entries(AA_ALIASES)) {
    if (!bySlug.has(aaSlug)) console.error(`pareto-frontier: stale alias ${goId} -> ${aaSlug} (not in AA)`);
  }
  const rows = [];
  for (const g of go) {
    let aa = null;
    let how = null;
    const aliasSlug = AA_ALIASES[g.id];
    if (aliasSlug) {
      aa = bySlug.get(aliasSlug) ?? null;
      if (aa) how = "alias";
    }
    if (!aa && bySlug.has(g.slug)) {
      aa = bySlug.get(g.slug);
      how = "slug";
    }
    if (!aa) {
      const candidates = byName.get(normalize(g.name)) || [];
      if (candidates.length === 1) {
        aa = candidates[0];
        how = "name";
      }
    }
    const aaScore = aa ? num(aa.evaluations?.artificial_analysis_intelligence_index) : null;
    const goScore = num(g.intelligenceIndex);
    if (aaScore !== null && goScore !== null && Math.abs(aaScore - goScore) > 0.6) {
      console.error(`pareto-frontier: score mismatch ${g.id}: AA ${aaScore} vs Go ${goScore}`);
    }
    const score = aaScore ?? goScore;
    const scoreSource = aaScore !== null ? "aa" : goScore !== null ? "go" : null;
    if (score !== null && how === null) how = "go-index";
    rows.push({
      id: g.id,
      slug: g.slug,
      name: g.name,
      aaSlug: aa?.slug ?? null,
      aaName: aa?.name ?? null,
      match: how,
      score,
      scoreSource,
      goScore,
      input: num(g.inputCost),
      output: num(g.outputCost),
      cacheRead: num(g.cacheReadCost),
      cacheWrite: num(g.cacheWriteCost),
      performanceV3: aa?.performance_v3 ?? null,
      dealExpires: g.deal?.expires ?? null,
    });
  }
  return rows;
}

const [goHtml, aa] = await Promise.all([fetchText(GO_URL), fetchAA()]);
const { models: goModels, goCount } = parseGoCatalog(goHtml);
const rows = matchAA(goModels, aa.models);

const scored = rows
  .filter(
    (r) => r.score !== null && r.input !== null && r.cacheRead !== null && r.output !== null,
  )
  .map((r) => {
    const cacheWrite = r.cacheWrite ?? r.input;
    return {
      ...r,
      cost:
        TOKEN_MIX.cacheRead * r.cacheRead +
        TOKEN_MIX.cacheWrite * cacheWrite +
        TOKEN_MIX.input * r.input +
        TOKEN_MIX.output * r.output,
    };
  })
  .sort((a, b) => a.cost - b.cost || b.score - a.score);

function paretoFrontier(models) {
  const frontier = [];
  let best = -Infinity;
  for (const r of models) {
    if (r.score > best) {
      frontier.push(r);
      best = r.score;
    }
  }
  return frontier;
}

function frontierEntry(r) {
  const entry = {
    id: r.id,
    name: r.name,
    aaSlug: r.aaSlug,
    match: r.match,
    score: r.score,
    scoreSource: r.scoreSource,
    agentCost: Number(r.cost.toFixed(4)),
    performanceV3: r.performanceV3,
  };
  if (r.dealExpires) {
    entry.dealExpires = r.dealExpires;
    entry.expired = Date.parse(r.dealExpires) <= Date.now();
  }
  return entry;
}

const isPromotionalFree = (r) => r.id.endsWith(':free');
const pareto = paretoFrontier(scored);
const sustainableScored = scored.filter((r) => !isPromotionalFree(r));
const sustainablePareto = paretoFrontier(sustainableScored);

const result = {
  date: new Date().toISOString().slice(0, 10),
  sources: {
    go: GO_URL,
    goModels: goCount,
    aa: AA_URL,
    aaVersion: aa.version,
    scored: scored.length,
    scoredBySource: {
      aa: scored.filter((r) => r.scoreSource === "aa").length,
      go: scored.filter((r) => r.scoreSource === "go").length,
    },
  },
  tokenMix: TOKEN_MIX,
  tokenMixSource: "Cursor Developer Habits Report, Spring 2026, 2026-05-09",
  cacheWriteFallback: "input price when unpriced",
  promotionalFrontier: pareto.map(frontierEntry),
  sustainableFrontier: sustainablePareto.map(frontierEntry),
  paretoFrontier: pareto.map(frontierEntry),
  dominated: scored
    .filter((r) => !pareto.includes(r))
    .map(frontierEntry),
  unscored: FLAGS.has("--include-unscored")
    ? rows.filter((r) => r.score === null).map((r) => ({ id: r.id, name: r.name }))
    : undefined,
};

function printFrontier(title, frontier) {
  console.log(title);
  for (const p of frontier) {
    console.log(`${p.id}\t${p.score}\t$${p.agentCost.toFixed(4)}/1M`);
  }
}

if (FLAGS.has("--json")) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`Pareto frontier — Cursor 89.9/2.5/7/0.6 mix at Command Code Go prices (AA v${aa.version}; scored ${result.sources.scored} of ${goCount} Go models)`);
  printFrontier('Promotional (includes limited-time :free):', result.promotionalFrontier);
  printFrontier('Sustainable (excludes limited-time :free):', result.sustainableFrontier);
}
