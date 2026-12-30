---
name: sync-commandcode-go-models
disable-model-invocation: true
description: Sync Command Code Go model overrides for Pi and Omp and refresh the shared Pareto frontier.
---

# Sync Command Code Go models

Run once from either Pi or Omp. Reconcile one set of Go-only changes from the official Go table and upstream catalog, apply it to both hosts' overrides, verify each host, then refresh the shared Pareto frontier once. If neither host's overrides changed, report them up to date and still refresh the frontier.

Pin: `0137ace` (repo `patlux/pi-commandcode-provider`). Upstream reviewed through `origin/main` at `eed8c30` (provider `0.8.14`, `command-code@1.100.3`, 2026-12-28; live Go table re-checked 2026-12-29, 70 models); re-audit past it with `git -C ~/.local/share/nvim/lazy/pi-commandcode-provider log --oneline eed8c30..origin/main` before trusting the audit below.

## Why the pin holds

Go has no Provider API access. The host's local `commandcode-go.ts` extension short-circuits `/provider/v1` inference POSTs locally with a synthetic `403 upgrade_required` so no Go turn hits `api.commandcode.ai/provider/v1` over the network — `src/transport.ts` flips to the generate route, `src/core.ts` sends to `/alpha/generate`, and the extension rewrites that URL to `/v1/generate`. Stay on `0137ace` in both hosts: `0.8.0` removed the generate transport and made that 403 terminal. Update model data rather than bumping the pin to pick up new models. Omp uses `omp plugin install 'github:patlux/pi-commandcode-provider#0137ace'`; verify the source pin, not the displayed `0.7.12` version.

Scope is Go-only, so a model outside the Go table gets called out rather than shipped.

### The version header gate

`src/core.ts` stamps every generate request with `x-command-code-version` from `src/commandcode-catalog.ts`, frozen at `1.88.3`. Command Code now refuses Go plan generate requests below `1.96.0`, and that 403 carries `upgrade_required` too — but `src/transport.ts` inspects only the Provider API response, so a generate-side 403 surfaces as the terminal `Command Code API error 403: This version of Command Code is no longer supported`.

Pi's `private_dot_pi/private_agent/extensions/commandcode-go.ts` and Omp's `dot_omp/private_agent/extensions/commandcode-go.ts` both override the header when rewriting the request. Both default to `1.96.2` and accept `COMMANDCODE_CLI_VERSION`. The upstream snapshot version (`1.100.3` at `eed8c30`) is not the required header value. If the fallback returns the version error, update the two `DEFAULT_CLI_VERSION` values together and recheck both hosts rather than editing the pinned catalog.

Reproduce the lower-version 403 with `COMMANDCODE_CLI_VERSION=1.88.3` only when diagnosing or changing the gate, not on routine model syncs.

### The generate endpoint migration

Pi's `private_dot_pi/private_agent/extensions/commandcode-go.ts` installs its URL wrapper before the provider captures `fetch`; Omp's wrapper receives the fallback through its per-request fetch. Both rewrite the Command Code `/alpha/generate` route to `/v1/generate`, short-circuit `/provider/v1` inference POSTs with `403 upgrade_required`, filter `/provider/v1/models` to visible Go models from `?view=client`, and register `/commandcode-go-models`. The plugin logs the pre-rewrite endpoint, so `/commandcode-status` still shows `/alpha/generate` on a successful HTTP 200 fallback.

## Two catalogs, one of them live

`/provider/v1/models` refreshes every startup and supplies ids, names, context windows and `supported_endpoints`; both hosts' local `commandcode-go.ts` extensions intersect it with `?view=client` to keep only visible Go models (`category === "opensource"`, `minimumPlan === "individual-go"`, `!hidden`; fail open if `?view=client` fails). The pinned `src/commandcode-catalog.ts` snapshot (`command-code@1.88.3`) supplies capabilities; refreshing the live list does not refresh the snapshot. Confirm capability overrides against the upstream snapshot, not the live list.

Each host's `agent/commandcode-models.json` (or `$COMMANDCODE_MODELS_CACHE`) holds the last successful discovery. Read it to check registration; edit the host's `modelOverrides` instead. Neither cache reflects the effective overrides.

## Which models are in scope

The overrides cover Go models whose capabilities or prices are missing or incomplete in the pinned 1.88.3 snapshot. Transcribed from upstream `command-code@1.100.3` (`eed8c30`, 2026-12-28) and the Go table read 2026-12-29:

- Capabilities and price: `meta/muse-ember`, `meta/muse-ember-1.1`, `Qwen/Qwen4-Max`, `tencent/hy4`, `tencent/hy4-flash`, `thinkingmachines/inkling-2-mini`, `recursive/flint-v1.1:free`, `amazon/ergo-1.0`, `minimax/minimax-m4`, `thinkingmachines/inkling-2-small`, `subquadratic/subq-savant-1.4`, `subquadratic/subq-savant-1.5`, `stealth/crux-alpha:free`, `reflection/beam-contributor:free`, `mistral/mistral-5-flash`, `mistral/mistral-5-nano` (Mistral 5 Flash/Nano capabilities added from 1.100.1 and SubQ Savant 1.5 from 1.100.3; they were price-only until upstream listed them).
- Capabilities only: `xiaomi/mimo-v2.6-pro`, `xiaomi/mimo-v2.6-flash`; the pinned pricing snapshot already has their rates.
- Price only: `tencent/hy4.1-flash`, `moonshotai/Kimi-K3.2-Flash`; both on Go and in upstream `src/pricing.ts` (same rates) but absent from the upstream `1.100.3` capability snapshot, so only their Go rates are overridden and capabilities stay conservative until upstream lists them. The Go page's `Caps` column flags both reasoning+vision, but that does not substitute for `src/commandcode-catalog.ts`.

`amazon/ergo-1.0` takes `reasoning` (`true`) from 1.100.3, which dropped its `MODEL_EFFORTS` entry; its `thinkingLevelMap` therefore nulls `minimal`…`high` (same shape as `recursive/flint-v1.1:free`) and omits `xhigh`/`max`. Leave `input` unset because upstream does not list image support.

`recursive/flint-v1.0:free` is no longer on Go or in the live catalog; `recursive/flint-v1.1:free` replaces it. `meta/muse-ember-1.1:free` expired on 2026-12-15 and left the live catalog, so its override is removed; paid `meta/muse-ember-1.1` replaced it and now takes its capabilities from 1.96.2. `subquadratic/subq-savant-1.4:free` expired at 2026-12-17 08:00 UTC and left the live catalog, so its override is removed; re-check its promotion term on every sync rather than assuming a `:free` variant stays gone. `stealth/crux-alpha:free` runs on Go until 2027-01-05 00:00 UTC (upstream `0.8.12` removed its Provider API pricing after the original 2026-12-22 cutoff, but the Go deal and live catalog kept listing it, and `0.8.14` re-added a matching `TEMPORARY_PRICING` entry expiring `2027-01-05T00:00:00Z`); re-check and remove its override after expiry. `stealth/glyph-cluster:free` is on Go (undated stealth preview) and fully covered by the pinned 1.88.3 snapshot, so it takes no override.

Leave non-Go models unoverridden even when upstream lists their capabilities. Called out, not shipped: `google/gemini-helium` (GOAT), `google/gemini-4-carbon`/`google/gemini-4-neon` (Pro), `gpt-6.2-sol` (Pro)/`gpt-6.2-astra`/`gpt-6.3-astra` (Max), `claude-sonnet-5-6` (GOAT)/`claude-opus-5-6`/`claude-fable-5-2` (Max), `deepseek/deepseek-v4.1-flash-ultrafast` (GOAT), `stepfun/Step-5` (GOAT), `zai-org/GLM-5.4` (GOAT), `xiaomi/mimo-v2.6-pro-ultraspeed` (GOAT) — all absent from the pinned snapshot and present upstream/live, but none on Go.

## Sync both hosts

1. Reconcile additions, changes, and removals against the [Go table](https://commandcode.ai/docs/plans/go), `git show origin/main:src/commandcode-catalog.ts`, and `git show origin/main:src/pricing.ts`. For a dated `:free` promotion, the Go table owns the Go rate; override `cost` alone unless the upstream snapshot lists that exact variant. This step is done when every changed field has a source and every removed override is no longer needed or no longer on Go.
2. Apply the same set of model IDs and fields to `providers.commandcode.modelOverrides` in `private_dot_pi/private_agent/models.json` and `dot_omp/private_agent/models.yml`, using the mappings below. Leave discovery, credentials, and routing to the plugin. This step is done when both hosts have the same intended capabilities and rates, including deletions.
3. Apply `~/.pi/agent/models.json` and `~/.omp/agent/models.yml` with chezmoi on hosts where the targets are supported. Run `npm --prefix private_dot_pi/private_agent run check` for Pi, and inspect `omp models --json commandcode/` for Omp: changed live rows must show the expected `cost`, `input`, and controllable `thinking` levels without config warnings. Restart both clients and send a small request to a changed Go model in each; `/commandcode-status` must report `transport: generate` and HTTP 200. In Omp, keep extension discovery enabled (`--no-tools` disables it). Report any host that could not be verified separately.
4. Follow [reference/pareto-frontier.md](reference/pareto-frontier.md) once after both model outputs are reconciled and validated.

## Fields

- Both hosts: `cost` is display-only; add it when rates are missing or have changed. Set `input` and `reasoning` only where the upstream snapshot verifies them.
- Pi `thinkingLevelMap`: map each supported level to its wire value, set absent levels through `high` to `null`, omit unsupported `xhigh`/`max`, and omit `off`.
- Omp `thinking`: use `mode: effort`, the ordered `efforts` list of supported levels, and an explicit `effortMap` for those levels. Include identity mappings: the plugin's generate transport only sends a level that has a map entry. If upstream has no knob, preserve `reasoning: true` but omit `thinking` and any wire mapping. Omp may show a generic ladder for such a model; those levels do not send `reasoningEffort`.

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

The same override in Omp:

```yaml
providers:
  commandcode:
    modelOverrides:
      meta/muse-ember:
        reasoning: true
        input: [text, image]
        thinking:
          mode: effort
          efforts: [low, medium, high, xhigh, max]
          effortMap: { low: low, medium: medium, high: high, xhigh: xhigh, max: max }
        cost: { input: 0.1, output: 0.5, cacheRead: 0.004, cacheWrite: 0 }
```

`/commandcode-status` verifies transport, not an override. Its capability and price messages still come from the pinned plugin snapshot in both hosts; verify effective metadata in the host's model list.

## Guardrails

- The pin lives in more than two places: `dot_config/nvim/lua/plugins/ai.lua` (`commit` and the `build` string), `symlinks/pi/agent/settings.json` (the `packages` entry and the `extensionChangelogVersions` key), and every `symlinks/nvim/*/lazy-lock.json` that contains the plugin (currently macos, termux, fedora-asahi, windows, wsl-arch, and omarchy). All six lockfiles currently point at `0137ace`; check the host you are on before assuming anything above.
- The pin is dead once `src/transport.ts` loses `upgrade_required`/`generate`, whatever the version string claims.
- Keep Command Code keys in each agent's credential store.
