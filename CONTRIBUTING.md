# Contributing

Thanks for helping improve SignalDeck. The project is at M0: the software chain works, but hardware validation and production hardening are still in progress. Bug reports and fixes that improve reliability on real devices are especially welcome.

## Development setup

Requirements: Node.js 22+, npm 10+, JDK 17, Android SDK (compileSdk 35) for the apps.

```bash
npm install
npm run typecheck
npm run build
npm run dev:server
npm run dev:admin
```

Android:

```bash
cd android
./gradlew :tablet:assembleDebug
./gradlew :tv:assembleDebug
```

On Windows use `gradlew.bat` instead of `./gradlew`.

MediaMTX is not committed. Download a release from upstream and place it under `tools/mediamtx/` for local testing.

## What to work on

- Reproduce and document device-specific issues (TV models, Android versions, codec quirks)
- Tablet preview scaling and decode limits
- TV reconnect, startup recovery and kiosk behavior
- Config runtime applier, pending command replay
- Security hardening: roles, TLS, rate limiting, replay protection

Open an issue before starting a large refactor or a protocol change.

## Pull requests

- Keep changes focused; separate refactors from behavior changes
- Update the relevant docs when behavior, API or configuration changes:
  - API/behavior: `docs/01-architecture.md`, `docs/03-admin-and-config-center.md`, `docs/04-api.md`
  - decisions: append to `docs/09-decisions.md`
  - verification: append to `docs/10-m0-results.md` and update `docs/08-status-and-roadmap.md`
  - pitfalls: append to `docs/12-troubleshooting.md`
- Run `npm run typecheck` and `npm run build` before submitting
- Do not commit secrets, databases, logs, screenshots with real customer content, or the MediaMTX binary

## Documentation language

Design and verification docs are written in Chinese. English is welcome for code comments, commit messages and new high-level docs. Keep both READMEs (`README.md`, `README.zh-CN.md`) consistent when user-facing setup changes.

## Security

Do not report vulnerabilities in public issues. See [SECURITY.md](SECURITY.md).
