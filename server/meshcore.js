/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · meshcore.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* [TABLE OF CONTENTS] — search for the section title (the "---------- title ----------" marker):
 *    1. link up: handshake instead of want_config
 *    2. contacts
 *    3. command queue: one command at a time, replies in order
 *    4. writing / framing
 *    5. actions available for MeshCore in this version
 *    6. messages
 *    7. RX log: every packet the radio hears (signal + packet table + who-hears-whom)
 *    8. requests to repeaters / rooms / sensors / companions
 *    9. settings of the MeshCore radio itself (2.0)
 */
// MeshCore companion radio connector (USB serial / TCP / Web Serial bridge).
// Same outside interface as MeshConnection (state, ready, my, nodes, events…), so the link manager,
// the node list, „чут от“, groups, delete, map and notifications work unchanged.
// Protocol: frames to the radio '<' + uint16 LE length + data, from the radio '>' + uint16 LE + data;
// first data byte = command / response / push code. Integers little-endian, strings UTF-8.
'use strict';
const { MeshConnection, tcpHint, MC_TYPE_BG, noiseOf, okPos } = require('./connection');
const net = require('net');

const CMD = {
  APP_START: 1, SEND_TXT_MSG: 2, SEND_CHANNEL_TXT_MSG: 3, GET_CONTACTS: 4, GET_DEVICE_TIME: 5, SET_DEVICE_TIME: 6,
  SEND_SELF_ADVERT: 7, SET_ADVERT_NAME: 8, SYNC_NEXT_MESSAGE: 10, SET_RADIO_PARAMS: 11, SET_RADIO_TX_POWER: 12, RESET_PATH: 13, SET_ADVERT_LATLON: 14,
  EXPORT_CONTACT: 17, IMPORT_CONTACT: 18, SET_CHANNEL: 32, REMOVE_CONTACT: 15, REBOOT: 19,
  GET_BATT_AND_STORAGE: 20, DEVICE_QUERY: 22, SEND_LOGIN: 26, SEND_STATUS_REQ: 27, GET_CONTACT_BY_KEY: 30, GET_CHANNEL: 31,
  SEND_TRACE_PATH: 36, SET_OTHER_PARAMS: 38, SEND_TELEMETRY_REQ: 39, SEND_PATH_DISCOVERY_REQ: 52, GET_STATS: 56
};
const RESP = {
  OK: 0, ERR: 1, CONTACTS_START: 2, CONTACT: 3, END_OF_CONTACTS: 4, SELF_INFO: 5, SENT: 6, CONTACT_MSG_RECV: 7,
  CHANNEL_MSG_RECV: 8, CURR_TIME: 9, NO_MORE_MESSAGES: 10, EXPORT_CONTACT: 11, BATT_AND_STORAGE: 12, DEVICE_INFO: 13,
  CONTACT_MSG_RECV_V3: 16, CHANNEL_MSG_RECV_V3: 17, CHANNEL_INFO: 18, STATS: 24
};
const PUSH = { ADVERT: 0x80, PATH_UPDATED: 0x81, SEND_CONFIRMED: 0x82, MSG_WAITING: 0x83, LOGIN_SUCCESS: 0x85, LOGIN_FAIL: 0x86, STATUS_RESPONSE: 0x87, LOG_RX_DATA: 0x88, TRACE_DATA: 0x89, NEW_ADVERT: 0x8a, TELEMETRY_RESPONSE: 0x8b, PATH_DISCOVERY_RESPONSE: 0x8d, CONTACT_DELETED: 0x8f };
const ERR_TXT = { 1: 'непозната команда', 2: 'няма такъв', 3: 'таблицата е пълна', 4: 'неподходящо състояние', 5: 'грешка във файловата система', 6: 'невалиден аргумент' };
const PUB_KEY = 32, MAX_PATH = 64;
const DEFAULT_TCP_PORT = 5000;
const nowS = () => Math.floor(Date.now() / 1000);
const sane = (t) => t > 1577836800 && t < nowS() + 3600 ? t : 0;          // 2020 … now+1h
const cstr = (b) => { const i = b.indexOf(0); return (i < 0 ? b : b.subarray(0, i)).toString('utf8').trim(); };
const numOfKey = (key) => key.readUInt32BE(0) >>> 0;                         // node number = first 4 bytes of the public key
const battPct = (mv) => mv ? Math.max(0, Math.min(100, Math.round((mv - 3300) / 9))) : null; // 3.3 V … 4.2 V

// over-the-air packet types (header bits 2–5); stored in the packet table as port 1000 + type
const MC_PTYPE = { 0: 'REQ', 1: 'RESPONSE', 2: 'TXT_MSG', 3: 'ACK', 4: 'ADVERT', 5: 'GRP_TXT', 6: 'GRP_DATA', 7: 'ANON_REQ', 8: 'PATH', 9: 'TRACE', 10: 'MULTIPART', 11: 'CONTROL', 15: 'RAW_CUSTOM' };
const PORT_BASE = 1000;
const MC_ROUTE = ['TRANSPORT_FLOOD', 'FLOOD', 'DIRECT', 'TRANSPORT_DIRECT'];
const fnv = (...parts) => { let h = 0x811c9dc5; for (const p of parts) { const b = Buffer.isBuffer(p) ? p : Buffer.from(String(p)); for (const x of b) { h ^= x; h = Math.imul(h, 0x01000193) >>> 0; } } return (h >>> 0) || 1; };

// raw packet: header, [transport codes ×4 when route 0/3], path_len, path (hashes), payload
function parsePacket(raw) {
  if (!raw || raw.length < 2) return null;
  const h = raw[0], route = h & 3, ptype = (h >> 2) & 15, ver = h >> 6;
  let o = 1, tc = null;
  if (route === 0 || route === 3) { if (raw.length < o + 5) return null; tc = raw.readUInt32LE(o); o += 4; }
  const pl = raw[o++];
  let sz = 1, cnt = pl;
  // newer firmware packs the hash size into the top 2 bits of path_len
  if (pl & 0xc0) { const s2 = (pl >> 6) + 1, c2 = pl & 63; if (o + s2 * c2 <= raw.length) { sz = s2; cnt = c2; } }
  if (o + sz * cnt > raw.length) return null;
  const path = [];
  for (let i = 0; i < cnt; i++) path.push(raw.subarray(o + i * sz, o + (i + 1) * sz).toString('hex'));
  o += sz * cnt;
  return { route, routeName: MC_ROUTE[route], flood: route === 0 || route === 1, ptype, type: MC_PTYPE[ptype] || String(ptype), ver, tc, hashSize: sz, path, payload: raw.subarray(o) };
}
// advert payload: pubkey 32, timestamp 4, signature 64, flags, [lat lon], [feat1], [feat2], [name]
function parseAdvert(pay) {
  if (!pay || pay.length < 101) return null;
  const r = { key: pay.subarray(0, 32).toString('hex'), time: pay.readUInt32LE(32) };
  let o = 100; const fl = pay[o++];
  r.type = fl & 0x0f;
  if (fl & 0x10 && pay.length >= o + 8) { r.lat = pay.readInt32LE(o) / 1e6; r.lon = pay.readInt32LE(o + 4) / 1e6; o += 8; }
  if (fl & 0x20) o += 2;
  if (fl & 0x40) o += 2;
  if (fl & 0x80 && pay.length > o) r.name = pay.subarray(o).toString('utf8').replace(/\0.*$/, '').trim();
  return r;
}
// path_len of a contact / packet: 0xFF = unknown (flood); newer firmware keeps the hash size in the top 2 bits
function decodePathLen(pl, avail) {
  if (pl === 0xff) return null;
  if (pl & 0xc0) { const sz = (pl >> 6) + 1, cnt = pl & 63; if (sz * cnt <= avail) return { sz, cnt }; }
  return { sz: 1, cnt: Math.min(pl, avail) };
}
// Cayenne LPP (sensor / repeater telemetry): channel, type, value
const LPP = {
  0: ['digital_in', 1, 1, ''], 1: ['digital_out', 1, 1, ''], 2: ['analog_in', 2, 100, '', true], 3: ['analog_out', 2, 100, '', true],
  101: ['illuminance', 2, 1, 'lx'], 102: ['presence', 1, 1, ''], 103: ['temperature', 2, 10, '°C', true], 104: ['humidity', 1, 2, '%'],
  113: ['accelerometer', 6, 1000, 'g', true, 3], 115: ['pressure', 2, 10, 'hPa'], 116: ['voltage', 2, 100, 'V'], 117: ['current', 2, 1000, 'A'],
  118: ['frequency', 4, 1, 'Hz'], 120: ['percentage', 1, 1, '%'], 121: ['altitude', 2, 1, 'm', true], 125: ['concentration', 2, 1, 'ppm'],
  128: ['power', 2, 1, 'W'], 130: ['distance', 4, 1000, 'm'], 131: ['energy', 4, 1000, 'kWh'], 132: ['direction', 2, 1, '°'],
  134: ['gyrometer', 6, 100, '°/s', true, 3], 142: ['switch', 1, 1, '']
};
function parseLpp(buf) {
  const out = [];
  let o = 0;
  while (o + 2 <= buf.length) {
    const ch = buf[o], type = buf[o + 1];
    if (ch === 0 && type === 0 && o > 0) break;              // zero padding
    o += 2;
    if (type === 136) {                                       // GPS: lat, lon (3 B /1e4), alt (3 B /100)
      if (o + 9 > buf.length) break;
      const r3 = (i) => { let v = buf.readUIntBE(i, 3); if (v & 0x800000) v -= 0x1000000; return v; };
      out.push({ ch, type: 'gps', value: { lat: r3(o) / 1e4, lon: r3(o + 3) / 1e4, alt: r3(o + 6) / 100 }, unit: '' });
      o += 9; continue;
    }
    const d = LPP[type];
    if (!d) break;
    const [name, size, div, unit, signed, parts] = d;
    if (o + size > buf.length) break;
    const one = (i, n) => { const v = n === 1 ? (signed ? buf.readInt8(i) : buf[i]) : n === 2 ? (signed ? buf.readInt16BE(i) : buf.readUInt16BE(i)) : buf.readUInt32BE(i); return Math.round(v / div * 1000) / 1000; };
    const value = parts ? Array.from({ length: parts }, (_, k) => one(o + k * (size / parts), size / parts)) : one(o, size);
    out.push({ ch, type: name, value, unit });
    o += size;
  }
  return out;
}
// repeater / room status (RepeaterStats in the firmware), little-endian
function parseStatus(b) {
  if (b.length < 48) return null;               // older repeater firmware: 48 bytes (no rx air time)
  const r = {
    battMv: b.readUInt16LE(0), txQueue: b.readUInt16LE(2), noiseFloor: b.readInt16LE(4), lastRssi: b.readInt16LE(6),
    recv: b.readUInt32LE(8), sent: b.readUInt32LE(12), airTime: b.readUInt32LE(16), uptime: b.readUInt32LE(20),
    sentFlood: b.readUInt32LE(24), sentDirect: b.readUInt32LE(28), recvFlood: b.readUInt32LE(32), recvDirect: b.readUInt32LE(36),
    errEvents: b.readUInt16LE(40), lastSnr: b.readInt16LE(42) / 4, directDups: b.readUInt16LE(44), floodDups: b.readUInt16LE(46)
  };
  if (b.length >= 52) r.rxAirTime = b.readUInt32LE(48);
  return r;
}

// human readable view for the packet analyzer
function decodeMcPacket(hex) {
  try {
    const raw = Buffer.from(hex || '', 'hex');
    const p = parsePacket(raw);
    if (!p) return { error: 'непълен MeshCore пакет' };
    const out = { network: 'MeshCore', type: p.type, route: p.routeName, version: p.ver, path: p.path.length ? p.path.join(' → ') : '(директно)', hashSize: p.hashSize, payloadBytes: p.payload.length };
    if (p.tc != null) out.transportCodes = p.tc.toString(16);
    if (p.ptype === 4) { const a = parseAdvert(p.payload); if (a) Object.assign(out, { advertKey: a.key.slice(0, 12), advertName: a.name || '', advertType: MC_TYPE_BG[a.type] || a.type, advertTime: new Date(a.time * 1000).toISOString(), lat: a.lat, lon: a.lon }); }
    else if ([0, 1, 2, 8].includes(p.ptype) && p.payload.length >= 2) { out.destHash = p.payload.subarray(0, 1).toString('hex'); out.srcHash = p.payload.subarray(1, 2).toString('hex'); out.encrypted = true; }
    else if (p.ptype === 7 && p.payload.length >= 33) { out.destHash = p.payload.subarray(0, 1).toString('hex'); out.senderKey = p.payload.subarray(1, 33).toString('hex').slice(0, 12); out.encrypted = true; }
    else if (p.ptype === 5 || p.ptype === 6) { out.channelHash = p.payload.subarray(0, 1).toString('hex'); out.encrypted = true; }
    else if (p.ptype === 3 && p.payload.length >= 4) out.ackCode = p.payload.readUInt32LE(0).toString(16);
    return out;
  } catch (e) { return { error: String(e.message || e) }; }
}

function frame(body) { const h = Buffer.alloc(3); h[0] = 0x3c; h.writeUInt16LE(body.length, 1); return Buffer.concat([h, body]); }

class MeshCoreConnection extends MeshConnection {
  constructor(settings, shared) {
    super(settings, shared);
    this.isMeshCore = true;
    this.mc = { queue: [], cur: null, self: null, device: null, contacts: new Map(), keys: new Map(), acks: new Map(), edgeSeen: new Map(), pending: new Map(), traces: new Map(), syncing: false };
  }

  get transport() { const t = this.settings.transport || 'tcp'; return t === 'http' ? 'tcp' : t; }

  connect() {
    if (this.settings.transport === 'http') { this.log('sys', 'MeshCore няма HTTP връзка — избери USB, Web Serial или TCP (порт 5000).'); return; }
    super.connect();
  }

  // TCP: MeshCore WiFi companion listens on 5000 (4403 is the Meshtastic default left in the form)
  _connectTCP() {
    const gen = this._linkGen;
    const port = this.settings.port && this.settings.port !== 4403 ? this.settings.port : DEFAULT_TCP_PORT;
    const host = this.settings.host;
    this.log('sys', `Свързване (TCP, MeshCore) с ${host}:${port}…`);
    const sock = net.createConnection({ host, port });
    this.sock = sock;
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 60000);   // 3.9.8: 60 s keepalive
    sock.setTimeout(15000, () => { if (this.state === 'connecting') sock.destroy(new Error('няма отговор (таймаут)')); });
    sock.on('connect', () => { sock.setTimeout(0); if (gen === this._linkGen) this._onTransportUp(); });
    sock.on('data', (d) => { if (gen === this._linkGen) this._feed(d); });
    sock.on('error', (e) => { if (gen === this._linkGen) this.log('sys', `Грешка при връзката с ${host}:${port}: ${e.message}${tcpHint(e)}`); });
    sock.on('close', () => { if (gen === this._linkGen) this._linkLost(); });
  }

  /* ---------- link up: handshake instead of want_config ---------- */
  _onTransportUp() {
    this._clearTimers();
    this.buf = Buffer.alloc(0);
    this.ready = false;
    this._setState('connected');
    this.startedAt = nowS();
    this.rxCount = 0; this.txCount = 0;
    this._lastRxAt = Date.now();
    this.mc.queue = []; this.mc.cur = null;
    const gen = this._linkGen;
    this._handshake(gen);
    // keep trying until the radio answers (USB boards may reboot when the port opens)
    this._interval(() => { if (!this.ready && this.state === 'connected' && !this.mc.cur && gen === this._linkGen) this._handshake(gen); }, 8000);
    this._interval(() => this._checkOffline(), 15000);
    this._interval(() => this.emit('persist'), 60000);
    this._interval(() => { if (this.ready) { this._battery().catch(() => {}); this._radioStats().catch(() => {}); } }, 300000);
    this._timeout(() => {
      // 3.9.8: over Bluetooth the MeshCore firmware ignores every command until the link is PIN-bonded — Windows must pair it
      if (this.rxCount === 0 && this.state === 'connected' && this.sock && this.sock.net === 'meshcore') {
        this.log('sys', 'MeshCore по Bluetooth: командите излизат, но радиото мълчи — то иска сдвояване с PIN. Windows → Настройки → Bluetooth → премахни радиото → „Добави устройство“ → PIN 123456 (или този от екрана му); после „Свържи“ отново. · MeshCore over Bluetooth needs PIN pairing: remove the radio in Windows Bluetooth settings, add it again with PIN 123456 (or the one on its screen), then Connect.');
        return;
      }
      if (this.rxCount === 0 && this.state === 'connected') this.log('sys', 'Портът е отворен, но MeshCore радиото не отговаря. Провери: (1) дали е правилният порт; (2) дали фърмуерът е „Companion“ (USB или WiFi), а не Repeater/Room; (3) дали друга програма не държи порта.');
    }, 10000);
  }

  async _handshake(gen) {
    if (this._hsBusy) return;
    this._hsBusy = true;
    try {
      const app = Buffer.concat([Buffer.from([CMD.APP_START, 3]), Buffer.from('      '), Buffer.from('MeshEye')]);
      const self = await this._cmd(app, [RESP.SELF_INFO], 6000);
      if (gen !== this._linkGen) return;
      this._onSelfInfo(self);
      try { this._onDeviceInfo(await this._cmd(Buffer.from([CMD.DEVICE_QUERY, 3]), [RESP.DEVICE_INFO])); } catch (_) {}
      try { const t = Buffer.alloc(5); t[0] = CMD.SET_DEVICE_TIME; t.writeUInt32LE(nowS(), 1); await this._cmd(t, [RESP.OK]); } catch (_) { /* the radio refuses to go back in time — fine */ }
      await this._contacts();
      await this._channels();
      await this._battery().catch(() => {});
      await this._radioStats().catch(() => {});
      await this._syncMessages();
      if (gen !== this._linkGen) return;
      this.ready = true;
      this._reconnectAttempts = 0;
      const n = this.mc.contacts.size;
      this.log('sys', `Синхронизирано (MeshCore) — ${n} контакта.`);
      this._checkOffline();
      this.emit('ready');
      this.emit('changed');
    } catch (e) {
      if (gen === this._linkGen && this.state === 'connected') this.log('sys', 'MeshCore: ' + (e.message || e));
    } finally { this._hsBusy = false; }
  }

  _onSelfInfo(b) {
    if (b.length < 58) throw new Error('кратък SELF_INFO');
    const key = b.subarray(4, 4 + PUB_KEY);
    const num = numOfKey(key);
    const lat = b.readInt32LE(36) / 1e6, lon = b.readInt32LE(40) / 1e6;
    const freq = b.readUInt32LE(48) / 1000, bw = b.readUInt32LE(52) / 1000, sf = b[56], cr = b[57];
    const name = cstr(b.subarray(58)) || 'MeshCore';
    if (!this.my || this.my.myNodeNum !== num) this.radioCfg = { config: {}, moduleConfig: {}, channels: {}, owner: null, metadata: null, canned: null, ringtone: null, updated: 0 };
    this.mc.self = { key: key.toString('hex'), name, lat, lon, freq, bw, sf, cr, txPower: b[2], maxTx: b[3], advType: b[1],
      multiAcks: b[44], advertLocPolicy: b[45], telemetryModes: b[46], manualAddContacts: b[47] };
    this.my = { myNodeNum: num, firmwareVersion: '', pubkey: key.toString('hex') };
    this.lora = { region: 0, regionName: freq ? freq.toFixed(3) + ' MHz' : '', modemPreset: 0, presetName: `SF${sf} · BW${bw} · CR${cr}`, hopLimit: null, txPower: b[2], usePreset: false, sf, bw, freq: freq || null };
    const n = this._node(num);
    Object.assign(n, { net: 'mc', mcType: 1, mcSelf: true, pubkey: key.toString('hex'), name, short: name.slice(0, 4), lastHeard: nowS(), via: this.linkId });
    if (okPos(lat, lon)) { n.lat = lat; n.lon = lon; n.posTime = nowS(); }
    this.emit('myinfo', this.my);
  }

  _onDeviceInfo(b) {
    if (b.length < 80) return;
    const build = cstr(b.subarray(8, 20)), model = cstr(b.subarray(20, 60)), ver = cstr(b.subarray(60, 80));
    this.mc.device = { fwCode: b[1], maxContacts: b[2] * 2, maxChannels: b[3], build, model, version: ver };
    this.metadata = { firmware: (ver || ('v' + b[1])) + (build ? ' (' + build + ')' : ''), model, role: 'Companion', time: nowS() };
    if (this.my) { this.my.firmwareVersion = this.metadata.firmware; const me = this.nodes.get(this.my.myNodeNum); if (me) me.hwModel = model; }
  }

  async _contacts() {
    this.mc.contactCount = 0;
    await this._cmd(Buffer.from([CMD.GET_CONTACTS]), [RESP.END_OF_CONTACTS], 15000);
  }

  async _channels() {
    const max = Math.min(8, (this.mc.device && this.mc.device.maxChannels) || 8);
    this.channels.clear();
    for (let i = 0; i < max; i++) {
      try {
        const b = await this._cmd(Buffer.from([CMD.GET_CHANNEL, i]), [RESP.CHANNEL_INFO], 3000);
        const name = cstr(b.subarray(2, 34));
        const secretSet = b.subarray(34, 50).some(x => x);
        this.mc.secrets = this.mc.secrets || new Map();
        this.mc.secrets.set(i, b.subarray(34, 50).toString('hex'));
        if (name || secretSet || i === 0) this.channels.set(i, { index: i, role: i === 0 ? 1 : (name ? 2 : 0), name: name || (i === 0 ? 'Public' : ''), pskLen: secretSet ? 16 : 0, uplink: false, downlink: false });
      } catch (_) { break; }      // ERR = no more slots on this firmware
    }
    this.emit('channels');
  }

  async _battery() {
    const b = await this._cmd(Buffer.from([CMD.GET_BATT_AND_STORAGE]), [RESP.BATT_AND_STORAGE], 3000);
    const mv = b.readUInt16LE(1);
    if (b.length >= 11) this.mc.storage = { usedKb: b.readUInt32LE(3), totalKb: b.readUInt32LE(7) };
    if (this.my) {
      const me = this.nodes.get(this.my.myNodeNum);
      if (me && mv) { me.volt = Math.round(mv) / 1000; me.batt = battPct(mv); me.lastHeard = nowS();
        this.emit('telelog', { ts: nowS(), num: me.num, batt: me.batt, volt: me.volt, temp: null, hum: null, press: null, chutil: null, airutil: null, uptime: null, noise: null }); }
    }
    this.emit('changed');
  }

  // noise floor / last RSSI / air time of our own radio (CMD_GET_STATS, newer firmware) → RF triad and health like Meshtastic LocalStats
  async _radioStats() {
    if (this.mc.noStats) return;
    let b;
    try { b = await this._cmd(Buffer.from([CMD.GET_STATS, 1]), [RESP.STATS], 3000); }
    catch (e) { if (/грешка|непозната/.test(e.message)) this.mc.noStats = true; return; }      // older firmware: ask no more
    if (b.length < 14 || b[1] !== 1) return;
    const noise = b.readInt16LE(2), lastRssi = b.readInt8(4), lastSnr = b.readInt8(5) / 4, txAir = b.readUInt32LE(6), rxAir = b.readUInt32LE(10);
    if (noise < -150 || noise > -30) return;
    this.mc.stats = { noise, lastRssi, lastSnr, txAir, rxAir, t: nowS() };
    const me = this.my && this.nodes.get(this.my.myNodeNum);
    if (me) {
      me.local = { ...(me.local || {}), noiseFloor: noise, txAir, rxAir };
      this.emit('telelog', { ts: nowS(), num: me.num, batt: me.batt ?? null, volt: me.volt ?? null, temp: null, hum: null, press: null, chutil: null, airutil: null, uptime: null, noise });
    }
  }

  async _syncMessages() {
    if (this.mc.syncing) { this.mc.syncAgain = true; return; }      // a push that came during the sync → one more round
    this.mc.syncing = true; this.mc.syncAgain = false;
    try {
      for (let i = 0; i < 100; i++) {
        const b = await this._cmd(Buffer.from([CMD.SYNC_NEXT_MESSAGE]), [RESP.NO_MORE_MESSAGES, RESP.CONTACT_MSG_RECV, RESP.CHANNEL_MSG_RECV, RESP.CONTACT_MSG_RECV_V3, RESP.CHANNEL_MSG_RECV_V3], 5000);
        if (b[0] === RESP.NO_MORE_MESSAGES) break;
        this._onMsg(b);
      }
    } catch (_) {} finally { this.mc.syncing = false; if (this.mc.syncAgain) { this.mc.syncAgain = false; setTimeout(() => this._syncMessages(), 50); } }
  }

  /* ---------- contacts ---------- */
  _onContact(b, live) {
    if (b.length < 1 + PUB_KEY + 3 + MAX_PATH + 32 + 12) return;
    let o = 1;
    const key = b.subarray(o, o + PUB_KEY); o += PUB_KEY;
    const type = b[o++], flags = b[o++], pathLen = b[o++];
    const pd = decodePathLen(pathLen, MAX_PATH);
    const outPath = pd ? Buffer.from(b.subarray(o, o + pd.sz * pd.cnt)) : null;
    o += MAX_PATH;
    const name = cstr(b.subarray(o, o + 32)); o += 32;
    const lastAdvert = b.readUInt32LE(o); o += 4;
    const lat = b.readInt32LE(o) / 1e6; o += 4;
    const lon = b.readInt32LE(o) / 1e6; o += 4;
    const lastmod = b.length >= o + 4 ? b.readUInt32LE(o) : 0;
    const num = numOfKey(key);
    if (this.my && num === this.my.myNodeNum) return;
    if (!live && !this.nodes.has(num) && this.shared && this.shared.isDeleted(num)) return;   // deleted here — the radio's list does not bring it back
    if (live && this.shared) this.shared.undelete(num);
    const isNew = !this.nodes.has(num);
    const n = this._node(num, true);
    const heard = live ? nowS() : (sane(lastmod) || sane(lastAdvert));
    Object.assign(n, { net: 'mc', mcType: type, pubkey: key.toString('hex'), name: name || n.name, short: (name || '').slice(0, 4), mcFlags: flags });
    n.hopsAway = pd ? pd.cnt : null;
    n.mcPath = pd && pd.cnt ? Array.from({ length: pd.cnt }, (_, i) => outPath.subarray(i * pd.sz, (i + 1) * pd.sz).toString('hex')) : (pd ? [] : null);
    n.mcPathSz = pd ? pd.sz : 1;
    if (pd && pd.cnt) this._pathEdges(num, n.mcPath);
    if (okPos(lat, lon)) { n.lat = lat; n.lon = lon; n.posTime = sane(lastAdvert) || n.posTime || nowS(); }
    if (heard && heard > (n.lastHeard || 0)) n.lastHeard = heard;
    n.heardBy = n.heardBy || {};
    if (heard) n.heardBy[this.linkId] = Math.max(n.heardBy[this.linkId] || 0, heard);
    n.via = this.linkId;
    this.mc.contacts.set(key.subarray(0, 6).toString('hex'), num);
    this.mc.keys = this.mc.keys || new Map(); this.mc.keys.set(num, Buffer.from(key));
    if (isNew && this.ready) this.log('newnode', `Нов нод открит: ${n.name} (MeshCore${MC_TYPE_BG[type] ? ' · ' + MC_TYPE_BG[type] : ''})`, num);
  }

  _onAdvert(b) {
    const key = b.subarray(1, 1 + PUB_KEY);
    if (key.length < PUB_KEY) return;
    const num = numOfKey(key);
    const n = this.nodes.get(num);
    const kx = key.toString('hex');
    this.mc.keyAsk = this.mc.keyAsk || new Map();         // key → last ask (ms): one lookup per key, at most every 10 min
    const asked = this.mc.keyAsk.get(kx) || 0;
    if (this.mc.keyAsk.size > 2000) this.mc.keyAsk.clear();
    if (n) {
      n.lastHeard = nowS(); n.heardBy = n.heardBy || {}; n.heardBy[this.linkId] = nowS(); n.via = this.linkId;
      if (this.shared) this.shared.undelete(num);
      this.emit('changed');
    }
    // known contact: refresh path / position / name now and then; unknown: fetch the full contact
    if ((!n && Date.now() - asked > 30000) || (n && Date.now() - asked > 600000)) {
      this.mc.keyAsk.set(kx, Date.now());
      this._cmd(Buffer.concat([Buffer.from([CMD.GET_CONTACT_BY_KEY]), key]), [RESP.CONTACT], 4000).then((c) => { this._onContact(c, true); this.emit('changed'); }).catch(() => {});
    }
  }

  /* ---------- command queue: one command at a time, replies in order ---------- */
  _cmd(body, expect, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      this.mc.queue.push({ body, expect, timeoutMs, resolve, reject });
      this._pump();
    });
  }
  _pump() {
    if (this.mc.cur || !this.mc.queue.length) return;
    if (this.state !== 'connected') { for (const q of this.mc.queue.splice(0)) q.reject(new Error('не е свързан')); return; }
    const c = this.mc.queue.shift();
    this.mc.cur = c;
    c.timer = setTimeout(() => { if (this.mc.cur === c) { this.mc.cur = null; this.mc.stale = { codes: c.expect.concat([RESP.ERR]), until: Date.now() + 2500 }; c.reject(new Error('радиото не отговори (таймаут)')); this._pump(); } }, c.timeoutMs);
    if (!this._writeRaw(c.body)) { clearTimeout(c.timer); this.mc.cur = null; c.reject(new Error('не може да се изпрати')); this._pump(); }
  }
  _done(code, b) {
    const c = this.mc.cur;
    if (!c) return;
    // the protocol has no sequence numbers: a late answer to a timed-out command must not resolve the next one
    const st = this.mc.stale;
    if (st && Date.now() < st.until && st.codes.includes(code)) { this.mc.stale = null; return; }
    if (code === RESP.ERR) { clearTimeout(c.timer); this.mc.cur = null; c.reject(new Error('радиото върна грешка: ' + (ERR_TXT[b[1]] || b[1] || '?'))); this._pump(); return; }
    if (c.expect.includes(code)) { clearTimeout(c.timer); this.mc.cur = null; c.resolve(b); this._pump(); }
  }

  /* ---------- writing / framing ---------- */
  _writeRaw(body) {
    const f = frame(body);
    if (this.sock === 'serial-bridge') { this.emit('serial-write', f); this.txCount++; return true; }
    if (!this.sock || typeof this.sock !== 'object' || this.sock.destroyed) return false;
    try { this.sock.write(f); this.txCount++; return true; } catch (_) { return false; }
  }
  _write() { return false; }            // Meshtastic protobufs never go to a MeshCore radio

  _feed(chunk) {
    this._lastRxAt = Date.now();
    this.emit('raw', chunk);
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    for (;;) {
      const i = this.buf.indexOf(0x3e);
      if (i < 0) { this._debugText(this.buf); this.buf = Buffer.alloc(0); break; }
      if (i > 0) { this._debugText(this.buf.subarray(0, i)); this.buf = this.buf.subarray(i); }
      if (this.buf.length < 3) break;
      const len = this.buf.readUInt16LE(1);
      if (len === 0 || len > 300) { this.buf = this.buf.subarray(1); continue; }      // false start
      if (this.buf.length < 3 + len) break;
      const body = this.buf.subarray(3, 3 + len);
      this.buf = this.buf.subarray(3 + len);
      this._frameIn(Buffer.from(body));
    }
  }

  _frameIn(b) {
    this.rxCount++;
    this._countPacket();
    const code = b[0];
    try {
      if (code === RESP.CONTACTS_START) this.mc.contactCount = b.length >= 5 ? b.readUInt32LE(1) : 0;
      else if (code === RESP.CONTACT) this._onContact(b, false);
      else if (code === PUSH.NEW_ADVERT) { this._onContact(b, true); this.emit('changed'); }
      else if (code === PUSH.ADVERT || code === PUSH.PATH_UPDATED) this._onAdvert(b);
      else if (code === PUSH.MSG_WAITING) { if (this.ready) this._syncMessages(); }
      else if (code === 0x90) { const t = 'MeshCore: таблицата с контакти в радиото е пълна — новите нодове няма да се запомнят (или радиото трие стари). Изтрий ненужни контакти. · Contact table full.'; this.log('sys', t); this.emit('notice', { key: 'mc-contacts-full', level: 'warn', text: t }); }   // 3.9.8 К14
      else if (code === PUSH.CONTACT_DELETED) { const k = b.length >= 33 ? b.subarray(1, 33).toString('hex') : ''; const n = k ? [...this.nodes.values()].find(x => x.pubkey === k) : null; this.log('sys', 'MeshCore: радиото изтри контакт' + (n ? ' ' + (n.name || '') : '') + ' от паметта си (остава в списъка тук). · The radio dropped a contact.'); }
      else if (code === PUSH.LOG_RX_DATA) this._onRxLog(b);
      else if (code === PUSH.SEND_CONFIRMED) this._onConfirmed(b);
      else if (code === PUSH.LOGIN_SUCCESS || code === PUSH.LOGIN_FAIL) this._onLogin(b);
      else if (code === PUSH.STATUS_RESPONSE) this._onStatus(b);
      else if (code === PUSH.TELEMETRY_RESPONSE) this._onTelemetry(b);
      else if (code === PUSH.TRACE_DATA) this._onTrace(b);
      else if (code === PUSH.PATH_DISCOVERY_RESPONSE) this._onPathDiscovery(b);
    } catch (e) { this.emit('error-soft', e); }
    if (code < 0x80) this._done(code, b);
    if (this.ready) this.emit('changed');
  }

  /* ---------- actions available for MeshCore in this version ---------- */
  /* ---------- messages ---------- */
  _onMsg(b) {
    const code = b[0];
    let o = 1, snr = null;
    if (code === RESP.CONTACT_MSG_RECV_V3 || code === RESP.CHANNEL_MSG_RECV_V3) { snr = b.readInt8(1) / 4; o = 4; }
    const me = this.my ? this.my.myNodeNum : 0;
    let msg;
    if (code === RESP.CONTACT_MSG_RECV || code === RESP.CONTACT_MSG_RECV_V3) {
      if (b.length < o + 12) return;
      const prefix = b.subarray(o, o + 6); o += 6;
      const pl = b[o++], tt = b[o++], ts = b.readUInt32LE(o); o += 4;
      let author = '';
      if (tt === 2 && b.length >= o + 4) {         // signed text (room server): 4 bytes of the author key first
        const ah = b.subarray(o, o + 4).toString('hex'); o += 4;
        let an = null; for (const x of this.nodes.values()) if (x.pubkey && x.pubkey.startsWith(ah)) { an = x; break; }
        author = an ? an.name : ah;
      }
      const from = this.mc.contacts.get(prefix.toString('hex')) || prefix.readUInt32BE(0);
      msg = { from, to: me, channel: 0, text: b.subarray(o).toString('utf8'), ts, snr, hops: pl === 0xff ? null : (pl & 0xc0 ? pl & 63 : pl), txtType: tt, author };
      const n = this.nodes.get(from);
      if (n) { n.lastHeard = Math.max(n.lastHeard || 0, nowS()); n.heardBy = n.heardBy || {}; n.heardBy[this.linkId] = nowS(); }
    } else if (code === RESP.CHANNEL_MSG_RECV || code === RESP.CHANNEL_MSG_RECV_V3) {
      if (b.length < o + 7) return;
      const idx = b[o++], pl = b[o++], tt = b[o++], ts = b.readUInt32LE(o); o += 4;
      let text = b.subarray(o).toString('utf8'), fromName = '', from = 0;
      const m = text.match(/^([^:\n]{1,32}): ([\s\S]*)$/);      // channel text is "Sender: message"
      if (m) {
        fromName = m[1]; text = m[2];
        for (const n of this.nodes.values()) if (n.net === 'mc' && n.name === fromName) { from = n.num; break; }
      }
      msg = { from, fromName, to: 0xFFFFFFFF, channel: idx, text, ts, snr, hops: pl === 0xff ? null : (pl & 0xc0 ? pl & 63 : pl), txtType: tt };
    } else return;
    const time = this.ready ? nowS() : (sane(msg.ts) || nowS());
    const id = fnv(msg.from, msg.fromName || msg.author || '', msg.ts, msg.channel, msg.text);
    if (this.messages.some(x => x.id === id && x.from === msg.from)) return;
    const out = { id, from: msg.from, to: msg.to, channel: msg.channel, text: msg.text, time, ack: null, rssi: null, snr: msg.snr, hops: msg.hops, net: 'mc' };
    if (msg.fromName) out.fromName = msg.fromName;
    if (msg.author) out.author = msg.author;
    this.messages.push(out);
    if (this.messages.length > 1000) this.messages.splice(0, this.messages.length - 1000);
    this.emit('message', out);
    this.emit('changed');
  }

  // dest 0xFFFFFFFF = channel, else a contact (by node number)
  sendText(destNum, channelIndex, text, opt = {}) {
    if (this.state !== 'connected' || !this.ready || !this.my) return false;
    if (opt && opt.emoji) return false;                    // MeshCore has no reactions — do not send the emoji as a plain message
    const bytes = Buffer.from(String(text || ''), 'utf8');
    if (!bytes.length || bytes.length > 150) return false;
    destNum = destNum >>> 0;
    const ts = nowS(), t4 = Buffer.alloc(4); t4.writeUInt32LE(ts);
    const msg = { id: this._newId(), from: this.my.myNodeNum, to: destNum, channel: channelIndex | 0, text: String(text), time: ts, ack: 'sending', net: 'mc' };
    const upd = (a) => { msg.ack = a; this.emit('message', msg); this.emit('changed'); };
    if (destNum === 0xFFFFFFFF) {
      this._cmd(Buffer.concat([Buffer.from([CMD.SEND_CHANNEL_TXT_MSG, 0, channelIndex & 0xff]), t4, bytes]), [RESP.OK], 6000)
        .then(() => upd('sent')).catch((e) => upd('err:' + (e.message || e)));
    } else {
      const key = this.mc.keys.get(destNum);
      if (!key) return false;
      this._cmd(Buffer.concat([Buffer.from([CMD.SEND_TXT_MSG, 0, 0]), t4, key.subarray(0, 6), bytes]), [RESP.SENT], 6000).then((r) => {
        msg.flood = !!r[1];
        const ack = r.length >= 6 ? r.readUInt32LE(2) : 0, est = r.length >= 10 ? r.readUInt32LE(6) : 0;
        if (ack) {
          this.mc.acks.set(ack, msg);
          setTimeout(() => { if (this.mc.acks.get(ack) === msg) { this.mc.acks.delete(ack); if (msg.ack === 'sent') upd('err:няма потвърждение'); } }, Math.min(120000, Math.max(15000, est * 2)));
        }
        upd('sent');
      }).catch((e) => upd('err:' + (e.message || e)));
    }
    this.messages.push(msg);
    if (this.messages.length > 1000) this.messages.splice(0, this.messages.length - 1000);
    this.emit('message', msg);
    this.emit('changed');
    return true;
  }

  _onConfirmed(b) {
    if (b.length < 5) return;
    const ack = b.readUInt32LE(1), msg = this.mc.acks.get(ack);
    if (!msg) return;
    this.mc.acks.delete(ack);
    msg.ack = 'ok';
    if (b.length >= 9) msg.rtt = b.readUInt32LE(5);
    this.emit('message', msg);
    this.emit('changed');
  }

  /* ---------- RX log: every packet the radio hears (signal + packet table + who-hears-whom) ---------- */
  _byHash(hex) {
    if (!hex) return 0;
    let hit = 0;
    for (const n of this.nodes.values()) {
      if (n.net !== 'mc' || !n.pubkey || !n.pubkey.startsWith(hex)) continue;
      if (hit) return 0;                     // not unique
      hit = n.num;
    }
    return hit;
  }

  _onRxLog(b) {
    if (b.length < 5 || !this.my) return;
    const snr = b.readInt8(1) / 4, rssi = b.readInt8(2);
    const raw = b.subarray(3);
    const p = parsePacket(raw);
    const me = this.my.myNodeNum, ts = nowS();
    const meN = this.nodes.get(me);
    if (meN && this.ready) meN.lastHeard = ts;
    if (!p) return;
    const pay = p.payload;
    let from = 0, to = 0, adv = null;
    if (p.ptype === 4) { adv = parseAdvert(pay); if (adv) from = numOfKey(Buffer.from(adv.key, 'hex')); to = 0xFFFFFFFF; }
    else if ([0, 1, 2, 8].includes(p.ptype) && pay.length >= 2) { to = this._byHash(pay.subarray(0, 1).toString('hex')); from = this._byHash(pay.subarray(1, 2).toString('hex')); }
    else if (p.ptype === 7 && pay.length >= 33) { to = this._byHash(pay.subarray(0, 1).toString('hex')); from = numOfKey(pay.subarray(1, 33)); }
    else if (p.ptype === 5 || p.ptype === 6) to = 0xFFFFFFFF;
    const hops = p.flood ? p.path.length : null;
    try {
      this.emit('meshpacket', {
        ts, from, to, port: PORT_BASE + p.ptype, hops, snr, rssi, noise: noiseOf(rssi, snr), channel: 0,
        id: fnv(p.ptype, pay), size: pay.length, viaMqtt: false, relay: 0, text: adv && adv.name ? adv.name.slice(0, 240) : null,
        raw: raw.subarray(0, 512).toString('hex'), hopStart: 0, hopLimit: 0, wantAck: false, pki: false, nextHop: 0, priority: 0, requestId: 0, replyId: 0, wantResponse: false
      });
    } catch (_) {}
    // which node did our radio hear directly? the sender (no path yet) or the last repeater on a flood path
    if (!p.flood) return;
    if (from && from !== me && p.path.length) this._pathEdges(from, p.path, true);
    let heard = 0;
    if (p.path.length === 0) heard = from;
    else heard = this._byHash(p.path[p.path.length - 1]);
    if (!heard || heard === me) return;
    const n = this.nodes.get(heard);
    if (!n) return;
    n.snr = snr; n.rssi = rssi; n.lastHeard = ts; n.lastPacket = ts;
    n.heardBy = n.heardBy || {}; n.heardBy[this.linkId] = ts;
    if (this.shared && this.shared.isDeleted(heard)) this.shared.undelete(heard);
    if (p.path.length) {
      if (this.mc.edgeSeen.size > 20000) this.mc.edgeSeen.clear();
      const k = heard + '>' + me, last = this.mc.edgeSeen.get(k) || 0;
      if (Date.now() - last > 300000) { this.mc.edgeSeen.set(k, Date.now()); this.emit('edges', [{ a: heard, b: me, snr, rssi, source: 'relay' }]); }
    }
  }

  /* ---------- requests to repeaters / rooms / sensors / companions ---------- */
  // kind: mc_login (opts.password) | mc_status | mc_telemetry | mc_trace | mc_resetpath
  nodeRequest(num, kind, opts = {}) {
    if (this.state !== 'connected' || !this.ready || !this.my) return { ok: false, error: 'няма връзка с MeshCore радиото' };
    num = num >>> 0;
    if (num === this.my.myNodeNum) return { ok: false, error: 'това е нашето радио' };
    const key = this.mc.keys.get(num), n = this.nodes.get(num);
    if (!key || !n) return { ok: false, error: 'няма такъв контакт в радиото' };
    const prev = n.req && n.req[kind];
    if (prev && prev.state === 'sent' && nowS() - prev.t < 15 && !opts.force) return { ok: false, error: 'изчакай — заявката още тече' };
    const fail = (e) => this._setReq(n, kind, { state: 'err', detail: e.message || String(e) });
    const sent = (r) => { const est = r && r.length >= 10 ? r.readUInt32LE(6) : 0; this._setReq(n, kind, { state: 'sent', sentAt: nowS(), flood: !!(r && r[1]), est }); };
    if (kind === 'mc_login') {
      const pwd = Buffer.from(String(opts.password || ''), 'utf8').subarray(0, 15);
      if (this.mc.pending.size > 200) this.mc.pending.clear();
      this.mc.pending.set('login:' + key.subarray(0, 6).toString('hex'), num);
      this._cmd(Buffer.concat([Buffer.from([CMD.SEND_LOGIN]), key, pwd]), [RESP.SENT], 6000).then(sent).catch(fail);
    } else if (kind === 'mc_status') {
      this._cmd(Buffer.concat([Buffer.from([CMD.SEND_STATUS_REQ]), key]), [RESP.SENT], 6000).then(sent).catch(fail);
    } else if (kind === 'mc_telemetry') {
      this._cmd(Buffer.concat([Buffer.from([CMD.SEND_TELEMETRY_REQ, 0, 0, 0]), key]), [RESP.SENT], 6000).then(sent).catch(fail);
    } else if (kind === 'mc_trace') {
      // there and back along the known path: out path, the node itself, the out path reversed
      const sz = n.mcPathSz || 1;
      const out = (n.mcPath || []).map(h => Buffer.from(h, 'hex'));
      const hops = out.concat([key.subarray(0, sz)]).concat(out.slice().reverse());
      const tag = this._newId();
      const head = Buffer.alloc(10); head[0] = CMD.SEND_TRACE_PATH; head.writeUInt32LE(tag, 1); head.writeUInt32LE(0, 5); head[9] = sz === 1 ? 0 : sz - 1;
      if (this.mc.traces.size > 200) this.mc.traces.clear();
      this.mc.traces.set(tag, { num, ts: nowS() });
      this._cmd(Buffer.concat([head].concat(hops)), [RESP.SENT], 6000).then(sent).catch(fail);
    } else if (kind === 'mc_discover') {
      // ask the node for a fresh path there and back (the answer also updates the contact in the radio)
      this._cmd(Buffer.concat([Buffer.from([CMD.SEND_PATH_DISCOVERY_REQ, 0]), key]), [RESP.SENT], 6000).then(sent).catch(fail);
    } else if (kind === 'mc_resetpath') {
      this._cmd(Buffer.concat([Buffer.from([CMD.RESET_PATH]), key]), [RESP.OK], 4000).then(() => {
        n.mcPath = null; n.hopsAway = null;
        this._setReq(n, kind, { state: 'ok' });
        this.log('sys', `Пътят до ${n.name} е нулиран — следващото съобщение тръгва като flood и ще намери нов път.`, num);
      }).catch(fail);
    } else return { ok: false, error: 'непозната заявка за MeshCore' };
    this._setReq(n, kind, { state: 'sent', sentAt: nowS() });
    return { ok: true };
  }

  /* ---------- settings of the MeshCore radio itself (2.0) ---------- */
  mcInfo() {
    const chans = [...this.channels.values()].sort((a, b) => a.index - b.index).map(c => ({ index: c.index, name: c.name, secret: (this.mc.secrets && this.mc.secrets.get(c.index)) || '' }));
    const max = Math.min(8, (this.mc.device && this.mc.device.maxChannels) || 8);
    return { ready: this.ready, self: this.mc.self, device: this.mc.device, storage: this.mc.storage || null, stats: this.mc.stats || null, channels: chans, maxChannels: max,
      contacts: this.mc.keys ? this.mc.keys.size : 0, metadata: this.metadata || null, battery: (() => { const me = this.my && this.nodes.get(this.my.myNodeNum); return me ? { volt: me.volt, batt: me.batt } : null; })() };
  }
  async _refreshSelf() {
    const app = Buffer.concat([Buffer.from([CMD.APP_START, 3]), Buffer.from('      '), Buffer.from('MeshEye')]);
    this._onSelfInfo(await this._cmd(app, [RESP.SELF_INFO], 6000));
    this.emit('changed');
  }
  async mcAdmin(op, a = {}) {
    if (this.state !== 'connected' || !this.ready) throw new Error('MeshCore радиото не е свързано');
    const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(Math.round(v)); return b; };
    const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(Math.round(v) >>> 0); return b; };
    switch (op) {
      case 'info': return this.mcInfo();
      case 'setName': {
        const name = String(a.name || '').trim();
        if (!name || Buffer.byteLength(name) > 31) throw new Error('името трябва да е 1–31 байта');
        await this._cmd(Buffer.concat([Buffer.from([CMD.SET_ADVERT_NAME]), Buffer.from(name)]), [RESP.OK]);
        await this._refreshSelf(); this.log('sys', `MeshCore: ново име „${name}“.`); return this.mcInfo();
      }
      case 'setPos': {
        const lat = +a.lat, lon = +a.lon;
        if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('невалидни координати');
        await this._cmd(Buffer.concat([Buffer.from([CMD.SET_ADVERT_LATLON]), i32(lat * 1e6), i32(lon * 1e6), i32(0)]), [RESP.OK]);
        await this._refreshSelf();
        const me = this.nodes.get(this.my.myNodeNum); if (me) { me.lat = lat || null; me.lon = lon || null; me.posTime = nowS(); }
        return this.mcInfo();
      }
      case 'setRadio': {
        const freq = +a.freq, bw = +a.bw, sf = a.sf | 0, cr = a.cr | 0;
        if (!(freq >= 150 && freq <= 2500)) throw new Error('честотата трябва да е 150–2500 MHz');
        if (![7.8, 10.4, 15.6, 20.8, 31.25, 41.7, 62.5, 125, 250, 500].includes(bw)) throw new Error('невалидна ширина на канала');
        if (sf < 5 || sf > 12) throw new Error('SF трябва да е 5–12');
        if (cr < 5 || cr > 8) throw new Error('CR трябва да е 5–8');
        await this._cmd(Buffer.concat([Buffer.from([CMD.SET_RADIO_PARAMS]), u32(freq * 1000), u32(bw * 1000), Buffer.from([sf, cr])]), [RESP.OK]);
        await this._refreshSelf(); this.log('sys', `MeshCore: радио ${freq} MHz · BW ${bw} · SF${sf} · CR${cr}.`); return this.mcInfo();
      }
      case 'setTxPower': {
        const p = a.power | 0, max = (this.mc.self && this.mc.self.maxTx) || 30;
        if (p < 1 || p > max) throw new Error('мощността трябва да е 1–' + max + ' dBm');
        await this._cmd(Buffer.from([CMD.SET_RADIO_TX_POWER, p]), [RESP.OK]);
        await this._refreshSelf(); return this.mcInfo();
      }
      case 'advert': {
        await this._cmd(Buffer.from([CMD.SEND_SELF_ADVERT, a.flood ? 1 : 0]), [RESP.OK]);
        this.log('sys', a.flood ? 'MeshCore: изпратен адверт (flood — през репитрите).' : 'MeshCore: изпратен адверт (zero-hop — само преките съседи).');
        return { ok: true };
      }
      case 'setChannel': {
        const idx = a.index | 0, max = Math.min(8, (this.mc.device && this.mc.device.maxChannels) || 8);
        if (idx < 0 || idx >= max) throw new Error('няма такъв слот за канал');
        const name = String(a.name || '').trim();
        if (Buffer.byteLength(name) > 31) throw new Error('името на канала е до 31 байта');
        let secret = String(a.secret || '').replace(/\s/g, '').toLowerCase();
        if (name && !secret) throw new Error('каналът има нужда от ключ (32 hex знака)');
        if (secret && !/^[0-9a-f]{32}$/.test(secret)) throw new Error('ключът трябва да е 32 hex знака (16 байта)');
        const nb = Buffer.alloc(32); Buffer.from(name).copy(nb, 0, 0, 31);
        const sb = secret ? Buffer.from(secret, 'hex') : Buffer.alloc(16);
        await this._cmd(Buffer.concat([Buffer.from([CMD.SET_CHANNEL, idx]), nb, sb]), [RESP.OK]);
        await this._channels(); this.emit('changed');
        this.log('sys', name ? `MeshCore: канал ${idx} „${name}“ записан.` : `MeshCore: канал ${idx} изтрит.`);
        return this.mcInfo();
      }
      case 'exportSelf': {
        const b = await this._cmd(Buffer.from([CMD.EXPORT_CONTACT]), [RESP.EXPORT_CONTACT]);
        return { card: 'meshcore://' + b.subarray(1).toString('hex') };
      }
      case 'exportContact': {
        const key = this.mc.keys.get((+a.num) >>> 0);
        if (!key) throw new Error('няма такъв контакт');
        const b = await this._cmd(Buffer.concat([Buffer.from([CMD.EXPORT_CONTACT]), key]), [RESP.EXPORT_CONTACT]);
        return { card: 'meshcore://' + b.subarray(1).toString('hex') };
      }
      case 'importCard': {
        const hex = String(a.card || '').trim().replace(/^meshcore:\/\//i, '').replace(/\s/g, '');
        if (!/^[0-9a-f]+$/i.test(hex) || hex.length < 200) throw new Error('това не е MeshCore карта (meshcore://…)');
        await this._cmd(Buffer.concat([Buffer.from([CMD.IMPORT_CONTACT]), Buffer.from(hex, 'hex')]), [RESP.OK]);
        await this._contacts(); this.emit('changed');
        this.log('sys', 'MeshCore: контакт внесен от карта.');
        return { ok: true, contacts: this.mc.keys.size };
      }
      case 'setOther': {
        // manual add contacts, telemetry modes (base | location << 2 | environment << 4), advert location policy, multi-acks
        const sf = this.mc.self || {};
        const man = a.manualAdd != null ? (a.manualAdd ? 1 : 0) : (sf.manualAddContacts || 0);
        const tb = a.telBase != null ? a.telBase & 3 : (sf.telemetryModes || 0) & 3, tl = a.telLoc != null ? a.telLoc & 3 : ((sf.telemetryModes || 0) >> 2) & 3, te = a.telEnv != null ? a.telEnv & 3 : ((sf.telemetryModes || 0) >> 4) & 3;
        const loc = a.advertLoc != null ? (a.advertLoc ? 1 : 0) : (sf.advertLocPolicy || 0);
        const ma = a.multiAcks != null ? Math.max(0, Math.min(3, a.multiAcks | 0)) : (sf.multiAcks || 0);
        await this._cmd(Buffer.from([CMD.SET_OTHER_PARAMS, man, tb | (tl << 2) | (te << 4), loc, ma]), [RESP.OK]);
        await this._refreshSelf(); return this.mcInfo();
      }
      case 'reboot': {
        this._writeRaw(Buffer.concat([Buffer.from([CMD.REBOOT]), Buffer.from('reboot')]));
        this.log('sys', 'MeshCore радиото се рестартира — връзката ще се възстанови сама.');
        return { ok: true };
      }
      case 'exportConfig': {
        const i = this.mcInfo(), sf = i.self || {};
        return { app: 'MeshEye', kind: 'meshcore-config', version: 1, created: new Date().toISOString(),
          name: sf.name, lat: sf.lat, lon: sf.lon, radio: { freq: sf.freq, bw: sf.bw, sf: sf.sf, cr: sf.cr }, txPower: sf.txPower,
          channels: i.channels.map(c => a.withKeys ? c : { index: c.index, name: c.name }) };
      }
      case 'importConfig': {
        const c = a.data || {};
        if (c.kind !== 'meshcore-config') throw new Error('това не е MeshCore конфигурация от MeshEye');
        const done = [], failed = [];
        const step = async (nm, fn) => { try { await fn(); done.push(nm); } catch (e) { failed.push(nm + ': ' + e.message); } };
        if (a.parts && a.parts.name && c.name) await step('име', () => this.mcAdmin('setName', { name: c.name }));
        if (a.parts && a.parts.pos && c.lat != null) await step('позиция', () => this.mcAdmin('setPos', { lat: c.lat, lon: c.lon }));
        if (a.parts && a.parts.radio && c.radio) await step('радио', () => this.mcAdmin('setRadio', c.radio));
        if (a.parts && a.parts.radio && c.txPower) await step('мощност', () => this.mcAdmin('setTxPower', { power: c.txPower }));
        if (a.parts && a.parts.channels) for (const ch of c.channels || []) if (ch.secret) await step('канал ' + ch.index, () => this.mcAdmin('setChannel', ch));
        return { done, failed };
      }
      default: throw new Error('непозната операция');
    }
  }

  _onPathDiscovery(b) {
    if (b.length < 9) return;
    const num = this._byPrefix(b.subarray(2, 8)), n = num && this.nodes.get(num);
    if (!n) return;
    let o = 8;
    let outSz = 1; const rd = (first) => { const pl = b[o++]; if (pl === undefined) return null; const d = decodePathLen(pl, Math.max(0, b.length - o)); if (!d) return null; if (first) outSz = d.sz; const p = []; for (let i = 0; i < d.cnt; i++) p.push(b.subarray(o + i * d.sz, o + (i + 1) * d.sz).toString('hex')); o += d.sz * d.cnt; return p; };
    const out = rd(true), back = rd(false);
    if (out) { n.mcPath = out; n.mcPathSz = outSz; n.hopsAway = out.length; this._pathEdges(num, out); }
    const names = (p) => p && p.length ? p.map(h => { const k = this._byHash(h); const x = k && this.nodes.get(k); return x ? (x.short || x.name) : h; }).join(' → ') : 'директно';
    this._setReq(n, 'mc_discover', { state: 'ok', out, back });
    this.log('sys', `Път до ${n.name}: натам ${names(out)}${back ? ' · обратно ' + names(back) : ''}.`, num);
  }

  _byPrefix(buf) { const hex = buf.toString('hex'); return this.mc.contacts.get(hex) || this._byHash(hex) || 0; }

  _onLogin(b) {
    if (b.length < 8) return;
    const pre = b.subarray(2, 8), num = this._byPrefix(pre), n = num && this.nodes.get(num);
    this.mc.pending.delete('login:' + pre.toString('hex'));
    if (!n) return;
    if (b[0] === PUSH.LOGIN_SUCCESS) {
      const admin = !!(b[1] & 1);
      n.mcLogin = { t: nowS(), admin, account: (n.req && n.req.mc_login && n.req.mc_login.account) || null };
      this._setReq(n, 'mc_login', { state: 'ok', admin });
      this.log('sys', `Вход в ${n.name}: успешен${admin ? ' (администратор)' : ' (гост)'}.`, num);
    } else {
      n.mcLogin = null;
      this._setReq(n, 'mc_login', { state: 'err', detail: 'грешна парола' });
      this.log('sys', `Вход в ${n.name}: отказан — грешна парола.`, num);
    }
  }

  _onStatus(b) {
    if (b.length < 8) return;
    const num = this._byPrefix(b.subarray(2, 8)), n = num && this.nodes.get(num);
    const st = parseStatus(b.subarray(8));
    if (!n || !st) return;
    const ts = nowS();
    n.mcStatus = { ...st, t: ts };
    if (st.battMv) { n.volt = st.battMv / 1000; n.batt = battPct(st.battMv); }
    if (st.uptime) n.uptime = st.uptime;
    n.local = { ...(n.local || {}), noiseFloor: st.noiseFloor };
    n.lastHeard = Math.max(n.lastHeard || 0, ts);
    this._setReq(n, 'mc_status', { state: 'ok', snr: st.lastSnr, rssi: st.lastRssi });
    this.emit('telelog', { ts, num, batt: n.batt ?? null, volt: n.volt ?? null, temp: null, hum: null, press: null, chutil: null,
      airutil: st.uptime ? Math.round(st.airTime / st.uptime * 1000) / 10 : null, uptime: st.uptime || null, noise: st.noiseFloor });
  }

  _onTelemetry(b) {
    if (b.length < 8) return;
    const num = this._byPrefix(b.subarray(2, 8)), n = num && this.nodes.get(num);
    if (!n) return;
    const items = parseLpp(b.subarray(8)), ts = nowS();
    n.mcTele = { t: ts, items };
    const get = (type, ch) => { const x = items.find(i => i.type === type && (ch == null || i.ch === ch)); return x ? x.value : null; };
    const volt = get('voltage', 1) ?? get('voltage');
    if (volt != null) { n.volt = volt; n.batt = battPct(volt * 1000); }
    const temp = get('temperature'), hum = get('humidity'), press = get('pressure');
    n.lastHeard = Math.max(n.lastHeard || 0, ts);
    this._setReq(n, 'mc_telemetry', { state: 'ok', count: items.length });
    this.emit('telelog', { ts, num, batt: n.batt ?? null, volt: n.volt ?? null, temp, hum, press, chutil: null, airutil: null, uptime: null, noise: null });
  }

  _onTrace(b) {
    if (b.length < 12) return;
    const pl = b[2], flags = b[3], tag = b.readUInt32LE(4);
    const sz = (flags & 3) + 1;
    const tr = this.mc.traces.get(tag);
    if (!tr) return;
    this.mc.traces.delete(tag);
    const n = this.nodes.get(tr.num);
    const cnt = Math.floor(pl / sz);
    const hashes = [];
    for (let i = 0; i < cnt; i++) hashes.push(b.subarray(12 + i * sz, 12 + (i + 1) * sz).toString('hex'));
    const snrs = [];
    for (let i = 0, o = 12 + pl; i <= cnt && o < b.length; i++, o++) snrs.push(b.readInt8(o) / 4);
    const me = this.my.myNodeNum;
    const nums = hashes.map(h => this._byHash(h) || null);
    // edges: me → hop1 → … → me; snrs[i] = how well hop i heard the previous one
    const chain = [me].concat(nums).concat([me]), edges = [];
    for (let i = 1; i < chain.length; i++) if (chain[i - 1] && chain[i] && chain[i - 1] !== chain[i]) edges.push({ a: chain[i - 1], b: chain[i], snr: snrs[i - 1] ?? null, source: 'trace' });
    if (edges.length) this.emit('edges', edges);
    if (n) {
      this._setReq(n, 'mc_trace', { state: 'ok', hashes, nums, snrs, snr: snrs.length ? snrs[snrs.length - 1] : null });
      const nm = (x, h) => { const k = x && this.nodes.get(x); return k ? (k.short || k.name) : h; };
      this.log('sys', `Trace до ${n.name}: аз → ` + hashes.map((h, i) => nm(nums[i], h) + (snrs[i] != null ? ` (${snrs[i]} dB)` : '')).join(' → ') + (snrs[cnt] != null ? ` → аз (${snrs[cnt]} dB)` : ''), tr.num);
    }
  }

  // contact paths and flood paths → "who hears whom" (only hashes that match exactly one contact)
  _pathEdges(num, path, fromOrigin) {
    const me = this.my && this.my.myNodeNum;
    if (!me || !num || !path || !path.length) return;
    const nums = path.map(h => this._byHash(h));
    if (nums.some(x => !x)) return;
    // a flood path is in travel order (origin → … → me); a contact out path goes from me towards the contact
    const chain = [num].concat(fromOrigin ? nums : nums.slice().reverse()).concat([me]);
    const edges = [];
    for (let i = 1; i < chain.length; i++) {
      const k = 'p' + chain[i - 1] + '>' + chain[i], last = this.mc.edgeSeen.get(k) || 0;
      if (chain[i - 1] === chain[i] || Date.now() - last < 3600000) continue;
      this.mc.edgeSeen.set(k, Date.now());
      edges.push({ a: chain[i - 1], b: chain[i], snr: null, source: 'path' });
    }
    if (edges.length) this.emit('edges', edges);
  }

  _sendAdmin() { return Promise.reject(new Error('настройките на MeshCore радиото идват в следваща версия')); }
  adminRemoveNode(num) {
    const key = this.mc.keys && this.mc.keys.get(num >>> 0);
    if (!key) return Promise.reject(new Error('няма такъв контакт в радиото'));
    return this._cmd(Buffer.concat([Buffer.from([CMD.REMOVE_CONTACT]), key]), [RESP.OK], 4000);
  }
  _closeLink() {
    super._closeLink();
    if (this.mc) { if (this.mc.cur) { clearTimeout(this.mc.cur.timer); this.mc.cur.reject(new Error('връзката прекъсна')); this.mc.cur = null; } for (const q of this.mc.queue.splice(0)) q.reject(new Error('връзката прекъсна')); }
  }
}

module.exports = { MeshCoreConnection, CMD, RESP, PUSH, DEFAULT_TCP_PORT, frame, parsePacket, parseAdvert, decodeMcPacket, parseLpp, parseStatus, MC_PTYPE, PORT_BASE };
