/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · connection.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* [TABLE OF CONTENTS] — search for the section title (the "---------- title ----------" marker):
 *    1. connection lifecycle
 *    2. Web Serial bridge (browser owns the COM port)
 *    3. writing
 *    4. stream parsing
 *    5. requests to a remote node
 *    6. sending text
 *    7. node administration (ADMIN_APP)
 *    8. presence / alerts
 *    9. serialization
 */
// MeshConnection v3 — Meshtastic Stream API with 3 transports:
//   tcp    — net.Socket to node:4403 (default)
//   serial — USB serial via serialport (115200) or the browser Web Serial bridge
//   http   — node's WiFi HTTP API (/api/v1/toRadio + /api/v1/fromRadio polling)
// Plus: node administration (ADMIN_APP) — get/set channels & config, owner, position, reboot.
const net = require('net');
// HTTP(S) to the radio's own web server: plain http/https modules, so the radio's self-signed HTTPS certificate is accepted
function radioHttp(url, { method = 'GET', headers = {}, body = null, timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), mod = u.protocol === 'https:' ? require('https') : require('http');
    const rq = mod.request(u, { method, headers: body ? { ...headers, 'Content-Length': body.length } : headers, rejectUnauthorized: false, timeout }, (res) => {
      const ch = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > 4 * 1024 * 1024) { rq.destroy(new Error('too big')); return; } ch.push(c); });
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(ch) }));
      res.on('error', reject); res.on('aborted', () => reject(new Error('aborted')));    // a stalled body never hangs the read loop
    });
    rq.on('timeout', () => rq.destroy(new Error('timeout'))); rq.on('error', reject);
    if (body) rq.write(body); rq.end();
  });
}
const path = require('path');
const fs = require('fs');
const protobuf = require('protobufjs');
const { EventEmitter } = require('events');

const PORT = {
  TEXT: 1, POSITION: 3, NODEINFO: 4, ROUTING: 5, ADMIN: 6, TELEMETRY: 67, TRACEROUTE: 70, NEIGHBORINFO: 71
};
const ROLE_BG = {
  CLIENT: 'Клиент', CLIENT_MUTE: 'Клиент-Mute', ROUTER: 'Роутер', ROUTER_CLIENT: 'Роутер/Клиент', REPEATER: 'Репитер',
  TRACKER: 'Тракер', SENSOR: 'Сензор', TAK: 'TAK', CLIENT_HIDDEN: 'Скрит', LOST_AND_FOUND: 'Lost&Found',
  TAK_TRACKER: 'TAK тракер', ROUTER_LATE: 'Роутер-Late', CLIENT_BASE: 'Клиент-база'
};
const FRAME_START = Buffer.from([0x94, 0xc3]);
// MeshCore contact types (ADV_TYPE_*) — shown as the role of MeshCore nodes
const MC_TYPE_BG = { 0: 'MeshCore', 1: 'Чат', 2: 'Repeater', 3: 'Room', 4: 'Сензор' };
const MAX_FRAME = 512;                     // firmware MAX_TO_FROM_RADIO_SIZE
const DIAG = !!process.env.MESHEYE_DIAG;   // raw stream capture only when asked for
// a position the map can draw: finite, inside the globe and not the 0,0 "no fix" point
const okPos = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// noise ≈ RSSI − SNR; above ~10 dB the radio's SNR reading saturates, so the estimate is not valid there
const SNR_SAT = 10;
const noiseOf = (rssi, snr) => (rssi != null && snr != null && snr <= SNR_SAT) ? Math.round((rssi - snr) * 10) / 10 : null;
const nowS = () => Math.floor(Date.now() / 1000);
// device clocks are often wrong (no GPS/NTP, nRF52 rollover) — trust only times close to the PC clock
const sane = (ts) => (ts && Math.abs(ts - nowS()) < 86400 ? ts : nowS());

function loadProtos() {
  const root = new protobuf.Root();
  root.resolvePath = (origin, target) => {
    if (target.startsWith('google')) return path.join(__dirname, 'node_modules', 'protobufjs', target);
    return path.join(__dirname, 'protos', target);
  };
  // alternateCommentMode keeps the /* */ comments of the .proto files → help text in the radio settings UI
  root.loadSync('meshtastic/mesh.proto', { alternateCommentMode: true });
  root.loadSync('meshtastic/admin.proto', { alternateCommentMode: true });
  for (const extra of ['meshtastic/storeforward.proto', 'meshtastic/paxcount.proto', 'meshtastic/apponly.proto', 'meshtastic/mqtt.proto']) { try { root.loadSync(extra); } catch (_) {} }
  return root;
}

// human hints for the usual connection failures (shown in the Connect window and in Events)
function tcpHint(e) {
  const m = String((e && (e.code || '')) + ' ' + (e && e.message || ''));
  if (/ECONNREFUSED/.test(m)) return ' — нодът отказа връзката: провери дали WiFi/Ethernet на нода е включен и TCP API работи (порт 4403).';
  if (/ECONNRESET|EPIPE/.test(m)) return ' — нодът затвори връзката (причината — на следващия ред).';
  if (/EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|таймаут/.test(m)) return ' — няма връзка до този IP: провери IP адреса и дали компютърът и нодът са в една мрежа.';
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return ' — името не се открива: въведи IP адреса.';
  return '';
}
function serialHint(e) {
  const m = String(e && e.message || '');
  if (/Access denied|EACCES|EBUSY|busy|in use/i.test(m)) return ' — портът е зает от друга програма: затвори браузъра, който държи порта през Web Serial, другото Окото (СТАРТ-ОКОТО / инсталираното), официалния клиент или Arduino/серийния монитор.';
  if (/semaphore|timeout|timed out|not connected|1167|\b121\b|element not found/i.test(m)) return ' — Bluetooth / сериен порт не отговаря: устройството включено ли е, в обхват ли е и сдвоено ли е? Bluetooth COM порт работи само с радио, което има класически Bluetooth сериен профил (SPP).';
  if (/File not found|cannot find|ENOENT|No such file/i.test(m)) return ' — няма такъв порт: радиото изключено ли е? Натисни „Обнови“ в списъка с портове.';
  return '';
}

const PLAIN = { longs: Number, enums: Number, bytes: String, defaults: true };
const emptyRadioCfg = () => ({ config: {}, moduleConfig: {}, channels: {}, owner: null, metadata: null, canned: null, ringtone: null, updated: 0 });

class MeshConnection extends EventEmitter {
  // shared (optional, from LinkManager): { nodes: Map, isMine(num), isMineReady(num), isDeleted(num), undelete(num), presenceOwner(conn) }
  constructor(settings, shared) {
    super();
    this.shared = shared || null;
    this.linkId = (settings && settings.id) || 'A';
    this.settings = settings;
    this.state = 'disconnected';
    this.root = loadProtos();
    this.t = {
      FromRadio: this.root.lookupType('meshtastic.FromRadio'),
      ToRadio: this.root.lookupType('meshtastic.ToRadio'),
      MeshPacket: this.root.lookupType('meshtastic.MeshPacket'),
      Data: this.root.lookupType('meshtastic.Data'),
      Position: this.root.lookupType('meshtastic.Position'),
      User: this.root.lookupType('meshtastic.User'),
      Telemetry: this.root.lookupType('meshtastic.Telemetry'),
      Routing: this.root.lookupType('meshtastic.Routing'),
      AdminMessage: this.root.lookupType('meshtastic.AdminMessage')
    };
    // enum names come from the vendored .proto files — never hand-written tables
    const en = (n) => this.root.lookupEnum(n).valuesById;
    this.enums = {
      hw: en('meshtastic.HardwareModel'),
      role: en('meshtastic.Config.DeviceConfig.Role'),
      region: en('meshtastic.Config.LoRaConfig.RegionCode'),
      preset: en('meshtastic.Config.LoRaConfig.ModemPreset'),
      port: en('meshtastic.PortNum'),
      routingError: en('meshtastic.Routing.Error')
    };
    this.sock = null;
    this.buf = Buffer.alloc(0);
    this.nodes = (shared && shared.nodes) || new Map();
    this.channels = new Map();
    this.messages = [];
    this.events = [];
    this.my = null;
    this.lora = null;
    this.metadata = null;
    this.radioCfg = emptyRadioCfg();   // full config of the connected radio (from the config dump + admin answers)
    this.ready = false;
    this.online = new Set();
    this.lowBattAlerted = new Set();
    this.rxCount = 0; this.txCount = 0; this.startedAt = 0;
    this._timers = new Set();          // every timer/interval of the current link
    this._reconnectTimer = null;
    this._reconnectAttempts = 0;
    this._manual = true;               // true after an explicit disconnect — no auto-reconnect
    this._pendingAdmin = new Map();
    this._reqs = new Map();            // id → { num, kind, ts } for position/telemetry/nodeinfo/traceroute requests
    this._httpStop = true;
    this._packetMinutes = [];
    this._configNonce = 0;
    this._linkGen = 0;                 // bumps on every new link; stale callbacks ignore themselves
    this._lastRxAt = 0;
    this._textTail = '';
  }

  hwName(v) { return v == null || v === '' ? '' : (this.enums.hw[v] || String(v)); }
  roleName(v) { const k = this.enums.role[v | 0] || ''; return ROLE_BG[k] || k; }

  log(type, text, num) {
    const ev = { time: nowS(), type, text };
    if (num != null) ev.num = num >>> 0;
    this.events.push(ev);
    if (this.events.length > 500) this.events.splice(0, this.events.length - 500);
    this.emit('event', ev);
    this.emit('changed');
  }

  /* ---------------- connection lifecycle ---------------- */

  // the transport in use: 3.9.6 a TCP radio may temporarily run over HTTP (fallback after repeated drops)
  get transport() { const t = this.settings.transport || 'tcp'; return t === 'tcp' && this._useHttp ? 'http' : t; }

  connect() {
    if (this.settings.kind === 'meshcore' && !this.isMeshCore) { this.log('sys', 'MeshCore връзката предстои (подготвена е само маркировката) — устройството не е свързано.'); return; }
    const tr0 = this.settings.transport || 'tcp';
    if ((tr0 === 'tcp' || tr0 === 'http') && !this.settings.host) { this.log('sys', 'Не е зададен адрес на нод.'); return; }
    let tr = tr0;
    if (tr === 'serial' && !this.settings.serialPath) { this.log('sys', 'Не е избран сериен порт.'); return; }
    if (tr === 'serial' && this.settings.serialPath === 'WEB') { this.log('sys', 'COM портът се отваря от браузъра (Web Serial) — натисни „Свържи“ в прозореца за свързване.'); return; }
    if (tr === 'serial' && this.settings.serialPath === 'BLE') { this.log('sys', 'Bluetooth връзката се отваря от браузъра (Chrome / Edge) — натисни „Свържи“ в прозореца за свързване.'); return; }
    // a new address / transport starts the TCP → HTTP fallback from scratch
    const fbKey = [this.settings.transport, this.settings.host, this.settings.port].join('|');
    if (this._fbKey !== fbKey) { this._fbKey = fbKey; this._useHttp = false; this._tcpFails = 0; }
    this._closeLink();
    this._manual = false;
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
    this._setState('connecting');
    this._linkGen++;
    tr = this.transport;
    if (tr === 'tcp') this._connectTCP();
    else if (tr === 'serial') this._connectSerial();
    else this._connectHTTP();
  }

  _timeout(fn, ms) { const h = setTimeout(() => { this._timers.delete(h); fn(); }, ms); this._timers.add(h); return h; }
  _interval(fn, ms) { const h = setInterval(fn, ms); this._timers.add(h); return h; }
  _clearTimers() { for (const h of this._timers) { clearTimeout(h); clearInterval(h); } this._timers.clear(); }

  _connectTCP() {
    const gen = this._linkGen;
    const port = this.settings.port || 4403;
    const host = this.settings.host;
    this.log('sys', `Свързване (TCP) с ${host}:${port}…`);
    const sock = net.createConnection({ host, port });
    this.sock = sock;
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 60000);   // 3.9.8: 60 s — a 15 s Windows keepalive made some ESP32 nodes drop the API client
    sock.setTimeout(15000, () => { if (this.state === 'connecting') sock.destroy(new Error('няма отговор (таймаут)')); });
    sock.on('connect', () => { sock.setTimeout(0); if (gen === this._linkGen) this._onTransportUp(); });
    sock.on('data', (d) => { if (gen === this._linkGen) this._feed(d); });
    sock.on('error', (e) => { if (gen === this._linkGen) this.log('sys', `Грешка при връзката с ${host}:${port}: ${e.message}${tcpHint(e)}`); });
    // 'close' always follows 'error' — single place that decides about reconnecting
    sock.on('close', () => { if (gen === this._linkGen) this._linkLost(); });
  }

  _connectSerial() {
    const gen = this._linkGen;
    let SerialPort;
    try { ({ SerialPort } = require('serialport')); }
    catch (_) { if (!/^BT:/i.test(this.settings.serialPath || '')) { this.log('sys', 'Липсва пакетът serialport — инсталирай го (npm i serialport).'); this._setState('disconnected'); return; } }
    const p = this.settings.serialPath;
    const isBle = /^BT:/i.test(p);                     // 3.9.4: paired Bluetooth LE radio, opened by the server (ble.js)
    this.log('sys', isBle ? `Свързване (Bluetooth LE) с ${this.settings.btName || p}… (до 20 сек)` : /rfcomm/i.test(p) ? `Свързване (Bluetooth сериен) с ${p}… (първото отваряне може да отнеме до 15 сек)` : `Свързване (USB сериен) с ${p}…`);
    let sp;
    try { sp = isBle ? new (require('./ble').BlePort)(p) : new SerialPort({ path: p, baudRate: 115200, autoOpen: false }); }
    catch (e) { this.log('sys', `Сериен порт: ${e.message}`); this._setState('disconnected'); return; }
    this.sock = sp;
    sp.on('data', (d) => { if (gen === this._linkGen) this._feed(d); });
    sp.on('error', (e) => { if (gen === this._linkGen) this.log('sys', `Сериен порт: ${e.message}`); });
    sp.on('close', () => { if (gen === this._linkGen) this._linkLost(); });
    sp.open((err) => {
      if (gen !== this._linkGen) { try { sp.close(); } catch (_) {} return; }
      if (err) {
        this.log('sys', `Сериен порт ${p}: ${err.message}${serialHint(err)}`); this.sock = null;
        if (/not found|no such file|ENOENT|cannot find/i.test(err.message)) this.emit('port-missing', p);   // Windows gave the radio another COM number?
        this._linkLost(); return;
      }
      // ESP32-S3 native USB (CDC-ACM) stays silent until DTR/RTS are asserted
      try { sp.set({ dtr: true, rts: false }); } catch (_) {}
      this._onTransportUp();
    });
  }

  async _connectHTTP() {
    const gen = this._linkGen;
    // 3.8.6: the port decides the scheme — 443 = HTTPS (the radio's self-signed certificate is accepted), anything else HTTP
    const port = this._useHttp ? (+this.settings.httpPort || 80) : this.settings.port && this.settings.port !== 4403 ? this.settings.port : 80;   // fallback from TCP → the radio's web port
    const base = `${port === 443 ? 'https' : 'http'}://${this.settings.host}${port === 80 || port === 443 ? '' : ':' + port}`;
    this.log('sys', `Свързване (HTTP) с ${base}…`);
    this._httpBase = base;
    try {
      const r = await radioHttp(base + '/api/v1/fromradio?all=false', {});
      if (r.status >= 500) throw new Error('HTTP ' + r.status);
    } catch (e) {
      if (gen !== this._linkGen) return;
      this.log('sys', `HTTP грешка: ${e.message}`);
      this._linkLost(); return;
    }
    if (gen !== this._linkGen) return;
    this.sock = 'http';
    this._httpStop = false;
    this._onTransportUp();
    this._httpReadLoop(base, gen);
  }

  _httpReadLoop(base, gen) {
    (async () => {
      let fails = 0;
      while (!this._httpStop && gen === this._linkGen) {
        let got = false;
        try {
          const r = await radioHttp(base + '/api/v1/fromradio?all=false', { headers: { Accept: 'application/x-protobuf' } });
          if (r.status === 200) {
            const buf = r.body;
            if (buf.length) { got = true; this._decodeFromRadio(buf); }
          }
          fails = 0;
        } catch (_) {
          if (++fails >= 3 && !this._httpStop && gen === this._linkGen) { this.log('sys', 'HTTP връзката прекъсна.'); this._linkLost(); return; }
        }
        // drain quickly while the node has data, poll slowly when idle
        // 3.9.6 gentle: while the config / node list flows, one packet every 40 ms (≈25/s) instead of as fast as possible
        await sleep(got ? (this._gentle() && !this.ready ? 40 : 5) : (this.ready ? 1000 : 150));
      }
    })();
  }

  // 3.9.4: Bluetooth radios that are already paired in Windows / Linux show up as normal COM / rfcomm ports
  //   Windows — "Standard Serial over Bluetooth link (COMx)", pnpId BTHENUM\…&<MAC>_… ; the device name comes from the registry
  //   Linux   — /dev/rfcommN (bound with `rfcomm bind`)
  //   Windows creates TWO ports per paired device: outgoing (has the MAC) and incoming (MAC 000000000000) — only the outgoing one works.
  static async listSerialPorts(opts = {}) {
    let ports = null, err = null;
    const bleP = opts.ble ? require('./ble').listPorts(opts.bleMs || 4000).catch(e => ({ ports: [], error: String(e.message || e) })) : null;
    try { const { SerialPort } = require('serialport'); ports = await SerialPort.list(); }
    catch (e) { err = e; }
    const out = [];
    const seen = new Set();
    if (ports) for (const p of ports) {
      if (seen.has(p.path)) continue;
      seen.add(p.path);
      const txt = ((p.friendlyName || '') + ' ' + (p.manufacturer || '') + ' ' + (p.pnpId || ''));
      const kind = /bluetooth|BTHENUM|rfcomm/i.test(txt + ' ' + p.path) ? 'bluetooth' : /(usb|ch34|cp21|ftdi|jlink|segger|cdc|wch|silicon)/i.test(txt) || p.vendorId ? 'usb' : 'other';
      const o = { path: p.path, manufacturer: p.manufacturer || '', serialNumber: p.serialNumber || '', friendlyName: p.friendlyName || '', vendorId: p.vendorId || '', productId: p.productId || '', kind };
      if (kind === 'bluetooth') {
        const mm = String(p.pnpId || '').match(/&([0-9A-F]{12})_/i) || String(p.pnpId || '').match(/&([0-9A-F]{12})$/i);
        if (mm) { o.btAddr = mm[1].toUpperCase(); if (/^0{12}$/.test(o.btAddr)) o.btIn = true; }
      }
      out.push(o);
    }
    // Linux: rfcomm devices are often not reported by udev — add them by name
    if (process.platform === 'linux') {
      try {
        const fs = require('fs');
        for (const n of fs.readdirSync('/dev').sort()) {
          const isBt = /^rfcomm\d+$/.test(n), isUsb = /^tty(USB|ACM)\d+$/.test(n);
          if (!(isBt || (isUsb && err))) continue;
          const path = '/dev/' + n; if (seen.has(path)) continue; seen.add(path);
          out.push({ path, manufacturer: '', serialNumber: '', friendlyName: n, vendorId: '', productId: '', kind: isBt ? 'bluetooth' : 'usb' });
        }
      } catch (_) {}
    }
    await MeshConnection._btNames(out);
    if (bleP) {                                        // Bluetooth LE radios (paired in the OS, advertising now)
      const b = await bleP;
      for (const x of b.ports || []) out.push(x);
      MeshConnection.bleState = b.error || 'ok';
    }
    if (!out.length && err) return { error: String(err.message || err) };
    return out;
  }

  // paired-device names: Windows registry (BTHPORT\Parameters\Devices\<mac>\Name), Linux `bluetoothctl info` / rfcomm table
  static async _btNames(list) {
    const bt = list.filter(p => p.kind === 'bluetooth' && !p.btIn);
    if (!bt.length) return;
    MeshConnection._btCache = MeshConnection._btCache || new Map();
    const { execFile } = require('child_process');
    const run = (cmd, args) => new Promise(r => execFile(cmd, args, { timeout: 3000, windowsHide: true }, (e, so) => r(e ? '' : String(so || ''))));
    if (process.platform === 'linux') {
      const tbl = await run('rfcomm', []);                       // "rfcomm0: AA:BB:CC:DD:EE:FF channel 1 clean"
      for (const p of bt) { const m = tbl.match(new RegExp(p.path.replace('/dev/', '') + ':\\s+([0-9A-F:]{17})', 'i')); if (m) p.btAddr = m[1].replace(/:/g, '').toUpperCase(); }
    }
    for (const p of bt) {
      if (!p.btAddr) continue;
      if (MeshConnection._btCache.has(p.btAddr)) { p.btName = MeshConnection._btCache.get(p.btAddr); continue; }
      let name = '';
      if (process.platform === 'win32') {
        const o = await run('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\BTHPORT\\Parameters\\Devices\\' + p.btAddr.toLowerCase(), '/v', 'Name']);
        const m = o.match(/REG_BINARY\s+([0-9A-F]+)/i);
        if (m) { try { name = Buffer.from(m[1], 'hex').toString('utf8').replace(/\0[\s\S]*$/, '').trim(); } catch (_) {} }
      } else if (process.platform === 'linux') {
        const o = await run('bluetoothctl', ['info', p.btAddr.match(/../g).join(':')]);
        const m = o.match(/^\s*(?:Alias|Name):\s*(.+)$/m); if (m) name = m[1].trim();
      }
      MeshConnection._btCache.set(p.btAddr, name);
      p.btName = name;
    }
  }

  // called when bytes can flow (socket/port open, bridge opened)
  _onTransportUp() {
    this._clearTimers();               // never stack intervals when called twice
    this.buf = Buffer.alloc(0);
    this.ready = false;
    this._setState('connected');
    this.startedAt = nowS();
    this.rxCount = 0; this.txCount = 0; this._rxBytes = 0; this._connAt = Date.now();
    this._lastRxAt = Date.now();
    this._sendWantConfig();
    // keep asking until the config arrives (serial devices may boot / re-enumerate first)
    // …but not while the dump is still flowing: a new request restarts it, and a big NodeDB over serial would never finish
    this._interval(() => { if (!this.ready && this.state === 'connected' && Date.now() - this._lastRxAt > (this._gentle() ? 12000 : 6000)) this._sendWantConfig(this._cfgStage); }, 6000);
    // 3.9.8: over Wi-Fi a heartbeat every 10 s — some ESP32 / S3 nodes reset an idle API client after ~20 s
    this._interval(() => this._sendHeartbeat(), (this.transport === 'tcp' || this.transport === 'http') ? 10000 : 60000);
    this._interval(() => this._checkOffline(), 15000);
    this._interval(() => this.emit('persist'), 60000);
    if (this.transport === 'serial' && this.sock !== 'serial-bridge') {
      this._timeout(() => {
        if (this.rxCount === 0 && this.state === 'connected') {
          this.log('sys', 'Портът е отворен, но не идват protobuf рамки. Провери: (1) дали това е правилният COM порт; (2) Настройки на нода → Serial: режимът трябва да е „Proto/Default“, не „Text/NMEA“; (3) дали друга програма (официалният клиент, Arduino монитор) не държи порта.');
        }
      }, 10000);
    }
    if (DIAG) this._diagCapture();
  }

  _diagCapture() {
    let cap = Buffer.alloc(0);
    const on = (d) => { if (cap.length < 262144) cap = Buffer.concat([cap, d]); };
    this.on('raw', on);
    this._timeout(() => {
      this.removeListener('raw', on);
      try { fs.writeFileSync(path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'capture.bin'), cap); } catch (_) {}
      this.log('sys', 'Диагностичен запис: ' + cap.length + ' байта (data/capture.bin).');
    }, 8000);
  }

  // explicit user disconnect — no auto-reconnect
  disconnect() {
    this._manual = true;
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
    this._sayBye();
    this._closeLink();
    this._setState('disconnected');
  }

  // close the current transport without deciding anything about reconnecting
  _closeLink() {
    this._linkGen++;
    this._clearTimers();
    this._httpStop = true;
    const s = this.sock;
    this.sock = null;
    const bye = this._bye; this._bye = false;
    if (s && typeof s === 'object') {
      try { if (s.destroy && !(s.isOpen !== undefined)) { if (bye && s.end && !s.destroyed) { s.end(); setTimeout(() => { try { s.destroy(); } catch (_) {} }, 400); } else s.destroy(); } } catch (_) {}
      try { if (s.isOpen) { if (bye && s.drain) s.drain(() => { try { s.close(() => {}); } catch (_) {} }); else s.close(() => {}); } } catch (_) {}
    }
    if (s === 'serial-bridge') this.emit('bridge-close');
    this.buf = Buffer.alloc(0);
    this.ready = false;
    for (const [, p] of this._pendingAdmin) { clearTimeout(p.timer); p.reject(new Error('връзката прекъсна')); }
    this._pendingAdmin.clear();
  }

  // the link dropped by itself — tear down and retry with back-off
  _linkLost() {
    // 3.9.6: say how long the link held and how much came — tells "another client" from "the node chokes"
    const net = this.transport === 'tcp' || this.transport === 'http', wasReady = this.ready;
    if (net && this._connAt) {
      const sec = Math.round((Date.now() - this._connAt) / 1000), kb = Math.round((this._rxBytes || 0) / 102.4) / 10;
      const why = wasReady ? '' : this.rxCount ? ' — нодът прекъсна по средата на изтеглянето: най-често се претоварва (захранване при Wi-Fi пикове, особено с мощен LoRa модул като E22) или Wi-Fi сигналът е слаб'
        : ' — не дойде нищо: най-често друг клиент (телефон, официален клиент, MeshControl, друго Окото) е свързан към същия нод — той приема само един TCP клиент';
      this.log('sys', `Връзката държа ${sec} сек · получени ${this.rxCount} рамки (${kb} KB)${why}.`);
      this._connAt = 0;
      if (!wasReady && this.settings.httpFallback !== false && this.settings.transport === 'tcp') {
        this._tcpFails = (this._tcpFails || 0) + 1;
        if (!this._useHttp && this._tcpFails >= 2) { this._useHttp = true; this._tcpFails = 0; this.log('sys', 'TCP прекъсна 2 пъти подред — минавам на HTTP (порт 80): заявка по заявка, по-щадящо за нода. Връщам се на TCP, ако и HTTP не тръгне.'); }
        else if (this._useHttp && this._tcpFails >= 3) { this._useHttp = false; this._tcpFails = 0; this.log('sys', 'HTTP също не тръгна — пробвам пак TCP (порт 4403).'); }
      }
    }
    this._closeLink();
    this._setState('disconnected');
    if (!this._manual) this._scheduleReconnect();
  }

  _scheduleReconnect() {
    if (this._reconnectTimer || this.transport === 'serial' && (this.settings.serialPath === 'WEB' || this.settings.serialPath === 'BLE')) return;   // the browser owns these
    this._reconnectAttempts++;
    const delay = Math.min(60000, 2000 * 2 ** Math.min(5, this._reconnectAttempts - 1)); // 2,4,8,16,32,60 s…
    this.log('sys', `Нов опит за свързване след ${Math.round(delay / 1000)} сек (опит ${this._reconnectAttempts}).`);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (!this._manual && this.state === 'disconnected') this.connect();
    }, delay);
  }

  _setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.emit('state', s);
    this.emit('changed');
  }

  /* ---------------- Web Serial bridge (browser owns the COM port) ---------------- */

  bridgeOpened() {
    this._closeLink();
    this._manual = false;
    this.sock = 'serial-bridge';
    this._bridgeSeen = Date.now();
    this._onTransportUp();
    // the browser pings every 15 s; if the tab is closed the link is dropped
    this._interval(() => {
      if (this.sock === 'serial-bridge' && Date.now() - this._bridgeSeen > 45000) {
        this.log('sys', 'Браузърът, който държеше COM порта, спря да отговаря — връзката е затворена.');
        this._manual = true; this._linkLost();
      }
    }, 10000);
  }
  bridgeFeed(raw) {
    if (this.sock !== 'serial-bridge') return false;
    this._bridgeSeen = Date.now();
    if (raw && raw.length) this._feed(raw);
    return true;
  }
  bridgeClosed() {
    if (this.sock !== 'serial-bridge') return;
    this._manual = true;
    this._linkLost();
  }

  /* ---------------- writing ---------------- */

  _write(msg) {
    try {
      const body = Buffer.from(this.t.ToRadio.encode(this.t.ToRadio.fromObject(msg)).finish());
      if (this.transport === 'http' && this.sock === 'http') {
        // HTTP API: raw protobuf, no stream framing
        // one PUT at a time, in order — the radio's web server handles requests one by one
        const base = this._httpBase;
        this._httpQ = (this._httpQ || Promise.resolve()).then(() => radioHttp(base + '/api/v1/toradio', { method: 'PUT', headers: { 'Content-Type': 'application/x-protobuf' }, body })).catch(() => {});
        this.txCount++;
        return true;
      }
      const len = Buffer.alloc(2); len.writeUInt16BE(body.length);
      const framed = Buffer.concat([FRAME_START, len, body]);
      if (this.sock === 'serial-bridge') { this.emit('serial-write', framed); this.txCount++; return true; }
      if (!this.sock || typeof this.sock !== 'object' || this.sock.destroyed) return false;
      this.sock.write(framed);
      this.txCount++;
      return true;
    } catch (e) { return false; }
  }

  // 3.9.6 GENTLE: over Wi-Fi (TCP / HTTP) the config is fetched in two steps, like the current official clients:
  //   step 1 — nonce 69420 = settings only (small), step 2 — nonce 69421 = the node list, after a short pause.
  // A big NodeDB (400+ nodes) sent in one burst chokes an ESP32 — worst with a high-power LoRa module (E22)
  // on the same supply: Wi-Fi starts dropping packets and the node resets the TCP socket. Older firmware does not
  // know these nonces and sends everything in step 1 — then step 2 is skipped (detected by other nodes arriving).
  _gentle() { return !this.isMeshCore && (this.transport === 'tcp' || this.transport === 'http') && this.settings.gentle !== false; }
  _sendWantConfig(stage) {
    if (this._gentle()) {
      this._cfgStage = stage === 2 ? 2 : 1;
      this._configNonce = this._cfgStage === 1 ? 69420 : 69421;
      if (this._cfgStage === 1) this._stage1Others = 0;
    } else {
      this._cfgStage = 0;
      this._configNonce = 1 + Math.floor(Math.random() * 0x7ffffff0);
    }
    this._write({ wantConfigId: this._configNonce });
  }
  // 3.9.8: every heartbeat carries a new nonce (never 0/1) — some firmware ignores identical heartbeats
  _sendHeartbeat() { this._hbNonce = ((this._hbNonce || 1) % 0x7ffffff0) + 1; if (this._hbNonce < 2) this._hbNonce = 2; this._write({ heartbeat: { nonce: this._hbNonce } }); }
  // 3.9.8: tell the radio we are leaving (frees its single API slot at once instead of after the idle timeout)
  _sayBye() { try { if (this.sock && this.state === 'connected' && this._write({ disconnect: true })) this._bye = true; } catch (_) {} }

  /* ---------------- stream parsing ---------------- */

  // Stream API framing: 0x94 0xC3 + uint16BE length + FromRadio payload (TCP and serial)
  _feed(chunk) {
    this._lastRxAt = Date.now();
    this._rxBytes = (this._rxBytes || 0) + chunk.length;
    this.emit('raw', chunk);
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    for (;;) {
      const i = this.buf.indexOf(FRAME_START);
      if (i < 0) {
        // no frame start: everything except a possible trailing 0x94 is debug-console text
        const keep = this.buf.length && this.buf[this.buf.length - 1] === 0x94 ? 1 : 0;
        this._debugText(this.buf.subarray(0, this.buf.length - keep));
        this.buf = this.buf.subarray(this.buf.length - keep);
        break;
      }
      if (i > 0) { this._debugText(this.buf.subarray(0, i)); this.buf = this.buf.subarray(i); }
      if (this.buf.length < 4) break;
      const len = this.buf.readUInt16BE(2);
      if (len === 0 || len > MAX_FRAME) { this.buf = this.buf.subarray(1); continue; } // false start
      if (this.buf.length < 4 + len) break;
      const payload = this.buf.subarray(4, 4 + len);
      this.buf = this.buf.subarray(4 + len);
      this._decodeFromRadio(payload);
    }
  }

  // firmware log lines that reach us between frames (serial debug output) — keep the last few as events
  _debugText(b) {
    if (!b.length) return;
    this._textTail += b.toString('utf8').replace(/[^\x20-\x7e\nЀ-ӿ]/g, '');
    const lines = this._textTail.split('\n');
    this._textTail = lines.pop().slice(-300);
    for (const ln of lines) { const s = ln.trim(); if (s.length > 3) this.emit('devlog', s); }
  }

  _decodeFromRadio(payload) {
    let msg;
    try { msg = this.t.FromRadio.decode(payload); } catch (_) { return; }
    this.rxCount++;
    if (this.my && this.ready) { const me = this.nodes.get(this.my.myNodeNum); if (me) { me.lastHeard = nowS(); me.via = this.linkId; } }
    this._countPacket();
    this.emit('packet');
    try { this._handle(msg); } catch (e) { this.emit('error-soft', e); }
  }

  _countPacket() {
    const m = Math.floor(Date.now() / 60000);
    const last = this._packetMinutes[this._packetMinutes.length - 1];
    if (last && last.t === m) last.n++;
    else { this._packetMinutes.push({ t: m, n: 1 }); if (this._packetMinutes.length > 90) this._packetMinutes.shift(); }
  }

  _node(num, quiet) {
    let n = this.nodes.get(num);
    if (!n) {
      n = { num, firstSeen: nowS(), via: this.linkId, name: `!${(num >>> 0).toString(16).padStart(8, '0')}`, short: '', role: 0, hwModel: '', mac: '',
            snr: null, rssi: null, hopsAway: null, viaMqtt: false, isFavorite: false,
            lastHeard: 0, lastPacket: 0, batt: null, volt: null, chUtil: null, airUtilTx: null,
            uptime: null, lat: null, lon: null, alt: null, sats: null, posTime: 0,
            telemetry: { device: [], env: [] } };
      this.nodes.set(num, n);
      if (this.ready && !quiet) this.log('newnode', `Нов нод открит: ${n.name}`, n.num);
    }
    return n;
  }

  _handle(m) {
    if (m.myInfo && m.myInfo.myNodeNum) {
      if (!this.my || this.my.myNodeNum !== (m.myInfo.myNodeNum >>> 0)) this.radioCfg = emptyRadioCfg();
      this.my = {
        myNodeNum: m.myInfo.myNodeNum >>> 0,
        firmwareVersion: m.myInfo.firmwareVersion || '',
        rebootCount: m.myInfo.rebootCount ?? null
      };
      this.emit('myinfo', this.my);
      this.emit('changed');
      return;
    }
    if (m.config) {
      this._cacheSection('config', m.config);
      if (m.config.lora) {
        const l = m.config.lora;
        this.lora = { region: l.region ?? 0, regionName: this.enums.region[l.region ?? 0] || '', modemPreset: l.modemPreset ?? 0,
          presetName: this.enums.preset[l.modemPreset ?? 0] || '', hopLimit: l.hopLimit || 3, txPower: l.txPower ?? null, usePreset: l.usePreset !== false,
          sf: l.usePreset === false && l.spreadFactor ? l.spreadFactor : null, bw: l.usePreset === false && l.bandwidth ? l.bandwidth : null, freq: l.overrideFrequency || null };
        this.emit('changed');
      }
      return;
    }
    if (m.moduleConfig) { this._cacheSection('moduleConfig', m.moduleConfig); return; }
    if (m.channel) {
      this._cacheChannel(m.channel);
      const idx = m.channel.index | 0;
      const s = m.channel.settings || {};
      this.channels.set(idx, { index: idx, role: m.channel.role ?? 0, name: (s.name || '').trim(), pskLen: (s.psk || []).length, uplink: !!s.uplinkEnabled, downlink: !!s.downlinkEnabled });
      // 3.9.1: the channel key stays here only (never in snapshots) — the MQTT uplink re-encrypts with it
      (this._psk = this._psk || new Map()).set(idx, Buffer.from(s.psk || []));
      this.emit('channels');
      this.emit('changed');
      return;
    }
    if (m.nodeInfo && typeof m.nodeInfo.num === 'number') {
      const ni = m.nodeInfo;
      const num = ni.num >>> 0;
      const mine = this.my && num === this.my.myNodeNum;
      if (this._cfgStage === 1 && !mine) this._stage1Others = (this._stage1Others || 0) + 1;   // older firmware: everything came in step 1
      if (!mine && !this.nodes.has(num) && this.shared && this.shared.isDeleted(num)) return;
      if (mine && ni.user) this.radioCfg.owner = this.t.User.toObject(ni.user, PLAIN);
      const n = this._node(num);
      if (ni.user && (ni.user.longName || ni.user.shortName)) {
        n.name = ni.user.longName || n.name;
        n.short = ni.user.shortName || '';
        n.role = ni.user.role ?? 0;
        n.hwModel = this.hwName(ni.user.hwModel);
        if (ni.user.macaddr && ni.user.macaddr.length) {
          n.mac = Buffer.from(ni.user.macaddr).toString('hex').toUpperCase().match(/../g)?.join(':') || '';
        }
        if (ni.user.publicKey && ni.user.publicKey.length) n.pkx = Buffer.from(ni.user.publicKey).toString('hex');   // 3.8: duplicate-key check
      }
      if (typeof ni.snr === 'number' && (ni.snr !== 0 || n.rssi == null)) n.snr = ni.snr;   // proto3: 0 = not set
      if (ni.hopsAway != null) n.hopsAway = ni.hopsAway;
      n.viaMqtt = !!ni.viaMqtt;
      n.isFavorite = !!ni.isFavorite;
      if (!mine) {
        n.heardBy = n.heardBy || {};
        const k = ni.viaMqtt ? 'M' : this.linkId;
        const lh = (typeof ni.lastHeard === 'number' && ni.lastHeard > 1577836800 && ni.lastHeard <= nowS() + 3600) ? ni.lastHeard : 0;
        n.heardBy[k] = Math.max(n.heardBy[k] || 0, lh);
      }
      // lastHeard from the node DB uses the node's clock — reject impossible values (before 2020 / in the future)
      if (typeof ni.lastHeard === 'number' && ni.lastHeard > 1577836800 && ni.lastHeard <= nowS() + 3600) {
        n.lastHeard = Math.max(n.lastHeard, ni.lastHeard);
      }
      if (ni.position && okPos((ni.position.latitudeI || 0) * 1e-7, (ni.position.longitudeI || 0) * 1e-7)) {
        n.lat = (ni.position.latitudeI || 0) * 1e-7;
        n.lon = (ni.position.longitudeI || 0) * 1e-7;
        if (ni.position.altitude) n.alt = ni.position.altitude;
        if (ni.position.satsInView != null) n.sats = ni.position.satsInView;
        n.posTime = sane(ni.position.time || n.lastHeard);
      }
      const dm = ni.deviceMetrics;
      if (dm) {
        if (dm.batteryLevel != null) n.batt = dm.batteryLevel;
        if (dm.voltage != null) n.volt = dm.voltage;
        if (dm.channelUtilization != null) n.chUtil = dm.channelUtilization;
        if (dm.airUtilTx != null) n.airUtilTx = dm.airUtilTx;
        if (dm.uptimeSeconds != null) n.uptime = dm.uptimeSeconds;
      }
      this.emit('nodes', [n]);
      this.emit('changed');
      return;
    }
    if (m.packet) { this._handlePacket(m.packet); return; }
    if (m.configCompleteId) {
      if (this._configNonce && m.configCompleteId !== this._configNonce) return; // answer to an older request
      if (!this.ready && this._cfgStage === 1 && !this._stage1Others) {
        this.log('sys', 'Настройките са изтеглени — след 2 сек изтеглям нодовете (щадящо изтегляне на две стъпки).');
        this._cfgStage = 2;
        const gen = this._linkGen;
        this._timeout(() => { if (gen === this._linkGen && this.state === 'connected' && !this.ready) this._sendWantConfig(2); }, 2000);
        return;
      }
      if (!this.ready) {
        this._tcpFails = 0;
        this.ready = true;
        this._reconnectAttempts = 0;
        // baseline for presence alerts — no "online" flood right after connecting
        this.online = new Set([...this.nodes.values()].filter(n => this.isOnline(n)).map(n => n.num));
        this.log('sys', `Синхронизирано — ${this.nodes.size} нода в базата.`);
        this.emit('ready');
        this.emit('changed');
      }
      return;
    }
    if (m.metadata) {
      this.radioCfg.metadata = this.t.FromRadio.toObject(m, PLAIN).metadata || null;
      this.metadata = { firmware: m.metadata.firmwareVersion || '', model: this.hwName(m.metadata.hwModel), role: this.roleName(m.metadata.role), time: nowS() };
      this.emit('changed');
      return;
    }
    // 3.9.6: the node's own debug log over the API (Radio settings → Security → "Debug log over API") → Events → Node log
    if (m.logRecord) { const r = m.logRecord, lv = { 50: 'CRIT', 40: 'ERROR', 30: 'WARN', 20: 'INFO', 10: 'DEBUG', 5: 'TRACE' }[r.level] || ''; this.emit('devlog', (lv ? lv + ' ' : '') + (r.source ? '[' + r.source + '] ' : '') + String(r.message || '').trim()); return; }
    // 3.9.8 К13: warnings the firmware sends to the client (duplicated / weak key, refused by a limit…) → Events + bell
    if (m.clientNotification) { const cn = m.clientNotification, lv = (cn.level >= 40) ? 'crit' : 'warn';
      const kind = cn.duplicatedPublicKey ? 'dupkey' : cn.lowEntropyKey ? 'weakkey' : 'note';
      const extra = kind === 'dupkey' ? ' · Друг нод ползва същия публичен ключ — генерирай нов ключ (Настройки на радиото → Сигурност). · Another node uses the same public key — regenerate it.' : kind === 'weakkey' ? ' · Ключът е слаб (ниска ентропия) — генерирай нов. · Weak key — regenerate it.' : '';
      const text = 'Радиото съобщава: ' + String(cn.message || kind).trim() + extra;
      this.log('sys', text); this.emit('notice', { key: kind === 'note' ? 'note:' + String(cn.message || '').slice(0, 40) : kind, level: kind === 'note' ? lv : 'crit', text }); return; }
    if (m.queueStatus) { this.queue = { free: m.queueStatus.free, max: m.queueStatus.maxlen }; return; }
    if (m.rebooted) { this.log('sys', 'Нодът се рестартира — изтеглям конфигурацията отново.'); this.ready = false; this._sendWantConfig(1); return; }
  }

  _handlePacket(p) {
    // 3.9.1: every packet our radio heard (not MQTT) is offered to the MQTT uplink — server.js decides whether to publish it
    if (!p.viaMqtt && this.linkId !== 'M') { try { this.emit('mqttup', p); } catch (_) {} }
    const from = (p.from >>> 0) || 0;
    const to = p.to >>> 0;
    const rxTime = sane(p.rxTime);
    const decoded = p.decoded;
    const port = decoded ? (decoded.portnum ?? 0) : -1;     // -1 = encrypted (no key for this channel)
    const hops = (p.hopStart && p.hopLimit != null && p.hopStart >= p.hopLimit) ? p.hopStart - p.hopLimit : null;
    const local = this.my && from === this.my.myNodeNum;
    const rssi = p.rxRssi || null, snr = (p.rxSnr || p.rxRssi) ? p.rxSnr : null;

    // history capture (MONITOR pillar → SQLite) — encrypted packets included
    try {
      this.emit('meshpacket', {
        ts: rxTime, from, to, port,
        hops, snr, rssi, noise: noiseOf(rssi, snr),
        channel: p.channel | 0, id: p.id >>> 0,
        size: decoded ? (decoded.payload || []).length : (p.encrypted || []).length,
        viaMqtt: !!p.viaMqtt, relay: p.relayNode || 0,
        text: port === PORT.TEXT ? Buffer.from(decoded.payload || []).toString('utf8').slice(0, 240) : null,
        raw: Buffer.from((decoded ? decoded.payload : p.encrypted) || []).subarray(0, 512).toString('hex'),
        hopStart: p.hopStart || 0, hopLimit: p.hopLimit || 0, wantAck: !!p.wantAck, pki: !!p.pkiEncrypted,
        nextHop: p.nextHop || 0, priority: p.priority || 0,
        requestId: decoded ? (decoded.requestId >>> 0) : 0, replyId: decoded ? (decoded.replyId >>> 0) : 0, wantResponse: decoded ? !!decoded.wantResponse : false
      });
    } catch (_) {}

    if (from && !local) {
      if (this.shared && this.shared.isDeleted(from)) this.shared.undelete(from);
      const n = this._node(from);
      if (!p.viaMqtt || !n.via) n.via = this.linkId;          // a radio that hears it stays the way to reach it
      n.heardBy = n.heardBy || {};
      n.heardBy[p.viaMqtt ? 'M' : this.linkId] = rxTime;     // which radio heard it (M = via MQTT)
      n.lastPacket = rxTime;
      if (rxTime > n.lastHeard) n.lastHeard = rxTime;
      if (rssi != null) { n.rssi = rssi; n.snr = snr; }
      if (hops != null && !p.viaMqtt) n.hopsAway = hops;
      if (p.viaMqtt) n.viaMqtt = true;
    }
    if (!decoded) { this.emit('changed'); return; }

    // answers to our requests (request position / telemetry / node info / traceroute)
    const rqid = decoded.requestId >>> 0;
    if (rqid && this._reqs.has(rqid)) {
      const rq = this._reqs.get(rqid);
      const tn = this.nodes.get(rq.num);
      if (port === PORT.ROUTING) {
        try {
          const r = this.t.Routing.decode(decoded.payload);
          if (r.errorReason) { this._reqs.delete(rqid); if (tn) this._setReq(tn, rq.kind, { state: 'err', detail: this.enums.routingError[r.errorReason] || String(r.errorReason) }); }
        } catch (_) {}
      } else if (from === rq.num) {
        this._reqs.delete(rqid);
        let extra = {};
        if (port === PORT.TRACEROUTE) {
          try {
            const rd = this.root.lookupType('meshtastic.RouteDiscovery').decode(decoded.payload);
            const db = (a) => (a || []).map(v => v === -128 ? null : Math.round(v / 4 * 10) / 10);   // SNR ×4, -128 = unknown
            extra = { route: (rd.route || []).map(x => x >>> 0), snrTowards: db(rd.snrTowards), routeBack: (rd.routeBack || []).map(x => x >>> 0), snrBack: db(rd.snrBack) };
          } catch (_) {}
        }
        if (tn) this._setReq(tn, rq.kind, { state: 'ok', rssi: p.rxRssi || null, snr: p.rxSnr ?? null, hops, ...extra });
        if (rq.kind === 'traceroute' && tn) {
          this.log('sys', `Traceroute до ${tn.name}: ${this.traceText(extra)}`);
          // topology edges: a → b means "b heard a" with that SNR
          const me = this.my.myNodeNum, edges = [];
          const there = [me].concat(extra.route || []).concat([rq.num]);
          for (let i = 1; i < there.length; i++) edges.push({ a: there[i - 1], b: there[i], snr: (extra.snrTowards || [])[i - 1] ?? null, source: 'trace' });
          if ((extra.snrBack || []).length) {
            const back = [rq.num].concat(extra.routeBack || []).concat([me]);
            for (let i = 1; i < back.length; i++) edges.push({ a: back[i - 1], b: back[i], snr: extra.snrBack[i - 1] ?? null, source: 'trace' });
          }
          this.emit('edges', edges);
        }
      }
    }

    if (port === PORT.ADMIN) {
      try {
        const admin = this.t.AdminMessage.decode(decoded.payload);
        const rid = decoded.requestId >>> 0;
        this._cacheAdmin(admin);
        if (rid && this._pendingAdmin.has(rid)) {
          const pr = this._pendingAdmin.get(rid);
          clearTimeout(pr.timer);
          this._pendingAdmin.delete(rid);
          pr.resolve(admin);
        }
        this.emit('admin', admin);
      } catch (_) {}
      return;
    }

    if (port === PORT.TEXT) {
      const text = Buffer.from(decoded.payload || []).toString('utf8');
      const id = p.id >>> 0;
      if (id && this.messages.some(x => x.id === id && x.from === from)) return;   // duplicate (rebroadcast/MQTT)
      if (p.noChat) { this.emit('changed'); return; }        // MQTT text of a channel we do not have — packets only
      const msg = { id, from, to, channel: p.channel | 0, text, time: rxTime, ack: null, rssi, snr, hops };
      if (decoded.replyId) msg.reply = decoded.replyId >>> 0;      // 3.8: reply / emoji reaction (Meshtastic ≥ 2.3)
      if (decoded.emoji) msg.emoji = true;
      this.messages.push(msg);
      if (this.messages.length > 1000) this.messages.splice(0, this.messages.length - 1000);
      this.emit('message', msg);
      this.emit('changed');
      return;
    }

    if (port === PORT.POSITION) {
      try {
        const pos = this.t.Position.decode(decoded.payload);
        if (okPos((pos.latitudeI || 0) * 1e-7, (pos.longitudeI || 0) * 1e-7)) {
          const n = this._node(from);
          n.lat = (pos.latitudeI || 0) * 1e-7;
          n.lon = (pos.longitudeI || 0) * 1e-7;
          if (pos.altitude) n.alt = pos.altitude;
          if (pos.satsInView != null) n.sats = pos.satsInView;
          n.posTime = rxTime;
          this.emit('nodes', [n]);
          this.emit('changed');
        }
      } catch (_) {}
      return;
    }

    if (port === PORT.NODEINFO) {
      try {
        const u = this.t.User.decode(decoded.payload);
        const n = this._node(from);
        if (u.longName) n.name = u.longName;
        if (u.shortName) n.short = u.shortName;
        if (u.role != null) n.role = u.role;
        if (u.hwModel != null) n.hwModel = this.hwName(u.hwModel);
        if (u.macaddr && u.macaddr.length) n.mac = Buffer.from(u.macaddr).toString('hex').toUpperCase().match(/../g)?.join(':') || n.mac;
        if (u.publicKey && u.publicKey.length) n.pkx = Buffer.from(u.publicKey).toString('hex');
        this.emit('nodes', [n]);
        this.emit('changed');
      } catch (_) {}
      return;
    }

    if (port === PORT.TELEMETRY) {
      try {
        const tm = this.t.Telemetry.decode(decoded.payload);
        const n = this._node(from);
        const ts = rxTime;                      // PC time — the node's tm.time is often uptime-based
        let any = false;
        if (tm.deviceMetrics) {
          const d = tm.deviceMetrics;
          const pt = { t: ts };
          if (d.batteryLevel != null) { n.batt = d.batteryLevel; pt.batt = d.batteryLevel; }
          if (d.voltage != null) { n.volt = d.voltage; pt.volt = d.voltage; }
          if (d.channelUtilization != null) { n.chUtil = d.channelUtilization; pt.chUtil = d.channelUtilization; }
          if (d.airUtilTx != null) { n.airUtilTx = d.airUtilTx; pt.airUtilTx = d.airUtilTx; }
          if (d.uptimeSeconds != null) { n.uptime = d.uptimeSeconds; pt.uptime = d.uptimeSeconds; }
          n.telemetry.device.push(pt);
          if (n.telemetry.device.length > 600) n.telemetry.device.splice(0, n.telemetry.device.length - 600);
          any = true;
        }
        if (tm.environmentMetrics) {
          const e = tm.environmentMetrics;
          n.telemetry.env.push({ t: ts, temp: e.temperature ?? null, hum: e.relativeHumidity ?? null, press: e.barometricPressure ?? null });
          if (n.telemetry.env.length > 600) n.telemetry.env.splice(0, n.telemetry.env.length - 600);
          any = true;
        }
        if (tm.localStats) {
          const s = tm.localStats;
          n.local = { noiseFloor: s.noiseFloor ?? null, online: s.numOnlineNodes ?? null, total: s.numTotalNodes ?? null,
            rx: s.numPacketsRx ?? null, rxBad: s.numPacketsRxBad ?? null, tx: s.numPacketsTx ?? null, txRelay: s.numTxRelay ?? null, t: ts };
          if (s.channelUtilization != null) n.chUtil = s.channelUtilization;
          if (s.airUtilTx != null) n.airUtilTx = s.airUtilTx;
          any = true;
        }
        if (any) {
          const em = tm.environmentMetrics || {};
          this.emit('telelog', { ts, num: from, batt: n.batt, volt: n.volt,
            temp: em.temperature ?? null, hum: em.relativeHumidity ?? null, press: em.barometricPressure ?? null,
            chutil: n.chUtil, airutil: n.airUtilTx, uptime: n.uptime, noise: n.local ? n.local.noiseFloor : null });
        }
        this.emit('nodes', [n]);
        this.emit('changed');
      } catch (_) {}
      return;
    }

    if (port === PORT.NEIGHBORINFO) {
      // NeighborInfo module: the reporting node lists who it hears directly and at what SNR
      try {
        const ni = this.root.lookupType('meshtastic.NeighborInfo').decode(decoded.payload);
        const rep = (ni.nodeId >>> 0) || from;
        const edges = (ni.neighbors || []).map(nb => ({ a: nb.nodeId >>> 0, b: rep, snr: nb.snr ?? null, source: 'neighbor' })).filter(e => e.a && e.a !== e.b);
        const n = this._node(rep);
        n.neighbors = edges.map(e => ({ num: e.a, snr: e.snr })); n.neighborsAt = rxTime;
        if (edges.length) this.emit('edges', edges);
        this.emit('changed');
      } catch (_) {}
      return;
    }

    if (port === PORT.ROUTING) {
      try {
        const r = this.t.Routing.decode(decoded.payload);
        const rid = decoded.requestId >>> 0;
        const hit = rid && this.messages.find(x => x.id === rid);
        if (hit) {
          const err = r.errorReason | 0;
          // an ACK from our own node only means "sent to the air"; from the destination it is delivered
          hit.ack = err ? ('err:' + (this.enums.routingError[err] || err)) : (from === hit.to || hit.to === 0xFFFFFFFF ? 'ok' : (from === (this.my && this.my.myNodeNum) ? 'relayed' : 'ok'));
          this.emit('message', hit);
          this.emit('changed');
        }
      } catch (_) {}
      return;
    }
  }

  /* ---------------- requests to a remote node ---------------- */

  _setReq(n, kind, o) { n.req = n.req || {}; n.req[kind] = { ...(n.req[kind] || {}), ...o, t: nowS() }; this.emit('changed'); }

  traceText(r) {
    const nm = (x) => { const n = this.nodes.get(x >>> 0); return n ? (n.short || n.name) : '!' + (x >>> 0).toString(16); };
    const me = this.my ? nm(this.my.myNodeNum) : 'аз';
    const fmt = (path, snr) => path.map((x, i) => nm(x) + (snr && snr[i] != null ? ` (${snr[i]} dB)` : '')).join(' → ');
    const towards = [me].concat((r.route || []).map(nm)).join(' → ');
    return towards + ' → цел' + ((r.snrTowards || []).length ? '  · SNR: ' + r.snrTowards.map(v => v == null ? '?' : v).join(' / ') + ' dB' : '');
  }

  // kind: position | telemetry | environment | nodeinfo | traceroute
  nodeRequest(num, kind) {
    if (this.state !== 'connected' || !this.ready || !this.my) return { ok: false, error: 'няма връзка с нода' };
    num = num >>> 0;
    if (num === this.my.myNodeNum) return { ok: false, error: 'това е нашето радио' };
    const n = this._node(num);
    const prev = n.req && n.req[kind];
    if (prev && prev.state === 'sent' && nowS() - prev.t < 30) return { ok: false, error: 'изчакай — заявката още тече' };
    let portnum, payload;
    if (kind === 'position') { portnum = PORT.POSITION; payload = this.t.Position.encode(this.t.Position.fromObject({})).finish(); }
    else if (kind === 'telemetry') { portnum = PORT.TELEMETRY; payload = this.t.Telemetry.encode(this.t.Telemetry.fromObject({ deviceMetrics: {} })).finish(); }
    else if (kind === 'environment') { portnum = PORT.TELEMETRY; payload = this.t.Telemetry.encode(this.t.Telemetry.fromObject({ environmentMetrics: {} })).finish(); }
    else if (kind === 'nodeinfo') {
      const me = this.nodes.get(this.my.myNodeNum) || {};
      portnum = PORT.NODEINFO;
      payload = this.t.User.encode(this.t.User.fromObject({ id: '!' + this.my.myNodeNum.toString(16).padStart(8, '0'), longName: me.name || '', shortName: me.short || '' })).finish();
    }
    else if (kind === 'traceroute') { portnum = PORT.TRACEROUTE; payload = this.root.lookupType('meshtastic.RouteDiscovery').encode({}).finish(); }
    else return { ok: false, error: 'непозната заявка' };
    const id = this._newId();
    const ok = this._write({ packet: { to: num, channel: 0, id, wantAck: false, hopLimit: (this.lora && this.lora.hopLimit) || 3, decoded: { portnum, payload, wantResponse: true } } });
    if (!ok) return { ok: false, error: 'не може да се изпрати' };
    this._reqs.set(id, { num, kind, ts: nowS() });
    if (this._reqs.size > 200) { const cut = nowS() - 600; for (const [k, v] of this._reqs) if (v.ts < cut) this._reqs.delete(k); }
    this._setReq(n, kind, { state: 'sent', sentAt: nowS() });
    return { ok: true, id };
  }

  /* ---------------- sending text ---------------- */

  _newId() { return (1 + Math.floor(Math.random() * 0xfffffffe)) >>> 0; }

  sendText(destNum, channelIndex, text, opt = {}) {
    if (this.state !== 'connected' || !this.ready || !this.my) return false;
    const bytes = Buffer.from(text, 'utf8');
    if (!bytes.length || bytes.length > 200) return false;
    const id = this._newId();
    const dec = { portnum: PORT.TEXT, payload: bytes };
    if (opt.reply) dec.replyId = opt.reply >>> 0;
    if (opt.reply && opt.emoji) dec.emoji = 1;
    const ok = this._write({ packet: {
      to: destNum >>> 0,
      channel: channelIndex | 0,
      id,
      wantAck: true,
      decoded: dec
    } });
    if (!ok) return false;
    const msg = { id, from: this.my.myNodeNum, to: destNum >>> 0, channel: channelIndex | 0, text, time: nowS(), ack: 'sent' };
    if (dec.replyId) msg.reply = dec.replyId;
    if (dec.emoji) msg.emoji = true;
    this.messages.push(msg);
    if (this.messages.length > 1000) this.messages.splice(0, this.messages.length - 1000);
    this.emit('message', msg);
    this.emit('changed');
    return true;
  }

  /* ---------------- node administration (ADMIN_APP) ---------------- */

  _sendAdmin(adminObj, expectReply = true, timeoutMs = 12000) {
    if (this.state !== 'connected' || !this.my) return Promise.reject(new Error('не е свързан'));
    const id = this._newId();
    let payload;
    try { payload = this.t.AdminMessage.encode(this.t.AdminMessage.fromObject(adminObj)).finish(); }
    catch (e) { return Promise.reject(new Error('невалидна команда: ' + e.message)); }
    const ok = this._write({ packet: {
      to: this.my.myNodeNum,
      channel: 0,
      id,
      wantAck: !expectReply,
      decoded: { portnum: PORT.ADMIN, payload, wantResponse: expectReply }
    } });
    if (!ok) return Promise.reject(new Error('не може да се изпрати'));
    if (!expectReply) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pendingAdmin.delete(id);
        reject(new Error('няма отговор от нода (таймаут)'));
      }, timeoutMs);
      this._pendingAdmin.set(id, { resolve, reject, timer });
    });
  }

  /* ---- full radio configuration cache (read everything the official clients can edit) ---- */
  _cacheSection(kind, msg) {
    const T = this.root.lookupType(kind === 'config' ? 'meshtastic.Config' : 'meshtastic.ModuleConfig');
    const o = T.toObject(msg, PLAIN);
    const sec = msg.payloadVariant || Object.keys(o)[0];
    if (!sec || o[sec] == null) return;
    this.radioCfg[kind][sec] = o[sec];
    this.radioCfg.updated = nowS();
    this.emit('radiocfg', kind, sec);
  }
  _cacheChannel(ch) {
    const o = this.root.lookupType('meshtastic.Channel').toObject(ch, PLAIN);
    this.radioCfg.channels[o.index | 0] = o;
    this.radioCfg.updated = nowS();
  }
  _cacheAdmin(a) {
    if (a.getConfigResponse) this._cacheSection('config', a.getConfigResponse);
    if (a.getModuleConfigResponse) this._cacheSection('moduleConfig', a.getModuleConfigResponse);
    if (a.getChannelResponse) this._cacheChannel(a.getChannelResponse);
    if (a.getOwnerResponse) this.radioCfg.owner = this.t.User.toObject(a.getOwnerResponse, PLAIN);
    if (a.getDeviceMetadataResponse) this.radioCfg.metadata = this.root.lookupType('meshtastic.DeviceMetadata').toObject(a.getDeviceMetadataResponse, PLAIN);
    if (a.getCannedMessageModuleMessagesResponse != null && a.payloadVariant === 'getCannedMessageModuleMessagesResponse') this.radioCfg.canned = a.getCannedMessageModuleMessagesResponse;
    if (a.getRingtoneResponse != null && a.payloadVariant === 'getRingtoneResponse') this.radioCfg.ringtone = a.getRingtoneResponse;
  }
  // own user record (long/short name, licensed…) — from the node DB dump
  _ownerFromNodes() {
    if (!this.my) return null;
    const n = this.nodes.get(this.my.myNodeNum);
    if (!n) return null;
    return { id: n.id || '', longName: n.name || '', shortName: n.short || '' };
  }
  radioConfig() {
    const c = this.radioCfg;
    return { ...c, owner: c.owner || this._ownerFromNodes(), myNodeNum: this.my ? this.my.myNodeNum : null, firmware: (this.my && this.my.firmwareVersion) || (c.metadata && c.metadata.firmwareVersion) || '' };
  }
  // ask the radio again for every section, one after the other (serial links choke on bursts)
  async adminRefreshAll(onStep) {
    const CT = this.root.lookupEnum('meshtastic.AdminMessage.ConfigType').values;
    const MT = this.root.lookupEnum('meshtastic.AdminMessage.ModuleConfigType').values;
    const jobs = [];
    jobs.push(['owner', () => this._sendAdmin({ getOwnerRequest: true }, true, 6000)]);
    jobs.push(['metadata', () => this._sendAdmin({ getDeviceMetadataRequest: true }, true, 6000)]);
    // a radio only answers for the sections its firmware knows — after a dump, ask only for those
    const lc = (x) => x.toLowerCase().replace(/_/g, '');
    const haveC = Object.keys(this.radioCfg.config).map(lc), haveM = Object.keys(this.radioCfg.moduleConfig).map(lc);
    const MOD_ALIAS = { EXTNOTIF: 'externalnotification', STOREFORWARD: 'storeforward', RANGETEST: 'rangetest', CANNEDMSG: 'cannedmessage', REMOTEHARDWARE: 'remotehardware', NEIGHBORINFO: 'neighborinfo', AMBIENTLIGHTING: 'ambientlighting', DETECTIONSENSOR: 'detectionsensor', TRAFFICMANAGEMENT: 'trafficmanagement', MESHBEACON: 'meshbeacon' };
    const knownC = (n) => !haveC.length || haveC.includes(lc(n.replace(/_CONFIG$/, '')));
    const knownM = (n) => { const k = n.replace(/_CONFIG$/, ''); return !haveM.length || haveM.includes(MOD_ALIAS[k] || lc(k)); };
    for (const [n, v] of Object.entries(CT)) if (!/SESSIONKEY|DEVICEUI/.test(n) && knownC(n)) jobs.push(['config:' + n, () => this._sendAdmin({ getConfigRequest: v }, true, 6000)]);
    for (const [n, v] of Object.entries(MT)) if (knownM(n)) jobs.push(['module:' + n, () => this._sendAdmin({ getModuleConfigRequest: v }, true, 6000)]);
    for (let i = 0; i < 8; i++) jobs.push(['channel:' + i, () => this._sendAdmin({ getChannelRequest: i + 1 }, true, 6000)]);
    jobs.push(['canned', () => this._sendAdmin({ getCannedMessageModuleMessagesRequest: true }, true, 6000)]);
    const res = { ok: [], failed: [] };
    for (const [name, fn] of jobs) {
      if (this.state !== 'connected') { res.failed.push(name); continue; }
      try { await fn(); res.ok.push(name); } catch (_) { res.failed.push(name); }
      if (onStep) onStep(name);
    }
    return res;
  }
  adminGetModuleConfig(type) { return this._sendAdmin({ getModuleConfigRequest: type | 0 }); }
  adminGetMetadata() { return this._sendAdmin({ getDeviceMetadataRequest: true }); }
  adminGetCanned() { return this._sendAdmin({ getCannedMessageModuleMessagesRequest: true }); }
  adminSetCanned(text) { this.radioCfg.canned = String(text || ''); return this._sendAdmin({ setCannedMessageModuleMessages: String(text || '').slice(0, 200) }, false); }
  // set one config / module section — the firmware replaces the whole section, so the UI sends it complete
  adminSetSection(kind, sec, obj) {
    const T = this.root.lookupType(kind === 'config' ? 'meshtastic.Config' : 'meshtastic.ModuleConfig');
    if (!T.oneofs.payloadVariant.oneof.includes(sec)) return Promise.reject(new Error('непозната секция ' + sec));
    const p = kind === 'config' ? this._sendAdmin({ setConfig: { [sec]: obj } }, false) : this._sendAdmin({ setModuleConfig: { [sec]: obj } }, false);
    return p.then(r => { this.radioCfg[kind][sec] = obj; this.radioCfg.updated = nowS(); return r; });
  }
  adminSetModuleConfig(cfg) { return this._sendAdmin({ setModuleConfig: cfg }, false); }
  adminSetOwnerFull(u) {
    const o = {};
    if (u.longName != null && String(u.longName).trim()) o.longName = String(u.longName).trim().slice(0, 39);
    if (u.shortName != null && String(u.shortName).trim()) o.shortName = String(u.shortName).trim().slice(0, 4);
    if (u.isLicensed != null) o.isLicensed = !!u.isLicensed;
    if (u.isUnmessagable != null) o.isUnmessagable = !!u.isUnmessagable;
    this.radioCfg.owner = { ...(this.radioConfig().owner || {}), ...o };
    return this._sendAdmin({ setOwner: o }, false);
  }
  adminSetTime() { return this._sendAdmin({ setTimeOnly: nowS() }, false); }
  adminNodedbReset() { return this._sendAdmin({ nodedbReset: true }, false); }
  adminFactoryResetConfig() { return this._sendAdmin({ factoryResetConfig: 1 }, false); }

  adminBegin() { return this._sendAdmin({ beginEditSettings: true }, false); }
  adminCommit() { return this._sendAdmin({ commitEditSettings: true }, false); }

  /* ---- channel URL (meshtastic.org/e/#…) — same format as the official apps ---- */
  channelUrl() {
    const chs = Object.values(this.radioCfg.channels || {}).filter(c => (c.role | 0) > 0).sort((a, b) => (b.role === 1) - (a.role === 1) || a.index - b.index);
    if (!chs.length) throw new Error('няма прочетени канали');
    const CS = this.root.lookupType('meshtastic.ChannelSet');
    const obj = { settings: chs.map(c => c.settings || {}) };
    if (this.radioCfg.config.lora) obj.loraConfig = this.radioCfg.config.lora;
    const b64 = Buffer.from(CS.encode(CS.fromObject(obj)).finish()).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'https://meshtastic.org/e/#' + b64;
  }
  decodeChannelUrl(url) {
    const m = /#([A-Za-z0-9_\-+/=]+)\s*$/.exec(String(url || '').trim());
    if (!m) throw new Error('това не е URL на канал (липсва частта след #)');
    let b = m[1].replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
    const CS = this.root.lookupType('meshtastic.ChannelSet');
    let cs;
    try { cs = CS.toObject(CS.decode(Buffer.from(b, 'base64')), PLAIN); } catch (e) { throw new Error('URL-ът не се декодира: ' + e.message); }
    if (!cs.settings || !cs.settings.length) throw new Error('URL-ът няма канали');
    return { settings: cs.settings, loraConfig: cs.loraConfig || null, add: /[?&]add=true/.test(String(url)) };
  }
  // replace: channels 0..n from the URL, the rest disabled, LoRa settings from the URL; add: into free slots as SECONDARY
  async applyChannelSet(cs, mode) {
    const cur = this.radioCfg.channels || {};
    const plan = [];
    if (mode === 'add') {
      const free = []; for (let i = 1; i < 8; i++) if (!cur[i] || !(cur[i].role | 0)) free.push(i);
      if (cs.settings.length > free.length) throw new Error('няма достатъчно свободни канали (' + free.length + ')');
      cs.settings.forEach((st, k) => plan.push({ index: free[k], role: 2, settings: st }));
    } else {
      for (let i = 0; i < 8; i++) plan.push(i < cs.settings.length ? { index: i, role: i === 0 ? 1 : 2, settings: cs.settings[i] } : { index: i, role: 0, settings: {} });
    }
    await this.adminBegin();
    for (const ch of plan) await this.adminSetChannel(ch);
    if (mode !== 'add' && cs.loraConfig) {
      const lora = { ...(this.radioCfg.config.lora || {}), ...cs.loraConfig };
      await this.adminSetSection('config', 'lora', lora);
    }
    await this.adminCommit();
    return { channels: plan.length, lora: mode !== 'add' && !!cs.loraConfig };
  }

  /* ---- full radio config export / import (JSON) ---- */
  exportConfig() {
    const c = this.radioConfig();
    const config = { ...c.config }; delete config.sessionkey; delete config.deviceUi;
    return { app: 'MeshEye', kind: 'radio-config', format: 1, created: new Date().toISOString(), myNodeNum: c.myNodeNum, firmware: c.firmware, owner: c.owner, config, moduleConfig: c.moduleConfig, channels: c.channels, canned: c.canned };
  }
  async importConfig(d, parts = {}) {
    if (!d || d.app !== 'MeshEye' || d.kind !== 'radio-config') throw new Error('файлът не е конфигурация на радио от MeshEye');
    const done = [];
    await this.adminBegin();
    if (parts.owner !== false && d.owner) { await this.adminSetOwnerFull(d.owner); done.push('owner'); }
    for (const [sec, obj] of Object.entries(d.config || {})) {
      if (sec === 'sessionkey' || sec === 'deviceUi') continue;
      if (sec === 'security' && !parts.security) continue;
      if (Array.isArray(parts.config) && !parts.config.includes(sec)) continue;
      let o = obj;
      if (sec === 'security' && !parts.keys) { o = { ...obj }; const curSec = this.radioCfg.config.security || {}; o.privateKey = curSec.privateKey || ''; o.publicKey = curSec.publicKey || ''; }
      await this.adminSetSection('config', sec, o); done.push('config.' + sec);
    }
    for (const [sec, obj] of Object.entries(d.moduleConfig || {})) {
      if (Array.isArray(parts.moduleConfig) && !parts.moduleConfig.includes(sec)) continue;
      await this.adminSetSection('moduleConfig', sec, obj); done.push('module.' + sec);
    }
    if (parts.channels !== false && d.channels) for (const ch of Object.values(d.channels)) { await this.adminSetChannel(ch); done.push('channel.' + ch.index); }
    if (parts.canned !== false && d.canned != null) { await this.adminSetCanned(d.canned); done.push('canned'); }
    await this.adminCommit();
    return { applied: done };
  }

  adminGetChannel(i) { return this._sendAdmin({ getChannelRequest: (i | 0) + 1 }); } // request is index+1 by protocol
  adminGetConfig(type) { return this._sendAdmin({ getConfigRequest: type | 0 }); }
  adminGetOwner() { return this._sendAdmin({ getOwnerRequest: true }); }
  adminSetChannel(channel) { return this._sendAdmin({ setChannel: channel }, false).then(r => { if (channel && channel.index != null) this.radioCfg.channels[channel.index | 0] = channel; return r; }); }
  adminSetConfig(config) { return this._sendAdmin({ setConfig: config }, false); }
  adminSetOwner(longName, shortName) {
    const o = {};
    if (longName != null && String(longName).trim()) o.longName = String(longName).trim().slice(0, 39);
    if (shortName != null && String(shortName).trim()) o.shortName = String(shortName).trim().slice(0, 4);
    return this._sendAdmin({ setOwner: o }, false);
  }
  adminSetFixedPosition(pos) {
    const p = { latitudeI: pos.latitudeI | 0, longitudeI: pos.longitudeI | 0, altitude: pos.altitude | 0, time: nowS() };
    return this._sendAdmin({ setFixedPosition: p }, false);
  }
  adminRemoveFixedPosition() { return this._sendAdmin({ removeFixedPosition: true }, false); }
  adminReboot(seconds) { return this._sendAdmin({ rebootSeconds: Math.max(1, seconds | 0) }, false); }
  adminShutdown(seconds) { return this._sendAdmin({ shutdownSeconds: Math.max(1, seconds | 0) }, false); }
  adminRemoveNode(num) { return this._sendAdmin({ removeByNodenum: num >>> 0 }, false); }
  adminSetFavorite(num, fav) { return this._sendAdmin(fav ? { setFavoriteNode: num >>> 0 } : { removeFavoriteNode: num >>> 0 }, false); }

  // protobuf message → plain JSON for the browser (enums as numbers, bytes as base64)
  toPlain(msg, type) {
    if (!msg) return null;
    const T = type || this.t.AdminMessage;
    return T.toObject(msg, { longs: Number, enums: Number, bytes: String, defaults: false });
  }

  portName(port) {
    if (port >= 1000) { const { MC_PTYPE } = require('./meshcore'); return 'MC_' + (MC_PTYPE[port - 1000] || (port - 1000)); }
    return port === -1 ? 'ENCRYPTED' : (this.enums.port[port] || String(port));
  }

  // decode a stored payload for the packet detail view
  decodePayload(port, hex) {
    if (port >= 1000) return require('./meshcore').decodeMcPacket(hex);
    const buf = Buffer.from(hex || '', 'hex');
    const T = (n) => { try { return this.root.lookupType('meshtastic.' + n); } catch (_) { return null; } };
    const types = { 3: 'Position', 4: 'User', 5: 'Routing', 6: 'AdminMessage', 8: 'Waypoint', 65: 'StoreAndForward', 67: 'Telemetry', 70: 'RouteDiscovery', 71: 'NeighborInfo', 34: 'Paxcount' };
    try {
      if (port === -1) return { encrypted: true, bytes: buf.length };
      if (port === 1) return { text: buf.toString('utf8') };
      const tn = types[port];
      const t = tn && T(tn);
      if (!t) return { bytes: buf.length };
      const o = t.toObject(t.decode(buf), { longs: Number, enums: String, bytes: String, defaults: false });
      if (port === 6 && o.sessionPasskey) o.sessionPasskey = '•••';
      if (port === 3 && o.latitudeI != null) { o.latitude = o.latitudeI * 1e-7; o.longitude = (o.longitudeI || 0) * 1e-7; }
      if (port === 4 && o.macaddr) o.macaddr = Buffer.from(o.macaddr, 'base64').toString('hex').match(/../g).join(':');
      if (port === 4 && o.publicKey) o.publicKey = '(' + Buffer.from(o.publicKey, 'base64').length + ' B)';
      return { [tn]: o };
    } catch (e) { return { error: 'не може да се декодира: ' + e.message, bytes: buf.length }; }
  }

  enumsForUi() {
    const pick = (o) => Object.entries(o).map(([v, n]) => ({ v: +v, n }));
    return { region: pick(this.enums.region), preset: pick(this.enums.preset), role: pick(this.enums.role), port: pick(this.enums.port) };
  }

  /* ---------------- presence / alerts ---------------- */

  isOnline(n) {
    if (!n.lastHeard) return false;
    const mins = this.settings.offlineAfterMin || 30;
    // 3.9.8: MeshCore repeaters / rooms / sensors advertise only every ~47 h (firmware 1.16) — alive while heard within 49 h; companions go by activity
    if (n.net === 'mc' && n.mcType >= 2 && !n.mcSelf) return (nowS() - n.lastHeard) < Math.max(mins * 60, 49 * 3600);
    return (nowS() - n.lastHeard) < mins * 60;
  }

  _checkOffline() {
    if (this.shared && !this.shared.presenceOwner(this)) return;   // one link does presence for the shared node list
    const now = new Set();
    for (const n of this.nodes.values()) if (this.isOnline(n)) now.add(n.num);
    if (this.ready) {
      for (const num of now) {
        if (!this.online.has(num)) { const n = this.nodes.get(num); this.log('online', `${n.name}${n.short ? ' (' + n.short + ')' : ''} — на линия`, num); }
      }
      for (const num of this.online) {
        if (!now.has(num)) { const n = this.nodes.get(num); if (n) this.log('offline', `${n.name}${n.short ? ' (' + n.short + ')' : ''} — изгубен от мрежата`, num); }
      }
    }
    const thr = this.settings.lowBatteryPct ?? 15;
    for (const num of now) {
      const node = this.nodes.get(num);
      if (node.batt != null && node.batt > 0 && node.batt <= 100) {
        if (node.batt <= thr && !this.lowBattAlerted.has(node.num)) {
          this.lowBattAlerted.add(node.num);
          this.log('lowbatt', `Ниска батерия (${node.batt}%) — ${node.name}`, node.num);
        } else if (node.batt > thr + 10 && this.lowBattAlerted.has(node.num)) {
          this.lowBattAlerted.delete(node.num);
        }
      }
    }
    this.online = now;
    this.emit('presence');
    this.emit('changed');
  }

  /* ---------------- serialization ---------------- */

  _pub(n) {
    return {
      num: n.num, name: n.name, short: n.short, role: n.role, roleText: n.net === 'mc' ? (n.mcSelf ? 'Companion' : (MC_TYPE_BG[n.mcType] || 'MeshCore')) : this.roleName(n.role),
      net: n.net || 'mt', mcType: n.mcType ?? null, pubkey: n.pubkey ? n.pubkey.slice(0, 12) : null,
      mc: n.net === 'mc' ? { path: n.mcPath ?? null, status: n.mcStatus || null, tele: n.mcTele || null, login: n.mcLogin || null } : undefined,
      hwModel: n.hwModel, mac: n.mac, snr: n.snr, rssi: n.rssi ?? null,
      noise: noiseOf(n.rssi, n.snr),
      hopsAway: n.hopsAway ?? null, viaMqtt: !!n.viaMqtt, isFavorite: !!n.isFavorite, lastHeard: n.lastHeard,
      batt: n.batt, volt: n.volt, chUtil: n.chUtil, airUtilTx: n.airUtilTx, uptime: n.uptime,
      lat: okPos(n.lat, n.lon) ? n.lat : null, lon: okPos(n.lat, n.lon) ? n.lon : null, alt: n.alt, sats: n.sats, posTime: n.posTime, local: n.local || null,
      isMe: this.shared ? this.shared.isMine(n.num) : !!(this.my && n.num === this.my.myNodeNum),
      via: n.via || null, firstSeen: n.firstSeen || null, heardBy: n.heardBy || {}, req: this._reqView(n),
      online: this.isOnline(n) || !!(this.shared && this.shared.isMineReady(n.num))
    };
  }

  _reqView(n) {
    if (!n.req) return {};
    const out = {};
    for (const [k, v] of Object.entries(n.req)) out[k] = (v.state === 'sent' && nowS() - v.t > 90) ? { ...v, state: 'timeout' } : v;
    return out;
  }

  serializeNodes() {
    const arr = [];
    for (const n of this.nodes.values()) arr.push(this._pub(n));
    return arr.sort((a, b) => (b.lastHeard || 0) - (a.lastHeard || 0));
  }

  serializeNode(num) {
    const n = this.nodes.get(num >>> 0);
    if (!n) return null;
    return { ...this._pub(n), telemetry: n.telemetry };
  }

  snapshot() {
    return {
      state: this.state,
      my: this.my,
      lora: this.lora,
      metadata: this.metadata || null,
      ready: this.ready,
      transport: this.transport,
      link: this.sock === 'serial-bridge' ? (this.settings.serialPath === 'BLE' ? 'ble' : 'webserial') : this.transport, httpFallback: !!this._useHttp,
      nodes: this.serializeNodes(),
      channels: [...this.channels.values()].sort((a, b) => a.index - b.index),
      messages: this.messages.slice(-400),
      events: this.events.slice(-200),
      activity: this._packetMinutes.slice(-60),
      stats: { rx: this.rxCount, tx: this.txCount, startedAt: this.startedAt, lastRxAt: Math.floor(this._lastRxAt / 1000) }
    };
  }

  toPersist() {
    return {
      savedAt: nowS(),
      nodes: [...this.nodes.values()].map(n => ({
        num: n.num, name: n.name, short: n.short, role: n.role, hwModel: n.hwModel, mac: n.mac,
        snr: n.snr, rssi: n.rssi ?? null, hopsAway: n.hopsAway ?? null, viaMqtt: !!n.viaMqtt, isFavorite: !!n.isFavorite,
        lastHeard: n.lastHeard, batt: n.batt, volt: n.volt, chUtil: n.chUtil,
        airUtilTx: n.airUtilTx, uptime: n.uptime, lat: n.lat, lon: n.lon, alt: n.alt, sats: n.sats,
        posTime: n.posTime, local: n.local || null, heardBy: n.heardBy || {}, telemetry: n.telemetry,
        net: n.net || undefined, mcType: n.mcType ?? undefined, mcSelf: n.mcSelf || undefined, pubkey: n.pubkey || undefined, pkx: n.pkx || undefined
      })),
      messages: this.messages.slice(-500),
      events: this.events.slice(-200),
      my: this.my, lora: this.lora,
      channels: [...this.channels.values()].map(c => ({ index: c.index, role: c.role, name: c.name }))
    };
  }

  loadPersist(s) {
    if (!s || !s.nodes) return;
    for (const n of s.nodes) {
      // old files stored hwModel as a number string / wrong table — re-map numbers through the enum
      const hw = /^\d+$/.test(String(n.hwModel || '')) ? this.hwName(+n.hwModel) : n.hwModel;
      // drop telemetry points stored with the node's uptime clock (ts far in the past)
      const fixT = (arr) => (arr || []).filter(p => p && p.t > 1600000000);
      this.nodes.set(n.num >>> 0, { ...n, hwModel: hw, lastPacket: 0,
        telemetry: { device: fixT(n.telemetry && n.telemetry.device), env: fixT(n.telemetry && n.telemetry.env) } });
    }
    this.messages = s.messages || [];
    this.events = s.events || [];
    this.my = s.my || null;
    this.lora = s.lora || null;
    for (const c of s.channels || []) this.channels.set(c.index, { ...c, pskLen: 0 });
  }
}

module.exports = { okPos, MeshConnection, PORT, MC_TYPE_BG, noiseOf, tcpHint, serialHint };
