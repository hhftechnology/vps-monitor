# VPS Monitor Mobile

Mobile client for the VPS Monitor backend.

This app is a React + Vite + Capacitor mobile UI for monitoring and managing Docker hosts from a phone-sized interface.

## Current feature set

- Stored log search, Compose actions, volumes and collection health
- Image updates, container limits and platform deployments
- Alert history, rules, channels and silences
- Host management, users, tokens, OIDC, storage, redaction, backups and audit history

- Connection profiles for direct access, reverse proxies with Basic Auth, and Pangolin
- Authenticated login and URL-only login
- Dashboard with:
  - system stats summary
  - container search/filter
  - container state cards
- Container detail with:
  - logs
  - live stats
  - terminal
  - environment variables
- Dedicated live stats page for running containers
- First-launch walkthrough with replay support
- About Us page with app info and support/repo links
- Images list, pull, and delete
- Networks list and network detail
- Alerts list, alert config, acknowledge one, acknowledge all
- Read-only mode handling in mobile UI

## App routes

- `/login`
- `/`
- `/stats`
- `/walkthrough`
- `/about`
- `/container/:id?host=...`
- `/images`
- `/networks`
- `/network/:id?host=...`
- `/alerts`

## Connection profile behavior

Direct connections persist the server URL and the backend session token or URL-only flag. Proxy and Pangolin connections keep the entire session in memory, including the backend token. Reconnect after a reload or process restart. On upgrade, the app clears saved Proxy and Pangolin profiles and their sessions instead of treating their addresses as Direct connections.

Supported transport modes:

- `direct` — connect straight to the VPS Monitor backend
- `proxy-basic` — send proxy Basic Auth on HTTP and embed proxy credentials in WebSocket URLs
- `pangolin` — send Pangolin headers on HTTP and attach the combined token to WebSocket URLs

Notes:

- URL input accepts domains, IPs, and `host:port`. Use the separate credential fields. URLs with user information, query parameters or fragments are rejected.
- Scheme-less input resolves as HTTPS first and only falls back to HTTP when Insecure/LAN Mode is enabled
- Existing backend JWT auth remains layered on top of the transport profile
- In proxy mode, protected HTTP API calls send the backend JWT as a `token` query param because the proxy already consumes the `Authorization` header

## Backend API expectations

The mobile app targets the Go backend under `home/` and currently uses these mobile-facing endpoints:

- `POST /api/v1/auth/login`
- `GET /api/v1/auth/me`
- `GET /api/v1/system/stats`
- `GET /api/v1/containers`
- `GET /api/v1/containers/:id`
- `POST /api/v1/containers/:id/start`
- `POST /api/v1/containers/:id/stop`
- `POST /api/v1/containers/:id/restart`
- `POST /api/v1/containers/:id/remove`
- `GET /api/v1/containers/:id/logs/parsed`
- `GET /api/v1/containers/:id/env`
- `PUT /api/v1/containers/:id/env`
- `WS /api/v1/containers/:id/stats`
- `WS /api/v1/containers/:id/exec`
- `GET /api/v1/images`
- `POST /api/v1/images/pull?host=...&image=...`
- `DELETE /api/v1/images/:id?host=...&force=true`
- `GET /api/v1/networks`
- `GET /api/v1/networks/:id?host=...`
- `GET /api/v1/alerts`
- `GET /api/v1/alerts/config`
- `POST /api/v1/alerts/:id/acknowledge`
- `POST /api/v1/alerts/acknowledge-all`
- `POST /api/v1/devices/register`

Terminal route note:
- The mobile container terminal is implemented over WebSocket and connects to `WS /api/v1/containers/:id/exec`.
- Older discussions or screenshots may refer to `/api/v1/containers/:id/terminal`; in the current codebase, `/exec` is the active endpoint exposed by the backend and used by the mobile app.

## Project structure

- `src/App.tsx` — router and app shell
- `src/pages/` — route-level mobile screens
- `src/components/` — reusable UI and feature pieces
- `src/hooks/` — data and realtime hooks
- `src/lib/connection.ts` — connection profile types, URL normalization, candidate building, Pangolin parsing
- `src/lib/api-client.ts` — HTTP/WS URL building, shared transport auth, backend token handling, API errors
- `src/lib/onboarding.ts` — walkthrough persistence helpers
- `src/lib/push-notifications.ts` — native push bootstrap (gated)
- `src/test/` + colocated `*.test.ts(x)` — tests

## Tech stack

- React 19
- TypeScript
- Vite 8
- React Router 6
- TanStack Query 5
- Capacitor 8
- Tailwind CSS
- YADS component library
- Vitest + Testing Library
- xterm.js for terminal access
- Recharts for charts

## Development

Install dependencies:

```bash
cd mobile
pnpm install --frozen-lockfile
```

Run the web/mobile UI in dev mode:

```bash
pnpm run dev
```

Build web output:

```bash
pnpm run build
```

Run tests:

```bash
pnpm run test
```

Lint:

```bash
pnpm run lint
```

Typecheck:

```bash
pnpm exec tsc -p tsconfig.app.json --noEmit
```

## Capacitor workflows

Build Capacitor-compatible web assets:

```bash
pnpm run build:mobile
```

Sync native projects:

```bash
pnpm run cap:sync
```

Open Android Studio project:

```bash
pnpm run cap:android
```

Open Xcode project:

```bash
pnpm run cap:ios
```

## Native behavior notes

- Capacitor is configured in `capacitor.config.ts`
- Native app lifecycle invalidates queries when the app returns to foreground
- Splash screen, status bar, and keyboard behaviors are configured for native builds
- The native background runner checks for changes in unacknowledged alerts for Direct connections only.

## Push notifications

Enable remote push at build time.

```bash
VITE_ENABLE_PUSH_NOTIFICATIONS=true pnpm run build:mobile
pnpm exec cap sync
```

Sign in as an administrator and grant notification permission. The app registers with `POST /api/v1/devices/register` and requests removal with `DELETE` on logout. The server stores registrations next to its configuration and checks the account and session expiry before delivery. A disconnected device may remain registered until expiry.

Mount provider keys read-only outside the data volume. Keep credentials outside the repository.

- Android uses `FCM_SERVICE_ACCOUNT_FILE` for the Firebase service account JSON path. Configure the matching Android app with its Firebase configuration before building.
- iOS uses `APNS_KEY_FILE` for the signing key path, `APNS_TEAM_ID`, `APNS_KEY_ID` and `APNS_TOPIC` for the signed app’s bundle identifier. Enable Push Notifications in Xcode. Set `APNS_SANDBOX=true` for development provisioning.

The server sends generic notifications for unmuted alerts and configured scan completions. Logs and scan results stay on the server. An unconfigured platform returns an inactive registration response.

## Walkthrough and About Us

- Walkthrough auto-opens on first authenticated launch until completed
- Walkthrough can be replayed from the header menu and About Us page
- About Us includes:
  - app purpose
  - feature summary
  - version/build info
  - repo/support links

## Verification and smoke testing

Backend/mobile API smoke test from repo root:

```bash
chmod +x home/scripts/mobile-api-smoke.sh
VPS_MONITOR_USERNAME=admin \
VPS_MONITOR_PASSWORD='your-password' \
home/scripts/mobile-api-smoke.sh https://your-server:6789
```

Full real-device checklist:

- `mobile/MOBILE_PROD_CHECKLIST.md`

## Known limitations

- Container/image/network features require the backend host to have Docker daemon access
- Terminal and live container stats require a running container and working WebSocket path to the backend
- Live push delivery requires provisioned builds, provider credentials and a device.
- Production build currently emits a Vite chunk-size warning

## Recommended validation order

1. Run backend smoke test
2. Login from the mobile app with each required connection mode
3. Validate dashboard + stats
4. Validate one running container end-to-end
5. Validate images and networks
6. Validate alerts
7. Validate native Capacitor build on device/emulator
