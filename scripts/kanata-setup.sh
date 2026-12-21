#!/usr/bin/env bash
set -euo pipefail

kanata --check --cfg "$HOME/.config/kanata/config.kbd"

# https://github.com/jtroo/kanata/blob/main/docs/setup-linux.md
rules=/etc/udev/rules.d/99-input.rules
rule='KERNEL=="uinput", MODE="0660", GROUP="uinput", OPTIONS+="static_node=uinput"'
if [[ -e "$rules" ]] && ! grep -Fxq "$rule" "$rules"; then
    echo "Existing $rules differs; review it before adding the Kanata rule." >&2
    exit 1
fi

getent group uinput >/dev/null || sudo groupadd --system uinput
sudo usermod -aG input,uinput "$(id -un)"
sudo modprobe uinput
if [[ ! -e "$rules" ]]; then
    echo "$rule" | sudo tee "$rules" >/dev/null
fi
sudo udevadm control --reload-rules
sudo udevadm trigger --settle /sys/class/misc/uinput

systemctl --user daemon-reload
systemctl --user enable kanata.service
if [[ $(loginctl show-user "$(id -un)" -p Linger --value) == yes ]]; then
    echo "User lingering is enabled. Reboot to refresh the user manager's groups."
else
    echo "Log out fully and back in to refresh group membership."
fi
echo "Then check: systemctl --user status kanata.service"
