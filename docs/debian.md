# Debian 13 (headless)

## Create the SSH account

On Debian 13 x86_64, create the account once as root. Set a password for
`sudo` and install the authorized keys for SSH:

```sh
useradd -m -G sudo -s /bin/bash qw
passwd qw
install -d -m 0700 -o qw -g qw /home/qw/.ssh
install -m 0600 -o qw -g qw /root/.ssh/authorized_keys /home/qw/.ssh/
```

## Packages

Open a new SSH session as `qw`. Verify that `sudo -v` accepts the account
password. Check that `locale -a` includes `en_US.utf8` for Fish. Install
upstream just (1.56+): Debian 13's version cannot parse the platform
attributes in the [justfile](../justfile). In Bash:

```sh
sudo apt-get update
sudo apt-get install -y git curl
export PATH="$HOME/.local/bin:$PATH"
curl -fsSL https://just.systems/install.sh | bash -s -- --to "$HOME/.local/bin"
sh -c "$(curl -fsLS https://get.chezmoi.io)" -- -b "$HOME/.local/bin"
chezmoi init https://github.com/qw457812/dotfiles.git
cd "$(chezmoi source-path)"
just packages
```

`just packages` configures the [Fish 4 repository](../system-packages/manifests/debian/fish.sources)
and enables the [mise repository](https://mise.jdx.dev/installing-mise.html#apt)
through `extrepo`. It installs missing [packages](../system-packages/manifests/debian/packages.txt)
without requesting upgrades or allowing APT to remove packages.

If Debian's Fish 4.0 is already installed, run
`sudo apt-get update && sudo apt-get install fish` once between
`just packages` and `chezmoi apply`. The shared autopair plugin needs Fish 4.1
or newer. The upstream `fish` package replaces `fish-common` and keeps
`/usr/bin/fish`.

## Apply the dotfiles

[Review the changes](../README.md#preview-and-apply). Chezmoi links `fd` and
`bat` to Debian's `fdfind` and `batcat`. It skips desktop files, SSH, GPG and
Mihomo; no age key is needed.

```sh
chezmoi diff
chezmoi apply
mise install
chsh -s /usr/bin/fish
```

Debian's Atuin lacks `atuin mcp` and its Starship rejects the shared config.
Use `mise upgrade` to update [both alongside Neovim, Node LTS and Yazi](../symlinks/mise/debian/config.toml).

If you sync Atuin, [restore its key](secrets.md) before starting Fish.
Log back in to activate mise in Fish. Start `nvim` before tmux or Yazi: the
[Debian profile](../symlinks/nvim/debian/) installs Oh My Tmux and Yazi plugins.

## Pi

Sidekick can launch Pi, but lazy.nvim skips the Pi plugin group on Debian.
Use the Pi CLI to manage Pi and its extensions. Install it from Fish:

```fish
cd (chezmoi source-path)
just pi-deps
curl -fsSL https://pi.dev/install.sh | sh
```

`chezmoi apply` deploys `~/.pi/agent` (except `bin/himalaya`) and links
`~/.pi/agent/settings.json` to the [shared settings](../symlinks/pi/agent/settings.json).
Debian headless skips the Lazy plugin repos that some shared entries reference;
Pi silently skips missing local paths in `packages`, `extensions`, `skills`,
and `prompts` on startup.

Sandbox defaults to `enabled: false` and needs `bubblewrap` and `socat` (or
`backend: "justBash"`) before enabling. Install [Antigravity CLI](https://antigravity.google/)
(`agy`) separately if needed.
