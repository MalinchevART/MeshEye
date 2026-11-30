/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · server.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* [TABLE OF CONTENTS] — search for the section title (the "---------- title ----------" marker):
 *    1. mesh
 *    2. 3.9.0: one MQTT broker as source "M" (receive; uplink below)
 *    3. 3.9.1: MQTT uplink — packets our Meshtastic radios hear go to the broker (opt-in)
 *    4. 3.9.0: the simplest automation — "ping" autoreply (in development; everything else is for later versions)
 *    5. offline tiles
 *    6. http helpers
 *    7. self-hosted official web client
 *    8. optional password (off by default; LAN tool)
 *    9. external API v1 (3.6): read only, one token
 *   10. discovery
 *   11. routes
 */
// Окото на Меша (Eye of the Mesh) — self-hosted Meshtastic monitoring server.
// Зависимости: protobufjs (протоколът) и serialport (по избор, за USB). Статични файлове + JSON API + SSE + офлайн карти.
const http = require('http');
const https = require('https');
// trust the operating system's certificates too (Windows store: antivirus HTTPS scanning, company CA) — otherwise
// Node knows only its own list and map tiles / the client deploy fail where the browser works
try {
  const tls = require('tls');
  if (tls.setDefaultCACertificates && tls.getCACertificates) tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'), ...tls.getCACertificates('system')])]);
} catch (_) {}
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = '3.9.8';
const PORT = +process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
const DIAG = !!process.env.MESHEYE_DIAG;
fs.mkdirSync(DATA, { recursive: true });

// crash resilience: log and keep serving (a failed listen() is handled separately and exits)
const crashLog = (kind, e) => { try { fs.appendFileSync(path.join(DATA, 'crash.log'), new Date().toISOString() + ' ' + kind + ': ' + (e && e.stack || e) + '\n'); } catch (_) {} };
process.on('uncaughtException', (e) => { crashLog('UNCAUGHT', e); console.error('UNCAUGHT:', e && e.message); });
process.on('unhandledRejection', (e) => { crashLog('REJECTION', e); });

const { MeshConnection } = require('./connection');
const { LinkManager } = require('./links');
const { openDb, prune } = require('./db');
const { Alarms } = require('./alarms');
const { History } = require('./history');
const { LinkQuality } = require('./linkq');
const { buildRadioSchema } = require('./radio-schema');
let RADIO_SCHEMA = null;

const SETTINGS_PATH = path.join(DATA, 'settings.json');
const STATE_PATH = path.join(DATA, 'meshstate.json');
const TILES = path.join(DATA, 'tiles');
const { makeZip, readZip } = require('./zip');
const RESTORE_DIR = path.join(DATA, 'restore-pending');
const BACKUP_FILES = ['settings.json', 'meshstate.json', 'auth.json', 'mesheye.db'];

// a restore uploaded through the UI is applied here, before anything opens the files
(function applyPendingRestore() {
  try {
    if (!fs.existsSync(path.join(RESTORE_DIR, 'manifest.json'))) return;
    const keep = path.join(DATA, '_before-restore-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
    fs.mkdirSync(keep, { recursive: true });
    for (const f of [...BACKUP_FILES, 'mesheye.db-wal', 'mesheye.db-shm']) {
      const cur = path.join(DATA, f);
      if (fs.existsSync(cur)) fs.renameSync(cur, path.join(keep, f));
    }
    for (const f of BACKUP_FILES) {
      const src = path.join(RESTORE_DIR, f);
      if (fs.existsSync(src)) fs.renameSync(src, path.join(DATA, f));
    }
    fs.rmSync(RESTORE_DIR, { recursive: true, force: true });
    console.log('Възстановен архив; предишните файлове са в ' + keep);
  } catch (e) { console.log('Възстановяването не успя:', e.message); }
})();

const DEFAULTS = { offlineAfterMin: 30, lowBatteryPct: 15, autoDeleteDays: 30 };
const settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'))); } catch (_) {}

// ---------- mesh ----------
const db = openDb(DATA);
try { prune(db, 30); } catch (_) {}
setInterval(() => { try { prune(db, 30); } catch (_) {} }, 6 * 3600 * 1000);
const insPacket = db.prepare('INSERT INTO packets (ts, src, id, pfrom, pto, port, hops, snr, rssi, noise, channel, size, text, via_mqtt, relay, raw, hop_start, hop_limit, want_ack, pki, next_hop, priority, request_id, reply_id, want_response) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
const insTele = db.prepare('INSERT INTO telemetry (ts, num, batt, volt, temp, hum, press, chutil, airutil, uptime, noise) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
const insEvent = db.prepare('INSERT INTO events (ts, type, text) VALUES (?,?,?)');
let serialWrites = 0, lastSerialWriteAt = 0;
const devlog = [];

// up to 4 radios (A–D) share one node list
const links = new LinkManager(settings, () => safeWrite(SETTINGS_PATH, JSON.stringify(settings, null, 2)));
try { links.loadPersist(JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'))); } catch (_) {}
const persistNow = () => { if (links.nodes.size || Object.keys(links.meta.groups).length) safeWrite(STATE_PATH, JSON.stringify(links.toPersist())); };
let persistTimer = null;
const persistSoon = () => { if (!persistTimer) persistTimer = setTimeout(() => { persistTimer = null; persistNow(); }, 3000); };
// every connected radio asks for a save each minute — one coalesced save at most every 30 s (big node lists are tens of MB)
let persistLazy = null;
links.on('persist', () => { if (!persistLazy) persistLazy = setTimeout(() => { persistLazy = null; persistNow(); }, 30000); });
links.on('state', (id, s) => { if (s === 'disconnected') persistNow(); });
links.on('ready', () => { if (links.autoClean()) persistSoon(); });
setInterval(() => { try { if (links.autoClean()) persistSoon(); } catch (_) {} }, 3600 * 1000);
setTimeout(() => { try { if (links.autoClean()) persistSoon(); } catch (_) {} }, 5000);

// DATA FOUNDATION: history capture (a packet heard by two radios is stored once)
const seenPk = new Map();       // from:id → { t, row, t0 } — later copies from other radios go to packet_rx
const insRx = db.prepare('INSERT INTO packet_rx (prow, src, tms, snr, rssi, noise, hops, mqtt) VALUES (?,?,?,?,?,?,?,?)');
const rxRow = (row, id, r) => { try { insRx.run(row, id, Date.now(), r.snr ?? null, r.rssi ?? null, r.noise ?? null, r.hops ?? null, r.viaMqtt ? 1 : 0); } catch (_) {} };
links.on('meshpacket', (id, r) => {
  const k = r.from + ':' + r.id;
  if (r.id && seenPk.has(k)) {
    const s0 = seenPk.get(k);
    if (s0.row && !s0.srcs.has(id) && Date.now() - s0.t < 120000) { s0.srcs.add(id); rxRow(s0.row, id, r); if (sseClients.size) sseSend({ pkrx: { rowid: s0.row, src: id, n: s0.srcs.size } }); }
    return;
  }
  const s0 = { t: Date.now(), row: null, srcs: new Set([id]) };
  if (r.id) { seenPk.set(k, s0); if (seenPk.size > 5000) { const cut = Date.now() - 600000; for (const [kk, v] of seenPk) if (v.t < cut) seenPk.delete(kk); } }
  let rowid = null;
  try {
    const res = insPacket.run(r.ts, id, r.id, r.from, r.to, r.port, r.hops, r.snr, r.rssi, r.noise, r.channel, r.size, r.text || null, r.viaMqtt ? 1 : 0, r.relay || 0,
      r.raw || null, r.hopStart || 0, r.hopLimit || 0, r.wantAck ? 1 : 0, r.pki ? 1 : 0, r.nextHop || 0, r.priority || 0, r.requestId || 0, r.replyId || 0, r.wantResponse ? 1 : 0);
    rowid = Number(res.lastInsertRowid);
    s0.row = rowid; rxRow(rowid, id, r);
  } catch (_) {}
  // live packet stream for the analyzer (light row, no payload)
  if (sseClients.size && rowid) sseSend({ pk: { rowid, ts: r.ts, src: id, id: r.id, pfrom: r.from, pto: r.to, port: r.port, hops: r.hops, snr: r.snr, rssi: r.rssi, noise: r.noise, channel: r.channel, size: r.size, text: r.text || null, via_mqtt: r.viaMqtt ? 1 : 0, pki: r.pki ? 1 : 0, want_ack: r.wantAck ? 1 : 0 } });
});
// TOPOLOGY: observed links "b heard a" — direct receptions and identified relays are throttled per pair
const insEdge = db.prepare('INSERT INTO edges (ts, a, b, snr, rssi, source, src) VALUES (?,?,?,?,?,?,?)');
const edgeSeen = new Map();
function addEdge(e, src, ts, throttleS) {
  if (!e.a || !e.b || e.a === e.b) return;
  const k = e.a + '>' + e.b + ':' + e.source;
  const now = Date.now();
  if (throttleS && edgeSeen.has(k) && now - edgeSeen.get(k) < throttleS * 1000) return;
  edgeSeen.set(k, now);
  if (edgeSeen.size > 20000) edgeSeen.clear();
  try { insEdge.run(ts || Math.floor(now / 1000), e.a >>> 0, e.b >>> 0, e.snr ?? null, e.rssi ?? null, e.source, src || null); } catch (_) {}
}
links.on('edges', (id, edges) => { for (const e of edges) addEdge(e, id, null, 0); });
// 3.9.3: the radio's own view also counts — every 5 min, nodes it hears directly (hopsAway 0, with SNR, heard in the last
// 2 h) become "direct" links to that radio. Older firmware gives no hop count per packet, so without this the map and
// the topology stayed almost empty on real networks.
function nodeDbEdges() {
  const now = Math.floor(Date.now() / 1000);
  for (const [id, l] of links.links) {
    if (!l.mesh.ready || !l.mesh.my) continue;
    const me = l.mesh.my.myNodeNum >>> 0;
    for (const n of links.nodes.values()) {
      if ((n.num >>> 0) === me || n.hopsAway !== 0 || n.snr == null || n.viaMqtt) continue;
      const t = n.heardBy && n.heardBy[id]; if (!t || now - t > 7200) continue;
      addEdge({ a: n.num >>> 0, b: me, snr: n.snr, rssi: n.rssi ?? null, source: 'direct' }, id, t, 1800);
    }
  }
}
setInterval(nodeDbEdges, 300000); setTimeout(nodeDbEdges, 45000);
links.on('meshpacket', (id, r) => {
  if (r.viaMqtt || r.rssi == null) return;
  const l = links.links.get(id);
  const me = l && l.mesh.my ? l.mesh.my.myNodeNum : null;
  if (!me || r.from === me) return;
  if (r.hops === 0) return addEdge({ a: r.from, b: me, snr: r.snr, rssi: r.rssi, source: 'direct' }, id, r.ts, 300);
  // hops > 0: the firmware gives only the last byte of the relaying node — use it when it matches exactly one recently heard node
  if (r.relay) {
    const cut = Math.floor(Date.now() / 1000) - 86400;
    const cand = [...links.nodes.values()].filter(n => (n.num & 0xff) === (r.relay & 0xff) && n.num !== me && (n.lastHeard || 0) > cut);
    if (cand.length === 1) addEdge({ a: cand[0].num, b: me, snr: r.snr, rssi: r.rssi, source: 'relay' }, id, r.ts, 300);
  }
});
const seenTele = new Map();
links.on('telelog', (id, r) => {
  const k = r.num + ':' + Math.floor(r.ts / 30);
  if (seenTele.has(k)) return; seenTele.set(k, 1); if (seenTele.size > 3000) seenTele.clear();
  try { insTele.run(r.ts, r.num, r.batt, r.volt, r.temp, r.hum, r.press, r.chutil, r.airutil, r.uptime, r.noise); } catch (_) {}
});
links.on('event', (id, ev) => { try { insEvent.run(ev.time, ev.type, '[' + id + '] ' + ev.text); } catch (_) {} });
links.on('devlog', (id, line) => { devlog.push({ t: Math.floor(Date.now() / 1000), link: id, line }); if (devlog.length > 200) devlog.shift(); });
links.on('serial-write', (id, buf) => { sseSend({ sw: buf.toString('base64'), link: id }); serialWrites++; lastSerialWriteAt = Date.now(); });
links.on('bridge-close', (id) => sseSend({ swClose: true, link: id }));
// UPDATE CHECK (3.5): only when an address is set in Settings; a plain GET of a small JSON {version, url, notes} — nothing is sent
const updateInfo = { checked: 0, available: false, version: null, url: null, notes: null, error: null };
const verNum = (v) => String(v || '').split('.').map(x => parseInt(x, 10) || 0).reduce((a, x, i) => a + x * Math.pow(1000, 2 - i), 0);
async function checkUpdate() {
  const u = String(settings.updateUrl || '').trim();
  if (!/^https?:\/\//i.test(u)) { Object.assign(updateInfo, { available: false, error: null }); return updateInfo; }
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
    const j = await r.json();
    Object.assign(updateInfo, { checked: Math.floor(Date.now() / 1000), version: String(j.version || ''), url: j.url ? String(j.url) : null, notes: j.notes ? String(j.notes).slice(0, 500) : null, error: null });
    updateInfo.available = verNum(updateInfo.version) > verNum(VERSION);
  } catch (e) { updateInfo.error = String(e.message || e); updateInfo.checked = Math.floor(Date.now() / 1000); }
  return updateInfo;
}
setTimeout(() => checkUpdate().catch(() => {}), 20000);
setInterval(() => checkUpdate().catch(() => {}), 12 * 3600 * 1000);
// ALARMS (3.2)
const alarms = new Alarms(db, links, () => settings);
const history = new History(db, links, () => settings, alarms);
const linkq = new LinkQuality(links, () => settings, alarms);
alarms.on((ev, a) => { if (ev === 'open') { try { insEvent.run(a.opened, 'alarm', (a.link ? '[' + a.link + '] ' : '') + a.text); } catch (_) {} } sseSend({ alarm: ev, a }); });

// LIVE BUS (SSE)
const sseClients = new Set();
function sseSend(obj) {
  const payload = 'data: ' + JSON.stringify(obj) + '\n\n';
  for (const c of sseClients) {
    // a stalled client (sleeping laptop, dead TCP) must not buffer every packet in memory
    if (c.res.writableLength > 1048576) { try { c.res.destroy(); } catch (_) {} sseClients.delete(c); continue; }
    try { c.res.write(payload); } catch (_) {}
  }
}
function sseBroadcast() {
  // cheap: no full snapshot (that walks every node) just for three fields
  const ls = [...links.links.values()];
  const state = ls.some(l => l.mesh.state === 'connected') ? 'connected' : ls.some(l => l.mesh.state === 'connecting') ? 'connecting' : 'disconnected';
  sseSend({ t: Math.floor(Date.now() / 1000), state, ready: ls.some(l => l.mesh.ready), nodes: links.nodes.size });
}
let sseTimer = null;
// ---------- 3.9.0: one MQTT broker as source "M" (receive; uplink below) ----------
const { MqttFeed, envelopeToPacket, packetToEnvelope, expandKey } = require('./mqtt');
const mqttCfg = () => settings.mqtt || {};
const mqttFeed = new MqttFeed(mqttCfg, (text) => links.mqttMesh.log('sys', text));
let mqttKeys = [];
const mqttRate = { t: 0, n: 0 };
function mqttApplyKeys() { mqttKeys = (mqttCfg().keys && mqttCfg().keys.length ? mqttCfg().keys : [{ name: '', psk: 'AQ==' }]).map(k => ({ name: k.name || '', key: expandKey(k.psk) })).filter(k => k.key); }
mqttApplyKeys();
mqttFeed.on('publish', (topic, payload) => {
  if (!/\/e\//.test(topic)) return;                                         // only the protobuf ("e") topics; json / map topics are skipped
  const sec = Math.floor(Date.now() / 1000);                                // a public broker can flood — at most 40 packets a second
  if (mqttRate.t !== sec) { mqttRate.t = sec; mqttRate.n = 0; } if (++mqttRate.n > 40) return;
  const p = envelopeToPacket(links.mqttMesh.root, payload, mqttKeys);
  if (!p || !p.from) return;
  if (p.gatewayId && ourGateways().has(p.gatewayId)) return;               // our own uplink coming back — not news
  mqttFeed.decoded += p.decoded ? 1 : 0;
  // the channel by name: the same channel on one of our Meshtastic radios → its index; otherwise the text stays out of the chat
  let idx = -1;
  for (const l of links.links.values()) { if (l.cfg.kind === 'meshcore') continue; for (const c of l.mesh.channels.values()) if (p.channelId && c.name === p.channelId) idx = c.index; else if (c.index === 0 && !c.name && p.channelId === presetChName(l.mesh)) idx = 0; }
  p.channel = idx >= 0 ? idx : 0; if (idx < 0) p.noChat = true;
  try { links.mqttMesh._handlePacket(p); } catch (_) {}
});
setTimeout(() => mqttFeed.start(), 1500);
// ---------- 3.9.1: MQTT uplink — packets our Meshtastic radios hear go to the broker (opt-in) ----------
// mode 'encrypted' (default) keeps the channel encryption (re-encrypted with the channel key, like a node with
// "encryption enabled"); 'decoded' sends plain packets by choice. Admin packets and MQTT-born packets are never sent.
// an unnamed primary channel is called after the preset on MQTT: LONG_FAST → LongFast, MEDIUM_FAST → MediumFast
function presetChName(mesh) { return String((mesh.lora && mesh.lora.presetName) || 'LONG_FAST').split('_').map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(''); }
const ourGateways = () => { const g = new Set(); for (const l of links.links.values()) if (l.mesh.my) g.add('!' + (l.mesh.my.myNodeNum >>> 0).toString(16).padStart(8, '0')); return g; };
const upRate = { t: 0, n: 0 }, upSeen = new Map();
const upSkip = { okmqtt: 0, pki: 0, toMe: 0, old: 0, admin: 0, rate: 0, nokey: 0, flag: 0, sent: 0 };   // why packets did not go up (shown in Settings)
links.on('mqttup', (id, p) => {
  const c = mqttCfg();
  if (!c.enabled || !c.uplink || mqttFeed.state !== 'connected') return;
  const l = links.links.get(id); if (!l || l.cfg.kind === 'meshcore' || !l.mesh.my) return;
  if (Array.isArray(c.uplinkLinks) && c.uplinkLinks.length && !c.uplinkLinks.includes(id)) return;   // 3.9.7: only the radios ticked in the MQTT tab
  if (p.decoded && (p.decoded.portnum === 6 || p.decoded.portnum === 35)) { upSkip.admin++; return; }    // ADMIN / reserved — never leave the radio
  if (p.viaMqtt || !l.mesh.ready) return;                                   // nothing from the config download / queue replay
  if (p.pkiEncrypted) { upSkip.pki++; return; }                                               // a private (PKI) DM — our radio decrypted it for us; never re-publish
  const myNum = l.mesh.my.myNodeNum >>> 0;
  if ((p.to >>> 0) === myNum) { upSkip.toMe++; return; }                                       // addressed to us — not for the broker
  if (p.decoded && (p.from >>> 0) !== myNum && !(p.decoded.bitfield & 1) && !c.uplinkIgnoreOk) { upSkip.okmqtt++; return; }   // the sender did not allow MQTT ("OK to MQTT" bit)
  if (p.rxTime && Math.floor(Date.now() / 1000) - p.rxTime > 120) { upSkip.old++; return; }    // old packets the radio replays
  const k = (p.from >>> 0) + ':' + (p.id >>> 0);                           // the same packet heard by two radios goes up once
  if (p.id && upSeen.has(k)) return; upSeen.set(k, Date.now()); if (upSeen.size > 3000) { const cut = Date.now() - 600000; for (const [kk, t] of upSeen) if (t < cut) upSeen.delete(kk); }
  const sec = Math.floor(Date.now() / 1000); if (upRate.t !== sec) { upRate.t = sec; upRate.n = 0; } if (++upRate.n > 10) { upSkip.rate++; return; }
  const ch = l.mesh.channels.get(p.channel | 0);
  if (p.decoded && c.uplinkFlagged && !(ch && ch.uplink)) { upSkip.flag++; return; }           // optional: only channels with "Uplink" on in the radio
  const chName = (ch && ch.name) || presetChName(l.mesh);
  const gw = '!' + (l.mesh.my.myNodeNum >>> 0).toString(16).padStart(8, '0');
  let env = null;
  try { env = packetToEnvelope(l.mesh.root, p, { chName, psk: l.mesh._psk && l.mesh._psk.get(p.channel | 0), gatewayId: gw, mode: c.uplinkMode === 'decoded' ? 'decoded' : 'encrypted' }); } catch (_) {}
  if (!env) { upSkip.nokey++; return; }
  const root = String(c.uplinkRoot || 'msh/EU_868').replace(/\/+$/, '');
  if (mqttFeed.publish(`${root}/2/e/${chName}/${gw}`, env)) upSkip.sent++;
});
function mqttPub() { const c = mqttCfg(); return { upSkip, uplinkIgnoreOk: !!c.uplinkIgnoreOk, insecure: !!c.insecure, uplink: !!c.uplink, uplinkMode: c.uplinkMode === 'decoded' ? 'decoded' : 'encrypted', uplinkFlagged: !!c.uplinkFlagged, uplinkRoot: c.uplinkRoot || 'msh/EU_868', uplinkLinks: Array.isArray(c.uplinkLinks) ? c.uplinkLinks : [], savedAt: c.savedAt || 0, enabled: !!c.enabled, host: c.host || '', port: c.port || '', tls: !!c.tls, user: c.user || '', passSet: !!c.pass, topic: c.topic || '', keys: (c.keys || []).map(k => ({ name: k.name || '', psk: k.psk === 'AQ==' ? 'AQ==' : (k.psk ? '••••' : '') })), status: mqttFeed.status() }; }

// ---------- 3.9.0: the simplest automation — "ping" autoreply (in development; everything else is for later versions) ----------
const pingSeen = new Map();
links.on('message', (id, msg) => {
  const ap = settings.autoPing || {};
  if (!ap.enabled || id === 'M' || !msg || msg.ack != null) return;
  const l = links.links.get(id); if (!l || !l.mesh.ready) return;
  if (Array.isArray(ap.links) && ap.links.length && !ap.links.includes(id)) return;    // 3.9.7: only the radios ticked in the Automation tab
  if (links.shared.isMine(msg.from) || (l.mesh.my && msg.from === l.mesh.my.myNodeNum)) return;
  if (Math.floor(Date.now() / 1000) - (msg.time || 0) > 120) return;          // old messages from the radio's queue
  const word = String(ap.word || 'ping').trim().toLowerCase();
  if (String(msg.text || '').trim().toLowerCase() !== word) return;
  const bc = (msg.to >>> 0) === 0xFFFFFFFF;
  // 3.9.7: where it listens — direct messages (dm, default on) and/or the ticked channel numbers (old setting "channels: true" = all channels)
  if (!bc && ap.dm === false) return;
  if (bc && !(ap.channels === true || (Array.isArray(ap.chList) && ap.chList.includes(msg.channel | 0)))) return;
  const key = bc ? 'b:' + msg.id + ':' + msg.from : id + ':' + msg.from, last = pingSeen.get(key) || 0;   // a broadcast heard by two radios is answered once
  if (Date.now() - last < 60000) return;                                   // at most once a minute per sender
  pingSeen.set(key, Date.now()); if (pingSeen.size > 500) pingSeen.clear();
  const n = links.nodes.get(msg.from >>> 0);
  const txt = String(ap.reply || 'pong 🏓 SNR {snr} dB · {hops} хопа').replace(/\{snr\}/g, msg.snr ?? '?').replace(/\{rssi\}/g, msg.rssi ?? '?').replace(/\{hops\}/g, msg.hops ?? '?').replace(/\{name\}/g, (n && (n.short || n.name)) || msg.fromName || '').slice(0, 150);
  let out = txt; while (Buffer.byteLength(out, 'utf8') > 140) out = out.slice(0, -1);   // the radio limits are bytes (Cyrillic = 2 bytes)
  setTimeout(() => { try { const ok = l.mesh.sendText(bc ? 0xFFFFFFFF : msg.from, msg.channel | 0, out); l.mesh.log('sys', `Автоотговор „${word}“ → ${(n && n.name) || msg.fromName || msg.from}: ${ok ? out : 'не можа да се изпрати'}`, msg.from); } catch (_) {} }, 1500);
});

links.on('changed', () => {
  if (!sseClients.size || sseTimer) return;
  sseTimer = setTimeout(() => { sseTimer = null; sseBroadcast(); }, 1000);
});

function safeWrite(p, data) {
  try { const tmp = p + '.tmp'; fs.writeFileSync(tmp, data); fs.renameSync(tmp, p); return true; } catch (_) { return false; }
}
function saveSettings(patch) { Object.assign(settings, patch); links.applyGlobals(); safeWrite(SETTINGS_PATH, JSON.stringify(settings, null, 2)); }
// MeshCore login passwords never go to the browser — only whether they are set
// 3.8.6: try MeshCore logins one after another: this node's saved password → the account that worked last time →
// every account in order → the common password → guest (empty). One request at a time; no answer at all → stop (the node is not reachable).
function loginCandidates(num) {
  const accs = settings.mcAccounts || [], out = [], seen = new Set();
  const add = (pass, account, label) => { pass = String(pass ?? ''); if (seen.has(pass)) return; seen.add(pass); out.push({ pass, account, label }); };
  const saved = (settings.mcPasswords || {})[num]; if (saved != null) add(saved, null, 'запазена за нода');
  const last = (settings.mcNodeAcc || {})[num]; const la = accs.find(a => a.id === last); if (la) add(la.pass, la.id, la.name);
  for (const a of accs) add(a.pass, a.id, a.name);
  if (settings.mcDefaultPass) add(settings.mcDefaultPass, null, 'обща парола');
  add('', 'guest', 'гост');
  return out;
}
const loginRuns = new Map();
const nowSec = () => Math.floor(Date.now() / 1000);
function loginChain(l, num, testAll) {
  const mesh = l.mesh, n = mesh.nodes.get(num);
  if (!n) return { ok: false, error: 'няма такъв контакт в радиото' };
  if (loginRuns.get(num)) return { ok: false, error: 'изчакай — пробите още текат' };
  const cands = loginCandidates(num), tests = [];
  loginRuns.set(num, true);
  (async () => {
    let gotIn = null;
    try {
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        const r = mesh.nodeRequest(num, 'mc_login', { password: c.pass, force: true });
        if (!r.ok) { tests.push({ name: c.label, res: 'err', detail: r.error }); break; }
        mesh._setReq(n, 'mc_login', { state: 'sent', detail: null, admin: null, try: i + 1, of: cands.length, trying: c.label, account: c.account, tests: tests.slice(), test: !!testAll, done: false });
        let st = null; const limit = Date.now() + 25000;
        while (Date.now() < limit) {
          await new Promise(ok => setTimeout(ok, 250));
          const q = n.req && n.req.mc_login;
          if (q && (q.state === 'ok' || q.state === 'err')) { st = q; break; }
        }
        // no answer: some firmware stays silent on a wrong password — go on, but two silent tries in a row = the node does not hear us
        if (!st) { tests.push({ name: c.label, res: 'timeout' }); if (tests.length >= 2 && tests[tests.length - 2].res === 'timeout') break; continue; }
        if (st.state === 'ok') { tests.push({ name: c.label, res: st.admin ? 'admin' : 'guest' }); if (!gotIn) gotIn = c; if (!testAll) break; }
        else if (st.detail === 'грешна парола') tests.push({ name: c.label, res: 'wrong' });
        else { tests.push({ name: c.label, res: 'err', detail: st.detail }); break; }        // the radio refused the command — stop
      }
    } catch (e) { tests.push({ name: '?', res: 'err', detail: e.message }); }
    loginRuns.delete(num);
    if (gotIn && gotIn.account) saveSettings({ mcNodeAcc: { ...(settings.mcNodeAcc || {}), [num]: gotIn.account } });
    const okT = tests.find(x => x.res === 'admin' || x.res === 'guest');
    if (okT) n.mcLogin = { t: nowSec(), admin: okT.res === 'admin', account: okT.name };
    mesh._setReq(n, 'mc_login', okT ? { state: 'ok', admin: okT.res === 'admin', tests, done: true, trying: null } : { state: 'err', detail: tests.length && tests[tests.length - 1].res === 'timeout' ? 'няма отговор от нода' : 'никой акаунт не влезе', tests, done: true, trying: null });
    mesh.log('sys', `Вход в ${n.name || num}: ${tests.map(x => x.name + ' — ' + ({ admin: 'админ', guest: 'гост', wrong: 'грешна', timeout: 'без отговор', err: 'грешка' })[x.res]).join(' · ')}.`, num);
  })();
  return { ok: true, chain: cands.length };
}
// passwords never leave the server — the browser gets only flags and the account names
const pubSettings = () => { const { mcPasswords, mcDefaultPass, mcAccounts, mcNodeAcc, mqtt, ...rest } = settings; return { ...rest, mqtt: mqttPub(), mcDefaultPassSet: !!mcDefaultPass, mcSavedPass: Object.keys(mcPasswords || {}).map(Number), mcAccounts: (mcAccounts || []).map(a => ({ id: a.id, name: a.name, empty: !a.pass })), mcNodeAcc: mcNodeAcc || {} }; };
const linkOf = (b, q) => links.pick((b && b.link) || (q && q.get('link')) || null);

// ---------- offline tiles ----------
const REGIONS = {
  'bg-quick': { bbox: [22.3, 41.1, 28.7, 44.4], zooms: [6, 7, 8, 9, 10, 11] },
  'bg-detail': { bbox: [22.3, 41.1, 28.7, 44.4], zooms: [6, 7, 8, 9, 10, 11, 12, 13] }
};
let tileJob = null;

function lonToX(lon, z) { return Math.floor((lon + 180) / 360 * (1 << z)); }
function latToY(lat, z) { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * (1 << z)); }
function tilePath(z, x, y) { return path.join(TILES, String(z), String(x), y + '.png'); }
// OSM and CARTO refuse bulk/cache downloads (they answer with an "access blocked" image) — use Esri, then OpenTopoMap
const PROVIDERS = [
  (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
  (z, x, y) => `https://${'abc'[(x + y) % 3]}.tile.opentopomap.org/${z}/${x}/${y}.png`
];
// md5 of known "blocked / no data" placeholder images — never cached
const BAD_MD5 = new Set(['502fc5f6793fad87dcf8ba3fa646c38f']);
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
function imgType(buf) {
  if (!buf || buf.length < 100) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  return null;
}
function goodTile(buf) { return !!imgType(buf) && !BAD_MD5.has(md5(buf)); }
function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'MeshEye/' + VERSION + ' (personal Meshtastic monitor)', Accept: 'image/png,image/jpeg,*/*' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      const ch = []; res.on('data', c => ch.push(c)); res.on('end', () => resolve(Buffer.concat(ch)));
    });
    req.on('error', reject); req.setTimeout(15000, () => req.destroy(new Error('timeout')));
  });
}
async function fetchTile(z, x, y) {
  for (const p of PROVIDERS) {
    try { const buf = await httpGet(p(z, x, y)); if (goodTile(buf)) return buf; } catch (_) {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('no tile provider succeeded');
}
function walkFiles(dir, cb) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop(); let es;
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of es) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full); else cb(full, e.name);
    }
  }
}
function purgeInvalidTiles() {
  let n = 0;
  walkFiles(TILES, (p, name) => {
    if (!name.endsWith('.png')) return;
    try { if (!goodTile(fs.readFileSync(p))) { fs.rmSync(p); n++; } } catch (_) {}
  });
  if (n) console.log('purged invalid tiles:', n);
  return n;
}
async function runTileDeploy(preset) {
  if (tileJob && tileJob.running) return 'busy';
  const region = REGIONS[preset]; if (!region) return 'unknown';
  fs.mkdirSync(TILES, { recursive: true });
  purgeInvalidTiles();
  const todo = [];
  for (const z of region.zooms) {
    const x0 = lonToX(region.bbox[0], z), x1 = lonToX(region.bbox[2], z);
    const y0 = latToY(region.bbox[3], z), y1 = latToY(region.bbox[1], z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (!fs.existsSync(tilePath(z, x, y))) todo.push([z, x, y]);
  }
  const job = { running: true, cancel: false, done: 0, total: todo.length, fail: 0, preset };
  tileJob = job;
  const queue = todo.slice();
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (queue.length && !job.cancel) {
      const [z, x, y] = queue.shift();
      for (let a = 0; a < 2; a++) {
        try {
          const buf = await fetchTile(z, x, y);
          const p = tilePath(z, x, y);
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, buf); job.done++; break;
        } catch (e) { if (a === 1) job.fail++; else await new Promise(r => setTimeout(r, 800)); }
      }
    }
  }));
  job.running = false;
  safeWrite(path.join(TILES, 'meta.json'), JSON.stringify({ deployedAt: Math.floor(Date.now() / 1000), preset: job.preset, done: job.done, fail: job.fail }));
  return 'done';
}
let tileStat = null;                                  // the tile folder scan is cached (the UI polls every 5 s)
function walkTiles(dir) {
  let count = 0, bytes = 0;
  walkFiles(dir, (full, name) => { if (name.endsWith('.png')) { count++; try { bytes += fs.statSync(full).size; } catch (_) {} } });
  return { count, bytes };
}
// clean the cache once at start (old versions stored "blocked" placeholder images)
setTimeout(() => { try { purgeInvalidTiles(); } catch (_) {} }, 2000);

// ---------- http helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json'
};

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req, limit = 1 << 20) {
  return new Promise((resolve) => {
    const ch = []; let n = 0;
    req.on('data', c => { n += c.length; if (n <= limit) ch.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(ch).toString('utf8') || '{}')); } catch (_) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
function inside(base, file) { return file === base || file.startsWith(base + path.sep); }
function sendFile(res, file, notFound) {
  fs.readFile(file, (err, data) => {
    if (err) { if (notFound) return notFound(); res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}
function serveStatic(req, res, urlPath) {
  let p = decodeURIComponent(urlPath);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!inside(PUBLIC, file)) { res.writeHead(403); res.end(); return; }
  sendFile(res, file);
}

// CSRF guard: the API has no login (LAN tool), so a random web page must not be able to POST to it.
// Browsers can only send application/json cross-origin after a CORS preflight, which we never allow.
// DNS rebinding: without a password, only answer to host names a LAN user can type (IP, bare name, .local/.lan…, this computer)
const os = require('os');
const HOST_OK = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\]|[a-z0-9-]+|[a-z0-9.-]+\.(local|lan|home|internal|localhost|home\.arpa))$/i;
function hostAllowed(req) {
  if (authOn()) return true;                                // with a password the attacker has no session cookie anyway
  const h = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
  if (!h || HOST_OK.test(h) || h === os.hostname().toLowerCase()) return true;
  const extra = String(settings.allowedHosts || process.env.ALLOWED_HOSTS || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
  return extra.includes(h);
}
function postAllowed(req) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.startsWith('application/json')) return false;
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) return false; } catch (_) { return false; } }
  return true;
}

// ---------- self-hosted official web client ----------
const CLIENT_DIR = path.join(DATA, 'client');
// 3.8.2: the official release build (GitHub: meshtastic/web → build.tar) — the same files the firmware serves; the crawler stays as a fallback
function untar(buf) {
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = require('zlib').gunzipSync(buf);
  const out = []; let o = 0, longName = null;
  while (o + 512 <= buf.length) {
    const h = buf.subarray(o, o + 512);
    if (h.every(b => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    let name = str(0, 100); const prefix = str(345, 500); if (prefix) name = prefix + '/' + name;
    const size = parseInt(str(124, 136).trim() || '0', 8) || 0, type = String.fromCharCode(h[156] || 48);
    const data = buf.subarray(o + 512, o + 512 + size);
    o += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = data.toString('utf8').replace(/\0.*$/s, ''); continue; }
    if (longName) { name = longName; longName = null; }
    if (type === '0' || type === '\0' || type === '7') out.push({ name: name.replace(/^\.\//, ''), data });
  }
  return out;
}
// Node's fetch ignores the Windows certificate store and the system proxy (antivirus HTTPS scanning, company proxy) —
// when it fails, the system curl (built into Windows 10+, macOS, Linux) is tried; it uses the OS certificates and proxy settings
async function download(url) {
  let e1;
  try { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); }
  catch (e) { e1 = e; }
  const tmp = path.join(os.tmpdir(), 'mesheye-dl-' + process.pid + '-' + Date.now());
  const exe = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'curl.exe') : 'curl';
  const r = require('child_process').spawnSync(exe, ['-fsSL', '--max-time', '120', '-o', tmp, url], { windowsHide: true, timeout: 130000 });
  try {
    if (r.status === 0 && fs.existsSync(tmp)) return fs.readFileSync(tmp);
    const why = (e1 && ((e1.cause && (e1.cause.code || e1.cause.message)) || e1.message)) || 'fetch';
    throw new Error('download failed: ' + why + (r.error ? ' · curl: ' + r.error.code : r.status != null ? ' · curl exit ' + r.status + ' ' + String(r.stderr || '').trim().slice(0, 120) : ''));
  } finally { try { fs.unlinkSync(tmp); } catch (_) {} }
}
async function deployFromRelease() {
  const urls = ['https://github.com/meshtastic/web/releases/latest/download/build.tar', 'https://github.com/meshtastic/web/releases/latest/download/build.tar.gz'];
  let buf = null, err = null;
  for (const u of urls) { try { buf = await download(u); break; } catch (e) { err = e; } }
  if (!buf) throw err || new Error('no release');
  let files = untar(buf);
  if (!files.length) throw new Error('empty archive');
  // a common top folder (build/, dist/) is dropped
  const top = files[0].name.split('/')[0];
  if (files.every(f => f.name.startsWith(top + '/'))) files = files.map(f => ({ ...f, name: f.name.slice(top.length + 1) }));
  const zlib = require('zlib'), have = new Set(files.map(f => f.name));
  // every top-level file or folder of the build ("/chirpy.svg", "/i18n/…", "/devices/…") is referenced from "/" — point them at /client/
  const tops = [...new Set(files.map(f => f.name.replace(/\.gz$/, '').split('/')[0]).filter(Boolean).concat(['assets', 'fonts', 'icons', 'i18n']))];
  const rootRef = new RegExp('(["\'(`])/(' + tops.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?=[/"\'`)?#])', 'g');
  try { fs.rmSync(CLIENT_DIR, { recursive: true, force: true }); } catch (_) {}
  fs.mkdirSync(CLIENT_DIR, { recursive: true });
  let n = 0;
  for (const f of files) {
    let name = f.name, data = f.data;
    if (!name || name.endsWith('/')) continue;
    if (name.endsWith('.gz') && !have.has(name.slice(0, -3))) { try { data = zlib.gunzipSync(data); name = name.slice(0, -3); } catch (_) {} }
    const p = path.normalize(path.join(CLIENT_DIR, name));
    if (!inside(CLIENT_DIR, p)) continue;
    // the build expects to live at "/" — it is served from /client/
    if (/\.(html|js|css|webmanifest)$/.test(name)) data = Buffer.from(data.toString('utf8').replace(rootRef, '$1/client/$2').replace(/(src|href)="\/(?!\/|client\/)/g, '$1="/client/'));
    // its service worker would register for "/" (MeshEye's own pages) — the local copy runs without it
    if (name === 'registerSW.js') data = Buffer.from('/* service worker disabled in the local copy */\n');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, data); n++;
  }
  if (!fs.existsSync(path.join(CLIENT_DIR, 'index.html'))) throw new Error('no index.html in the release');
  return { files: n, failed: 0, refs: n, from: 'release' };
}
async function deployOfficialClient() {
  let relErr;
  try { return await deployFromRelease(); } catch (e) { relErr = e; console.log('[client] release build failed (' + (e.message || e) + ') — trying the hosted site'); }
  fs.mkdirSync(CLIENT_DIR, { recursive: true });
  let html;
  try { const res = await fetch('https://client.meshtastic.org/'); if (!res.ok) throw new Error('HTTP ' + res.status); html = await res.text(); }
  catch (e) { throw new Error('GitHub: ' + (relErr && relErr.message) + ' | client.meshtastic.org: ' + ((e.cause && e.cause.code) || e.message)); }
  const fetches = new Set();
  let okc = 0, failc = 0;
  const saved = new Set();
  const extOk = (u) => /\.(js|css|png|svg|ico|woff2?|json|webp|webmanifest|txt)($|\?)/.test(u.split('?')[0]);
  const abs = (ref) => ref.startsWith('http') ? ref : (ref.startsWith('//') ? 'https:' + ref : 'https://client.meshtastic.org/' + ref.replace(/^\//, '').replace(/^\.\//, '').replace(/^client\//, ''));
  async function grab(ref) {
    const url = abs(ref);
    if (!url.startsWith('https://client.meshtastic.org/') || fetches.has(url) || !extOk(url)) return null;
    fetches.add(url);
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      const rel = url.replace(/^https:\/\/client\.meshtastic\.org\//, '').split('?')[0];
      const p = path.normalize(path.join(CLIENT_DIR, rel));
      if (!inside(CLIENT_DIR, p)) throw new Error('bad path');
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, buf);
      saved.add(rel); okc++;
      return buf.toString('utf8');
    } catch (_) { failc++; return null; }
  }
  // the hosted page loads a cookie banner from a CDN — not wanted offline
  html = html.replace(/<script[^>]+cdn-cookieyes\.com[^>]*><\/script>/g, '');
  const htmlRefs = [...new Set([...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]))];
  for (const ref of htmlRefs) await grab(ref);
  for (let pass = 0; pass < 3; pass++) {
    const before = saved.size;
    const files = [];
    walkFiles(CLIENT_DIR, (f, name) => { if (name.endsWith('.js') || name.endsWith('.css')) files.push(f); });
    for (const f of files) {
      const body = fs.readFileSync(f, 'utf8');
      const relRefs = [...new Set([...body.matchAll(/["'`]((?:\.\/|\/)?(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|css|woff2?|svg|png|json))["'`]/g)].map(m => m[1].replace(/^\.?\//, '')))];
      for (const m of body.matchAll(/url\(\s*([^)'"\s]+)\s*\)/g)) if (!/^data:/.test(m[1])) relRefs.push(m[1].replace(/^\.?\//, ''));
      for (const rr of relRefs) await grab(rr);
    }
    if (saved.size === before) break;
  }
  const LANGS = ['bg', 'de', 'en', 'fi', 'fr', 'ru', 'sv', 'uk'];
  const NSS = ['ui', 'nodes', 'channels', 'connections', 'dialog', 'messages', 'translation', 'common', 'config', 'map', 'moduleConfig', 'deviceConfig'];
  for (const lng of LANGS) for (const ns of NSS) await grab('i18n/locales/' + lng + '/' + ns + '.json');
  html = html.replace(/(src|href)="\/(?!\/|client\/)/g, '$1="/client/');
  fs.writeFileSync(path.join(CLIENT_DIR, 'index.html'), html);
  if (!okc) throw new Error('nothing could be downloaded from client.meshtastic.org');
  return { files: okc, failed: failc, refs: fetches.size, from: 'site' };
}
function countFiles(dir) { let n = 0; walkFiles(dir, () => n++); return n; }

// ---------- optional password (off by default; LAN tool) ----------
// stored apart from settings.json so /api/snapshot can never leak it
const AUTH_PATH = path.join(DATA, 'auth.json');
let auth = { hash: '', salt: '', localNoPass: true };
try { auth = { ...auth, ...JSON.parse(fs.readFileSync(AUTH_PATH, 'utf8')) }; } catch (_) {}
const sessions = new Map();
const loginFails = new Map();                     // ip → { n, t } — 5 wrong passwords → wait a minute                       // token → expiry (ms); a restart asks for the password again
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
// behind a reverse proxy on the same computer every visitor looks local — a forwarded request is never "local"
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'] && !req.headers.forwarded;
const cookieTok = (req) => { const m = /(?:^|;\s*)me_s=([a-f0-9]{48})/.exec(req.headers.cookie || ''); return m ? m[1] : null; };
// 3.9.3: user accounts for access from other computers — name + password, role "admin" (everything) or "viewer"
// (looks, cannot change anything). The older single password still works as user "admin". Sessions: token → { exp, user, role }.
if (!Array.isArray(auth.users)) auth.users = [];
const authOn = () => !!auth.hash || auth.users.length > 0;
function who(req) {
  if (!authOn()) return { user: 'local', role: 'admin' };
  if (auth.localNoPass && isLocal(req)) return { user: 'local', role: 'admin' };
  const t = cookieTok(req), e = t && sessions.get(t);
  return e && e.exp > Date.now() ? { user: e.user, role: e.role } : null;
}
function authed(req) { return !!who(req); }
const pwOk = (pw, salt, hash) => { try { const a = Buffer.from(hashPw(pw || '', salt), 'hex'), b = Buffer.from(hash || '', 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch (_) { return false; } };
const saveAuth = () => safeWrite(AUTH_PATH, JSON.stringify(auth, null, 2));

async function authRoutes(req, res, u) {
  if (u === '/api/auth' && req.method === 'GET') { const w = who(req); return json(res, 200, { enabled: authOn(), ok: !!w, user: w && w.user, role: w && w.role, users: auth.users.length, legacy: !!auth.hash, local: isLocal(req), localNoPass: !!auth.localNoPass }), true; }
  if (u === '/api/auth/login' && req.method === 'POST') {
    const ip = req.socket.remoteAddress || '', lf = loginFails.get(ip);
    if (lf && lf.n >= 5 && Date.now() - lf.t < 60000) return json(res, 429, { error: 'твърде много опити — изчакай минута' }), true;
    const b = await readBody(req);
    const name = String(b.user || '').trim().toLowerCase();
    let hit = null;
    const acc = auth.users.find(x => x.name.toLowerCase() === (name || 'admin'));
    if (acc && pwOk(b.password, acc.salt, acc.hash)) hit = { user: acc.name, role: acc.role === 'viewer' ? 'viewer' : 'admin' };
    else if ((!name || name === 'admin') && auth.hash && pwOk(b.password, auth.salt, auth.hash)) hit = { user: 'admin', role: 'admin' };
    if (!hit) { loginFails.set(ip, { n: (lf && Date.now() - lf.t < 60000 ? lf.n : 0) + 1, t: Date.now() }); if (loginFails.size > 1000) loginFails.clear(); await new Promise(r => setTimeout(r, 600)); return json(res, 401, { error: 'грешно име или парола' }), true; }
    loginFails.delete(ip);
    for (const [k, e] of sessions) if (e.exp < Date.now()) sessions.delete(k);
    const tok = crypto.randomBytes(24).toString('hex');
    sessions.set(tok, { exp: Date.now() + 30 * 86400000, ...hit });
    res.setHeader('Set-Cookie', `me_s=${tok}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${30 * 86400}`);
    return json(res, 200, { ok: true, ...hit }), true;
  }
  if (u === '/api/auth/logout' && req.method === 'POST') {
    const t = cookieTok(req); if (t) sessions.delete(t);
    res.setHeader('Set-Cookie', 'me_s=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    return json(res, 200, { ok: true }), true;
  }
  const w = who(req);
  if ((u === '/api/auth/password' || u.startsWith('/api/auth/users')) && (!w || w.role !== 'admin')) return json(res, w ? 403 : 401, { error: w ? 'само за администратор' : 'нужен е вход' }), true;
  if (u === '/api/auth/password' && req.method === 'POST') {
    const b = await readBody(req);
    const pw = String(b.password || '');
    if (pw && pw.length < 4) return json(res, 400, { error: 'паролата е поне 4 знака' }), true;
    if (pw) { auth.salt = crypto.randomBytes(16).toString('hex'); auth.hash = hashPw(pw, auth.salt); sessions.clear(); }
    else if (b.clear) { auth.hash = ''; auth.salt = ''; sessions.clear(); }
    if (b.localNoPass != null) auth.localNoPass = !!b.localNoPass;
    saveAuth();
    return json(res, 200, { ok: true, enabled: authOn(), localNoPass: auth.localNoPass }), true;
  }
  if (u === '/api/auth/users' && req.method === 'GET') return json(res, 200, auth.users.map(x => ({ name: x.name, role: x.role }))), true;
  if (u === '/api/auth/users' && req.method === 'POST') {
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 32), pw = String(b.password || '');
    const i = auth.users.findIndex(x => x.name.toLowerCase() === name.toLowerCase());
    const before = JSON.stringify(auth.users), kill = [];
    if (b.action === 'add' || b.action === 'password') {
      if (!/^[\p{L}\p{N}_.\-]{2,32}$/u.test(name)) return json(res, 400, { error: 'име: 2–32 букви, цифри, _ . -' }), true;
      if (pw.length < 4) return json(res, 400, { error: 'паролата е поне 4 знака' }), true;
      if (b.action === 'add' && i >= 0) return json(res, 400, { error: 'има такъв потребител' }), true;
      if (b.action === 'password' && i < 0) return json(res, 404, { error: 'няма такъв потребител' }), true;
      if (auth.users.length >= 16 && i < 0) return json(res, 400, { error: 'най-много 16 потребителя' }), true;
      const salt = crypto.randomBytes(16).toString('hex'), rec = { name, salt, hash: hashPw(pw, salt), role: b.role === 'viewer' ? 'viewer' : (i >= 0 ? auth.users[i].role : 'admin') };
      if (i >= 0) auth.users[i] = rec; else auth.users.push(rec);
      kill.push(name);
    } else if (b.action === 'role') {
      if (i < 0) return json(res, 404, { error: 'няма такъв потребител' }), true;
      auth.users[i].role = b.role === 'viewer' ? 'viewer' : 'admin';
      for (const [k, e] of sessions) if (e.user === auth.users[i].name) e.role = auth.users[i].role;
    } else if (b.action === 'remove') {
      if (i < 0) return json(res, 404, { error: 'няма такъв потребител' }), true;
      auth.users.splice(i, 1); kill.push(name);
    } else return json(res, 400, { error: 'непознато действие' }), true;
    // never lock everyone out: with accounts on, at least one admin must stay (or the old single password)
    if (auth.users.length && !auth.hash && !auth.users.some(x => x.role === 'admin')) { auth.users = JSON.parse(before); return json(res, 400, { error: 'трябва да остане поне един администратор' }), true; }
    for (const [k, e] of sessions) if (kill.some(n => n.toLowerCase() === String(e.user).toLowerCase())) sessions.delete(k);   // only after the change is accepted
    saveAuth();
    return json(res, 200, auth.users.map(x => ({ name: x.name, role: x.role }))), true;
  }
  return false;
}

// ---------- external API v1 (3.6): read only, one token ----------
// the token itself is shown once; only its SHA-256 is kept (auth.json, never in /api/snapshot)
const okPosS = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6);
const elevCache = new Map();
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
function apiTokenOk(req, q) {
  if (!auth.apiTokenHash) return false;
  const h = req.headers.authorization || '';
  const tok = (/^Bearer\s+(.+)$/i.exec(h) || [])[1] || req.headers['x-api-key'] || q.get('token') || '';
  if (!tok) return false;
  const a = Buffer.from(sha(tok), 'hex'), b = Buffer.from(auth.apiTokenHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function apiV1(req, res, u, q) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, X-API-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method !== 'GET') return json(res, 405, { error: 'read only API — GET only' });
  if (u === '/api/v1/health' || u === '/api/v1' || u === '/api/v1/') return json(res, 200, { ok: true, app: 'MeshEye', version: VERSION, api: 1, token: !!auth.apiTokenHash });
  if (!apiTokenOk(req, q)) return json(res, auth.apiTokenHash ? 401 : 403, { error: auth.apiTokenHash ? 'invalid or missing token' : 'the API is off — create a token in Settings → API' });
  auth.apiUsed = Math.floor(Date.now() / 1000); auth.apiCount = (auth.apiCount || 0) + 1;
  const sn = links.snapshot();
  const node = (n) => ({ num: n.num, id: '!' + (n.num >>> 0).toString(16).padStart(8, '0'), name: n.name, short: n.short, net: n.net, role: n.roleText, hw: n.hwModel || null,
    online: n.online, lastHeard: n.lastHeard, snr: n.snr ?? null, rssi: n.rssi ?? null, noise: n.noise ?? null, reserve: history.reserveOf(n.snr, n.via), hops: n.hopsAway,
    batt: n.batt ?? null, volt: n.volt ?? null, lat: n.lat ?? null, lon: n.lon ?? null, heardBy: n.heardBy || {}, group: n.group || null, isMe: !!n.isMe });
  if (u === '/api/v1/nodes') return json(res, 200, sn.nodes.map(node));
  let m = u.match(/^\/api\/v1\/nodes\/(!?[0-9a-fA-F]+)$/);
  if (m) {
    const num = m[1].startsWith('!') ? parseInt(m[1].slice(1), 16) >>> 0 : +m[1] >>> 0;
    const n = sn.nodes.find(x => x.num === num);
    return n ? json(res, 200, node(n)) : json(res, 404, { error: 'no such node' });
  }
  if (u === '/api/v1/messages') {
    const since = +q.get('since') || 0, lim = Math.min(1000, +q.get('limit') || 200);
    return json(res, 200, sn.messages.filter(x => x.time > since).slice(-lim).map(x => ({ id: x.id, time: x.time, from: x.from, to: x.to, channel: x.channel, net: x.net || 'mt', radio: x.link, text: x.text, snr: x.snr ?? null, rssi: x.rssi ?? null, hops: x.hops ?? null, ack: x.ack || null, author: x.author || x.fromName || null })));
  }
  if (u === '/api/v1/packets') {
    const since = +q.get('since') || 0, lim = Math.min(1000, +q.get('limit') || 200);
    const rows = db.prepare('SELECT rowid, ts, src, id, pfrom, pto, port, hops, snr, rssi, noise, channel, size, text, via_mqtt FROM packets WHERE rowid > ? ORDER BY rowid LIMIT ?').all(since, lim);
    const mc = links.any();
    return json(res, 200, { packets: rows.map(r => ({ ...r, type: mc.portName(r.port) })), next_since: rows.length ? rows[rows.length - 1].rowid : since });
  }
  if (u === '/api/v1/alarms') return json(res, 200, alarms.list({ closed: q.get('all') === '1', limit: 300 }));
  if (u === '/api/v1/health/net') return json(res, 200, history.health());
  if (u === '/api/v1/radios') return json(res, 200, sn.links.map(l => ({ id: l.id, kind: l.kind, label: l.label, state: l.state, ready: l.ready, node: l.node, lora: l.lora })));
  return json(res, 404, { error: 'unknown endpoint', endpoints: ['/api/v1/health', '/api/v1/nodes', '/api/v1/nodes/{num|!id}', '/api/v1/messages?since=', '/api/v1/packets?since=&limit=', '/api/v1/alarms', '/api/v1/health/net', '/api/v1/radios'] });
}

// ---------- discovery ----------
const disc = require('./discover');
// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  const full = req.url || '/';
  const u = full.split('?')[0];
  const q = new URL('http://x' + full).searchParams;
  try {
    if (!hostAllowed(req)) { res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Unknown host name. Add it in settings.json → "allowedHosts" or set a password.'); }
    if (u.startsWith('/api/v1/') || u === '/api/v1') return apiV1(req, res, u, q);
    if (req.method === 'POST' && u.startsWith('/api/') && !postAllowed(req)) return json(res, 403, { error: 'forbidden (cross-site request)' });
    if (u.startsWith('/api/auth')) { if (await authRoutes(req, res, u)) return; }
    if (u.startsWith('/api/') && u !== '/api/health' && !authed(req)) return json(res, 401, { error: 'нужен е вход', auth: true });
    // 3.9.3: a "viewer" account only looks — no changes, no backup download (it holds the passwords)
    if (u.startsWith('/api/') && !u.startsWith('/api/auth')) { const w0 = who(req); if (w0 && w0.role === 'viewer' && (req.method !== 'GET' || u === '/api/backup')) return json(res, 403, { error: 'само за четене (потребител „наблюдател“)' }); }

    if (u === '/api/health') { const sn = links.snapshot(); return json(res, 200, { ok: true, app: 'MeshEye / Окото на Меша', version: VERSION, state: sn.state, ready: sn.ready, links: sn.links.length }); }
    if (u === '/api/snapshot') {
      const sn = links.snapshot();
      const act = links.pick().cfg;
      // "settings" keeps the old flat shape (active radio) for older UI code
      for (const n of sn.nodes) n.reserve = history.reserveOf(n.snr, n.via);
      const lq = linkq.info(); for (const l of sn.links) l.ipq = lq[l.id] || null;
      return json(res, 200, { ...sn, update: updateInfo.available ? updateInfo : null, alarms: alarms.summary(), settings: { ...pubSettings(), host: act.host, port: act.port, transport: act.transport, serialPath: act.serialPath, autoConnect: act.autoConnect }, version: VERSION, connectedSince: links.pick().mesh.startedAt, deploying: !!(tileJob && tileJob.running) });
    }
    if (u === '/api/enums') return json(res, 200, links.any().enumsForUi());
    if (u === '/api/backup' && req.method === 'GET') {
      persistNow();
      const tmp = path.join(DATA, 'backup-tmp.db');
      try { fs.rmSync(tmp, { force: true }); db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); } catch (e) { return json(res, 500, { error: 'базата не се копира: ' + e.message }); }
      const files = [{ name: 'manifest.json', data: JSON.stringify({ app: 'MeshEye', kind: 'backup', version: VERSION, created: new Date().toISOString(), files: BACKUP_FILES }, null, 2) }];
      for (const f of BACKUP_FILES) {
        const p = f === 'mesheye.db' ? tmp : path.join(DATA, f);
        if (fs.existsSync(p)) files.push({ name: f, data: fs.readFileSync(p) });
      }
      for (const l of links.links.values()) { try { if (l.mesh.radioCfg && Object.keys(l.mesh.radioCfg.config).length) files.push({ name: 'radio-' + (l.cfg && l.cfg.id || l.mesh.linkId) + '.json', data: JSON.stringify(l.mesh.exportConfig(), null, 2) }); } catch (_) {} }
      fs.rmSync(tmp, { force: true });
      const zip = makeZip(files);
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      const name = `mesheye-backup_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.zip`;
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': zip.length, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
      return res.end(zip);
    }
    if (u === '/api/restore' && req.method === 'POST') {
      const b = await readBody(req, 600 * 1024 * 1024);
      let files;
      try { files = readZip(Buffer.from(String(b.data || ''), 'base64')); } catch (e) { return json(res, 400, { error: e.message }); }
      let man = null; try { man = JSON.parse(files['manifest.json'].toString('utf8')); } catch (_) {}
      if (!man || man.app !== 'MeshEye' || man.kind !== 'backup') return json(res, 400, { error: 'това не е архив на MeshEye' });
      if (files['mesheye.db'] && files['mesheye.db'].subarray(0, 15).toString() !== 'SQLite format 3') return json(res, 400, { error: 'базата в архива е повредена' });
      for (const f of ['settings.json', 'meshstate.json', 'auth.json']) if (files[f]) { try { JSON.parse(files[f].toString('utf8')); } catch (_) { return json(res, 400, { error: f + ' в архива е повреден' }); } }
      fs.rmSync(RESTORE_DIR, { recursive: true, force: true });
      fs.mkdirSync(RESTORE_DIR, { recursive: true });
      const restored = [];
      for (const f of BACKUP_FILES) if (files[f]) { fs.writeFileSync(path.join(RESTORE_DIR, f), files[f]); restored.push(f); }
      fs.writeFileSync(path.join(RESTORE_DIR, 'manifest.json'), JSON.stringify(man));
      const docker = !!process.env.MESHEYE_DOCKER;
      json(res, 200, { ok: true, version: man.version, created: man.created, files: restored, autoRestart: docker });
      if (docker) setTimeout(() => process.exit(0), 800);   // the container restarts and applies it
      return;
    }
    if (u === '/api/radio/export' && req.method === 'GET') {
      const l = linkOf(null, q);
      const d = l.mesh.exportConfig();
      if (!Object.keys(d.config || {}).length) return json(res, 409, { error: 'конфигурацията на радиото още не е прочетена' });
      const nm = (d.owner && (d.owner.shortName || d.owner.longName) || l.cfg.id).replace(/[^\w\-]+/g, '_');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="radio-${nm}-${new Date().toISOString().slice(0, 10)}.json"` });
      return res.end(JSON.stringify(d, null, 2));
    }
    if (u === '/api/radio/import' && req.method === 'POST') {
      const b = await readBody(req, 4 * 1024 * 1024);
      try { return json(res, 200, { ok: true, ...(await linkOf(b).mesh.importConfig(b.data, b.parts || {})) }); }
      catch (e) { return json(res, 400, { error: String(e.message || e) }); }
    }
    if (u === '/api/radio/channel-url' && req.method === 'GET') {
      try { return json(res, 200, { url: linkOf(null, q).mesh.channelUrl() }); } catch (e) { return json(res, 409, { error: e.message }); }
    }
    if (u === '/api/radio/channel-url/decode' && req.method === 'POST') {
      const b = await readBody(req);
      try { return json(res, 200, links.any().decodeChannelUrl(b.url)); } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (u === '/api/radio/channel-url/apply' && req.method === 'POST') {
      const b = await readBody(req);
      try { const m = linkOf(b).mesh; return json(res, 200, { ok: true, ...(await m.applyChannelSet(m.decodeChannelUrl(b.url), b.mode === 'add' ? 'add' : 'replace')) }); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (u === '/api/radio/schema') { if (!RADIO_SCHEMA) RADIO_SCHEMA = buildRadioSchema(links.any().root); return json(res, 200, RADIO_SCHEMA); }
    if (u === '/api/radio' && req.method === 'GET') {
      const l = linkOf(null, q);
      return json(res, 200, { link: links.linkInfo(l), state: l.mesh.state, ready: !!l.mesh.ready, cfg: l.mesh.radioConfig() });
    }
    if (u === '/api/links' && req.method === 'GET') return json(res, 200, links.snapshot().links);
    if (u === '/api/links' && req.method === 'POST') {
      const b = await readBody(req);
      try { const c = links.saveLink(b); return json(res, 200, c); } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (u === '/api/links/remove' && req.method === 'POST') { const b = await readBody(req); return json(res, 200, { ok: links.removeLink(b.link || b.id) }); }
    if (u === '/api/nodes/group' && req.method === 'POST') {
      const b = await readBody(req);
      links.setGroup(Array.isArray(b.nums) ? b.nums : [], b.group); persistSoon();
      return json(res, 200, { ok: true });
    }
    if (u === '/api/mqtt' && req.method === 'GET') return json(res, 200, mqttPub());
    if (u === '/api/mqtt' && req.method === 'POST') {
      const b = await readBody(req), c = { ...(settings.mqtt || {}) };
      if ('enabled' in b) c.enabled = !!b.enabled;
      if ('host' in b) c.host = String(b.host || '').trim().replace(/^mqtts?:\/\//i, '').replace(/[\/\s].*$/, '').slice(0, 120);
      if ('port' in b) c.port = Math.min(65535, Math.max(0, +b.port || 0)) || '';
      if ('tls' in b) c.tls = !!b.tls;
      if ('user' in b) c.user = String(b.user || '').slice(0, 80);
      if (b.pass != null && b.pass !== '') c.pass = String(b.pass).slice(0, 120);
      if (b.clearPass) c.pass = '';
      if ('topic' in b) c.topic = String(b.topic || '').trim().slice(0, 300);
      if ('uplink' in b) c.uplink = !!b.uplink;
      if ('uplinkMode' in b) c.uplinkMode = b.uplinkMode === 'decoded' ? 'decoded' : 'encrypted';
      if ('uplinkFlagged' in b) c.uplinkFlagged = !!b.uplinkFlagged;
      if ('uplinkIgnoreOk' in b) c.uplinkIgnoreOk = !!b.uplinkIgnoreOk;
      if ('uplinkRoot' in b) c.uplinkRoot = String(b.uplinkRoot || '').trim().replace(/[#+\s]/g, '').replace(/\/+$/, '').slice(0, 80) || 'msh/EU_868';
      // a masked key ("••••") keeps the stored one at the same position
      if (Array.isArray(b.keys)) c.keys = b.keys.slice(0, 8).map((k, i) => ({ name: String(k.name || '').slice(0, 24), psk: k.psk === '••••' ? (((c.keys || [])[i] || {}).psk || '') : String(k.psk || '').trim().slice(0, 64) })).filter(k => k.psk);
      if ('insecure' in b) c.insecure = !!b.insecure;
      if (Array.isArray(b.uplinkLinks)) c.uplinkLinks = b.uplinkLinks.filter(x => /^[A-D]$/.test(x));
      c.savedAt = Math.floor(Date.now() / 1000);
      saveSettings({ mqtt: c }); mqttApplyKeys(); upSeen.clear(); mqttFeed.start();
      return json(res, 200, mqttPub());
    }
    if (u === '/api/autoping' && req.method === 'POST') {
      const b = await readBody(req);
      const o = settings.autoPing || {};                                    // only the fields that were sent change
      const pick = (k, f) => (k in b ? f(b[k]) : o[k]);
      saveSettings({ autoPing: { enabled: 'enabled' in b ? !!b.enabled : !!o.enabled, word: String(('word' in b ? b.word : o.word) || 'ping').trim().slice(0, 20) || 'ping',
        reply: String(('reply' in b ? b.reply : o.reply) || '').slice(0, 150) || 'pong 🏓 SNR {snr} dB · {hops} хопа',
        channels: 'chList' in b ? false : ('channels' in b ? !!b.channels : !!o.channels),
        chList: pick('chList', v => (Array.isArray(v) ? v.map(Number).filter(n => n >= 0 && n <= 7) : [])) || [],
        dm: 'dm' in b ? b.dm !== false : o.dm !== false,
        links: pick('links', v => (Array.isArray(v) ? v.filter(x => /^[A-D]$/.test(x)) : [])) || [],
        savedAt: Math.floor(Date.now() / 1000) } });
      return json(res, 200, pubSettings());
    }
    // 3.8.6: MeshCore login accounts (name + password; the passwords stay on the server)
    if (u === '/api/mc/accounts' && req.method === 'POST') {
      const b = await readBody(req);
      let accs = (settings.mcAccounts || []).slice();
      const name = String(b.name || '').trim().slice(0, 32);
      if (b.action === 'add') {
        if (!name) return json(res, 400, { error: 'дай име на акаунта' });
        if (accs.length >= 8) return json(res, 400, { error: 'най-много 8 акаунта' });
        if (accs.some(a => a.name.toLowerCase() === name.toLowerCase())) return json(res, 400, { error: 'има акаунт с това име' });
        accs.push({ id: crypto.randomBytes(4).toString('hex'), name, pass: String(b.password || '').slice(0, 15) });
      } else if (b.action === 'remove') accs = accs.filter(a => a.id !== b.id);
      else if (b.action === 'update') { const a = accs.find(x => x.id === b.id); if (!a) return json(res, 404, { error: 'няма такъв акаунт' }); if (name) a.name = name; if (b.password != null && b.password !== '') a.pass = String(b.password).slice(0, 15); if (b.clearPass) a.pass = ''; }
      else if (b.action === 'move') { const i = accs.findIndex(x => x.id === b.id), j = i + (b.dir < 0 ? -1 : 1); if (i >= 0 && j >= 0 && j < accs.length) [accs[i], accs[j]] = [accs[j], accs[i]]; }
      else return json(res, 400, { error: 'непознато действие' });
      const na = { ...(settings.mcNodeAcc || {}) }; for (const k of Object.keys(na)) if (na[k] !== 'guest' && !accs.some(a => a.id === na[k])) delete na[k];
      saveSettings({ mcAccounts: accs, mcNodeAcc: na });
      return json(res, 200, pubSettings());
    }
    if (u === '/api/nodes/delete' && req.method === 'POST') {
      const b = await readBody(req);
      const n = links.deleteNodes(Array.isArray(b.nums) ? b.nums : [], !!b.fromDevice); persistNow();
      return json(res, 200, { ok: true, deleted: n });
    }
    if (u === '/api/nodes/request' && req.method === 'POST') {
      // position / telemetry / environment / nodeinfo / traceroute to a remote node — via the radio that heard it
      const b = await readBody(req);
      const num = (+b.num) >>> 0;
      const n = links.nodes.get(num);
      let l = b.link ? links.get(b.link) : null;
      if (!l && n && n.via && links.links.has(n.via) && links.get(n.via).mesh.ready) l = links.get(n.via);
      if (n && n.net === 'mc' && (!l || !l.mesh.isMeshCore)) l = [...links.links.values()].find(x => x.mesh.isMeshCore && x.mesh.ready) || l;
      if (!l) l = links.pick();
      const kind = String(b.kind || '');
      const opts = {};
      if (kind === 'mc_login') {
        if (b.remember && b.password != null) { const mp = { ...(settings.mcPasswords || {}) }; if (b.password === '') delete mp[num]; else mp[num] = String(b.password).slice(0, 15); saveSettings({ mcPasswords: mp }); }
        // 3.8.6: typed password → that one; an account → its password; "guest" → empty;
        // otherwise (auto / test) the candidates are tried one after another until one gets in (test: all of them)
        const accs = settings.mcAccounts || [];
        if (b.password != null && b.password !== '') opts.password = String(b.password);
        else if (b.account === 'guest') { opts.password = ''; opts.account = 'guest'; }
        else if (b.account && b.account !== 'auto' && b.account !== 'test') { const a = accs.find(x => x.id === b.account); if (!a) return json(res, 400, { error: 'няма такъв акаунт' }); opts.password = a.pass; opts.account = a.id; }
        else {
          if (!l.mesh.isMeshCore) return json(res, 409, { error: 'това не е MeshCore радио' });
          const r = loginChain(l, num, b.account === 'test');
          return json(res, r.ok ? 200 : 409, { ...r, link: l.cfg.id });
        }
      }
      const r = l.mesh.nodeRequest(num, kind, opts);
      return json(res, r.ok ? 200 : 409, { ...r, link: l.cfg.id });
    }
    // global search (Ctrl+K): nodes, messages, events, alarms — case-insensitive in every alphabet
    if (u === '/api/search' && req.method === 'GET') {
      const raw = String(q.get('q') || '').trim();
      if (raw.length < 2) return json(res, 200, { q: raw, nodes: [], messages: [], events: [], alarms: [] });
      const fold = (x) => String(x == null ? '' : x).toLocaleLowerCase('bg').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const words = fold(raw).split(/\s+/).filter(Boolean);
      const hit = (...f) => { const t = fold(f.join(' ')); return words.every(w => t.includes(w)); };
      const snip = (t) => { const s0 = String(t || ''), i = fold(s0).indexOf(words[0]); return i < 0 ? s0.slice(0, 120) : (i > 40 ? '…' : '') + s0.slice(Math.max(0, i - 40), i + 80); };
      const sn = links.snapshot();
      const nodes = sn.nodes.filter(n => hit(n.name, n.short, '!' + (n.num >>> 0).toString(16), n.num, n.roleText, n.hwModel, n.mac, n.pubkey, (links.meta.notes || {})[n.num]))
        .slice(0, 15).map(n => ({ num: n.num, name: n.name, short: n.short, net: n.net, role: n.roleText, lastHeard: n.lastHeard, note: (links.meta.notes || {})[n.num] || null }));
      const nm = (num) => { const n = links.nodes.get(num >>> 0); return n ? n.name : ''; };
      const messages = sn.messages.filter(m => hit(m.text, m.fromName, m.author, nm(m.from))).slice(-15).reverse()
        .map(m => ({ id: m.id, from: m.from, to: m.to, channel: m.channel, link: m.link, net: m.net || 'mt', time: m.time, who: m.author || nm(m.from) || m.fromName || '', text: snip(m.text) }));
      const evRows = db.prepare('SELECT ts, type, text FROM events WHERE ts >= ? ORDER BY ts DESC LIMIT 20000').all(Math.floor(Date.now() / 1000) - 30 * 86400);
      const events = []; for (const e of evRows) { if (hit(e.text)) { events.push({ ts: e.ts, type: e.type, text: snip(e.text) }); if (events.length >= 10) break; } }
      const alarmsHit = alarms.list({ closed: true, limit: 500 }).filter(a => hit(a.text)).slice(0, 10).map(a => ({ id: a.id, level: a.level, text: a.text, opened: a.opened, closed: a.closed }));
      return json(res, 200, { q: raw, nodes, messages, events, alarms: alarmsHit });
    }
    if (u === '/api/apitoken' && req.method === 'GET') return json(res, 200, { set: !!auth.apiTokenHash, prefix: auth.apiTokenPrefix || null, created: auth.apiCreated || null, lastUsed: auth.apiUsed || null, count: auth.apiCount || 0 });
    if (u === '/api/apitoken' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.action === 'revoke') { auth.apiTokenHash = ''; auth.apiTokenPrefix = ''; auth.apiCreated = null; safeWrite(AUTH_PATH, JSON.stringify(auth, null, 2)); return json(res, 200, { ok: true, set: false }); }
      const tok = 'me_' + crypto.randomBytes(24).toString('hex');
      Object.assign(auth, { apiTokenHash: sha(tok), apiTokenPrefix: tok.slice(0, 8), apiCreated: Math.floor(Date.now() / 1000), apiUsed: null, apiCount: 0 });
      safeWrite(AUTH_PATH, JSON.stringify(auth, null, 2));
      return json(res, 200, { ok: true, set: true, token: tok, prefix: auth.apiTokenPrefix });
    }
    if (u === '/api/update/check' && req.method === 'POST') return json(res, 200, await checkUpdate());
    if (u === '/api/dash' && req.method === 'GET') return json(res, 200, history.dash(+q.get('hours') || 24));
    if (u === '/api/healthnet' && req.method === 'GET') return json(res, 200, history.health());
    if (u === '/api/alarms' && req.method === 'GET') return json(res, 200, { list: alarms.list({ closed: q.get('closed') === '1', level: q.get('level') || null, unacked: q.get('unacked') === '1' }), summary: alarms.summary() });
    if (u === '/api/alarms/ack' && req.method === 'POST') { const b = await readBody(req); return json(res, 200, { ok: true, acked: alarms.ack(b.id, !!b.all), summary: alarms.summary() }); }
    // event journal from the database: hours, type, text, radio
    if (u === '/api/events/history' && req.method === 'GET') {
      const hours = Math.min(720, Math.max(1, +q.get('hours') || 24));
      const where = ['ts >= ?'], args = [Math.floor(Date.now() / 1000) - hours * 3600];
      if (q.get('type')) { where.push('type = ?'); args.push(String(q.get('type'))); }
      if (q.get('q')) { where.push('text LIKE ?'); args.push('%' + q.get('q') + '%'); }
      if (q.get('link')) { where.push('text LIKE ?'); args.push('[' + q.get('link') + ']%'); }
      const rows = db.prepare('SELECT ts, type, text FROM events WHERE ' + where.join(' AND ') + ' ORDER BY ts DESC LIMIT 2000').all(...args);
      return json(res, 200, rows);
    }
    if (u === '/api/nodes/note' && req.method === 'POST') {
      const b = await readBody(req);
      if (!links.nodes.has((+b.num) >>> 0)) return json(res, 404, { error: 'няма такъв нод' });
      const note = links.setNote(+b.num, b.text); persistSoon();
      return json(res, 200, { ok: true, note });
    }
    if (u === '/api/nodes/import-favs' && req.method === 'POST') { const b = await readBody(req); links.importFavs(b.nums); persistSoon(); return json(res, 200, { ok: true }); }
    if (u === '/api/nodes/autoclean' && req.method === 'POST') {
      const b = await readBody(req);
      if ('days' in b) saveSettings({ autoDeleteDays: Math.max(0, Math.min(365, +b.days || 0)) });
      const n = links.autoClean(); persistSoon();
      return json(res, 200, { ok: true, deleted: n, autoDeleteDays: settings.autoDeleteDays });
    }
    if (u === '/api/groups' && req.method === 'POST') {
      const b = await readBody(req);
      const g = { ...settings.groupNames };
      for (const k of ['fav', 'g1', 'g2']) if (b[k]) g[k] = String(b[k]).slice(0, 24);
      saveSettings({ groupNames: g });
      return json(res, 200, g);
    }
    if (u === '/api/devlog') return json(res, 200, devlog.slice(-100));
    let m = u.match(/^\/api\/node\/(-?\d+)$/);
    if (m && req.method === 'GET') return json(res, 200, links.serializeNode(+m[1]) || null);
    if (u === '/api/send' && req.method === 'POST') {
      const b = await readBody(req);
      const dest = b.dest == null || b.dest === '' ? 0xFFFFFFFF : (+b.dest >>> 0);
      const mesh = linkOf(b).mesh;
      const ok = mesh.sendText(dest, +b.channel || 0, String(b.text || ''), { reply: +b.reply || 0, emoji: !!b.emoji });
      return json(res, ok ? 200 : 503, { ok, error: ok ? undefined : (mesh.ready ? 'съобщението е празно или над 200 байта' : 'няма връзка с нода') });
    }
    if (u === '/api/connect' && req.method === 'POST') {
      const b = await readBody(req);
      const l = b.link ? links.get(b.link) : links.active();
      if (!l) return json(res, 404, { error: 'няма такова устройство' });
      settings.activeLink = l.cfg.id;
      l.mesh._reconnectAttempts = 0; l.mesh.connect(); return json(res, 200, { ok: true, link: l.cfg.id });
    }
    if (u === '/api/disconnect' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.all) links.disconnectAll(); else { const l = b.link ? links.get(b.link) : links.active(); if (l) l.mesh.disconnect(); }
      return json(res, 200, { ok: true });
    }
    if (u === '/api/settings' && req.method === 'POST') {
      const b = await readBody(req);
      // partial update — only the fields that were sent are changed; connection fields go to the active radio
      const p = {};
      if ('offlineAfterMin' in b) p.offlineAfterMin = Math.max(5, +b.offlineAfterMin || 30);
      if ('lowBatteryPct' in b) p.lowBatteryPct = Math.min(99, Math.max(1, +b.lowBatteryPct || 15));
      if ('autoDeleteDays' in b) p.autoDeleteDays = Math.max(0, Math.min(365, +b.autoDeleteDays || 0));
      if ('mcDefaultPass' in b) p.mcDefaultPass = String(b.mcDefaultPass || '').slice(0, 15);
      // node lights: the longest automatic packet of each network (Meshtastic NodeInfo 3 h, MeshCore repeater advert 12 h)
      if ('beaconMtHours' in b) p.beaconMtHours = Math.min(48, Math.max(1, +b.beaconMtHours || 3));
      if ('beaconMcHours' in b) p.beaconMcHours = Math.min(168, Math.max(3, +b.beaconMcHours || 12));
      if ('alarmUsbSec' in b) p.alarmUsbSec = Math.min(600, Math.max(5, +b.alarmUsbSec || 20));
      if ('alarmIpSec' in b) p.alarmIpSec = Math.min(600, Math.max(10, +b.alarmIpSec || 45));
      if ('noiseRiseDb' in b) p.noiseRiseDb = Math.min(30, Math.max(0, +b.noiseRiseDb));
      // 3.9.3: "my position" for our radios without GPS (map lines, coverage, line of sight); null clears it
      if ('homePos' in b) p.homePos = b.homePos && isFinite(+b.homePos.lat) && isFinite(+b.homePos.lon) && Math.abs(+b.homePos.lat) <= 90 && Math.abs(+b.homePos.lon) <= 180 ? { lat: Math.round(+b.homePos.lat * 1e6) / 1e6, lon: Math.round(+b.homePos.lon * 1e6) / 1e6 } : null;
      if ('updateUrl' in b) p.updateUrl = String(b.updateUrl || '').trim().slice(0, 300);
      if ('ipRttMs' in b) p.ipRttMs = Math.min(2000, Math.max(10, +b.ipRttMs || 100));
      if ('ipJitterMs' in b) p.ipJitterMs = Math.min(1000, Math.max(5, +b.ipJitterMs || 50));
      if ('ipLossPct' in b) p.ipLossPct = Math.min(100, Math.max(0, +b.ipLossPct));
      if ('chutilHigh' in b) p.chutilHigh = Math.min(90, Math.max(20, +b.chutilHigh || 40));
      saveSettings(p);
      const lp = {};
      for (const k of ['host', 'port', 'transport', 'serialPath', 'autoConnect', 'label', 'gentle', 'httpFallback', 'httpPort']) if (k in b) lp[k] = b[k];
      let act = links.pick().cfg;
      if (Object.keys(lp).length) act = links.saveLink({ id: b.link || settings.activeLink, ...lp });
      return json(res, 200, { ...pubSettings(), host: act.host, port: act.port, transport: act.transport, serialPath: act.serialPath, autoConnect: act.autoConnect });
    }
    // Web Serial bridge: the BROWSER owns the COM port (same as the official client)
    if (u === '/api/serial/opened' && req.method === 'POST') {
      const b = await readBody(req);
      // 3.9.3: the same bridge carries Bluetooth LE (the browser talks GATT and frames it like a serial stream)
      const c = links.saveLink({ id: b.link || settings.activeLink, transport: 'serial', serialPath: b.ble ? 'BLE' : 'WEB' });
      links.get(c.id).mesh.bridgeOpened();
      return json(res, 200, { ok: true, link: c.id });
    }
    if (u === '/api/serial/feed' && req.method === 'POST') {
      const b = await readBody(req);
      let raw = Buffer.alloc(0);
      try { raw = Buffer.from(String(b.b64 || ''), 'base64'); } catch (_) {}
      if (DIAG && raw.length) { try { fs.appendFileSync(path.join(DATA, 'stream.bin'), raw); } catch (_) {} }
      const l = links.get(b.link);
      const active = l ? l.mesh.bridgeFeed(raw) : false;
      return json(res, 200, { ok: true, active });
    }
    if (u === '/api/serial/closed' && req.method === 'POST') { const b = await readBody(req); const l = links.get(b.link); if (l) l.mesh.bridgeClosed(); return json(res, 200, { ok: true }); }
    if (u === '/api/stream' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('data: ' + JSON.stringify({ hello: true, nodes: links.nodes.size }) + '\n\n');
      const client = { res };
      sseClients.add(client);
      const ka = setInterval(() => { try { res.write(': keepalive\n\n'); } catch (_) {} }, 25000);
      req.on('close', () => { clearInterval(ka); sseClients.delete(client); });
      return;
    }
    if (u === '/api/packets' && req.method === 'GET') {
      // filters: port, node (from or to), src (radio A–D), enc=1 (encrypted only), since (rowid), q (text), limit
      const limit = Math.min(5000, +q.get('limit') || 300);
      const where = [], args = [];
      if (q.get('port') != null && q.get('port') !== '') { where.push('port = ?'); args.push(+q.get('port')); }
      if (q.get('node')) { const n = parseInt(String(q.get('node')).replace(/^!/, ''), /^!|[a-f]/i.test(q.get('node')) ? 16 : 10) >>> 0; where.push('(pfrom = ? OR pto = ?)'); args.push(n, n); }
      if (q.get('src')) { where.push('src = ?'); args.push(String(q.get('src'))); }
      if (q.get('enc') === '1') where.push('port = -1');
      if (q.get('net') === 'mt') where.push('port < 1000');        // Meshtastic only
      if (q.get('net') === 'mc') where.push('port >= 1000');       // MeshCore only
      if (q.get('since')) { where.push('rowid > ?'); args.push(+q.get('since')); }
      if (q.get('q')) { where.push('text LIKE ?'); args.push('%' + q.get('q') + '%'); }
      const sql = 'SELECT rowid, ts, src, id, pfrom, pto, port, hops, snr, rssi, noise, channel, size, text, via_mqtt, relay, pki, want_ack, (SELECT COUNT(*) FROM packet_rx x WHERE x.prow = packets.rowid) nrx FROM packets'
        + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY rowid DESC LIMIT ?';
      const rows = db.prepare(sql).all(...args, limit);
      return json(res, 200, rows.reverse());
    }
    m = u.match(/^\/api\/packet\/(\d+)$/);
    if (m && req.method === 'GET') {
      const r = db.prepare('SELECT rowid, * FROM packets WHERE rowid = ?').get(+m[1]);
      if (!r) return json(res, 404, { error: 'няма такъв пакет' });
      const mc = links.any();
      const rx = db.prepare('SELECT src, tms, snr, rssi, noise, hops, mqtt FROM packet_rx WHERE prow = ? ORDER BY tms').all(r.rowid);
      const t0 = rx.length ? rx[0].tms : null;
      return json(res, 200, { ...r, portName: mc.portName(r.port), decoded: mc.decodePayload(r.port, r.raw),
        rx: rx.map(x => ({ ...x, dt: x.tms - t0, reserve: history.reserveOf(x.snr, x.src), kind: (links.links.get(x.src) || { cfg: {} }).cfg.kind || 'meshtastic' })) });
    }
    if (u === '/api/packets/stats' && req.method === 'GET') {
      const since = Math.floor(Date.now() / 1000) - (+q.get('hours') || 24) * 3600;
      const rows = db.prepare('SELECT port, COUNT(*) n, SUM(size) bytes FROM packets WHERE ts >= ? GROUP BY port ORDER BY n DESC').all(since);
      const mc = links.any();
      return json(res, 200, rows.map(x => ({ ...x, portName: mc.portName(x.port) })));
    }
    // SOLAR PASSPORT (3.8): nodes whose battery follows the sun — daily gain, nightly loss, nights it lasts without sun
    if (u === '/api/solar' && req.method === 'GET') {
      const now = Math.floor(Date.now() / 1000), since = now - 4 * 86400;
      const rows = db.prepare('SELECT ts, num, batt, volt FROM telemetry WHERE ts >= ? AND (batt IS NOT NULL OR volt IS NOT NULL) ORDER BY ts').all(since);
      const by = new Map(); for (const r of rows) { if (!by.has(r.num)) by.set(r.num, []); by.get(r.num).push(r); }
      const pctOfV = (v) => Math.max(0, Math.min(100, (v - 3.3) / 0.9 * 100));
      const out = [];
      for (const [num, list] of by) {
        const useB = list.filter(r => r.batt != null && r.batt > 0 && r.batt <= 100).length >= list.length * 0.6;
        const pts = list.map(r => ({ ts: r.ts, v: useB ? r.batt : (r.volt != null && r.volt > 2.5 && r.volt < 5 ? pctOfV(r.volt) : null), volt: r.volt })).filter(p => p.v != null);
        if (pts.length < 12 || pts[pts.length - 1].ts - pts[0].ts < 30 * 3600) continue;
        // hourly series (local time of this computer)
        const hours = new Map();
        for (const p of pts) { const h = Math.floor(p.ts / 3600) * 3600; if (!hours.has(h)) hours.set(h, []); hours.get(h).push(p.v); }
        const series = [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([h, v]) => [h, v.reduce((x, y) => x + y, 0) / v.length]);
        let gainDays = 0, gains = [], losses = [];
        const days = new Map();
        for (const [h, v] of series) { const d = new Date(h * 1000); const key = d.toDateString(); const hr = d.getHours(); if (!days.has(key)) days.set(key, []); days.get(key).push({ hr, v }); }
        for (const pts2 of days.values()) {
          const morn = pts2.filter(x => x.hr >= 5 && x.hr <= 9), noon = pts2.filter(x => x.hr >= 11 && x.hr <= 17);
          if (morn.length && noon.length) { const g = Math.max(...noon.map(x => x.v)) - Math.min(...morn.map(x => x.v)); gains.push(g); if (g >= 3) gainDays++; }
        }
        // night loss per hour: 21:00 → 05:00 slopes
        for (let i = 1; i < series.length; i++) {
          const hr = new Date(series[i][0] * 1000).getHours();
          if ((hr >= 21 || hr <= 5) && series[i][0] - series[i - 1][0] === 3600) losses.push(series[i - 1][1] - series[i][1]);
        }
        const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
        const lossH = avg(losses.filter(x => x > -5)), gain = avg(gains);
        const solar = gainDays >= 1 && gain != null && gain >= 3;
        const n = links.nodes.get(num), cur = pts[pts.length - 1].v;
        const nightLoss = lossH != null && lossH > 0 ? lossH * 12 : null;
        out.push({ num, name: n ? n.name : '!' + (num >>> 0).toString(16), short: n ? n.short : '', solar, kind: useB ? 'batt' : 'volt',
          now: Math.round(cur), volt: pts[pts.length - 1].volt ?? null, dayGain: gain != null ? Math.round(gain * 10) / 10 : null, nightLoss: nightLoss != null ? Math.round(nightLoss * 10) / 10 : null,
          nights: nightLoss ? Math.floor(cur / nightLoss * 10) / 10 : null, balance: gain != null && nightLoss != null ? Math.round((gain - nightLoss) * 10) / 10 : null,
          series: series.slice(-96).map(([h, v]) => [h, Math.round(v)]) });
      }
      out.sort((a, b) => (b.solar - a.solar) || ((a.nights ?? 999) - (b.nights ?? 999)));
      return json(res, 200, out);
    }
    // SECURITY CHECK (3.8): public / empty channel keys, duplicate public keys, precise position on a public channel
    if (u === '/api/security' && req.method === 'GET') {
      const items = [];
      for (const [id, l] of links.links) {
        const m = l.mesh;
        if ((l.cfg.kind || 'meshtastic') !== 'meshtastic' || !m.radioCfg) continue;
        for (const ch of Object.values(m.radioCfg.channels || {})) {
          if (!ch || !ch.role) continue;
          const st = ch.settings || {}, psk = st.psk ? Buffer.from(st.psk, 'base64') : Buffer.alloc(0);
          const pub = psk.length === 0 ? 'none' : (psk.length === 1 ? 'default' : null);
          const name = (st.name || '').trim() || (ch.index === 0 ? 'LongFast (Primary)' : '#' + ch.index);
          if (pub === 'none') items.push({ level: 'bad', radio: id, what: 'channel', ch: ch.index, name, bg: `Канал ${name} е БЕЗ криптиране — всеки чува всичко.`, en: `Channel ${name} has NO encryption — everyone hears everything.`, todoBg: 'Задай ключ (Настройки на радиото → Канали → 🎲).', todoEn: 'Set a key (Radio settings → Channels → 🎲).' });
          else if (pub === 'default') items.push({ level: 'info', radio: id, what: 'channel', ch: ch.index, name, bg: `Канал ${name} е с публичния ключ (AQ==) — чете го всеки Meshtastic.`, en: `Channel ${name} uses the public key (AQ==) — any Meshtastic can read it.`, todoBg: 'Нормално за общия канал; за лични разговори — отделен канал с ключ или лични съобщения.', todoEn: 'Normal for the shared channel; for private talk use a keyed channel or direct messages.' });
          const prec = st.moduleSettings && st.moduleSettings.positionPrecision;
          if (pub && prec && prec >= 32) items.push({ level: 'warn', radio: id, what: 'position', ch: ch.index, name, bg: `Точната позиция се праща в публичния канал ${name}.`, en: `The exact position is sent on the public channel ${name}.`, todoBg: 'Намали точността (напр. 13 бита ≈ 3 км) или пращай позицията в канал с ключ.', todoEn: 'Lower the precision (e.g. 13 bits ≈ 3 km) or send the position on a keyed channel.' });
        }
      }
      const keys = new Map();
      for (const n of links.nodes.values()) { const k = n.pkx || (n.net === 'mc' ? null : null); if (!k) continue; if (!keys.has(k)) keys.set(k, []); keys.get(k).push(n); }
      for (const [k, ns] of keys) if (ns.length > 1) items.push({ level: 'warn', what: 'dupkey', nums: ns.map(n => n.num), bg: `Един и същ публичен ключ при ${ns.length} нода: ${ns.map(n => n.short || n.name).join(', ')}.`, en: `The same public key on ${ns.length} nodes: ${ns.map(n => n.short || n.name).join(', ')}.`, todoBg: 'Обикновено е клониран фърмуер/образ — личните съобщения към тях не са сигурни. Нов ключ: Настройки на радиото → Сигурност.', todoEn: 'Usually a cloned firmware/image — direct messages to them are not safe. New key: Radio settings → Security.' });
      const lowKey = [...links.nodes.values()].filter(n => n.pkx && /^0+$|^(..)\1+$/.test(n.pkx));
      for (const n of lowKey) items.push({ level: 'bad', what: 'weakkey', nums: [n.num], bg: `Нодът ${n.short || n.name} е с празен/повтарящ се ключ.`, en: `Node ${n.short || n.name} has an empty/repeating key.`, todoBg: 'Генерирай нов ключ на нода.', todoEn: 'Generate a new key on the node.' });
      const withKey = [...links.nodes.values()].filter(n => n.pkx).length;
      return json(res, 200, { items, checked: { radios: links.links.size, nodesWithKey: withKey } });
    }
    // WHEN IS IT AWAKE (3.8): 7 × 24 habit of a node from its packets (30 days) + "should have been heard by now"
    m = u.match(/^\/api\/habit\/(\d+)$/);
    if (m && req.method === 'GET') {
      const num = +m[1] >>> 0, since = Math.floor(Date.now() / 1000) - 30 * 86400;
      const rows = db.prepare('SELECT ts FROM packets WHERE pfrom = ? AND ts >= ?').all(num, since);
      const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
      for (const r of rows) { const d = new Date(r.ts * 1000); grid[(d.getDay() + 6) % 7][d.getHours()]++; }
      const ts = rows.map(r => r.ts).sort((a, b) => a - b), gaps = [];
      for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] > 60) gaps.push(ts[i] - ts[i - 1]);
      gaps.sort((a, b) => a - b);
      const p90 = gaps.length >= 5 ? gaps[Math.floor(gaps.length * 0.9)] : null;
      const last = ts.length ? ts[ts.length - 1] : null, now = Math.floor(Date.now() / 1000);
      const d = new Date(); const usual = grid[(d.getDay() + 6) % 7][d.getHours()];
      return json(res, 200, { num, packets: rows.length, grid, p90gap: p90, last, late: p90 && last ? now - last > p90 * 1.5 : false, usualNow: usual });
    }
    // NODE TIMELINE (3.8): one scroll — packets by hour, telemetry, events, messages
    m = u.match(/^\/api\/timeline\/(\d+)$/);
    if (m && req.method === 'GET') {
      const num = +m[1] >>> 0, days = Math.min(30, Math.max(1, +q.get('days') || 3)), since = Math.floor(Date.now() / 1000) - days * 86400;
      const n = links.nodes.get(num), hx = '!' + num.toString(16).padStart(8, '0');
      const out = [];
      const pk = db.prepare('SELECT ts, src, port, hops, snr, rssi, via_mqtt FROM packets WHERE pfrom = ? AND ts >= ? ORDER BY ts').all(num, since);
      const mc = links.any();
      // collapse packets into runs of the same type within 10 minutes
      let run = null;
      for (const r of pk) {
        if (run && run.port === r.port && r.ts - run.t1 < 600) { run.t1 = r.ts; run.n++; run.srcs.add(r.src); if (r.snr != null) run.snr = r.snr; continue; }
        if (run) out.push(run);
        run = { kind: 'pk', t: r.ts, t1: r.ts, port: r.port, type: mc.portName(r.port), n: 1, srcs: new Set([r.src]), hops: r.hops, snr: r.snr, mqtt: !!r.via_mqtt };
      }
      if (run) out.push(run);
      for (const r of db.prepare('SELECT ts, batt, volt, temp FROM telemetry WHERE num = ? AND ts >= ? ORDER BY ts').all(num, since)) out.push({ kind: 'tele', t: r.ts, batt: r.batt, volt: r.volt, temp: r.temp });
      const nm = n ? n.name : '';
      for (const r of db.prepare('SELECT ts, type, text FROM events WHERE ts >= ? AND (text LIKE ? OR text LIKE ?) ORDER BY ts').all(since, '%' + hx + '%', nm ? '%' + nm + '%' : hx)) out.push({ kind: 'ev', t: r.ts, type: r.type, text: r.text });
      for (const ms of links.snapshot().messages.filter(x => (x.from >>> 0) === num && x.time >= since)) out.push({ kind: 'msg', t: ms.time, text: ms.text, ch: ms.channel, to: ms.to });
      out.sort((a, b) => b.t - a.t);
      return json(res, 200, { num, days, items: out.slice(0, 400).map(x => x.srcs ? { ...x, srcs: [...x.srcs] } : x) });
    }
    // ANTENNA TEST (3.8): two time windows → median SNR / RSSI of the nodes heard directly in both
    if (u === '/api/abtest' && req.method === 'GET') {
      const a0 = +q.get('a0'), a1 = +q.get('a1'), b0 = +q.get('b0'), b1 = +q.get('b1'), src = q.get('src') || null;
      if (!(a1 > a0 && b1 > b0)) return json(res, 400, { error: 'two windows needed' });
      const sel = (t0, t1) => db.prepare('SELECT pfrom, snr, rssi FROM packets WHERE ts >= ? AND ts < ? AND hops = 0 AND via_mqtt = 0 AND snr IS NOT NULL' + (src ? ' AND src = ?' : '')).all(...(src ? [t0, t1, src] : [t0, t1]));
      const med = (a) => { const v = a.slice().sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
      const group = (rows) => { const g = new Map(); for (const r of rows) { if (!g.has(r.pfrom)) g.set(r.pfrom, { snr: [], rssi: [] }); g.get(r.pfrom).snr.push(r.snr); if (r.rssi != null) g.get(r.pfrom).rssi.push(r.rssi); } return g; };
      const A = group(sel(a0, a1)), B = group(sel(b0, b1));
      const common = [...A.keys()].filter(k => B.has(k)).map(k => { const n = links.nodes.get(k >>> 0); const sa = med(A.get(k).snr), sb = med(B.get(k).snr);
        return { num: k, name: n ? (n.short || n.name) : '!' + (k >>> 0).toString(16), snrA: sa, snrB: sb, d: Math.round((sb - sa) * 10) / 10, rssiA: med(A.get(k).rssi), rssiB: med(B.get(k).rssi), nA: A.get(k).snr.length, nB: B.get(k).snr.length }; })
        .sort((x, y) => y.d - x.d);
      return json(res, 200, { onlyA: [...A.keys()].filter(k => !B.has(k)).length, onlyB: [...B.keys()].filter(k => !A.has(k)).length, nodesA: A.size, nodesB: B.size, common, median: med(common.map(c => c.d)) });
    }
    // ROUTE TO US (3.7): the "widest" path from a node to each of our radios over the observed links —
    // the path whose weakest hop has the largest signal reserve (ties: fewer hops); edge a→b = b heard a
    m = u.match(/^\/api\/route\/(\d+)$/);
    if (m && req.method === 'GET') {
      const from = +m[1] >>> 0, days = Math.min(30, Math.max(1, +q.get('days') || 7));
      const since = Math.floor(Date.now() / 1000) - days * 86400;
      // aggregated in SQL (a big mesh has hundreds of thousands of edge rows)
      const rows = db.prepare("SELECT a, b, AVG(snr) snr, MAX(src) src, GROUP_CONCAT(DISTINCT source) sources, MAX(ts) last, COUNT(*) n FROM edges WHERE ts >= ? GROUP BY a, b").all(since);
      const adj = new Map();
      const pk = new Map();
      for (const r of rows) {
        const e = { a: r.a >>> 0, b: r.b >>> 0, snr: r.snr == null ? null : Math.round(r.snr * 10) / 10, src: r.src, sources: new Set(String(r.sources || '').split(',')), last: r.last, n: r.n };
        e.reserve = history.reserveOf(e.snr, e.src);
        pk.set(e.a + '>' + e.b, e);
        if (!adj.has(e.a)) adj.set(e.a, []); adj.get(e.a).push(e);
      }
      const mine = new Map(); for (const [id, l] of links.links) if (l.mesh.my) mine.set(l.mesh.my.myNodeNum >>> 0, id);
      const W = (e) => e.reserve != null ? e.reserve : (e.snr != null ? e.snr : -30);
      // modified Dijkstra: maximise the bottleneck, then minimise hops
      const best = new Map([[from, { w: Infinity, hops: 0, prev: null, edge: null }]]);
      const queue = [from], inQ = new Set([from]);
      const better = (x, y) => (best.get(y).w - best.get(x).w) || (best.get(x).hops - best.get(y).hops);
      while (queue.length) {
        let bi = 0; for (let i = 1; i < queue.length; i++) if (better(queue[i], queue[bi]) < 0) bi = i;   // O(n) pick, no sort
        const cur = queue[bi]; queue[bi] = queue[queue.length - 1]; queue.pop(); inQ.delete(cur);
        const bc = best.get(cur);
        if (bc.hops >= 7 || (mine.has(cur) && cur !== from)) continue;
        for (const e of adj.get(cur) || []) {
          const w = Math.min(bc.w, W(e)), hops = bc.hops + 1, old = best.get(e.b);
          if (!old || w > old.w || (w === old.w && hops < old.hops)) { best.set(e.b, { w, hops, prev: cur, edge: e }); if (!inQ.has(e.b)) { queue.push(e.b); inQ.add(e.b); } }
        }
      }
      const nm = (num) => { const n = links.nodes.get(num); return { num, name: n ? n.name : '!' + num.toString(16).padStart(8, '0'), short: n ? n.short : '', lat: n && okPosS(n.lat, n.lon) ? n.lat : null, lon: n && okPosS(n.lat, n.lon) ? n.lon : null, net: n ? n.net : null }; };
      const routes = [];
      for (const [num, linkId] of mine) {
        if (num === from) continue;
        const b = best.get(num); if (!b) { routes.push({ radio: linkId, found: false }); continue; }
        const hops = []; let cur = num;
        while (cur !== from) { const x = best.get(cur); hops.unshift({ a: x.edge.a, b: x.edge.b, snr: x.edge.snr, reserve: x.edge.reserve, n: x.edge.n, last: x.edge.last, sources: [...x.edge.sources] }); cur = x.prev; }
        const ids = [from, ...hops.map(h => h.b)];
        routes.push({ radio: linkId, found: true, bottleneck: b.w === Infinity ? null : Math.round(b.w * 10) / 10, nodes: ids.map(nm), hops });
      }
      return json(res, 200, { from: nm(from), days, routes, edges: pk.size });
    }
    // NOISE THERMOMETER (3.7): noise floor of each own radio — now, median 24 h, range 7 d, hourly line 24 h
    if (u === '/api/noiseband' && req.method === 'GET') {
      const now = Math.floor(Date.now() / 1000), out = [];
      const med = (a) => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
      for (const [id, l] of links.links) {
        const my = l.mesh.my ? l.mesh.my.myNodeNum >>> 0 : null;
        let rows = my != null ? db.prepare('SELECT ts, noise FROM telemetry WHERE num = ? AND ts >= ? AND noise IS NOT NULL ORDER BY ts').all(my, now - 7 * 86400) : [];
        let from = 'floor';
        if (!rows.length) { rows = db.prepare('SELECT ts, noise FROM packets WHERE ts >= ? AND src = ? AND noise IS NOT NULL AND via_mqtt = 0 AND snr <= 10 ORDER BY ts DESC LIMIT 20000').all(now - 7 * 86400, id).reverse(); from = 'packets'; }
        const d1 = rows.filter(r => r.ts >= now - 86400).map(r => r.noise), all = rows.map(r => r.noise);
        const hours = [];
        const byH = Array.from({ length: 24 }, () => []);
        for (const r of rows) { const h = Math.floor((now - r.ts) / 3600); if (h >= 0 && h < 24) byH[23 - h].push(r.noise); }
        for (const a of byH) hours.push(med(a));
        const sorted = all.slice().sort((x, y) => x - y);
        out.push({ id, kind: l.cfg.kind || 'meshtastic', label: l.cfg.label || '', state: l.mesh.state, from, n: rows.length,
          now: rows.length ? rows[rows.length - 1].noise : null, nowTs: rows.length ? rows[rows.length - 1].ts : null,
          med24: med(d1), p10: sorted.length ? sorted[Math.floor(sorted.length * 0.1)] : null, p90: sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] : null,
          min7: sorted.length ? sorted[0] : null, max7: sorted.length ? sorted[sorted.length - 1] : null, hours });
      }
      return json(res, 200, out);
    }
    // ELEVATION for the line-of-sight profile (3.7): Open-Meteo elevation API (no key), cached; nothing else is sent
    if (u === '/api/elevation' && req.method === 'POST') {
      const b = await readBody(req);
      const pts = Array.isArray(b.points) ? b.points.slice(0, 100).filter(p => Array.isArray(p) && okPosS(+p[0], +p[1])).map(p => [Math.round(+p[0] * 1e5) / 1e5, Math.round(+p[1] * 1e5) / 1e5]) : [];
      if (!pts.length) return json(res, 400, { error: 'no points' });
      const need = pts.filter(p => !elevCache.has(p.join(',')));
      if (need.length) {
        try {
          const url = (process.env.ELEV_URL || 'https://api.open-meteo.com/v1/elevation') + '?latitude=' + need.map(p => p[0]).join(',') + '&longitude=' + need.map(p => p[1]).join(',');
          const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
          const j = await r.json();
          if (!Array.isArray(j.elevation)) throw new Error(j.reason || 'no elevation');
          need.forEach((p, i) => elevCache.set(p.join(','), j.elevation[i]));
          if (elevCache.size > 20000) elevCache.clear();
        } catch (e) { return json(res, 502, { error: 'elevation service unreachable: ' + (e.message || e) }); }
      }
      return json(res, 200, { elevation: pts.map(p => elevCache.get(p.join(','))) });
    }
    if (u === '/api/topology' && req.method === 'GET') {
      // aggregated links per pair (both directions), for the graph and the map layer
      const rangeH = { '1h': 1, '6h': 6, '24h': 24, '7d': 168, '30d': 720 }[q.get('range') || '24h'] || 24;
      const since = Math.floor(Date.now() / 1000) - rangeH * 3600;
      const want = new Set(String(q.get('sources') || 'direct,relay,neighbor,trace,path').split(','));
      const rows = db.prepare('SELECT ts, a, b, snr, rssi, source, src FROM edges WHERE ts >= ? ORDER BY ts').all(since).filter(r => want.has(r.source));
      const med = (arr) => { const v = arr.filter(x => x != null).sort((x, y) => x - y); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2 * 10) / 10; };
      const pairs = new Map();
      for (const r of rows) {
        const lo = Math.min(r.a, r.b), hi = Math.max(r.a, r.b), k = lo + '-' + hi;
        if (!pairs.has(k)) pairs.set(k, { a: lo, b: hi, ab: [], ba: [], sources: new Set(), radios: new Set(), n: 0, last: 0 });
        const p = pairs.get(k);
        (r.a === lo ? p.ab : p.ba).push(r.snr);       // ab: hi heard lo; ba: lo heard hi
        p.sources.add(r.source); if (r.src) p.radios.add(r.src); p.n++; p.last = Math.max(p.last, r.ts);
      }
      const edges = [...pairs.values()].map(p => ({ a: p.a, b: p.b, snrAB: med(p.ab), snrBA: med(p.ba), nAB: p.ab.length, nBA: p.ba.length,
        snr: med(p.ab.concat(p.ba)), sources: [...p.sources], radios: [...p.radios], n: p.n, last: p.last }));
      for (const e of edges) { const rd = e.radios[0] || null; e.reserve = history.reserveOf(e.snr, rd); e.reserveAB = history.reserveOf(e.snrAB, rd); e.reserveBA = history.reserveOf(e.snrBA, rd); }
      const used = new Set(); for (const e of edges) { used.add(e.a); used.add(e.b); }
      const mc = links.pick().mesh;
      const nodes = [...used].map(num => { const n = links.nodes.get(num); const pub = n ? mc._pub(n) : null;
        const hp = settings.homePos; if (pub && hp && links.shared.isMine(num) && (pub.lat == null || pub.lon == null)) { pub.lat = hp.lat; pub.lon = hp.lon; }
        return pub ? { num, name: pub.name, short: pub.short, lat: pub.lat, lon: pub.lon, isMe: pub.isMe, lastHeard: pub.lastHeard, online: pub.online, via: pub.via, heardBy: pub.heardBy, role: pub.roleText }
          : { num, name: '!' + (num >>> 0).toString(16).padStart(8, '0'), short: '', lat: null, lon: null, isMe: false, lastHeard: 0 }; });
      return json(res, 200, { range: rangeH + 'h', edges, nodes, observations: rows.length });
    }
    if (u === '/api/rf/summary' && req.method === 'GET') {
      // RF analysis per radio and per node ↔ radio (direct packets only by default — SNR of a relayed packet belongs to the last relay)
      const rangeH = { '1h': 1, '6h': 6, '24h': 24, '7d': 168, '30d': 720 }[q.get('range') || '24h'] || 24;
      const since = Math.floor(Date.now() / 1000) - rangeH * 3600;
      const direct = q.get('direct') !== '0';
      const rows = db.prepare('SELECT ts, src, pfrom, snr, rssi, noise, hops FROM packets WHERE ts >= ? AND rssi IS NOT NULL AND via_mqtt = 0' + (direct ? ' AND hops = 0' : '') + ' ORDER BY ts DESC LIMIT 200000').all(since).reverse();
      const med = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : Math.round((b[m - 1] + b[m]) / 2 * 10) / 10; };
      const pct = (a, p) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; };
      const stats = (list) => {
        const snr = list.map(r => r.snr).filter(v => v != null), rssi = list.map(r => r.rssi).filter(v => v != null), noise = list.map(r => r.noise).filter(v => v != null);
        return { n: list.length, snr: med(snr), snrP10: pct(snr, .1), snrP90: pct(snr, .9), snrMin: snr.length ? snr.reduce((a, b) => a < b ? a : b) : null, snrMax: snr.length ? snr.reduce((a, b) => a > b ? a : b) : null,
          rssi: med(rssi), noise: med(noise), last: list.length ? list[list.length - 1].ts : null };
      };
      const bySrc = new Map(), pair = new Map();
      for (const r of rows) {
        if (!bySrc.has(r.src)) bySrc.set(r.src, []); bySrc.get(r.src).push(r);
        const k = r.pfrom + '|' + r.src; if (!pair.has(k)) pair.set(k, []); pair.get(k).push(r);
      }
      const radios = [];
      const hourStep = rangeH <= 24 ? 3600 : rangeH <= 168 ? 3 * 3600 : 12 * 3600;
      for (const [src, list] of bySrc) {
        const l = links.links.get(src);
        const myNum = l && l.mesh.my ? l.mesh.my.myNodeNum : null;
        const me = myNum != null ? links.nodes.get(myNum) : null;
        const floorRows = myNum != null ? db.prepare('SELECT ts, noise FROM telemetry WHERE num = ? AND ts >= ? AND noise IS NOT NULL').all(myNum, since) : [];
        const hist = {};
        for (const r of list) if (r.snr != null) { const b = Math.max(-20, Math.min(15, Math.round(r.snr))); hist[b] = (hist[b] || 0) + 1; }
        const perHour = {};
        for (const r of list) { const h = Math.floor(r.ts / hourStep) * hourStep; perHour[h] = (perHour[h] || 0) + 1; }
        radios.push({ src, kind: l ? l.cfg.kind : 'meshtastic', label: l ? l.cfg.label : '', node: me ? { num: me.num, name: me.name, short: me.short } : null,
          ...stats(list), floor: med(floorRows.map(x => x.noise)), floorNow: floorRows.length ? floorRows[floorRows.length - 1].noise : null,
          chUtil: me ? me.chUtil : null, airUtilTx: me ? me.airUtilTx : null, nodes: new Set(list.map(r => r.pfrom)).size, hist, perHour, hourStep });
      }
      radios.sort((a, b) => a.src.localeCompare(b.src));
      const nodes = new Map();
      for (const [k, list] of pair) {
        const [pf, src] = k.split('|');
        const num = +pf;
        if (!nodes.has(num)) { const n = links.nodes.get(num); nodes.set(num, { num, name: n ? n.name : '', short: n ? n.short : '', per: {} }); }
        nodes.get(num).per[src] = stats(list);
      }
      const nodeList = [...nodes.values()].map(x => ({ ...x, total: Object.values(x.per).reduce((s, v) => s + v.n, 0) })).sort((a, b) => b.total - a.total);
      return json(res, 200, { range: rangeH + 'h', direct, packets: rows.length, radios, nodes: nodeList });
    }
    m = u.match(/^\/api\/history\/rf\/(\d+)$/);
    if (m && req.method === 'GET') {
      // RF triad of packets received FROM this node (per radio) + noise floor if it is one of our radios
      const num = +m[1];
      const rangeH = { '1h': 1, '6h': 6, '12h': 12, '24h': 24, '7d': 168, '30d': 720 }[q.get('range') || '24h'] || 24;
      const from = Math.floor(Date.now() / 1000) - rangeH * 3600;
      const rows = db.prepare('SELECT ts, src, snr, rssi, noise FROM packets WHERE pfrom = ? AND ts >= ? AND rssi IS NOT NULL AND via_mqtt = 0 ORDER BY ts LIMIT 20000').all(num, from);
      const floor = db.prepare('SELECT ts, noise FROM telemetry WHERE num = ? AND ts >= ? AND noise IS NOT NULL ORDER BY ts').all(num, from);
      return json(res, 200, { num, range: rangeH + 'h', rows, floor });
    }
    m = u.match(/^\/api\/history\/telemetry\/(\d+)$/);
    if (m && req.method === 'GET') {
      const num = +m[1];
      const rangeH = { '1h': 1, '6h': 6, '12h': 12, '24h': 24, '7d': 168, '30d': 720 }[q.get('range') || '24h'] || 24;
      const from = Math.floor(Date.now() / 1000) - rangeH * 3600;
      const rows = db.prepare('SELECT ts, batt, volt, temp, hum, press, chutil, airutil, uptime, noise FROM telemetry WHERE num = ? AND ts >= ? ORDER BY ts').all(num, from);
      return json(res, 200, { num, range: rangeH + 'h', points: rows.length, rows });
    }
    if (u === '/api/db/stats' && req.method === 'GET') {
      const c = (t) => db.prepare('SELECT COUNT(*) AS n FROM ' + t).get().n;
      let sizeMB = 0;
      try { sizeMB = Math.round((fs.statSync(path.join(DATA, 'mesheye.db')).size + (fs.existsSync(path.join(DATA, 'mesheye.db-wal')) ? fs.statSync(path.join(DATA, 'mesheye.db-wal')).size : 0)) / 1048576 * 10) / 10; } catch (_) {}
      return json(res, 200, { packets: c('packets'), telemetry: c('telemetry'), events: c('events'), sizeMB, sse: sseClients.size, serialWrites, lastSerialWriteAt });
    }
    if (u === '/api/discover' && req.method === 'GET') {
      const busy0 = [...links.links.values()].filter(l => l.mesh.state !== 'disconnected' && l.cfg.transport !== 'serial').map(l => l.cfg.host).filter(Boolean);
      // a radio added by name (meshtastic.local) must be skipped too — a second TCP client would kick ours off
      const busy = [];
      for (const h of busy0) { busy.push(h); try { const r = await require('dns').promises.lookup(h, { all: true }); for (const a of r) busy.push(a.address); } catch (_) {} }
      busy.mc = [];   // 3.9.8: which of them are MeshCore
      for (const l of links.links.values()) if (l.cfg.kind === 'meshcore' && l.cfg.host && l.cfg.transport !== 'serial') { busy.mc.push(l.cfg.host); try { for (const a of await require('dns').promises.lookup(l.cfg.host, { all: true })) busy.mc.push(a.address); } catch (_) {} }
      return json(res, 200, await disc.discover(links.any(), busy));
    }
    if (u === '/api/serial/ports' && req.method === 'GET') {
      const ports = disc.annotatePorts(await MeshConnection.listSerialPorts({ ble: !/[?&]ble=0/.test(req.url) }));
      if (Array.isArray(ports)) for (const p of ports) { const l = [...links.links.values()].find(x => x.cfg.transport === 'serial' && x.cfg.serialPath === p.path && x.mesh.state !== 'disconnected'); if (l) p.inUse = l.cfg.id; }
      // a connected Bluetooth LE radio stops advertising — keep it in the list so the form still shows it
      if (Array.isArray(ports)) for (const l of links.links.values()) {
        const sp = l.cfg.serialPath || '';
        if (l.cfg.transport === 'serial' && /^BT:/i.test(sp) && !ports.some(p => p.path === sp)) ports.push({ path: sp, kind: 'bluetooth', ble: true, btName: l.cfg.label || '', friendlyName: 'Bluetooth LE', inUse: l.mesh.state !== 'disconnected' ? l.cfg.id : undefined });
      }
      res.setHeader('X-Ble-State', String(MeshConnection.bleState || 'off'));   // ok | no-lib | adapter-off | <error>
      return json(res, 200, ports);
    }
    // MeshCore radio settings (2.0): one endpoint, op = info | setName | setPos | setRadio | setTxPower | advert | setChannel | exportSelf | exportContact | importCard | reboot | exportConfig | importConfig
    if (u === '/api/mc' && req.method === 'POST') {
      const b = await readBody(req);
      const mcs = [...links.links.values()].filter(x => x.mesh.isMeshCore);
      const l = (b.link && mcs.find(x => x.cfg.id === b.link)) || mcs.find(x => x.mesh.ready) || mcs[0];
      if (!l) return json(res, 404, { error: 'няма добавено MeshCore радио' });
      try { return json(res, 200, { ok: true, link: l.cfg.id, result: await l.mesh.mcAdmin(String(b.op || ''), b) }); }
      catch (e) { return json(res, 400, { error: e.message || String(e), link: l.cfg.id }); }
    }
    if (u === '/api/admin' && req.method === 'POST') {
      const b = await readBody(req);
      const mesh = linkOf(b).mesh;
      const map = {
        getChannel: () => mesh.adminGetChannel(+b.a),
        getConfig: () => mesh.adminGetConfig(+b.a),
        getOwner: () => mesh.adminGetOwner(),
        setChannel: () => mesh.adminSetChannel(b.a),
        setConfig: () => mesh.adminSetConfig(b.a),
        setOwner: () => mesh.adminSetOwner(b.a, b.b),
        setFixedPosition: () => mesh.adminSetFixedPosition(b.a || {}),
        removeFixedPosition: () => mesh.adminRemoveFixedPosition(),
        reboot: () => mesh.adminReboot(b.a == null ? 2 : +b.a),
        shutdown: () => mesh.adminShutdown(b.a == null ? 5 : +b.a),
        removeNode: () => mesh.adminRemoveNode(+b.a),
        getModuleConfig: () => mesh.adminGetModuleConfig(+b.a),
        getMetadata: () => mesh.adminGetMetadata(),
        getCanned: () => mesh.adminGetCanned(),
        setCanned: () => mesh.adminSetCanned(b.a),
        setSection: () => mesh.adminSetSection(b.kind, b.sec, b.a || {}),
        setOwnerFull: () => mesh.adminSetOwnerFull(b.a || {}),
        setTime: () => mesh.adminSetTime(),
        nodedbReset: () => mesh.adminNodedbReset(),
        factoryResetConfig: () => mesh.adminFactoryResetConfig(),
        refreshAll: () => mesh.adminRefreshAll()
      };
      if (!map[b.op]) return json(res, 400, { error: 'unknown op' });
      try {
        const r = await map[b.op]();
        return json(res, 200, { ok: true, result: b.op === 'refreshAll' ? r : mesh.toPlain(r) });
      } catch (e) {
        return json(res, 504, { error: String(e && e.message || e) });
      }
    }
    if (u === '/api/client/status' && req.method === 'GET') {
      const idx = path.join(CLIENT_DIR, 'index.html');
      const has = fs.existsSync(idx);
      return json(res, 200, { deployed: has, files: has ? countFiles(CLIENT_DIR) : 0, deployedAt: has ? Math.floor(fs.statSync(idx).mtimeMs / 1000) : null });
    }
    if (u === '/api/client/deploy' && req.method === 'POST') {
      try { const r = await deployOfficialClient(); return json(res, 200, { ok: true, ...r }); }
      catch (e) { return json(res, 502, { error: String(e && e.message || e) }); }
    }
    if (u.startsWith('/i18n/') || u.startsWith('/locales/')) {
      const f = path.normalize(path.join(CLIENT_DIR, decodeURIComponent(u).slice(1)));
      if (!inside(CLIENT_DIR, f)) { res.writeHead(403); res.end(); return; }
      return sendFile(res, f);
    }
    if (u === '/client') { res.writeHead(301, { Location: '/client/' }); res.end(); return; }
    if (u.startsWith('/client/')) {
      let rel = decodeURIComponent(u.slice('/client/'.length));
      if (rel === '' || rel === '/') rel = 'index.html';
      const file = path.normalize(path.join(CLIENT_DIR, rel));
      if (!inside(CLIENT_DIR, file)) { res.writeHead(403); res.end(); return; }
      const send404 = () => {
        if (rel === 'index.html' || !path.extname(rel)) {
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<meta charset="utf-8"><body style="background:#081426;color:#8fb0d0;font-family:Segoe UI,sans-serif;font-size:20px;padding:40px">Локалният клиент още не е изтеглен — раздел „Клиент“ → „Деплой“.</body>');
        } else { res.writeHead(404); res.end(); }
      };
      return sendFile(res, file, send404);
    }
    if (u === '/api/tiles/status') {
      if (!tileStat || Date.now() - tileStat.t > (tileJob && tileJob.running ? 3000 : 60000)) tileStat = { t: Date.now(), ...walkTiles(TILES) };
      const { count, bytes } = tileStat;
      let meta = null; try { meta = JSON.parse(fs.readFileSync(path.join(TILES, 'meta.json'), 'utf8')); } catch (_) {}
      return json(res, 200, { count, bytes, deployedAt: meta ? meta.deployedAt : null, job: tileJob ? { running: tileJob.running, done: tileJob.done, total: tileJob.total, fail: tileJob.fail } : null });
    }
    if (u === '/api/tiles/deploy' && req.method === 'POST') {
      const b = await readBody(req);
      if (!REGIONS[b.preset]) return json(res, 400, { error: 'unknown preset' });
      runTileDeploy(b.preset).catch(e => crashLog('TILES', e));
      return json(res, 200, { ok: true });
    }
    if (u === '/api/tiles/cancel' && req.method === 'POST') { if (tileJob) tileJob.cancel = true; return json(res, 200, { ok: true }); }
    if (u === '/api/tiles/delete' && req.method === 'POST') { try { fs.rmSync(TILES, { recursive: true, force: true }); } catch (_) {} tileStat = null; return json(res, 200, { ok: true }); }
    const t = u.match(/^\/api\/tile\/(\d+)\/(\d+)\/(\d+)\.png$/);
    if (t && req.method === 'GET') {
      const [, z, x, y] = t;
      if (+z > 19) { res.writeHead(404); res.end(); return; }
      const p = tilePath(+z, +x, +y);
      const send = (buf) => { res.writeHead(200, { 'Content-Type': imgType(buf) || 'image/png', 'Cache-Control': 'public, max-age=86400' }); res.end(buf); };
      try { const b = fs.readFileSync(p); if (goodTile(b)) return send(b); } catch (_) {}
      try {
        const buf = await fetchTile(+z, +x, +y);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, buf);
        return send(buf);
      } catch (_) { res.writeHead(404); res.end(); return; }
    }
    if (u.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    return serveStatic(req, res, u);
  } catch (e) {
    crashLog('ROUTE ' + u, e);
    if (!res.headersSent) return json(res, 500, { error: String(e && e.message || e) });
    try { res.end(); } catch (_) {}
  }
});

server.on('error', (e) => {
  crashLog('LISTEN', e);
  if (e.code === 'EADDRINUSE') console.error(`!!! Порт ${PORT} е зает — вероятно MeshEye вече работи (http://localhost:${PORT}). Спри го със СТОП-ОКОТО.bat или задай друг PORT.`);
  else console.error('!!! Сървърът не може да тръгне:', e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`MeshEye ${VERSION} (Окото на Меша) слуша на http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  setTimeout(() => links.autoConnectAll(), 500);
});

function shutdown() { try { persistNow(); } catch (_) {} let up = false; try { up = [...links.links.values()].some(l => l.mesh.state === 'connected' && l.cfg.transport !== 'serial'); links.disconnectAll(); } catch (_) {} if (up) setTimeout(() => process.exit(0), 300); else process.exit(0); }   // 3.9.8: let the goodbye frame leave over Wi-Fi
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
