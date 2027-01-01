# Termux

## Packages and dotfiles

Review the [Termux package list](../system-packages/manifests/termux/packages.txt),
then run in Bash:

```sh
pkg install git chezmoi just
chezmoi init https://github.com/qw457812/dotfiles.git
cd "$(chezmoi source-path)"
just packages
```

The package list installs Node.js LTS and npm. For Android clipboard access
with the F-Droid build, also install the [Termux:API app](https://f-droid.org/packages/com.termux.api/);
the `termux-api` package supplies only the shell commands.

[Preview the dotfiles](../README.md#preview-and-apply) before applying them.
A full apply can write to Android storage, so check [Trime](#trime) first.
Without the [Mihomo age key](secrets.md), select individual targets as below
or add `--exclude=encrypted` to both `chezmoi diff` and `chezmoi apply`.

## Trime

For Trime 3.3.8+, select **Profile → Storage → Data storage mode → Sync from
external storage** and choose `/storage/emulated/0/trime`. Give Termux storage
access with `termux-setup-storage` if needed. Install `rsync` separately with
`pkg install rsync` before the first sync.

The [sync script](../.chezmoiscripts/run_onchange_after_sync-trime-config.sh.tmpl)
copies `~/.config/trime` to that folder. **Back up any local changes first:**
it uses `rsync --delete`, so files absent from the source can be removed.
The script excludes runtime data such as `build/`, `sync/` and `*.userdb/`.

```sh
chezmoi apply ~/.config/trime ~/.chezmoiscripts/sync-trime-config.sh
```

The script exits silently if either directory or `rsync` is missing.
Because it runs on change, a second apply may not retry a skipped sync.
After fixing the prerequisites, rerun the rendered script directly:

```sh
chezmoi cat ~/.chezmoiscripts/sync-trime-config.sh | sh
```

## Pi

Install the CLI separately. From the checkout, apply the agent config
**before** running `just pi-deps`: it reads the deployed lockfiles, not the
ones in the checkout.

```sh
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
chezmoi apply ~/.pi/agent
just pi-deps
```

Rerun `just pi-deps` after applying dependency changes.

## Oh My Pi (ARM64)

`just packages` installs `glibc-runner`. The [launcher](../dot_local/bin/executable_omp)
uses its `grun` command to run the Linux ARM64 binary without PRoot:

```sh
chezmoi apply ~/.config/mise ~/.local/bin/omp
mise install "github:can1357/oh-my-pi"
omp --version
```

Update with `mise upgrade "github:can1357/oh-my-pi"`, not `omp update`.
To test the [Omp extensions](../dot_omp/private_agent/) from the checkout with
Termux's Bun, install dependencies for both runtimes:

```sh
cd dot_omp/private_agent
bun install --frozen-lockfile --os=android --os=linux
bun run verify
```

## Ansible

`just ansible-setup` creates `~/.venvs/ansible` and tests it
against localhost. Give local runs an absolute temp path so Ansible doesn't
try to write under `/data/.ansible`:

```sh
ansible -i localhost, -c local localhost -m ansible.builtin.ping \
  -e "ansible_remote_tmp=$HOME/.ansible/tmp"
```

In a mixed inventory, set `ansible_remote_tmp` for the Termux localhost only.
