## MeshEye 3.9.8 — working (test) release

**MeshEye — Eye of the Mesh („Окото на Меша“)** is a free, local monitor and client for **Meshtastic** and **◆ MeshCore** networks: up to 4 radios (USB, Bluetooth, Wi-Fi, browser), dashboard, nodes, map, messages, packet analyzer, telemetry, RF analysis, topology, MQTT, automation and full radio settings. Runs entirely on your own computer. Interface in Bulgarian and English.

This release is published so the features can be tried out. While testing is going on, only fixes (3.9.x) are released here.

### Files
- `MeshEye-3.9.8-Setup.exe` — Windows installer (no administrator rights, tray icon, optional start with Windows / Docker option).
- `MeshEye-3.9.8-Portable.exe` — portable version (data folder next to it).
- `SHA256SUMS-3.9.8.txt` — checksums.
- Linux / Raspberry Pi: `curl -fsSL https://raw.githubusercontent.com/malinchevart/MeshEye/main/linux/install.sh | sudo bash`

Opens on http://localhost:8080. Windows SmartScreen: “More info” → “Run anyway” (the files are not signed).

### What's new in 3.9.8 — base fixes
- **Wi-Fi link:** TCP keepalive 60 s (was 15), “I'm alive” every 10 s over TCP/HTTP with a new nonce each time; on Disconnect / Remove / exit the radio receives a proper “goodbye” (ToRadio.disconnect).
- **Network scan:** our own radios are left alone (no longer kicked off); a MeshCore device stays MeshCore.
- **USB:** a changed COM number is followed only to the same radio (by serial number), never to another one.
- **MeshCore over Bluetooth:** PIN pairing hint, a clear reason when subscribing is refused, no duplicate notifications after reconnecting.
- **MeshCore repeater / room / sensor:** shown online for up to 49 h.
- Firmware warnings (duplicate / weak key etc.) and “contact table is full” go to Events and the bell.
- 334 automated checks.

### Earlier (3.9.4 – 3.9.7)
- MQTT and Automation redesigned: directions, live status, port check boxes, radios and channels with check boxes.
- Gentle Wi-Fi link (two-step download, HTTP fallback), disconnect log, “Node log”.
- Linux: one-command installer (native / Docker), Bluetooth through BlueZ, the `mesheye` command, autostart.
- Bluetooth without the browser — the paired radio appears in the port list.

Full list (in Bulgarian): [CHANGELOG.md](https://github.com/malinchevart/MeshEye/blob/main/CHANGELOG.md)

---
A product of **N&M Control** · Author **Malinchev ART** (LZ1WBB) · developed together with the MeshControl team · license GPL-3.0
