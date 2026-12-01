# Dotfiles

I manage my dotfiles for macOS, Fedora Asahi Remix, and Android (Termux) with
[chezmoi](https://www.chezmoi.io/).

## Main tools

- **Editing and coding:** [Neovim](dot_config/nvim/) is my editor. The LazyVim
  configuration is shared, with separate [extras and lockfiles](symlinks/nvim/)
  for each platform. [Pi](private_dot_pi/private_agent/) is my coding agent.
  I use [tmux](dot_config/tmux/tmux.conf.local) largely for
  [Sidekick](dot_config/nvim/lua/plugins/ai.lua): I can start Pi from Neovim,
  detach, and reattach to the same session later.
- **Shell and files:** [Fish](dot_config/private_fish/) is my shell, and
  [Yazi](dot_config/yazi/) is my file manager.
- **Chinese input:** I use [Rime](private_Library/Rime/) with the TigerCode
  schema on all three platforms.
- **Desktop:** My terminals are [Herdr](dot_config/herdr-app/),
  [Rex](dot_config/rex/), and [kitty](dot_config/kitty/). I use
  [Glide](dot_config/glide/glide.ts) for browsing.

## Apply one configuration at a time

On a new machine, install Git, chezmoi, and `delta` (the configured diff viewer).
To see what would change in your Neovim configuration, fetch the source and
preview the diff:

```sh
chezmoi init https://github.com/qw457812/dotfiles.git
chezmoi diff ~/.config/nvim
```

If the diff looks right, run `chezmoi apply ~/.config/nvim` to apply just Neovim.

Before applying the whole repository, check the platform exclusions in
[.chezmoiignore](.chezmoiignore). A full apply also runs the applicable
`run_*` scripts at the repository root. These install Fish plugins, for
example, and compile the TigerCode table on Linux. Decrypting the Mihomo
configuration requires the age private key for the recipient in
[.chezmoi.toml.tmpl](.chezmoi.toml.tmpl). Keep the key at
`~/.config/chezmoi/key.txt`, outside the repository.

To find the source of a managed file, use `chezmoi source-path`, for example
`chezmoi source-path ~/.config/nvim/init.lua`. If it returns a
`symlink_*.tmpl` file, that template defines where the link points. To change
Pi's settings, edit [settings.json](symlinks/pi/agent/settings.json); edit the
[link template](private_dot_pi/private_agent/symlink_settings.json.tmpl) only
to change the destination. The [symlinks/](symlinks/) directory stays in this
checkout; chezmoi does not copy it to `~/symlinks/`.

## Keyboards and input methods

On the MacBook, pressing `j` and `k` together sends `Esc` on both macOS and
Fedora. Goku defines the chord on macOS; Kanata defines it on Fedora.

| Platform | Keyboard and desktop | Rime frontend |
| --- | --- | --- |
| macOS | [Goku rules for Karabiner-Elements](dot_config/karabiner.edn), including Glove80 mappings; [yabai](executable_dot_yabairc) and [SketchyBar](dot_config/sketchybar/) | [Squirrel](private_Library/Rime/squirrel.custom.yaml) |
| Fedora Asahi Remix | [Kanata](dot_config/kanata/config.kbd) remaps only the built-in MacBook keyboard. See its [systemd user service](dot_config/systemd/user/kanata.service). | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) |
| Android | [On-screen keyboard layouts and key bindings](dot_config/trime/custom.trime.yaml) | [Trime](dot_config/trime/) |

Edit the shared TigerCode schema and dictionaries in
[private_Library/Rime/](private_Library/Rime/). The Fcitx5 and Trime templates
include those files. Keep frontend-specific changes in the corresponding
frontend configuration.

## Repository tasks

Run `just --list` from the repository root to see the tasks in the
[justfile](justfile). They run separately from `chezmoi apply`.

- **macOS and Fedora Asahi Remix:** After applying the Mihomo configuration,
  run `just mihomo-setup` to configure and start the local service.
- **VPS:** `just vps-setup` and `just vps-firewall` change the remote host.
  Check the [VPS guide](servers/README.md) for prerequisites and verification steps.

### Run Ansible locally on Termux

`just ansible-setup` installs Ansible Core in `~/.venvs/ansible` and tests it
by running a module locally. For subsequent local runs, give Ansible a writable
absolute path: Termux can resolve the default `~/.ansible/tmp` to
`/data/.ansible/tmp` instead of a directory under your home.

```sh
ansible -i localhost, -c local localhost -m ansible.builtin.ping \
  -e "ansible_remote_tmp=$HOME/.ansible/tmp"
```

If the same inventory also manages SSH hosts, set `ansible_remote_tmp` only in
the host variables for the Termux localhost, not globally.
