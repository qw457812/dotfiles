# VPS setup

This playbook runs from the dotfiles checkout with `ansible-core`. It uses the
existing `ssh vps2` alias and does not run from `chezmoi apply`. On a fresh
VPS, establish SSH access first (for example, with a provider-provisioned key).

```sh
ansible -i servers/inventory.ini xray -m ansible.builtin.ping
ansible-playbook -i servers/inventory.ini servers/playbook.yml --syntax-check
```

Before deploying, confirm the A record for `vps2.jkdf.us.kg` points directly to
the VPS and that the provider firewall allows TCP 443. The service listens on
IPv4 only. The Xray endpoint and REALITY target are set in `host_vars/vps2.yml`.
Before changing the target, verify TLS 1.3 and HTTP/2 from the VPS. Xray forwards unauthenticated
connections to this target; avoid a broadly shared CDN endpoint.

```sh
just vps2-setup   # system defaults and Xray
just vps2-system  # system defaults only
just vps2-xray    # Xray only
```

The inventory assigns system tasks to `[vps]` and Xray tasks to `[xray]`.
Each recipe limits execution to `vps2`.

The Xray play validates the new config before replacing it and restarts Xray
only if the service inputs change. After deployment, test with Mihomo from
outside the VPS, then run the play again and check that the service PID is
unchanged.

The system play sets BBR and `fq` as defaults. Changing the default queue does
not replace an active interface's queue. Run `tc qdisc show dev eth0` after a
reboot or a planned queue reset to verify the active queue.

For Mihomo, put only the UUID, public key, short ID, and connection settings in
the existing age-encrypted client template. Use `vps2.jkdf.us.kg` as `server`,
the verified target as `servername`, and
`reality-opts.support-x25519mlkem768: true`. Never copy the private key into the
client template.

## Restore after reinstalling vps2

1. Confirm `ssh vps2` reaches the replacement VPS. If its public IPv4 changed,
   update the `vps2` SSH alias, the DNS A record, and the matching Mihomo
   `IP-CIDR` DIRECT rule.
2. Before running the playbook, copy the complete Xray identity from the
   Bitwarden Secure Note to `/etc/xray/identity.json` on the replacement VPS.
   If `/etc/xray` does not exist yet, create it as root with mode `0700`.
   Keep the identity owned by `root:root` with mode `0600`. Do not overwrite an
   existing identity without checking which clients use it.
3. Run the playbook and verify the new VPS's exit IP through Mihomo. The
   playbook reuses the restored identity, so client credentials stay the same.
   Without the backup, it generates a new identity and the client credentials
   must be updated.
