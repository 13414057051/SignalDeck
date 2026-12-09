# SignalDeck

LAN multi-screen control: N live browser/3D feeds from OBS, distributed by MediaMTX, played on any number of Android TVs, previewed and controlled from an Android tablet, with a web admin, config center and audit trail.

[中文说明](README.zh-CN.md) | [Documentation](docs/README.md) (currently in Chinese)

> Status: **M0 software chain complete, hardware validation ongoing**. The OBS → MediaMTX → RTSP/WHEP chain, tablet preview/touch, TV playback and switching, config center and command history are implemented and tested. Real TV hardware decode (Xiaomi TV 4A), 5/8/12-screen scale and some reliability items are still pending. This is not a production-hardened release.

## Why this exists

Digital signage projects distribute scheduled media. Game-streaming projects stream a single source. This project is different: it keeps **N live interactive sources** (typically OBS Browser Sources rendering web/3D content), lets a tablet **preview all of them and touch the real content page**, and lets any TV switch to any source on command.

- Dynamic N screens and M TVs; no hard-coded "5 screens" assumptions
- Tablet: RTSP grid preview, native WHEP fullscreen, pinch zoom, right-button view drag, floating control ball
- Touch backchannel: normalized coordinates over WebSocket, with OBS CEF/CDP fallback for pages that do not integrate a WebSocket
- TV: Media3 RTSP playback, heartbeat, command lifecycle, 3-second reconnect, optional second TV package (TV2)
- Admin: screens, TVs, commands, config center with scoped overrides and version rollback, audit log
- All local: no cloud account, no public internet dependency

## Architecture

```text
OBS x N --RTMP--> MediaMTX --WebRTC/WHEP--> Android tablet
                       |----RTSP----------> Android TV x M
                       |----HLS-----------> compatibility fallback

Android tablet --HTTP/WS--> control service (:8080) --WS--> content pages
Web admin      --HTTP/WS--> control service (:8080) --WS--> TV apps
```

The streaming host runs **N OBS instances + 1 MediaMTX + 1 control service**.

| Component | Stack | Role |
|---|---|---|
| `server/` | Fastify, WebSocket, SQLite (better-sqlite3) | Screens/devices, touch routing, commands, config center, audit, static hosting |
| `admin/` | React 18, Ant Design 5, Vite | Operations console |
| `android/shared` | Kotlin, kotlinx.serialization | Shared protocol models and URLs |
| `android/tablet` | Kotlin, Compose, Media3, WebRTC | Preview grid, WHEP fullscreen, touch, TV switching |
| `android/tv` | Kotlin, Compose, Media3 | Pairing, heartbeat, RTSP playback, auto-reconnect |
| `pages/` | HTML/JS | Demo OBS Browser Source page with `/ws/content` integration |
| `deploy/` | MediaMTX config, PowerShell scripts | One-click start/stop, instance manifest |
| `docs/` | Markdown | Architecture, API, verification records, decisions, troubleshooting |

## Quick start

Requirements: Node.js 22+, npm 10+.

```bash
npm install
npm run build
npm start
```

Open:

```text
Admin console: http://127.0.0.1:8080/admin/
Demo page:     http://127.0.0.1:8080/pages/screen.html?screenId=screen-1&token=dev-page-token
```

Development mode:

```bash
npm run dev:server   # control service :8080
npm run dev:admin    # admin dev server :5173, proxies API/WS to 8080
```

Default development credentials (local only, replace before any real deployment):

| Purpose | Default |
|---|---|
| Admin | `admin` / `change-me` |
| Page token | `dev-page-token` |
| Tablet token | `dev-tablet-token` |
| Demo TVs 1-5 | `tv-1-token` ... `tv-5-token` |

### MediaMTX

The MediaMTX binary is **not committed** to this repository. Download a release from [bluenviron/mediamtx](https://github.com/bluenviron/mediamtx/releases), place it under `tools/mediamtx/`, and copy `deploy/system.example.json` to `deploy/system.json` with your local paths.

Recommended MediaMTX baseline is in [deploy/mediamtx/mediamtx.yml](deploy/mediamtx/mediamtx.yml). Ports: RTMP 1935, RTSP 8554, WebRTC 8889, HLS 8888, API 9997 (localhost only).

### OBS

One portable OBS instance per screen. Each instance loads its content page as a Browser Source and pushes to MediaMTX:

```text
rtmp://<stream-host>:1935/{streamPath}
```

H.264 CBR, 1-second keyframe interval, `bframes=0` (MediaMTX WebRTC rejects B-frames), x264 `veryfast`/`zerolatency`. Details and the exact `streamEncoder.json` are in [docs/10-m0-results.md](docs/10-m0-results.md) and [docs/09-decisions.md](docs/09-decisions.md).

### Android apps

```bash
cd android
./gradlew :tablet:assembleDebug
./gradlew :tv:assembleDebug
./gradlew :tv:assembleTv2    # second TV package, applicationId suffix .tv2
```

APKs are written to `android/*/build/outputs/apk/`. The TV module supports Android 6.0 (API 23); the tablet module targets modern Android. Set the control-service LAN address in the in-app settings dialog on first launch.

## Security

This is a LAN development skeleton. Before exposing it beyond a trusted network:

1. Copy `server/.env.example` to `server/.env` and replace **every** secret (admin password, JWT secret, page/tablet tokens, device token pepper, MediaMTX API password).
2. The control service prints a warning while development defaults are in use and refuses to start with `NODE_ENV=production` until they are replaced.
3. Put HTTPS/WSS in front of the control service. Plain HTTP/WS is not encrypted.
4. Keep OBS CEF debugging ports bound to `127.0.0.1`; they are unauthenticated by design.
5. Rotate device tokens; they are stored as SHA-256 + pepper and shown only once at creation.

See [SECURITY.md](SECURITY.md) for the threat model and reporting process.

## Documentation

The design and verification docs are in Chinese:

- [docs/README.md](docs/README.md) — index and reading order
- [docs/01-architecture.md](docs/01-architecture.md) — components, data flows, identity model
- [docs/04-api.md](docs/04-api.md) — REST and WebSocket API
- [docs/05-android-apps.md](docs/05-android-apps.md) — tablet/TV app design and builds
- [docs/08-status-and-roadmap.md](docs/08-status-and-roadmap.md) — implemented vs pending
- [docs/09-decisions.md](docs/09-decisions.md) — key decisions and rejected alternatives
- [docs/12-troubleshooting.md](docs/12-troubleshooting.md) — known pitfalls

## Roadmap

- Real TV hardware validation (Xiaomi TV 4A / API 23), restart and network-loss recovery
- 5/8/12-screen capacity and tablet decode limits
- Runtime applier for config changes (OBS/MediaMTX restart or live apply)
- Pending command replay when a TV reconnects
- Tablet preview pagination/lazy loading for large N
- Admin roles, HTTPS/WSS, rate limiting and replay protection

## License

MIT. See [LICENSE](LICENSE).

OBS, MediaMTX, Fastify, Ant Design, AndroidX Media3 and WebRTC are separate projects with their own licenses. This repository does not bundle OBS or the MediaMTX binary.
