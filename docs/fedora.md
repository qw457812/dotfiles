# Fedora Asahi Remix

[Initialize the checkout](../README.md#preview-and-apply) and run these commands
there to preview the [Fedora manifest](../system-packages/manifests/fedora/mise.toml).
Use mise with DNF COPR support. Install `dnf5-plugins` if `dnf5 copr` is unavailable.

```sh
sudo dnf5 copr enable jdxcode/mise
sudo dnf5 install just mise
mise trust system-packages/manifests/fedora/mise.toml
mise -C system-packages/manifests/fedora bootstrap packages apply --manager dnf --dry-run
```

If the preview looks right, run `just packages`. Removing a COPR from the
manifest doesn't disable it.

Check that `libime_tabledict` is available before applying the TigerCode table.
Kanata runs as a [systemd user service](../dot_config/systemd/user/kanata.service.tmpl)
for the built-in MacBook keyboard.
