# VPS setup

This playbook runs from the dotfiles checkout with `ansible-core`. It connects
as `root` through the `vps` SSH alias (`ansible_user=root` in
`servers/inventory.ini`) and does not run from `chezmoi apply`. On a fresh
VPS, establish SSH access first (for example, with a provider-provisioned key).

```sh
ansible -i servers/inventory.ini xray -m ansible.builtin.ping
ansible-playbook -i servers/inventory.ini servers/playbook.yml --syntax-check
```

Before deploying, confirm the A record for `vps.jkdf.us.kg` points directly to
the VPS and that both the provider and host firewalls allow TCP 443. The Xray
endpoint and REALITY target are set in `host_vars/vps.yml`. Before changing the
target, verify TLS 1.3 and HTTP/2 from the VPS. Xray forwards unauthenticated
connections to this target; avoid a broadly shared CDN endpoint.

```sh
just vps-setup     # system defaults and Xray
just vps-firewall  # allow Xray through the existing UFW policy
```

The inventory assigns system tasks to `[servers]` and Xray tasks to `[xray]`.
Each recipe limits execution to `vps`. To run only one part of the setup, use
`--tags system` or `--tags xray` directly, for example:

```sh
ansible-playbook -i servers/inventory.ini servers/playbook.yml --limit vps --tags xray
```

Only `just vps-firewall` installs the UFW collection and explicitly applies the
inbound Xray TCP rule. It requires UFW to be active and does not change the
default policy or SSH rules. Keep the corresponding inbound rule in the
Vultr firewall if a firewall group is attached.

The Xray play validates the new config before replacing it and restarts Xray
only if the service inputs change. After deployment, test with Mihomo from
outside the VPS, then run the play again and check that the service PID is
unchanged.

The system play sets BBR and `fq` as defaults. Changing the default queue does
not replace an active interface's queue. Run `tc qdisc show` after a reboot
or a planned queue reset to verify the active queue.

Hosts with `vps_swap_size_mib` get an active `/swapfile` and an `/etc/fstab`
entry. `vps` uses 1024 MiB. The playbook never replaces or resizes an existing
file and leaves `vm.swappiness` unchanged. Verify with `swapon --show`.

The system play enables daily package list refreshes and unattended upgrades
only from the Debian security suite. Automatic reboots are disabled. On the
VPS, check the schedule with `systemctl list-timers 'apt-daily*'` and simulate
an upgrade with `sudo unattended-upgrade --dry-run`.

For Mihomo, put only the UUID, public key, short ID, and connection settings in
the existing age-encrypted client template. Use `vps.jkdf.us.kg` as `server`,
the verified target as `servername`, and
`reality-opts.support-x25519mlkem768: true`. Never copy the private key into the
client template.

## Restore after reinstalling vps

1. Confirm `ssh root@vps` reaches the replacement VPS. If its public IPv4 changed,
   update the SSH alias, the DNS A record, and the matching Mihomo `IP-CIDR`
   DIRECT rule.
2. Before running the playbook, copy the Xray identity backed up for this node
   to `/etc/xray/identity.json` on the replacement VPS. Do not reuse the
   identity from a different node.
   If `/etc/xray` does not exist yet, create it as root with mode `0700`.
   Keep the identity owned by `root:root` with mode `0600`. Do not overwrite an
   existing identity without checking which clients use it.
3. Run the playbook and verify the new VPS's exit IP through Mihomo. The
   playbook reuses the restored identity, so client credentials stay the same.
   Without the backup, it generates a new identity and the client credentials
   must be updated.
