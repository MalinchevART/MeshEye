/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · mqtt.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// MeshEye — one MQTT broker as an extra source "M" (3.9.0): a small MQTT 3.1.1 client (no extra packages),
// Meshtastic ServiceEnvelope → AES-CTR decrypt with the channel keys → the packet goes through the normal
// Meshtastic packet handler of a radio-less connection, so nodes, packets, messages and "heard by M" work as usual.
// 3.9.1: optional uplink — packets heard by our own radios are published (encrypted with the channel key, or decoded by choice).
'use strict';
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const EventEmitter = require('events');

// the default Meshtastic channel key (PSK index 1 = "AQ==")
const DEFAULT_KEY = Buffer.from('d4f1bb3a20290759f0bcffabcf4e6901', 'hex');
function expandKey(b64) {
  let k;
  if (b64 == null || b64 === '') return null;                         // no key given = no encryption (never silently the default)
  try { k = Buffer.from(String(b64), 'base64'); } catch (_) { return null; }
  if (k.length === 0) return null;                                    // no encryption on that channel
  if (k.length === 1) { if (k[0] === 0) return null; const d = Buffer.from(DEFAULT_KEY); d[15] = (d[15] + k[0] - 1) & 0xff; return d; }
  if (k.length === 16 || k.length === 32) return k;
  return null;
}
function decrypt(key, packetId, fromNode, data) {
  const nonce = Buffer.alloc(16);
  nonce.writeUInt32LE(packetId >>> 0, 0);                            // packet id as uint64 LE (high half 0)
  nonce.writeUInt32LE(fromNode >>> 0, 8);
  const d = crypto.createDecipheriv(key.length === 32 ? 'aes-256-ctr' : 'aes-128-ctr', key, nonce);
  return Buffer.concat([d.update(data), d.final()]);
}

/* ---------- minimal MQTT 3.1.1 ---------- */
const str = (s) => { const b = Buffer.from(String(s), 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };
const remLen = (n) => { const out = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 0x80; out.push(d); } while (n > 0); return Buffer.from(out); };
const pkt = (type, flags, body) => Buffer.concat([Buffer.from([(type << 4) | flags]), remLen(body.length), body]);

class MqttFeed extends EventEmitter {
  constructor(getCfg, log) {
    super();
    this.getCfg = getCfg;                  // () => { enabled, host, port, tls, user, pass, topic, keys:[{name,psk}] }
    this.log = log || (() => {});
    this.sock = null; this.buf = Buffer.alloc(0);
    this.state = 'off'; this.err = ''; this.rx = 0; this.decoded = 0; this.lastRx = 0; this.retry = 0;
    this.timer = null; this.ping = null; this.stopped = true;
  }

  status() { const c = this.getCfg() || {}; return { enabled: !!c.enabled, state: this.state, error: this.err, rx: this.rx, tx: this.tx || 0, decoded: this.decoded, lastRx: this.lastRx, host: c.host || '', topic: c.topic || '' }; }

  start() {
    this.stop(true);
    const c = this.getCfg() || {};
    if (!c.enabled || !c.host) { this.state = 'off'; return; }
    this.stopped = false;
    this._connect();
  }

  stop(quiet) {
    this.stopped = true;
    clearTimeout(this.timer); clearInterval(this.ping);
    if (this.sock) { try { this.sock.end(pkt(14, 0, Buffer.alloc(0))); } catch (_) {} try { this.sock.destroy(); } catch (_) {} }
    this.sock = null; this.buf = Buffer.alloc(0);
    if (!quiet) this.state = 'off';
  }

  _connect() {
    const c = this.getCfg() || {};
    const port = +c.port || (c.tls ? 8883 : 1883);
    this.state = 'connecting'; this.err = '';
    // the certificate is checked unless the user allowed a self-signed one (otherwise a man in the middle gets the password)
    const opts = { host: c.host, port, servername: c.host, rejectUnauthorized: !c.insecure };
    const s = c.tls ? tls.connect(opts) : net.connect(opts);
    this.sock = s;
    s.setTimeout(20000, () => s.destroy(new Error('timeout')));
    s.on(c.tls ? 'secureConnect' : 'connect', () => {
      // CONNECT: protocol MQTT level 4, clean session, keepalive 60 s
      let flags = 0x02; const parts = [str('MQTT'), Buffer.from([4])];
      const id = 'mesheye-' + crypto.randomBytes(4).toString('hex');
      if (c.user) flags |= 0x80;
      if (c.user && c.pass) flags |= 0x40;
      parts.push(Buffer.from([flags]), Buffer.from([0, 60]), str(id));
      if (c.user) parts.push(str(c.user));
      if (c.user && c.pass) parts.push(str(c.pass));
      s.write(pkt(1, 0, Buffer.concat(parts)));
    });
    s.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this._parse(); });
    s.on('error', (e) => { this.err = e.message; });
    s.on('close', () => {
      clearInterval(this.ping);
      if (this.sock !== s) return;
      this.sock = null;
      if (this.stopped) return;
      this.state = 'retry';
      const wait = Math.min(60000, 3000 * Math.pow(2, Math.min(this.retry++, 5)));
      this.log(`MQTT: връзката с ${c.host} прекъсна${this.err ? ' (' + this.err + ')' : ''} — нов опит след ${Math.round(wait / 1000)} сек.`);
      this.timer = setTimeout(() => this._connect(), wait);
    });
  }

  // QoS 0 publish (uplink); false when not connected
  publish(topic, payload) {
    if (this.state !== 'connected' || !this.sock) return false;
    try { this.sock.write(pkt(3, 0, Buffer.concat([str(topic), Buffer.from(payload)]))); this.tx = (this.tx || 0) + 1; return true; } catch (_) { return false; }
  }

  _parse() {
    while (this.buf.length >= 2) {
      let mul = 1, len = 0, i = 1, b;
      do { if (i >= this.buf.length) return; b = this.buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128 && i < 5);
      if (this.buf.length < i + len) return;
      const type = this.buf[0] >> 4, flags = this.buf[0] & 15, body = this.buf.subarray(i, i + len);
      this.buf = this.buf.subarray(i + len);
      this._packet(type, flags, body);
    }
  }

  _packet(type, flags, body) {
    const c = this.getCfg() || {};
    this.lastIn = Date.now();                                        // any packet = the broker is alive
    if (type === 2) {                                                // CONNACK
      if (body.length < 2) return;
      if (body[1] !== 0) { this.err = ['', 'неподдържан протокол', 'отказан клиент', 'сървърът не е достъпен', 'грешно име или парола', 'няма права'][body[1]] || 'код ' + body[1]; this.log('MQTT: брокерът отказа — ' + this.err + '.'); this.stopped = true; this.state = 'error'; try { this.sock.destroy(); } catch (_) {} return; }
      this.state = 'connected'; this.retry = 0; this.sock.setTimeout(0);
      const topics = String(c.topic || 'msh/#').split(/[\s,]+/).filter(Boolean).slice(0, 4);
      const subs = Buffer.concat(topics.map(t => Buffer.concat([str(t), Buffer.from([0])])));
      this.sock.write(pkt(8, 2, Buffer.concat([Buffer.from([0, 1]), subs])));
      // PINGREQ every 30 s; nothing back for 90 s (silent Wi-Fi / NAT drop) → close, the reconnect logic takes over
      this.ping = setInterval(() => {
        if (Date.now() - (this.lastIn || 0) > 90000) { try { this.sock && this.sock.destroy(new Error('няма отговор от брокера')); } catch (_) {} return; }
        try { this.sock && this.sock.write(pkt(12, 0, Buffer.alloc(0))); } catch (_) {}
      }, 30000);
      this.log(`MQTT: свързан с ${c.host}, абонамент ${topics.join(', ')}.`);
      this.emit('state');
    } else if (type === 3) {                                         // PUBLISH
      if (body.length < 2) return;
      const tl = body.readUInt16BE(0), topic = body.subarray(2, 2 + tl).toString('utf8');
      let o = 2 + tl; const qos = (flags >> 1) & 3;
      if (qos > 0) { const pid = body.readUInt16BE(o); o += 2; if (qos === 1) try { this.sock.write(pkt(4, 0, Buffer.from([pid >> 8, pid & 255]))); } catch (_) {} }
      this.rx++; this.lastRx = Math.floor(Date.now() / 1000);
      this.emit('publish', topic, body.subarray(o));
    } else if (type === 9) this.emit('state');                       // SUBACK
  }
}

// ServiceEnvelope bytes → a MeshPacket ready for MeshConnection._handlePacket (or null)
function envelopeToPacket(root, payload, keys) {
  let env;
  try { env = root.lookupType('meshtastic.ServiceEnvelope').decode(payload); } catch (_) { return null; }
  const p = env.packet; if (!p) return null;
  const out = { from: p.from >>> 0, to: p.to >>> 0, id: p.id >>> 0, channel: 0, hopLimit: p.hopLimit || 0, hopStart: p.hopStart || 0, rxTime: Math.floor(Date.now() / 1000),
    rxSnr: 0, rxRssi: 0, viaMqtt: true, wantAck: !!p.wantAck, relayNode: p.relayNode || 0, channelId: env.channelId || '', gatewayId: env.gatewayId || '' };
  if (p.decoded) { out.decoded = p.decoded; return out; }
  const enc = p.encrypted && p.encrypted.length ? Buffer.from(p.encrypted) : null;
  if (!enc) return null;
  if (p.pkiEncrypted) { out.encrypted = enc; out.pkiEncrypted = true; return out; }
  const Data = root.lookupType('meshtastic.Data');
  const tries = keys.filter(k => k.key && (!env.channelId || !k.name || k.name === env.channelId)).concat(keys.filter(k => k.key));
  for (const k of tries) {
    try {
      const d = Data.decode(decrypt(k.key, out.id, out.from, enc));
      if (d.portnum > 0 && d.portnum < 1024) { out.decoded = d; return out; }
    } catch (_) {}
  }
  out.encrypted = enc;
  return out;
}

// channel hash used in MeshPacket.channel for encrypted packets: xor of the name bytes ^ xor of the key bytes
function channelHash(name, key) { let h = 0; for (const b of Buffer.from(String(name), 'utf8')) h ^= b; for (const b of key || []) h ^= b; return h & 0xff; }
// our radio's packet → ServiceEnvelope bytes for the uplink. mode 'encrypted' (default): AES-CTR with the channel key
// (a packet we could not decrypt is passed on as it came); 'decoded': the plain Data, like a node with "encryption" off
function packetToEnvelope(root, p, { chName, psk, gatewayId, mode }) {
  const MeshPacket = root.lookupType('meshtastic.MeshPacket'), Data = root.lookupType('meshtastic.Data'), Env = root.lookupType('meshtastic.ServiceEnvelope');
  if (!p.decoded) return null;                                       // not decrypted by our radio (or PKI ciphertext) — the firmware does not uplink those either
  if (psk === undefined || psk === null) return null;                // the channel key is not loaded yet — never guess it
  const key = psk.length ? expandKey(Buffer.from(psk).toString('base64')) : null;   // empty PSK = a channel without encryption
  const base = { from: p.from >>> 0, to: p.to >>> 0, id: p.id >>> 0, hopLimit: p.hopLimit || 0, hopStart: p.hopStart || 0, wantAck: !!p.wantAck, relayNode: p.relayNode || 0, rxTime: p.rxTime || Math.floor(Date.now() / 1000) };
  let pk;
  if (mode === 'decoded' || !key) pk = { ...base, channel: channelHash(chName, key || []), decoded: p.decoded };
  else {
    const plain = Buffer.from(Data.encode(Data.fromObject(p.decoded)).finish());
    pk = { ...base, channel: channelHash(chName, key), encrypted: decrypt(key, base.id, base.from, plain) };   // CTR: encrypt = decrypt
  }
  return Env.encode(Env.create({ packet: MeshPacket.fromObject(pk), channelId: chName, gatewayId })).finish();
}

module.exports = { MqttFeed, envelopeToPacket, packetToEnvelope, channelHash, expandKey, decrypt, DEFAULT_KEY };
