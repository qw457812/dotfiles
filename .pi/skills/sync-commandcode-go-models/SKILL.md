---
name: sync-commandcode-go-models
disable-model-invocation: true
description: Sync local Command Code Go model overrides with the Go table and upstream catalog, then refresh the Pareto frontier snapshot.
---

# Sync Command Code Go models

Sync the local Command Code Go model overrides with the official Go model list and upstream catalog, then refresh the Pareto frontier. Reconcile `providers.commandcode.modelOverrides` directly, then apply and validate using the steps below. If nothing changed, report that the overrides are up to date.

Pin: `0137ace` (repo `patlux/pi-commandcode-provider`). Upstream reviewed through `origin/main` at `eed8c30` (provider `0.8.14`, `command-code@1.100.3`, 2026-12-28; live Go table re-checked 2026-12-29, 70 models); re-audit past it with `git -C ~/.local/share/nvim/lazy/pi-commandcode-provider log --oneline eed8c30..origin/main` before trusting the audit below.

## Why the pin holds

Go has no Provider API access. A Go turn reaches `api.commandcode.ai/provider/v1`, reads the 403 `upgrade_required` body, and falls back to the generate route — `src/transport.ts` decides, `src/core.ts` sends to `/alpha/generate`, and the local extension rewrites that URL as described below. Stay on `0137ace`: `0.8.0` deletes `src/core.ts`, `src/converters.ts`, `src/transcript.ts` and `src/json-schema.ts`, and turns that 403 into a terminal error; every later release keeps it deleted. Do not bump the pin to pick up new models — that removes the fallback. Update the model data below instead.

Scope is Go-only, so a model outside the Go table gets called out rather than shipped.

### The version header gate

`src/core.ts` stamps every generate request with `x-command-code-version` from `src/commandcode-catalog.ts`, frozen at `1.88.3`. Command Code now refuses Go plan generate requests below `1.96.0`, and that 403 carries `upgrade_required` too — but `src/transport.ts` inspects only the Provider API response, so a generate-side 403 surfaces as the terminal `Command Code API error 403: This version of Command Code is no longer supported`.

`private_dot_pi/private_agent/extensions/commandcode/cli-version.ts` overrides that header for the `commandcode` provider through pi's `before_provider_headers` hook, and `src/core.ts` spreads caller headers last, so the override wins. It defaults to `1.96.2`; `COMMANDCODE_CLI_VERSION` overrides that without touching the pin. The upstream snapshot version (`1.100.3` at `eed8c30`) is not the required header value — the default stays at `1.96.2` while the ≥`1.96.0` gate passes, re-verified live on 2026-12-29 (`1.88.3` reproduces the 403). When a Go turn fails with the version message, raise `DEFAULT_VERSION` there rather than editing the pin's catalog.

Confirmed when a small request on a Go model answers with `/commandcode-status` reporting a `generate` route, and the same request under `COMMANDCODE_CLI_VERSION=1.88.3` reproduces the 403.

### The generate endpoint migration

`private_dot_pi/private_agent/extensions/commandcode/index.ts` installs the fetch wrapper before the pinned provider captures `fetch`. The wrapper rewrites only `https://api.commandcode.ai/alpha/generate` to `/v1/generate`, the production endpoint used by `command-code@1.96.2`. It preserves the query and request body.

Verify the migration with a small live Go request after restarting Pi; source inspection and unit tests establish the URL rewrite, not wire compatibility. Verified live on 2026-12-29: Kimi K3.2 Flash and SubQ Savant 1.5 requests reported `transport: generate` and `endpoint: /alpha/generate` (the pre-rewrite path recorded by diagnostics) with status 200.

## Two catalogs, one of them live

`/provider/v1/models` refreshes every start and supplies ids, names, context windows and `supported_endpoints`. Capabilities — `reasoning`, `input`, output limits, efforts — come from the generated snapshot `src/commandcode-catalog.ts`, frozen at `command-code@1.88.3`. A model published after the pin therefore registers text-only and non-reasoning however capable it is, and a catalog refresh cannot change that. `models.json` overrides are the only way to fill that gap; confirm capability claims against the upstream snapshot you transcribe, never against the live list.

`~/.pi/agent/commandcode-models.json` (or `$COMMANDCODE_MODELS_CACHE`) holds the last successful live response so startup registers models before any round-trip. Read it to see what registered; leave it alone. Its `reasoning` and `maxTokens` are re-derived from the snapshot on every read, so editing them does nothing, and neither reflects an active override — pi applies overrides above the cache rather than into it.

## Which models are in scope

The overrides cover Go models whose capabilities or prices are missing or incomplete in the pinned 1.88.3 snapshot. Transcribed from upstream `command-code@1.100.3` (`eed8c30`, 2026-12-28) and the Go table read 2026-12-29:

- Capabilities and price: `meta/muse-ember`, `meta/muse-ember-1.1`, `Qwen/Qwen4-Max`, `tencent/hy4`, `tencent/hy4-flash`, `thinkingmachines/inkling-2-mini`, `recursive/flint-v1.1:free`, `amazon/ergo-1.0`, `minimax/minimax-m4`, `thinkingmachines/inkling-2-small`, `subquadratic/subq-savant-1.4`, `subquadratic/subq-savant-1.5`, `stealth/crux-alpha:free`, `reflection/beam-contributor:free`, `mistral/mistral-5-flash`, `mistral/mistral-5-nano` (Mistral 5 Flash/Nano capabilities added from 1.100.1 and SubQ Savant 1.5 from 1.100.3; they were price-only until upstream listed them).
- Capabilities only: `xiaomi/mimo-v2.6-pro`, `xiaomi/mimo-v2.6-flash`; the pinned pricing snapshot already has their rates.
- Price only: `tencent/hy4.1-flash`, `moonshotai/Kimi-K3.2-Flash`; both on Go and in upstream `src/pricing.ts` (same rates) but absent from the upstream `1.100.3` capability snapshot, so only their Go rates are overridden and capabilities stay conservative until upstream lists them. The Go page's `Caps` column flags both reasoning+vision, but that does not substitute for `src/commandcode-catalog.ts`.

`amazon/ergo-1.0` takes `reasoning` (`true`) from 1.100.3, which dropped its `MODEL_EFFORTS` entry; its `thinkingLevelMap` therefore nulls `minimal`…`high` (same shape as `recursive/flint-v1.1:free`) and omits `xhigh`/`max`. Leave `input` unset because upstream does not list image support.

`recursive/flint-v1.0:free` is no longer on Go or in the live catalog; `recursive/flint-v1.1:free` replaces it. `meta/muse-ember-1.1:free` expired on 2026-12-15 and left the live catalog, so its override is removed; paid `meta/muse-ember-1.1` replaced it and now takes its capabilities from 1.96.2. `subquadratic/subq-savant-1.4:free` expired at 2026-12-17 08:00 UTC and left the live catalog, so its override is removed; re-check its promotion term on every sync rather than assuming a `:free` variant stays gone. `stealth/crux-alpha:free` runs on Go until 2027-01-05 00:00 UTC (upstream `0.8.12` removed its Provider API pricing after the original 2026-12-22 cutoff, but the Go deal and live catalog kept listing it, and `0.8.14` re-added a matching `TEMPORARY_PRICING` entry expiring `2027-01-05T00:00:00Z`); re-check and remove its override after expiry. `stealth/glyph-cluster:free` is on Go (undated stealth preview) and fully covered by the pinned 1.88.3 snapshot, so it takes no override.

Leave non-Go models unoverridden even when upstream lists their capabilities. Called out, not shipped: `google/gemini-helium` (GOAT), `google/gemini-4-carbon`/`google/gemini-4-neon` (Pro), `gpt-6.2-sol` (Pro)/`gpt-6.2-astra`/`gpt-6.3-astra` (Max), `claude-sonnet-5-6` (GOAT)/`claude-opus-5-6`/`claude-fable-5-2` (Max), `deepseek/deepseek-v4.1-flash-ultrafast` (GOAT), `stepfun/Step-5` (GOAT), `zai-org/GLM-5.4` (GOAT), `xiaomi/mimo-v2.6-pro-ultraspeed` (GOAT) — all absent from the pinned snapshot and present upstream/live, but none on Go.

## Pareto frontier

Every invocation ends with a frontier refresh, after reconciliation and validation: follow [reference/pareto-frontier.md](reference/pareto-frontier.md) now.

## Adding an override

For a dated `:free` promotion, the Go table is the only source for its Go rates; override `cost` alone unless the upstream snapshot explicitly lists that `:free` variant, and never guess `reasoning` or `input` from the paid sibling.

1. Confirm the model in the Go table at https://commandcode.ai/docs/plans/go.
   Done when it is listed there with its Go rates.
2. Add it under `providers.commandcode.modelOverrides` in `private_dot_pi/private_agent/models.json`, taking capabilities from `git show origin/main:src/commandcode-catalog.ts` and prices from `git show origin/main:src/pricing.ts`.
   Done when every field traces to the Go table or to those two upstream files, and `thinkingLevelMap` mirrors `MODEL_EFFORTS` exactly (present level → its own name, absent level → `null`, omit `xhigh`/`max` when unsupported).
3. Validate.
   Done when `chezmoi apply ~/.pi/agent/models.json` leaves source and target identical, `npm --prefix private_dot_pi/private_agent run check` and `run lint` pass, and a small request on the model has `/commandcode-status` reporting a `generate` route.

## Fields

Pi's `ModelOverrideSchema`. `baseUrl` and `apiKey` stay undeclared: the extension owns the catalog and credentials. `baseUrl`, `api`, and routing are not overridable here at all.

- `cost` — display only, never the bill. Add it when the pinned pricing snapshot lacks the model or its rates changed; capability-only updates can omit it.
- `input`, `reasoning` — only where the cited upstream snapshot verifies them.
- `thinkingLevelMap` — pi levels, `off` … `max`. `max` and `xhigh` count as supported only when the key is present; every other level counts as supported unless set to `null`. Omit `off`: the generate transport maps it to "no reasoning".
- Those four reach the generate transport: `src/core.ts` reads `model.reasoning`, `model.input`, `model.thinkingLevelMap` and `model.cost`. The rest of pi's override fields are inert here, so leave them out rather than guessing.

```json
"commandcode": {
  "modelOverrides": {
    "meta/muse-ember": {
      "reasoning": true,
      "input": ["text", "image"],
      "thinkingLevelMap": {
        "minimal": null, "low": "low", "medium": "medium",
        "high": "high", "xhigh": "xhigh", "max": "max"
      },
      "cost": { "input": 0.1, "output": 0.5, "cacheRead": 0.004, "cacheWrite": 0 }
    }
  }
}
```

Prices and efforts drift. Re-read the Go table and upstream snapshot before trusting the numbers.

An override fixes pi's model metadata, not the extension's own diagnostics: `/commandcode-status` still prints `capabilities: not explicitly catalogued` and `price: unknown`, and the extension warns once per model, because `src/diagnostics.ts` reads the pinned 1.88.3 snapshot. pi's usage footer uses the override, so treat that mismatch as expected.

## Guardrails

- The pin lives in more than two places: `dot_config/nvim/lua/plugins/ai.lua` (`commit` and the `build` string), `symlinks/pi/agent/settings.json` (the `packages` entry and the `extensionChangelogVersions` key), and every `symlinks/nvim/*/lazy-lock.json` that contains the plugin (currently macos, termux, fedora-asahi, windows, wsl-arch, and omarchy). All six lockfiles currently point at `0137ace`; check the host you are on before assuming anything above.
- The pin is dead once `src/transport.ts` loses `upgrade_required`/`generate`, whatever the version string claims.
- Keys live in the agent's credential store. `models.json` holds `$ENV` templates for other providers, and for commandcode not even those.
