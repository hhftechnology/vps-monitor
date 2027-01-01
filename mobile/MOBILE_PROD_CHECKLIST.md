# Mobile production validation checklist

Use this after deploying the backend to a VPS with Docker running.

## 1) API smoke test

Run from the repo:

```bash
chmod +x home/scripts/mobile-api-smoke.sh
VPS_MONITOR_USERNAME=admin \
VPS_MONITOR_PASSWORD='your-password' \
home/scripts/mobile-api-smoke.sh https://your-server:6789
```

Expected:
- `auth/login`, `auth/me`, `system/stats`, `alerts`, `alerts/config`, and `devices/register` pass
- `containers`, `images`, and `networks` pass when Docker is reachable on the VPS

## 2) Mobile login

- Open the mobile app
- Validate the required connection mode for the deployment:
  - Direct
  - Proxy Basic Auth
  - Pangolin
- For each required mode, connect with:
  - server URL or Pangolin URL
  - proxy credentials when reverse proxy auth is enabled
  - Pangolin token in `tokenId.tokenSecret` format when Pangolin protects the route
  - username/password if backend auth is enabled
- If the deployment is LAN-only or HTTP-only, confirm Insecure/LAN Mode is required and works
- Confirm the walkthrough appears on first authenticated launch
- Complete or skip the walkthrough
- Confirm you land on the dashboard after walkthrough completion
- Open the header menu and verify:
  - About Us opens
  - Replay Walkthrough reopens the tutorial

## 3) Containers dashboard

- Dashboard loads without error
- System stats cards populate
- Search filters results
- State chips filter correctly
- Tap a container card to open details

## 4) Container detail

- **Logs**: stream loads, search works, pause/resume works
- **Stats**: live stats connect for a running container
- **Terminal**: interactive shell opens for a running container
- **Env**: variables load; edit/save works when not in read-only mode
- If using Proxy Basic Auth or Pangolin, confirm logs/stats/terminal still work through the same connection profile

## 5) Container actions

For a test container:
- Start
- Stop
- Restart
- Confirm state updates on dashboard and detail page

If server is read-only:
- confirm action buttons are hidden/disabled
- confirm warning banner explains why

## 6) Images

- Images list loads
- Pull dialog opens
- Select host
- Pull a small image like `hello-world:latest`
- Delete a test image

If server is read-only:
- pull/delete actions should be unavailable

## 7) Networks

- Networks list loads
- Open a network detail page
- Connected containers navigate correctly into container detail

## 8) Alerts

- Alerts page loads
- Alert config values are shown
- Acknowledge one alert
- Acknowledge all alerts
- Toggle show/hide acknowledged

## 9) About Us

- About Us page loads from the header menu
- Version/build info is shown
- Repo/support links open correctly
- Replay Walkthrough works from the About page

## 10) Optional push check

Only if you explicitly enabled:

```bash
VITE_ENABLE_PUSH_NOTIFICATIONS=true
```

Verify:
- app does not crash during push registration
- backend accepts `/api/v1/devices/register`

## 11) Failure triage

If a page fails, collect:
- screenshot of the mobile error state
- backend response text shown in the app
- result of `home/scripts/mobile-api-smoke.sh`
- backend logs around the failing request
