# 3awedlou · React Native mobile app

Native mobile application for the 3awedlou smart PET recycling machine.

Built with **React Native 0.86.3 + Expo SDK 57.0.25 + TypeScript 6.0.3** and
React Navigation v7 (bottom tabs + native stack). Device auth uses
`expo-secure-store` (hardware-backed, never plain AsyncStorage). Machine data —
telemetry, sessions, production, recycling — comes from the Symfony API. Alerts
are derived in the app from that real backend state; the backend has no alert
resource.

This app shares the **same backend and contract as the web app** (the backend
README is the contract).

Repository map and the honest state of every part:
[https://github.com/AnouerChouikhgithub/pet-recycling-filament-system/blob/main/docs/PROJECT-OVERVIEW.md](https://github.com/AnouerChouikhgithub/pet-recycling-filament-system/blob/main/docs/PROJECT-OVERVIEW.md).

## Backend setup (first run)

1. Start the Symfony backend (`../PET-Recycling-Filament-System-Backend/README.md`).
   For a **physical phone** the server **must bind `0.0.0.0`**. `127.0.0.1`,
   `localhost`, `::1` and even `192.168.x.x:<port>` bind one interface only: the
   API then answers on this PC and nowhere else, and the phone fails with a
   network error that looks exactly like a bug in the app.

   ```bash
   # 0.0.0.0 = every interface, which is what the phone needs
   php -S 0.0.0.0:8000 -t public
   ```

2. **The port is a local choice.** `8000` is only the convention used in these
   examples; any free port works, provided the same port appears in three
   places: the `php -S` bind, `EXPO_PUBLIC_API_BASE_URL`, and (if Windows
   asks) the firewall rule. Check what is already listening with
   `netstat -ano \| findstr :8000` — if another service holds it, use another
   port (e.g. `8001`) instead of stopping that service.
3. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_BASE_URL` to that same
   host and port:
   - **Physical device (Expo Go):** `http://<PC LAN IP>:<port>/api`, e.g.
     `http://192.168.1.109:8000/api` — `localhost` on the phone is the phone.
   - **Android emulator:** `http://10.0.2.2:<port>/api` maps to the host.
   - **Browser on this PC:** `http://127.0.0.1:<port>/api`.
4. Restart Metro after changing `.env` (`npm start -- -c`); values are embedded
   at start.

Verify the API from the PC **and** from the phone's browser before blaming the
app — `200 {"status":"ok"}` from both proves bind, port and firewall at once:

```bash
curl http://<PC LAN IP>:<port>/api/health
```

Exact physical-phone sequence (same Wi-Fi; replace the IP with `ipconfig`'s
IPv4 address of this PC and the port with the one you chose):

```bash
# one free port for both terminals — 8000 is only the convention
PORT=8000

# terminal 1 — backend reachable from the LAN, not only loopback
php -S 0.0.0.0:$PORT -t public

# terminal 2 — mobile, from the repository root (same port)
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.109:$PORT/api npm start -- -c
```

Metro then prints an `exp://<PC LAN IP>:8081` URL; the phone loads the bundle
over Wi-Fi, so no USB or `adb reverse` is needed. If it prints
`exp://localhost:8081` instead, Metro is bound to loopback — see Troubleshooting.

On Windows, allow Node/PHP through the firewall for the private network if the
phone times out. `127.0.0.1`/`localhost` in the phone's browser is the phone
itself, never this PC.

Dev accounts come from the backend **demo fixtures** (development only).
The fixture load takes their password from `DEV_FIXTURE_PASSWORD`; no password
lives in any repository. The backend must point at `db_3awedlou_demo`.

## Run it

```bash
npm install
npm start          # Expo dev server + QR code
```

Scan the QR code with Expo Go (Android) or the Camera app (iOS). Phone and PC
must be on the same Wi-Fi, or use the Android emulator.

| Command | What it does |
|---|---|
| `npm start` | Expo dev server (Metro) with QR code |
| `npm start -- -c` | Same, clearing the Metro cache (required after `.env` changes) |
| `npm run android` | Start + launch on a connected Android device/emulator |
| `npm run ios` | Start + launch in the iOS simulator (macOS only) |
| `npm run typecheck` | Strict `tsc --noEmit` |
| `npm test` | Compiles pure modules, runs 56 Node tests, then 5 Jest suites / 30 tests |
| `npx expo export --platform android --output-dir dist` | Metro production bundle smoke test |

## Screens and backend calls

Tabs: **Home, Machine, Recycling, Impact, Profile**. Stack: **History,
Filament, AgentChat**.

| Screen | Backend calls |
|---|---|
| Login / register (auth gate) | `POST /auth/login`, `POST /auth/register`, `GET /me` on restore |
| Home | `GET /machines`, `GET /machines/{id}/dashboard`, sessions; 3 s dashboard refresh, stopped in the background |
| Machine | dashboard from context; `GET`/`PUT /machines/{id}/controls` (three cards: Cooling fans, Stepper motor, Temperature target, each with its own Apply); `POST /machines/{id}/commands` (start/pause/resume/stop) |
| Recycling | recycling totals, sessions (context) |
| Impact | `GET /machines/{id}/recycling` |
| Filament | `GET /machines/{id}/production`; CSV spec sheet via `expo-sharing` |
| History | sessions + telemetry detail from context |
| Profile | `GET /me`, theme/preferences, sign out |
| AI assistant | `POST /agent/chat`, conversation deletes |

## Honesty rules in the UI

* **Unreported is not zero.** `lib/machineView.ts` keeps a channel `null` unless
  the sample is fresh; the UI shows “Not reported”, never a fabricated `0`/`off`.
  The spooler is `unknown` because no spooler channel exists.
* **Temperature is only judged while heating.** A deviation badge appears only
  when `heaterState` is true; a cold barrel with the heater off is not “off-target”.
* **Motor speed is a percentage.** `setMotorSpeed` and telemetry `motorSpeed`
  are **0–100 % of full speed** (100 % = 2500 steps/s) in the backend, web,
  mobile and firmware contracts. Only the ESP32 gateway converts a percentage
  into steps, so this app never shows steps/s and never converts. A speed
  *command* starts at 1 % — the firmware rejects 0 % (use stop/pause); a
  *reported* 0 is still a real reading (motor stopped).
* **The stepper is open loop.** Apply sends `motorSpeed` only — it never
  resumes the motor. The A4988 has no encoder, no coil-current sense and no
  motor-present signal, so the card calls its value the **commanded rate** and
  never claims the motor turns or is connected. A stalled, slipping or
  disconnected motor reads the same.
* **The fan duty is reported, its rotation is not.** `fanSpeedA` and
  `fanSpeedB` (0–100 %) are the applied duty of each fan; `fanSpeed` is the
  contract's combined value, max(A, B), and `extra.fanPercent` is the old
  mirror for samples written before the channels existed. The fans have no
  tachometer, so the app never claims they spin, and it never derives a
  percentage from `fanState`.
* **Two fans, one checkbox.** The Cooling fans card has **Speed applies to both
  fans**, checked by default. Checked shows ONE input and Apply sends
  `{ fanLinked: true, fanPercent }` (one `setFan`). Unchecked shows Fan A and
  Fan B and Apply sends `{ fanLinked: false, fanAPercent, fanBPercent }`
  (`setFanA` + `setFanB`). The checkbox alone sends nothing.
* **Applied is not commanded.** Every card shows the SAVED value, the APPLIED
  value the machine last reported **with its age** (`applied.sampledAt`), and
  the device ack with the age of that ack. A rejection is shown as rejected;
  the firmware's numeric NACK reason is not exposed by the API, and the app
  says so instead of guessing one.
* **Totals are measured only.** PET/filament kilograms come from reported
  recycling/production masses; missing values are labelled, not counted as zero.
  Bottle/CO₂e figures are estimates with the factors stated in the UI.
* **Fault codes come from the backend's table.** `faultCode` 0–6 names the
  fault on the fault card with the backend's own “what to do” steps. A sample
  with **no** code says “not reported” — that is not code 0 (“no fault”). When
  the backend rejected the thermistor reading (`extra.sensorFault`, e.g. the
  open or shorted divider on A7), the reading is labelled **sensor fault**
  instead of a number, and the cause is named without inventing a code.
* **Broker acceptance ≠ execution.** Commands show the backend's `delivery`
  state and never claim the machine ran them; session rows say “session open” or
  “output pending/not reported” instead of “running now”.
* **Polling is labelled polling.** No WebSocket exists; every screen refreshes
  every 3 s while the app is foregrounded and says so.

## Architecture

```text
.
├── App.tsx                     # providers (Auth → Machine) + tab/stack navigation
├── api/
│   ├── client.ts               # fetch + SecureStore token + envelope + 401
│   ├── agent.ts                # assistant endpoints
│   └── index.ts                # auth/machine endpoint wrappers
├── realtime/realtimeService.ts # 3 s polling + AppState pause/resume
├── contexts/                   # Auth, Machine, Theme, Toast
├── data/                       # backend contract types + UI types
├── pages/                      # Home, Machine, Recycling, Impact, Profile, History, Filament, Login, AgentChat
├── components/                 # Shell, SessionCard, charts, ui kit, icons, agent components
├── lib/                        # pure helpers: agentContract, machineView, machineControls,
│                               # machineHonesty, alerts, commandDelivery, telemetryFreshness, useAgentChat
├── __tests__/                  # Node tests for pure modules + Jest render tests
├── theme/                      # design tokens + modes
├── scripts/generate-assets.py  # icon/splash generation helper (writes the PNGs)
├── assets/                     # app icons + splash (PNGs used by app.json;
│                               #  the .svg files are the hand-drawn sources)
└── README.md
```

Key rules:

* **One API contract** — `data/api.ts` mirrors the backend README; never invent
  field names locally.
* **Machine actions are guarded commands** through
  `POST /machines/{id}/commands`; the backend validates state and safe ranges.
* **No fabricated data** — sensors show what the machine last reported; totals
  come from measured records; estimates are labelled.
* **Honest realtime** — polling only; `EXPO_PUBLIC_REALTIME_URL` is a future
  target and does not change the transport.

## Polling / realtime

`realtime/realtimeService.ts` polls `GET /machines/{id}/dashboard` every
`REFRESH_MS = 3_000` and reports `transport: 'polling'`. The same tick re-reads
`GET /machines/{id}/controls` (acks + applied values), so Home and Machine share
one cadence. `AppState` stops the timer in the background and refreshes
immediately on return, so a suspended app neither polls nor shows a stale number
as live. After every command the provider refreshes the dashboard and the
controls at once, not one tick later. There is no WebSocket/SSE client; setting
`EXPO_PUBLIC_REALTIME_URL` neither starts a stream nor disables polling.

## Status

`Implemented` = code plus a passing test or verified local run.
`Prepared` = code exists but is exercised only by mocks/fakes.
`Future` = not implemented.

| Area | State |
|---|---|
| Auth, session restore, secure token storage | Implemented (access + refresh in `expo-secure-store`) |
| Refresh rotation on 401 (single-flight) | Prepared — mocked fetch/SecureStore tests; no device or live-backend run |
| Home/Machine/Recycling/Impact/Filament/History/Profile screens | Implemented |
| Null/stale telemetry, unit and delivery honesty | Implemented (Node + render tests) |
| Motor speed as % (0–100) and fan duty as commanded % | Implemented (Node + render tests); no hardware run |
| Controls cards (fans linked/separate, stepper, temperature) with Apply, “edited, not applied”, applied value + age and device ack | Implemented (Node + render tests); the backend on `feat/controls-v2` serves `fanLinked`/`fanAPercent`/`fanBPercent`, but no phone or emulator run against it has been recorded |
| Sensor fault + fault code card | Implemented (Node + render tests); no real sample with a fault code was seen |
| 3 s auto-refresh while foregrounded, paused in the background | Implemented (Jest AppState test) |
| Guarded command UI with delivery copy | Implemented (backend guard verified; no physical device) |
| Alerts + read state | Implemented (derived client-side) |
| CSV spec-sheet export | Implemented (depends on device sharing availability) |
| AI assistant screen | Prepared — mocked API tests; no live provider |
| Realtime transport | Future — polling implemented |
| Device/emulator verification | Future — **no phone or emulator run has been recorded**, on this branch or any other |

## Testing and quality

```bash
npm run typecheck    # tsc --noEmit
npm run test:unit    # node --test: 86 tests
npm run test:render  # jest: 6 suites / 42 tests
npm test             # tsconfig.tests.json + both suites
```

Latest results (2026-12-08): typecheck passes; **86 Node tests pass** and
**6 Jest suites / 42 tests pass** (the new `machineControls`, `machineHonesty`
and `machineControls.render` suites included). These ran on **Node 22.23.3** on
Windows even though `engines` and `.nvmrc` ask for Node 24 — CI reads `.nvmrc`,
so CI is the Node 24 run. No device bundle export was re-run for this branch.
Linting is not configured. The three render suites mock `lib/storage`, so nothing reaches the native SecureStore and the run
logs no console errors; a console error in a render test is a failure again.

CI (`.github/workflows/ci.yml`) reads `.nvmrc`, installs with `npm ci`, then
runs typecheck and `npm test` (Node tests and Jest); no device, emulator or
network access is required.

The pure modules (`lib/agentContract.ts`, `telemetryFreshness.ts`,
`machineView.ts`, `machineControls.ts`, `machineHonesty.ts`,
`commandDelivery.ts`, `alerts.ts`) have no React Native imports, so `node --test`
exercises them directly. Jest (`jest-expo` + Testing Library) covers render
behaviour in `*.render.test.tsx`, including the three control cards.

## AI assistant (mobile)

Read-only chat at the stack route **AgentChat**, reachable from the Machine tab
and Profile → App → AI assistant. It uses the normal user JWT; no provider key
is on the device. It can read machines, telemetry, events, fault codes and the
activity log — there is no write tool, and the assistant code never imports the
machine-command API.

Backend requirements:

1. `AGENT_ENABLED=true` in the backend `.env.local` (a shell variable is not
   enough under `php -S`/`symfony serve`).
2. Agent migrations applied.
3. `ANTHROPIC_API_KEY` in the backend `.env.local` for real answers (otherwise
   `503 AGENT_LLM_UNAVAILABLE`).

Behaviour: one in-flight turn, no automatic retry, explicit Retry, typed notices
for validation/rate limit/daily cap/provider/disabled, and 404 disables the
surface only for `AGENT_DISABLED`. Messages are capped at 4000 characters;
answers are non-streaming. No live provider call has ever been made, so real
answer quality is unverified.

## Prerequisites

| Tool | Version |
|---|---|
| Node.js | 24 (`.nvmrc`; CI reads the same file) |
| npm | ≥ 10 |

`package.json` declares `engines.node >= 24`. Expo SDK 57.0.25 and React Native
0.86.3 are pinned by the lockfile.

## Configuration

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | yes | `http://YOUR_LAN_IP:8000/api` | Symfony API base |
| `EXPO_PUBLIC_REALTIME_URL` | no | empty | Future socket target; polling continues regardless |
| `EXPO_PUBLIC_ENVIRONMENT` | no | `development` | Footer label / log verbosity |

`EXPO_PUBLIC_*` values are embedded in the bundle at start: never put
credentials here. Local overrides go in `.env` (git-ignored); `.env.example`
holds placeholders.

## Screenshots

The old captures were removed from this repository on 2026-12-08. They were
mockups, not the app: they showed a "Demo mode" banner, 208 °C with a 210 °C
target, 72 % motor speed and sessions dated 2025. New captures come from the
running app against the backend demo database (`db_3awedlou_demo`). Do not add
a picture that the app cannot produce.

## Security notes

* **Both tokens** are stored in `expo-secure-store` (never AsyncStorage). On a
  401 the client performs ONE single-flight `POST /auth/token/refresh`, persists
  the rotated pair before retrying, and retries the original request once. If
  refresh fails it clears both tokens and logs out. Refresh tokens are
  single-use server-side, so concurrent 401s share one rotation.
* Logout asks the backend to revoke the stored refresh token (best effort) and
  **always** clears both local tokens, even offline.
* Auth surface is rate-limited by the backend (login 5/5 min, register 3/10 min
  per IP).
* `EXPO_PUBLIC_*` values are never secrets. No tokens, passwords, broker
  credentials or JWT keys live in this repository.
* Backend secrets (`.env.local`, JWT keys, broker passwords) are git-ignored.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Phone cannot reach the API | Wrong host / backend bound to localhost | Use the PC LAN IP in `EXPO_PUBLIC_API_BASE_URL`; run the backend on `0.0.0.0` |
| `localhost` works on phone | localhost is the phone | Use the LAN IP |
| Android emulator cannot reach backend | Wrong host | Use `http://10.0.2.2:8000/api` |
| `.env` change ignored | Metro cache | Stop Metro and run `npm start -- -c` |
| Phone cannot load the bundle | Metro bound `127.0.0.1` instead of every interface | `netstat -ano \| findstr :8081` must show `0.0.0.0:8081`. The usual cause is an inherited `NODE_OPTIONS` preload (some agent/sandbox tooling forces Node listeners onto loopback); start Metro with it cleared — `NODE_OPTIONS= npx expo start --lan` in Git Bash, `set NODE_OPTIONS=` then `npm start` in cmd. Otherwise allow Node on the private network, or fall back to `adb reverse tcp:8081 tcp:8081` / `npx expo start --tunnel` |
| API fails only from the phone | Backend bound to loopback | Bind `0.0.0.0` (`php -S 0.0.0.0:<port>`), never `127.0.0.1`/`localhost` |
| `php -S 0.0.0.0:8000` fails, port in use | Another service (e.g. Docker) already holds 8000 | The port is a local choice: run Symfony on another port and use that same port in `EXPO_PUBLIC_API_BASE_URL` |
| Login returns `429` | Rate limit | Wait `Retry-After`, or relax the limiter in local backend config |
| Image gallery broken | Wrong relative path | Paths are relative to the repository root |
| `deviceAcknowledged` always `false` | No matched device ack | Expected without a real gateway publishing `command_ack`; broker acceptance alone never sets it |
| Fan duty reads “not reported” | The machine did not publish `fanSpeedA`/`fanSpeedB` for that sample | Expected on firmware that does not send the channels yet; the card says “not reported”, never 0 % |
| Expo Go says “Project is incompatible” | Store Expo Go now ships only the newest SDK | SDK 57 needs the SDK 57 Expo Go build (Android: expo.dev/go or `npx expo start` + `a`; iOS: `eas go` or a development build) |

## Roadmap

1. Core API + guarded commands — implemented and locally verified.
2. MQTT broker integration — prepared (fake-broker tests); live broker, ACL
   isolation and device run still pending.
3. ESP32 + Arduino Mega gateway — future; bench wiring exists, protocol pending.
4. Refresh-token rotation and logout revocation — implemented in code with
   mocked tests; a real-device/live-backend run is still pending.
5. Realtime transport — future (WebSocket/SSE hub).
6. Push notifications, admin back-office, deployment — future.

## Related repositories

* Backend (API/MQTT/agent contract): https://github.com/AnouerChouikhgithub/PET-Recycling-Filament-System-Backend/blob/main/README.md
* Web: https://github.com/AnouerChouikhgithub/PET-Recycling-Filament-System-Web/blob/main/README.md
* Hardware: https://github.com/AnouerChouikhgithub/pet-recycling-filament-system

## License

TODO(anouer): no LICENSE file exists in this repository — add one.
