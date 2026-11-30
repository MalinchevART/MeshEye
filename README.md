<p align="center"><img src="assets/brand/mesheye-horizontal-tagline-dark.png" alt="MeshEye — Eye of the Mesh" width="520"></p>

# MeshEye — Eye of the Mesh („Окото на Меша“)

> 🇧🇬 Български: [README.bg.md](README.bg.md)

<p align="center">
  <a href="https://github.com/malinchevart/MeshEye/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/malinchevart/MeshEye?label=release&color=00E5FF"></a>
  <img alt="License" src="https://img.shields.io/badge/license-GPL--3.0-007BFF">
  <img alt="Platforms" src="https://img.shields.io/badge/Windows%20·%20Linux%20·%20Raspberry%20Pi%20·%20Docker-1A1D21">
  <img alt="Free" src="https://img.shields.io/badge/free-open%20source-D32F2F">
</p>

**A product of N&M Control · Author Malinchev ART · developed together with the MeshControl team**

**Version 3.9.8** · free and open source (GPL-3.0) · Windows / Linux / Raspberry Pi / Docker

> **Status: working (test) release 3.9.8.** It is published so the features can be tried out. While testing is going on, only fixes (3.9.x) are released here; new features will come later as new versions.

MeshEye is a browser-based monitor and control panel for **Meshtastic** and **◆ MeshCore** mesh networks: nodes, map, messages, packet analyzer, telemetry, RF analysis, topology and full radio settings — with up to 4 radios at once and history kept in a local database. It runs entirely on your own computer, with no cloud.

> An independent project inspired by MeshMonitor (Yeraze, BSD-3) and MeshDash (ruspea). It embeds the official Meshtastic `.proto` definitions (GPL-3.0), so MeshEye is GPL-3.0 as well.

---

## 🎬 Video

> **Coming soon:** a video presentation of MeshEye on the Malinchev ART YouTube channel.
<!-- VIDEO: put the video link here, e.g. [![MeshEye — video](docs/screenshots/dashboard.png)](https://youtu.be/XXXXXXXXXXX) -->

## ⬇ Download

Ready-made Windows files (`MeshEye-<version>-Setup.exe` and `-Portable.exe`) are in **[Releases](https://github.com/malinchevart/MeshEye/releases/latest)**. Linux / Raspberry Pi — one command (see below).

## Quick start

| How | What you run | For whom |
|---|---|---|
| **Installer (Windows)** | `MeshEye-<version>-Setup.exe` | Easiest. No administrator rights. Start menu entry, tray icon, optional start with Windows and a Docker option. |
| **Portable (Windows)** | `MeshEye-<version>-Portable.exe` → `MeshEye.bat` in the folder | No installation, works from a USB stick. Data is kept in the `data` folder. |
| **From the source folder (Windows)** | `СТАРТ-ОКОТО.bat` (start) / `СТОП-ОКОТО.bat` (stop) | For development. Downloads a portable Node.js 22 when needed. |
| **Docker (Windows)** | `ДОКЕР-ОКОТО.bat` | Menu Start / Stop / Remove / Status. Checks and installs WSL2, Docker Desktop and usbipd, and passes the USB radio into the container. HTML report in `logs\`. |
| **Linux / Raspberry Pi — one command** | `curl -fsSL https://raw.githubusercontent.com/malinchevart/MeshEye/main/linux/install.sh \| sudo bash` | Downloads the latest version from GitHub and asks: native (Node.js 22 + systemd — recommended for the Pi) or Docker. Installs Node.js / Docker, USB permissions, Bluetooth (BlueZ) and starts on boot. Afterwards: `mesheye status · logs · restart · update · pair · remove`. Options: `\| sudo bash -s -- --docker --port 8090 --no-bluetooth`. See `linux/README.md`. |
| **Linux from a downloaded folder** | `sudo bash linux/install.sh` | The same, without downloading (the older `install-linux-native.sh` and `start-linux.sh` call it). |

After start the browser opens **http://localhost:8080** (if the port is busy — the next free one).

**Connecting a radio:** top bar „Свържи“ (Connect) → radio slot A–D → scan and click the device found, or manually: USB (COM port), Web Serial (in the browser — Chrome/Edge), TCP (node IP, port 4403), HTTP / HTTPS, **Bluetooth** — pair the radio once in Windows and it appears in the port list as “Bluetooth — name” (the server connects by itself; through the browser as a fallback). The interface is in Bulgarian and English (switch in Settings).

## 🖼 Screenshots

| | |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Nodes](docs/screenshots/nodes.png) |
| **Dashboard** — all radios A–D, nodes and how many are online, history from 1 h to 30 days, “network health” with 5 explained indicators, noise thermometer. | **Nodes** — status lights by last heard, groups, “heard by” (A;B;M), requests to a node (position, telemetry, traceroute), notes and timeline. |
| ![Packets](docs/screenshots/packets.png) | ![RF analysis](docs/screenshots/rf-analysis.png) |
| **Packets** — live analyzer: decoding, hex, echo of the same packet from several radios, Meshtastic / MeshCore filter. | **RF analysis** — SNR · RSSI · noise per radio and per node, distribution, signal margin, weak links. |
| ![MQTT](docs/screenshots/mqtt.png) | |
| **MQTT and Automation** — a broker as source “M”, uplink with clear directions and check boxes, auto-reply per channel. | |

## Features

- **Nodes** — status lights by last heard (green ≤ “offline” threshold, yellow ≤ 2 h, orange ≤ 24 h, red, grey), filter 24 h / 7 days / month, groups Favorites / Group 1 / Group 2, automatic removal of ungrouped old nodes, manual delete, “heard by” (A;B…), requests to a node (position, telemetry, sensors, info, traceroute), CSV export.
- **Map** (offline tiles for Bulgaria plus online maps), **Messages** (channels and direct, ✓ delivery), **Events**.
- **Packets** — live analyzer with decoding and hex.
- **Telemetry** — history up to 30 days, up to 4 nodes at once; RF triad SNR · RSSI · noise.
- **RF analysis** and **Topology** (who hears whom: direct, relayed, NeighborInfo, traceroute).
- **Radio settings** — everything the official client has (forms are built from the `.proto` files), channels with URL/QR, configuration to file, actions (position, time, reboot, NodeDB, factory reset).
- **◆ MeshCore** — contacts, messages, repeaters / rooms / sensors (login, status, telemetry, trace), radio settings.
- **MQTT** — one broker as source “M” and optional uplink (encrypted by default), simple **automation** (auto-reply).
- **Backup and restore** of the whole installation (zip), **notifications**, optional **password** and users (administrator / viewer), **Bulgarian / English**.

## Where the data is

| Variant | Folder |
|---|---|
| Installed | `%LOCALAPPDATA%\MeshEye\data` (kept on update; asks on uninstall) |
| Portable | `data\` next to `MeshEye.bat` |
| From the source folder | `server\data\` |
| Docker | volume `okoto_data` |
| Linux service | `/var/lib/mesheye` |
| Docker (Linux, linux/install.sh) | volume `mesheye_okoto_data` |

Logs of the installed / portable version: `mesheye.log` and `mesheye-error.log` in the data folder (right-click the tray icon → data and logs folder).

## Troubleshooting

- **“port is used by another program”** — only one program can hold a COM port: close the browser tab with Web Serial, another MeshEye, the official client, Arduino / serial monitor.
- **“the node closed the connection” (TCP)** — the node accepts only one TCP client: disconnect the phone / official client.
- **“⟳ Ctrl+F5” in the top right** — the browser is holding an old page.
- **SmartScreen on the .exe** — “More info” → “Run anyway” (the files are not signed).
- Docker does not start → the report in `logs\` shows exactly which check is red.

## Folder layout

```
OkotoNaMesha/
├── СТАРТ-ОКОТО.bat / СТОП-ОКОТО.bat   start / stop from the folder (no installation)
├── ДОКЕР-ОКОТО.bat                   Docker on Windows (checks + install + USB)
├── ГЕНЕРИРАЙ-ВЕРСИЯ.bat              builds dist\MeshEye-<version>-Setup.exe and -Portable.exe
├── linux/install.sh                  Linux / Raspberry Pi one-command installer (native or Docker, Bluetooth, autostart)
├── linux/mesheye                     the mesheye command (status · logs · restart · update · pair · remove)
├── install-linux-native.sh / start-linux.sh   old names → call linux/install.sh
├── docker-compose.yml (+ .usb.yml, .bluetooth.yml)   Docker deployment (+ USB radio, + Bluetooth via host BlueZ)
├── server/                           Node.js 22 server + web interface (public/), .proto, Dockerfile
├── packaging/                        NSIS script, icon, tray launcher
├── tests/                            automated tests (RUN-TESTS.bat, simulated node)
├── tools/                            Build-Release.ps1, Docker-Okoto.ps1, get-node.ps1, dev/
├── assets/                           logo and brand files
├── dist/                             built .exe files (made by ГЕНЕРИРАЙ-ВЕРСИЯ.bat)
└── logs/                             HTML reports from the scripts
```

## For developers

- Tests: `tests\RUN-TESTS.bat` (or `node tests/run-tests.js`) — simulated node over TCP / HTTP / Web Serial, 2 radios, all admin commands, backup / restore. 334 automated checks in 3.9.8.
- New version: bump the version (server.js `VERSION`, app.js `WEB_VERSION`, `?v=` in index.html, server/package.json, the test) → `ГЕНЕРИРАЙ-ВЕРСИЯ.bat`.
- Protocol facts: Meshtastic Stream API (Serial/TCP) is `0x94 0xC3` + uint16BE length + protobuf; HTTP is raw protobuf (`PUT /api/v1/toradio`, `GET /api/v1/fromradio`). MeshCore Companion: to the radio `<` + uint16LE length + data, from the radio `>` + uint16LE + data (TCP port 5000).

## Roadmap

- **1.0** ✓ — stable Meshtastic version.
- **1.1 – 2.0** ✓ — ◆ MeshCore: connection, contacts, messages, repeaters / rooms / sensors, radio settings — full support of both networks.
- **3.1 – 3.6** ✓ — status lights by beacon interval, alarms with “Acknowledge”, dashboard and network health, search (Ctrl+K), read-only API, IP link quality, map coverage.
- **3.7 – 3.8** ✓ — packet echo from several radios, weak-link routing, noise thermometer, line-of-sight (terrain + Fresnel), 8 colour schemes, wall mode, solar passport, station log (ADIF), first-run wizard, full code review.
- **3.9.0 – 3.9.7** ✓ — MQTT source and uplink, new N&M Control brand, users, Bluetooth without the browser, one-command Linux installer, gentle Wi-Fi link, MQTT and Automation redesigned.
- **3.9.8** ✓ — base fixes: steadier Wi-Fi link (keepalive 60 s, heartbeat with a new nonce), clean “goodbye” to the radio on disconnect, USB COM port followed only by serial number, MeshCore Bluetooth pairing hints, MeshCore repeaters online up to 49 h, firmware warnings in Events.
- **Next** — a new major version is in development and will be published later.

## Known limitations

- Encrypted packets without the key are not decoded (by Meshtastic design).
- Direct messages to PKI nodes (firmware ≥ 2.5) may not arrive — use channels.
- Bluetooth through the server: Windows 10/11 (installer and portable) and Linux / Raspberry Pi (native and Docker — via the host's BlueZ). Docker Desktop on Windows / macOS has no Bluetooth inside containers — use “Bluetooth through the browser” there. The radio must not be connected to a phone at the same time.

## 👥 Author and team

| | |
|---|---|
| **A product of** | **N&M Control** — Networks · Monitoring · Management |
| **Author** | **Malinchev ART** · radio amateur [LZ1WBB](https://lz1wbb.org) · [malinchev.com](https://malinchev.com) |
| **Developed together with** | the MeshControl team (N&M Control) |
| **Family** | little brother: [**Vigito — the watchful guard of the air**](https://github.com/malinchevart/Vigito) (desktop client, up to 2 radios) |

Feedback and bug reports — in [Issues](https://github.com/malinchevart/MeshEye/issues).

## Brand and license

- Logo and icons: `assets/brand/` (SVG, PNG, ICO) — an eye with a mesh iris, red core and LoRa signal; N&M colours: Cyan #00E5FF · Blue #007BFF · Red #D32F2F · Graphite #1A1D21. Font Montserrat (SIL OFL).
- Code license: GPL-3.0 (see [LICENSE](LICENSE)). Changes by version: [CHANGELOG.md](CHANGELOG.md) (in Bulgarian). The logos and names N&M Control, Malinchev ART, MeshControl and MeshEye belong to their authors and are not part of the GPL license.
