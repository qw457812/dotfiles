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

The package list includes Node.js LTS and npm. For clipboard access on
F-Droid, install the [Termux:API app](https://f-droid.org/packages/com.termux.api/)
alongside the `termux-api` package.

If you use [Trime](#trime), set it up before a [full apply](../README.md#preview-and-apply).
The individual targets below don't need the Mihomo key.

## Trime

In Trime 3.3.8+, choose **Profile → Storage → Data storage mode → Sync from
external storage** and select `/storage/emulated/0/trime`. Run
`termux-setup-storage` if needed and install `rsync` with `pkg install rsync`.

The [script](../.chezmoiscripts/run_onchange_after_sync-trime-config.sh.tmpl)
mirrors `~/.config/trime` with `rsync --delete`. Back up local edits first.

```sh
chezmoi apply ~/.config/trime ~/.chezmoiscripts/sync-trime-config.sh
```

The script silently skips sync if either directory or `rsync` is missing.
It runs only on changes, so after fixing the prerequisites, retry with:

```sh
chezmoi cat ~/.chezmoiscripts/sync-trime-config.sh | sh
```

## Pi

Install the CLI, then deploy the lockfiles before installing dependencies:

```sh
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
chezmoi apply ~/.pi/agent
just pi-deps
```

## Oh My Pi (ARM64)

`just packages` installs `glibc-runner`. The [launcher](../dot_local/bin/executable_omp)
uses its `grun` command to run the Linux ARM64 binary without PRoot:

```sh
chezmoi apply ~/.config/mise ~/.local/bin/omp
mise install "github:can1357/oh-my-pi"
omp --version
```

Update with `mise upgrade "github:can1357/oh-my-pi"`, not `omp update`.
To test the [extensions](../dot_omp/private_agent/) with Termux's Bun:

```sh
cd dot_omp/private_agent
bun install --frozen-lockfile --os=android --os=linux
bun run verify
```

## Ansible

Run `just ansible-setup` to create and test `~/.venvs/ansible`. Set an absolute
temp path for Termux localhost so Ansible doesn't write under `/data/.ansible`:

```sh
ansible -i localhost, -c local localhost -m ansible.builtin.ping \
  -e "ansible_remote_tmp=$HOME/.ansible/tmp"
```
