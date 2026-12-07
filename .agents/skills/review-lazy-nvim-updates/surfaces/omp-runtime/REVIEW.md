# Omp: checkout, executable, and extension SDK

1. **Record the three versions separately.** Resolve the release at the frozen target SHA. On macOS, record `command -v omp` and `omp --version`; on Termux, trace the `[tools."github:can1357/oh-my-pi"]` entry in `symlinks/mise/config.toml` and `symlinks/mise/mise.lock`, then use `mise exec -- omp --version` on the device if available. Verify that the target release provides the asset selected by each installer. The lazy build hook in `dot_config/nvim/lua/plugins/ai.lua` does not pass the target SHA to either installer. Record the `@oh-my-pi/pi-coding-agent` pin and resolution in `dot_omp/private_agent/package.json` and `bun.lock` separately: `:Lazy update` does not update them.

   **Done when:** the report names the frozen SHA and release, each platform's installer and observed executable version (or marks it unchecked), and the extension SDK pin and resolution.

2. **Trace active consumers.** Read `symlinks/omp/agent/config.yml` and the sources it references, `dot_omp/private_agent/{extensions,models.yml}`, project `.omp/` overrides, and the Sidekick `omp` entry and external-editor pattern in `dot_config/nvim/lua/plugins/ai.lua`. Compare affected settings, provider behavior, events, and extension imports against the frozen source. A check using an older SDK is not evidence for the target.

   **Done when:** each affected consumer has a static finding or an exact-target verification result, with any gaps named.

3. **Verify authorized changes.** Reconcile the installed SHA and executable with the frozen record before applying. If SDK alignment is authorized, pin `@oh-my-pi/pi-coding-agent` to the exact target release, regenerate `bun.lock`, and run `bun run verify` in `dot_omp/private_agent` with that installed SDK. On Termux, install the natives platform addon with `bun install --os linux --cpu arm64` before verifying: bun reports `process.platform` as `android`, so a plain `bun install` skips the `os: "linux"` optional package and leaves the previous release's `.node` in `node_modules`, which the natives loader refuses with `reports @oh-my-pi/pi-natives@<old>, not the @<new> this loader expects`. Report Sidekick smoke tests and Termux `grun` startup separately from extension verification; mark each unchecked if not exercised on the target.

   **Done when:** authorized changes have exact-target results, the installed natives addon version equals the pinned SDK version, and no unchecked runtime is reported as verified.
