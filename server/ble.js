'use strict';
// ==========================================================================
// MeshEye — native Bluetooth LE transport (3.9.4)
// --------------------------------------------------------------------------
// The radio is paired once in Windows / Linux (Settings → Bluetooth, PIN on the
// radio's screen; MeshCore default 123456). After that the SERVER talks to it —
// no browser needed. Each radio shows up in the port list as "Bluetooth — <name>"
// with the path "BT:<id>" and is opened like a COM port.
//
//   Meshtastic  service 6ba1b218-…  toRadio (write) · fromRadio (read until empty) · fromNum (notify)
//   MeshCore    Nordic UART 6e400001-…  RX (write) · TX (notify)
//
// BlePort looks like a SerialPort to connection.js: open(cb) · write(buf) · close(cb) ·
// set() · isOpen · events 'data' / 'error' / 'close'. It re-frames the BLE packets into
// the serial stream format (Meshtastic 0x94 0xC3 len16 · MeshCore '>' len16le) so the
// existing decoders work unchanged.
//
// Library: @stoprocent/noble (Windows 10/11 x64 via WinRT prebuild; Linux / Raspberry Pi / Docker via BlueZ D-Bus + dbus-next).
// If the library or the adapter is missing, Bluetooth LE entries simply do not appear.
// ==========================================================================
const { EventEmitter } = require('events');

const MT_SVC = '6ba1b21815a8461f9fa85dcae273eafd';
const MT_TO = 'f75c76d2129e4dada1dd7866124401e7';
const MT_FROM = '2c55e69e499311edb8780242ac120002';   // fromRadio
const MT_NUM = 'ed9da18ca8004f66a670aa7547e34453';
const NUS_SVC = '6e400001b5a3f393e0a9e50e24dcca9e';
const NUS_RX = '6e400002b5a3f393e0a9e50e24dcca9e';
const NUS_TX = '6e400003b5a3f393e0a9e50e24dcca9e';

let noble = null, nobleErr = null;
function lib() {
  if (noble || nobleErr) return noble;
  // 3.9.5: Linux / Raspberry Pi / Docker talk to BlueZ over D-Bus (pairing stays in the OS: `bluetoothctl pair`).
  // No root and no raw HCI socket needed; in Docker the host's /run/dbus socket is mounted (docker-compose.bluetooth.yml).
  if (process.platform === 'linux' && !process.env.NOBLE_BINDINGS) process.env.NOBLE_BINDINGS = 'dbus';
  if (process.platform === 'linux' && process.env.NOBLE_BINDINGS === 'dbus' && !process.env.MESHEYE_BLE_LIB && !dbusSocket()) { nobleErr = new Error('no-bluez'); return null; }
  try { noble = require(process.env.MESHEYE_BLE_LIB || '@stoprocent/noble'); }   // MESHEYE_BLE_LIB: test double (tests/fake-noble.js)
  catch (e) { nobleErr = e; }
  // a lost D-Bus connection must never crash the server — mark Bluetooth "unsupported" instead
  const b = noble && noble._bindings;
  if (b && typeof b.start === 'function' && process.env.NOBLE_BINDINGS === 'dbus') {
    const start = b.start.bind(b);
    b.start = () => { start(); if (b._bus && b._bus.on) b._bus.on('error', () => { b._state = 'unsupported'; try { b.emit('stateChange', 'unsupported'); } catch (_) {} }); };
  }
  return noble;
}
// the system D-Bus socket (BlueZ) — missing in a container without the bluetooth overlay
function dbusSocket() {
  const fs = require('fs');
  const m = String(process.env.DBUS_SYSTEM_BUS_ADDRESS || '').match(/unix:path=([^,;]+)/);
  for (const f of [m && m[1], '/run/dbus/system_bus_socket', '/var/run/dbus/system_bus_socket']) { try { if (f && fs.existsSync(f)) return f; } catch (_) {} }
  return '';
}
const norm = (u) => String(u || '').toLowerCase().replace(/-/g, '');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- [CACHE] radios seen while scanning: id → { peripheral, name, net, rssi, seen } ----------
const found = new Map();
let scanning = null;

function classify(p) {
  const ad = p.advertisement || {};
  const svcs = (ad.serviceUuids || []).map(norm);
  const name = ad.localName || '';
  if (svcs.includes(MT_SVC) || /^meshtastic/i.test(name)) return 'meshtastic';
  if (svcs.includes(NUS_SVC) && /meshcore/i.test(name)) return 'meshcore';
  if (/^meshcore/i.test(name)) return 'meshcore';
  return '';
}

async function powered(n, ms) {
  if (n.state === 'poweredOn') return true;
  if (typeof n.waitForPoweredOnAsync === 'function') {
    try { await Promise.race([n.waitForPoweredOnAsync(), sleep(ms).then(() => { throw new Error('timeout'); })]); return true; } catch (_) { return n.state === 'poweredOn'; }
  }
  return new Promise(r => {
    const t = setTimeout(() => { n.removeListener('stateChange', f); r(n.state === 'poweredOn'); }, ms);
    const f = (s) => { if (s === 'poweredOn') { clearTimeout(t); n.removeListener('stateChange', f); r(true); } };
    n.on('stateChange', f);
  });
}

// ---------- [SCAN] a short scan; returns the Meshtastic / MeshCore radios in range ----------
// Paired radios advertise while nobody is connected to them (also the official app on a phone!).
async function scan(ms = 4000) {
  const n = lib();
  if (!n) return { error: nobleErr && nobleErr.message === 'no-bluez' ? 'no-bluez' : 'no-lib' };
  if (scanning) return scanning;
  scanning = (async () => {
    if (!(await powered(n, 3000))) return { error: n.state === 'unsupported' && process.platform === 'linux' ? 'no-bluez' : 'adapter-off', state: n.state };
    const onDisc = (p) => {
      const net = classify(p); if (!net) return;
      const id = norm(p.id || p.address);
      found.set(id, { peripheral: p, name: (p.advertisement && p.advertisement.localName) || '', net, rssi: p.rssi, address: p.address || '', seen: Date.now() });
    };
    n.on('discover', onDisc);
    try {
      if (n.startScanningAsync) await n.startScanningAsync([], true); else n.startScanning([], true);
      await sleep(ms);
    } catch (e) { return { error: String(e.message || e) }; }
    finally {
      try { if (n.stopScanningAsync) await n.stopScanningAsync(); else n.stopScanning(); } catch (_) {}
      n.removeListener('discover', onDisc);
    }
    return { ok: true };
  })();
  try { return await scanning; } finally { scanning = null; }
}

// list entries for /api/serial/ports — path "BT:<id>"
async function listPorts(ms) {
  const r = await scan(ms);
  const now = Date.now();
  const out = [];
  for (const [id, f] of found) {
    if (now - f.seen > 5 * 60000) continue;
    out.push({ path: 'BT:' + id, kind: 'bluetooth', ble: true, btName: f.name, btNet: f.net, btAddr: (f.address || '').replace(/[:-]/g, '').toUpperCase(), rssi: f.rssi, friendlyName: 'Bluetooth LE' + (f.name ? ' — ' + f.name : ''), manufacturer: '', serialNumber: '', vendorId: '', productId: '' });
  }
  return { ports: out, error: r && r.error, state: r && r.state };
}

// ---------- [PORT] SerialPort look-alike over GATT ----------
class BlePort extends EventEmitter {
  constructor(path) {
    super();
    this.path = path;
    this.id = norm(String(path).replace(/^BT:/i, ''));
    this.isOpen = false;
    this.destroyed = false;
    this._chunk = Buffer.alloc(0);
    this._q = Promise.resolve();
  }
  set() {}                                           // DTR/RTS do not exist on BLE

  open(cb) {
    this._open().then(() => { this.isOpen = true; cb && cb(null); }, (e) => { this._teardown(); cb && cb(e); });
  }

  async _open() {
    const n = lib();
    if (!n) throw new Error('липсва Bluetooth LE библиотеката (@stoprocent/noble)');
    if (!(await powered(n, 4000))) throw new Error('Bluetooth адаптерът е изключен или липсва');
    // find the radio: from the last scan, else scan up to ~15 s
    let f = found.get(this.id);
    for (let i = 0; !f && i < 3; i++) { await scan(5000); f = found.get(this.id); }
    if (!f) throw new Error('радиото не се вижда по Bluetooth — включено ли е, в обхват ли е, и не е ли свързано с телефон (официалното приложение)?');
    const p = this.p = f.peripheral;
    this.net = f.net;
    const conn = p.connectAsync ? p.connectAsync() : new Promise((res, rej) => p.connect(e => e ? rej(e) : res()));
    await Promise.race([conn, sleep(20000).then(() => { throw new Error('Bluetooth: радиото не отговаря (20 сек)'); })]);
    this._onDisc = () => { if (this.isOpen) { this.isOpen = false; this._teardown(); this.emit('close'); } };
    p.once('disconnect', this._onDisc);
    const want = this.net === 'meshcore' ? { s: [NUS_SVC], c: [NUS_RX, NUS_TX] } : { s: [MT_SVC], c: [MT_TO, MT_FROM, MT_NUM] };
    const r = p.discoverSomeServicesAndCharacteristicsAsync
      ? await p.discoverSomeServicesAndCharacteristicsAsync(want.s, want.c)
      : await new Promise((res, rej) => p.discoverSomeServicesAndCharacteristics(want.s, want.c, (e, s, c) => e ? rej(e) : res({ services: s, characteristics: c })));
    const ch = (u) => (r.characteristics || []).find(c => norm(c.uuid) === u);
    if (this.net === 'meshcore') {
      this.rx = ch(NUS_RX); this.tx = ch(NUS_TX);
      if (!this.rx || !this.tx) throw new Error('MeshCore: липсва Nordic UART услугата — фърмуерът „Companion BLE“ ли е?');
      this.tx.removeAllListeners('data');   // K6: noble reuses the characteristic after a reconnect — an old listener would double every frame
      this.tx.on('data', (d) => { const f = Buffer.alloc(3 + d.length); f[0] = 0x3e; f.writeUInt16LE(d.length, 1); d.copy(f, 3); this.emit('data', f); });
      try { await sub(this.tx); } catch (e) { const m = String(e.message || e); throw new Error('MeshCore: абонирането за отговорите е отказано (' + m + ')' + (/access|denied|auth|encrypt|insufficient/i.test(m) ? ' — сдвои радиото в Windows с PIN 123456 (или от екрана му) · pair it in Windows with its PIN' : '')); }   // 3.9.8
    } else {
      this.to = ch(MT_TO); this.from = ch(MT_FROM); this.num = ch(MT_NUM);
      if (!this.to || !this.from) throw new Error('Meshtastic: липсва BLE услугата — радиото сдвоено ли е в Windows / Linux (PIN-ът е на екрана му)?');
      if (this.num) { this.num.removeAllListeners('data'); this.num.on('data', () => this._drain()); try { await sub(this.num); } catch (_) {} }
      this._timer = setInterval(() => this._drain(), 2500);   // fallback when a notification is missed
    }
  }

  // Meshtastic: read fromRadio until it is empty, frame each packet as 0x94 0xC3 len16
  async _drain() {
    if (!this.from || this._draining) { this._again = true; return; }
    this._draining = true;
    try {
      for (let i = 0; i < 400 && this.from; i++) {
        const v = this.from.readAsync ? await this.from.readAsync() : await new Promise((res, rej) => this.from.read((e, d) => e ? rej(e) : res(d)));
        if (!v || !v.length) break;
        const f = Buffer.alloc(4 + v.length); f[0] = 0x94; f[1] = 0xc3; f.writeUInt16BE(v.length, 2); v.copy(f, 4);
        this.emit('data', f);
      }
    } catch (e) { if (this.isOpen) this.emit('error', e); }
    this._draining = false;
    if (this._again) { this._again = false; setImmediate(() => this._drain()); }
  }

  // un-frame what connection.js writes and send each packet as one GATT write
  write(buf, cb) {
    if (!this.isOpen) { cb && cb(new Error('Bluetooth портът не е отворен')); return false; }
    this._chunk = Buffer.concat([this._chunk, Buffer.from(buf)]);
    if (this.net === 'meshcore') {
      while (this._chunk.length >= 3 && this._chunk[0] === 0x3c) {
        const n = this._chunk.readUInt16LE(1); if (this._chunk.length < 3 + n) break;
        const body = this._chunk.subarray(3, 3 + n); this._chunk = this._chunk.subarray(3 + n);
        this._q = this._q.then(() => wr(this.rx, body)).catch((e) => this.emit('error', e));
      }
      if (this._chunk.length && this._chunk[0] !== 0x3c) this._chunk = Buffer.alloc(0);
    } else {
      while (this._chunk.length >= 4 && this._chunk[0] === 0x94 && this._chunk[1] === 0xc3) {
        const n = this._chunk.readUInt16BE(2); if (this._chunk.length < 4 + n) break;
        const body = this._chunk.subarray(4, 4 + n); this._chunk = this._chunk.subarray(4 + n);
        this._q = this._q.then(() => wr(this.to, body)).then(() => this._drain()).catch((e) => this.emit('error', e));
      }
      if (this._chunk.length >= 2 && !(this._chunk[0] === 0x94 && this._chunk[1] === 0xc3)) this._chunk = Buffer.alloc(0);
    }
    cb && cb(null);
    return true;
  }

  _teardown() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    this.from = null;
  }

  close(cb) {
    const was = this.isOpen;
    this.isOpen = false;
    this._teardown();
    const p = this.p;
    if (p && this._onDisc) p.removeListener('disconnect', this._onDisc);
    Promise.resolve().then(() => p && (p.disconnectAsync ? p.disconnectAsync() : new Promise(r => p.disconnect(() => r())))).catch(() => {}).then(() => { cb && cb(null); if (was) this.emit('close'); });
  }
}

const sub = (c) => c.subscribeAsync ? c.subscribeAsync() : new Promise((res, rej) => c.subscribe(e => e ? rej(e) : res()));
const wr = (c, b) => c.writeAsync ? c.writeAsync(Buffer.from(b), false) : new Promise((res, rej) => c.write(Buffer.from(b), false, e => e ? rej(e) : res()));

const available = () => !!lib();
module.exports = { BlePort, listPorts, scan, available, _found: found, _setLib: (x) => { noble = x; nobleErr = null; } };
