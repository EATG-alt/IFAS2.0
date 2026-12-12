# IFAS — Intelligent Field Agriculture System

IFAS is an offline-first field-monitoring starter for growers using a rover or drone. The web interface is responsive, installable as a Progressive Web App (PWA), and can be wrapped for Android/iOS with Capacitor. A separate C++ service is designed to run on QNX 8.0 and makes QNX's native message-passing IPC the authoritative broker for field events.

> **Starter, not a finished agricultural diagnostic product.** The current interface uses clearly labelled sample observations until connected. Camera display requires a compatible stream reachable from the phone/PC. No crop diagnosis, image-recognition model, rover control, or SQLite persistence is included yet.

## What is here

- **Field dashboard:** device connection status, field observations, and a camera stream panel.
- **Model-free camera scan:** use a phone/computer camera to flag possible yellow/brown discoloration with a basic color heuristic; flagged scans can play an in-app alert and create a local/QNX field event.
- **Local field guide:** bundled scouting notes searchable without an internet connection.
- **PWA foundation:** app manifest, installable display mode, and cached app shell/static assets.
- **IFAS branding:** the supplied rover illustration is used in the app navigation, browser favicon, and PWA install icons.
- **Capacitor Android app:** generated native Android project, with the supplied IFAS mark applied to its launcher icons.
- **QNX event service:** HTTP API for health and field events, backed on QNX by a named Neutrino IPC channel (`ifas-events`). The HTTP listener forwards requests to the QNX message-passing broker; the broker owns the event list.
- **Honest alert language:** visual event descriptions are prompts for human inspection, not confirmed diagnoses.

## Architecture

```text
Phone / PC browser (PWA) ── local Wi-Fi ──> rover / drone network
       │                                      ├── camera stream
       │                                      └── QNX 8.0 IFAS event service :8080
       │                                               └── Neutrino IPC: ifas-events
       └── bundled field guide (works offline)
```

Entering an address does not make a camera accessible: the phone/PC and camera must be reachable on the same local network, and the camera must expose a browser-compatible stream (for example MJPEG). A browser may block an HTTP camera or QNX endpoint when the app itself is loaded over HTTPS (such as GitHub Pages). For this setup, serve the app and device API from a compatible secure/local origin or add a native Capacitor network/camera bridge; CORS and device firewall rules must also permit access. The QNX service currently provides the event API, not camera proxying.

Phone/webcam capture uses the browser camera API and therefore requires HTTPS or `localhost`, plus user permission. A page opened from a phone via a plain LAN HTTP address generally cannot access the phone camera.

The QNX component is intended to be the indispensable local event gateway: equipment detections/events enter the QNX service, QNX IPC owns and brokers them, and the app reads them over the local HTTP API. The web UI cannot receive rover events from the QNX component when that component is not running. Camera streaming is a separate equipment/network capability.

### Backend status

Vercel deploys the React web frontend; it does not run the QNX service. IFAS includes the C++ backend source in `qnx/src/main.cpp`, but it is not yet a complete, verified rover backend: it must be cross-compiled for QNX 8.0, installed and started on the rover, then connected to the rover's event/detection producer. The producer must submit detections to `POST /api/events`. Until that is done, the dashboard shows sample events or an empty device feed. The event list currently exists only in memory and is lost on service restart; there is no database, AI inference, authentication, or camera proxy.

The Android wrapper bundles the frontend separately from Vercel. Its current prototype configuration allows HTTP mixed content so it can call the local HTTP QNX service on an isolated field Wi-Fi network. Do not expose this build or the service to untrusted networks; use authenticated TLS before production deployment.

## Requirements

- Node.js 20 or newer and npm.
- QNX Software Development Platform (SDP) 8.0 and its supported QNX toolchain for target builds.
- A QNX target or QEMU image with networking configured for device testing.
- The phone/PC, rover service, and IP camera connected to a network that permits local device-to-device traffic.

## Run the web app

```sh
npm install
npm run dev
```

Vite prints a local URL. To open it from a phone on the same development network, use the machine's LAN address and allow the development server through the local firewall. For a production PWA build:

```sh
npm run build
npm run preview
```

Installability requires a secure context (HTTPS, or localhost). GitHub Pages can host the **web frontend** after building and configuring the repository's Pages workflow/base path; it cannot host the QNX service or make a rural/local rover reachable. For field use without internet, serve the built frontend from the rover/local network or install it while online so its app shell and bundled guide are cached. The service and camera still need local network connectivity.

## Run and connect the QNX event service

Build `qnx/` with the QNX SDP 8.0 CMake toolchain. Example for an SDP shell where `q++` and the QNX CMake toolchain are configured:

```sh
cmake -S qnx -B qnx/build -DCMAKE_TOOLCHAIN_FILE="$QNX_HOST/usr/share/cmake/QNX.cmake"
cmake --build qnx/build
```

The exact toolchain file location and target options depend on the installed SDP and target CPU. Start `ifas-event-service` on the rover/QNX target; it listens on TCP port `8080` and registers the local QNX name `ifas-events`. Connect the app to `http://<rover-lan-ip>:8080` while on the rover's Wi-Fi.

For a Linux-only API smoke test (not a substitute for QNX validation), compile the same source with a host C++17 compiler:

```sh
c++ -std=c++17 -pthread -Wall -Wextra -Wpedantic qnx/src/main.cpp -o /tmp/ifas-event-service
/tmp/ifas-event-service
```

### Local API

- `GET /api/health` — service status, version, and event count.
- `GET /api/events` — newest-first event list.
- `POST /api/events` — add an event as JSON:

```json
{
  "type": "Possible leaf stress",
  "severity": "medium",
  "crop": "North field · Row 08",
  "message": "Visual symptom flagged for a closer field inspection.",
  "timestamp": "2026-12-12T10:00:00.000Z"
}
```

Events are held in memory and reset when the service restarts. The starter API has no authentication or encryption and is intended only for a trusted, isolated field network. Do not expose port `8080` to the public internet.

## Capacitor (Android / iOS)

The Android project is already generated. Install Android Studio with its Android SDK, Platform-Tools, and Build-Tools, then:

```sh
npm run build
npx cap sync android
npm run android
```

`npm run android` opens Android Studio; use it to run the app on a connected Android phone or emulator. Native project generation requires the corresponding platform SDKs. Add the iOS platform on macOS with `npx cap add ios`, then `npx cap sync ios`. The camera scan is a rough color heuristic, not a crop-disease model; it can produce false alerts and does not confirm a diagnosis. It processes the frame locally; only the resulting event text is sent to QNX when connected. The sound plays while IFAS is open; background/system notifications are not implemented. Native SQLite storage and on-device model inference are future integrations; this starter currently stores only the device/camera addresses in browser local storage.

## Offline operation and AI status

The field guide is bundled in the app, so its general scouting notes do not need an internet connection. PWA caching makes the app shell available after it has been installed/visited on a secure origin. The current build does **not** contain an AI model and does not identify pests or diseases from images. A future on-device model could propose visual symptoms; results should remain explicitly unconfirmed and be reviewed by a grower or agronomist. Any optional online assistant would require connectivity and should be clearly separated from offline guidance.

## GitHub deployment

The included `.github/workflows/pages.yml` builds and publishes the frontend to GitHub Pages when changes are pushed to `main` (and supports manual runs). Enable **Settings → Pages → GitHub Actions** and push to `main`. GitHub Pages delivers the static PWA only; deploy the C++ service separately to the QNX rover. Browsers can block GitHub Pages' HTTPS app from calling a rover's plain-HTTP API; use a compatible local/secure deployment or a native Capacitor bridge for device communication. For offline field operation, plan a local copy of the frontend on the rover/local network or install the PWA before heading into the field.

## Current limitations / next steps

1. Connect the rover/drone telemetry and detection producer to `POST /api/events`.
2. Verify and document the camera's actual stream format, authentication, and network address.
3. Add persistence (SQLite/native storage) and event acknowledgement/synchronization.
4. Integrate a compatible on-device model only after selecting the target hardware/runtime.
5. Add authentication or network isolation before using the service on an untrusted network.
6. Cross-compile and test on the actual QNX 8.0 target/QEMU image; host Linux mode is only a development fallback.
