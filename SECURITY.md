# Security Policy

## Supported versions

SignalDeck is at M0 (software chain complete, hardware validation ongoing). Security fixes are applied to the `main` branch on a best-effort basis. There are no long-term support branches yet.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository (Security tab → Report a vulnerability). Do not open a public issue for an unfixed vulnerability.

Include:

- Affected component and version/commit
- Reproduction steps or a proof of concept
- Impact assessment (for example: token forgery, unauthenticated command execution, data exposure)
- Whether the issue requires LAN access or can be triggered remotely

You will get an acknowledgement as soon as possible. Please allow time for a fix before public disclosure.

## Threat model and known limitations

This project is designed for a trusted LAN and is **not hardened for direct internet exposure**.

- The control service speaks HTTP and WS without TLS. Use a TLS-terminating reverse proxy if the network is not fully trusted.
- The admin console uses a single administrator account. There are no roles or per-user permissions yet.
- The tablet uses one shared token. Anyone holding it can preview screens, route touches and switch TVs.
- Device tokens are stored as SHA-256 + pepper and returned only once at creation, but the default development tokens are public and must be replaced.
- OBS CEF debugging ports are unauthenticated. They must stay bound to `127.0.0.1`; never expose them to the LAN.
- MediaMTX is configured with open publish/read permissions in the example file. Restrict publish/read users and network access before production use.
- Demo data (`SEED_DEMO=true`) seeds known tokens. Disable it for real deployments.
- The control service warns while development defaults are in use and refuses to start with `NODE_ENV=production` until they are replaced.

## Deployment checklist

1. Copy `server/.env.example` to `server/.env`; replace the admin password, JWT secret, page token, tablet token, device token pepper and MediaMTX API password with long random values.
2. Set `SEED_DEMO=false` and remove demo devices/screens.
3. Rotate all device tokens after changing the pepper (existing hashes become invalid).
4. Put HTTPS/WSS in front of port 8080 and restrict access to the streaming host, tablets and TVs.
5. Keep ports 9997 and the OBS CDP ports bound to localhost.
6. Restrict MediaMTX publish/read permissions and firewall RTMP/RTSP to the streaming host and players.
7. Back up `server/data/control.db` and keep it out of version control.
