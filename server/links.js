/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · links.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// LinkManager — up to 4 radios at once (A–D), one shared node list, groups, auto-clean.
const { MeshConnection } = require('./connection');
const { MeshCoreConnection } = require('./meshcore');

const MAX_LINKS = 4;
const IDS = ['A', 'B', 'C', 'D'];
const GROUPS = ['fav', 'g1', 'g2'];
const KINDS = ['meshtastic', 'meshcore'];
const nowS = () => Math.floor(Date.now() / 1000);
// 3.9.8: USB identity of a serial port — serial number, else VID:PID (remembered when the radio worked)
const usbIdOf = (p) => p ? (p.serialNumber ? 'sn:' + p.serialNumber : (p.vendorId ? 'vp:' + p.vendorId + ':' + p.productId : '')) : '';

class LinkManager {
  constructor(settings, onSave) {
    this.settings = settings;
    this.onSave = onSave;                 // persist settings.json
    this.nodes = new Map();               // shared node list (all radios)
    this.meta = { groups: {}, deleted: {}, notes: {} };   // groups: num → 'fav'|'g1'|'g2'; deleted: num → ts; notes: num → text
    this.links = new Map();               // id → { cfg, mesh }
    this.handlers = [];                   // [event, fn] attached to every link
    const self = this;
    this.shared = {
      nodes: this.nodes,
      isMine: (num) => { for (const l of self.links.values()) if (l.mesh.my && l.mesh.my.myNodeNum === num) return true; return false; },
      isMineReady: (num) => { for (const l of self.links.values()) if (l.mesh.ready && l.mesh.my && l.mesh.my.myNodeNum === num) return true; return false; },
      isDeleted: (num) => !!self.meta.deleted[num],
      undelete: (num) => { delete self.meta.deleted[num]; },
      presenceOwner: (conn) => { for (const l of self.links.values()) if (l.mesh.ready) return l.mesh === conn; return false; }
    };
    this._migrate();
    for (const cfg of this.settings.links) this._create(cfg);
    // 3.9.0: MQTT source "M" — a Meshtastic connection without a radio; mqtt.js feeds it packets
    this.mqttMesh = new MeshConnection(this._meshSettings({ id: 'M', kind: 'meshtastic', transport: 'mqtt', host: '', port: 0 }), this.shared);
    this.mqttMesh.linkId = 'M';
  }

  // settings.json from 0.1.5/0.1.6 had one connection at the top level
  _migrate() {
    const s = this.settings;
    if (!Array.isArray(s.links) || !s.links.length) {
      s.links = [{ id: 'A', label: '', transport: s.transport || 'tcp', host: s.host || '', port: s.port || 4403, serialPath: s.serialPath || '', autoConnect: s.autoConnect !== false }];
    }
    // kind: 'meshtastic' (now) | 'meshcore' (prepared — connector comes later); the letter + kind mark where a node was heard
    s.links = s.links.slice(0, MAX_LINKS).map((l, i) => ({ id: IDS.includes(l.id) ? l.id : IDS[i], kind: KINDS.includes(l.kind) ? l.kind : 'meshtastic', label: l.label || '', transport: l.transport || 'tcp',
      host: l.host || '', port: +l.port || 4403, serialPath: l.serialPath || '', autoConnect: !!l.autoConnect,
      gentle: l.gentle !== false, httpFallback: l.httpFallback !== false, ...(l.httpPort ? { httpPort: +l.httpPort } : {}), ...(l.usbId ? { usbId: String(l.usbId) } : {}) }));
    if (!s.activeLink || !s.links.some(l => l.id === s.activeLink)) s.activeLink = s.links[0].id;
    if (s.autoDeleteDays == null) s.autoDeleteDays = 30;
    if (!s.groupNames) s.groupNames = { fav: 'Любими', g1: 'Група 1', g2: 'Група 2' };
  }

  _meshSettings(cfg) {
    // the connection reads global thresholds + its own transport settings
    return Object.assign({}, { offlineAfterMin: this.settings.offlineAfterMin, lowBatteryPct: this.settings.lowBatteryPct }, cfg);
  }

  _create(cfg) {
    const Cls = cfg.kind === 'meshcore' ? MeshCoreConnection : MeshConnection;
    const mesh = new Cls(this._meshSettings(cfg), this.shared);
    mesh.linkId = cfg.id;
    const link = { cfg, mesh };
    this.links.set(cfg.id, link);
    for (const [ev, fn] of this.handlers) mesh.on(ev, (...a) => fn(cfg.id, ...a));
    mesh.on('port-missing', (p) => this._findMovedPort(link, p).catch(() => {}));
    mesh.on('state', (st) => { if (st === 'connected') this._rememberUsb(link).catch(() => {}); });
    return link;
  }

  // the COM port of a USB radio is gone: follow it only to a free port with the SAME USB identity (3.9.8 — never another radio's port)
  async _findMovedPort(link, oldPath) {
    const now = Date.now();
    if (link._portSearchAt && now - link._portSearchAt < 60000) return;
    link._portSearchAt = now;
    const ports = await MeshConnection.listSerialPorts();
    if (!Array.isArray(ports)) return;
    const used = new Set([...this.links.values()].filter(l => l !== link && l.cfg.transport === 'serial').map(l => l.cfg.serialPath));
    const id = link.cfg.usbId || '';
    if (!id) { link.mesh.log('sys', `${oldPath} го няма. Избери новия порт в „Свържи“ (радиото още не е запомнено по сериен номер). · Port gone — pick the new one in Connect.`); return; }
    const cand = ports.filter(p => p.path !== oldPath && !used.has(p.path) && (p.kind === 'usb' || p.vendorId) && usbIdOf(p) === id);
    if (cand.length !== 1) { if (cand.length > 1) link.mesh.log('sys', `${oldPath} го няма; свободни USB портове: ${cand.map(c => c.path).join(', ')} — избери верния в „Свържи“.`); return; }
    const np = cand[0].path;
    link.cfg.serialPath = np; link.mesh.settings.serialPath = np;
    link.mesh.log('sys', `${oldPath} го няма — радиото вероятно е на ${np} (Windows е сменил номера). Свързвам се там.`);
    this.onSave();
  }

  // 3.9.8: remember which USB device sits on this slot (serial number) once it works
  async _rememberUsb(link) {
    const c = link.cfg; if (c.transport !== 'serial' || !c.serialPath) return;
    const ports = await MeshConnection.listSerialPorts(); if (!Array.isArray(ports)) return;
    const p = ports.find(x => x.path === c.serialPath); const id = p ? usbIdOf(p) : '';
    if (id && c.usbId !== id) { c.usbId = id; link.mesh.settings.usbId = id; this.onSave(); }
  }

  on(ev, fn) { this.handlers.push([ev, fn]); for (const [id, l] of this.links) l.mesh.on(ev, (...a) => fn(id, ...a)); if (this.mqttMesh) this.mqttMesh.on(ev, (...a) => fn('M', ...a)); }

  get(id) { return this.links.get(id || this.settings.activeLink) || this.links.values().next().value; }
  active() { return this.get(this.settings.activeLink); }
  any() { return this.links.values().next().value.mesh; }

  // the link used when the UI does not name one: the active one, else the first ready one
  pick(id) {
    if (id && this.links.has(id)) return this.links.get(id);
    const a = this.active();
    if (a && a.mesh.ready) return a;
    for (const l of this.links.values()) if (l.mesh.ready) return l;
    return a;
  }

  saveLink(patch) {
    let id = patch.id;
    if (!id || !this.links.has(id)) {
      if (this.links.size >= MAX_LINKS) throw new Error('максимум ' + MAX_LINKS + ' устройства');
      id = IDS.find(x => !this.links.has(x));
      const cfg = { id, kind: 'meshtastic', label: '', transport: 'tcp', host: '', port: 4403, serialPath: '', autoConnect: true };
      this.settings.links.push(cfg);
      this._create(cfg);
    }
    const link = this.links.get(id);
    const c = link.cfg;
    if ('label' in patch) c.label = String(patch.label || '').slice(0, 24);
    const oldKind = c.kind || 'meshtastic';
    if ('kind' in patch) c.kind = KINDS.includes(patch.kind) ? patch.kind : 'meshtastic';
    if ('transport' in patch) c.transport = ['tcp', 'serial', 'http'].includes(patch.transport) ? patch.transport : 'tcp';
    if ('host' in patch) c.host = String(patch.host || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^-+/, '').replace(/[^\w.:\-\[\]]/g, '');   // never an option for ping
    if ('port' in patch) c.port = Math.min(65535, Math.max(1, +patch.port || 4403));
    if ('serialPath' in patch) { const np = String(patch.serialPath || ''); if (np !== c.serialPath) delete c.usbId; c.serialPath = np; }
    if ('autoConnect' in patch) c.autoConnect = !!patch.autoConnect;
    // 3.9.6: gentle fetch over Wi-Fi (two steps + paced HTTP) and the TCP → HTTP fallback — both on unless turned off
    if ('gentle' in patch) c.gentle = patch.gentle !== false;
    if ('httpFallback' in patch) c.httpFallback = patch.httpFallback !== false;
    if ('httpPort' in patch) { const hp = +patch.httpPort; if (hp >= 1 && hp <= 65535) c.httpPort = hp; else delete c.httpPort; }
    if ((c.kind || 'meshtastic') !== oldKind) {
      // another radio family on this slot: replace the connector, keep the shared node list
      try { link.mesh.disconnect(); } catch (_) {}
      link.mesh.removeAllListeners();
      this._create(c);
    } else Object.assign(link.mesh.settings, this._meshSettings(c));
    if (patch.makeActive !== false) this.settings.activeLink = id;
    this.onSave();
    return c;
  }

  removeLink(id) {
    const l = this.links.get(id);
    if (!l) return false;
    if (this.links.size === 1) { l.mesh.disconnect(); return false; }     // always keep one
    l.mesh.disconnect();
    l.mesh.removeAllListeners();
    this.links.delete(id);
    this.settings.links = this.settings.links.filter(x => x.id !== id);
    if (this.settings.activeLink === id) this.settings.activeLink = this.settings.links[0].id;
    this.onSave();
    return true;
  }

  applyGlobals() { for (const l of this.links.values()) Object.assign(l.mesh.settings, this._meshSettings(l.cfg)); }

  autoConnectAll() {
    for (const l of this.links.values()) {
      const c = l.cfg;
      if (!c.autoConnect) continue;
      if (c.transport === 'serial' ? (c.serialPath && c.serialPath !== 'WEB' && c.serialPath !== 'BLE') : !!c.host) l.mesh.connect();
    }
  }
  disconnectAll() { for (const l of this.links.values()) { try { l.mesh.disconnect(); } catch (_) {} } }

  /* ---------- groups / delete / auto-clean ---------- */

  setGroup(nums, group) {
    const g = GROUPS.includes(group) ? group : null;
    for (const n of nums) { const k = n >>> 0; if (g) this.meta.groups[k] = g; else delete this.meta.groups[k]; }
  }

  deleteNodes(nums, fromDevice) {
    let n = 0;
    for (const x of nums) {
      const num = x >>> 0;
      if (this.shared.isMine(num)) continue;                // never delete our own radios
      if (this.nodes.delete(num)) n++;
      delete this.meta.groups[num];
      delete this.meta.notes[num];
      this.meta.deleted[num] = nowS();
      for (const l of this.links.values()) {
        l.mesh.online.delete(num);
        if (fromDevice && l.mesh.ready) l.mesh.adminRemoveNode(num).catch(() => {});
      }
    }
    return n;
  }

  // nodes without a group that were not heard for autoDeleteDays are removed
  autoClean() {
    const days = +this.settings.autoDeleteDays || 0;
    if (days <= 0) return 0;
    const cut = nowS() - days * 86400;
    const del = [];
    for (const n of this.nodes.values()) {
      if (this.meta.groups[n.num] || this.meta.notes[n.num] || this.shared.isMine(n.num)) continue;   // grouped / with a note / own radios stay
      const last = n.lastHeard || n.firstSeen || 0;
      if (last && last < cut) del.push(n.num);
    }
    if (del.length) this.deleteNodes(del, false);
    // forget tombstones after a year so the list stays small
    const old = nowS() - 365 * 86400;
    for (const [k, t] of Object.entries(this.meta.deleted)) if (t < old) delete this.meta.deleted[k];
    return del.length;
  }

  /* ---------- views ---------- */

  linkInfo(l) {
    const m = l.mesh, c = l.cfg;
    const me = m.my ? this.nodes.get(m.my.myNodeNum) : null;
    return {
      id: c.id, kind: c.kind || 'meshtastic', label: c.label, transport: c.transport, host: c.host, port: c.port, serialPath: c.serialPath, autoConnect: c.autoConnect,
      gentle: c.gentle !== false, httpFallback: c.httpFallback !== false, httpNow: !!m._useHttp,
      state: m.state, ready: m.ready, link: m.sock === 'serial-bridge' ? (c.serialPath === 'BLE' ? 'ble' : 'webserial') : m._useHttp ? 'http' : c.transport,
      node: m.my ? { num: m.my.myNodeNum, name: me ? me.name : '', short: me ? me.short : '', hw: me ? me.hwModel : '', fw: (m.metadata && m.metadata.firmware) || m.my.firmwareVersion || '' } : null,
      lora: m.lora, stats: { rx: m.rxCount, tx: m.txCount, startedAt: m.startedAt },
      // 3.9.7: the channel list for both radio families (Meshtastic: enabled channels only) — the Automation and MQTT tabs pick from it
      channels: [...m.channels.values()].filter(x => c.kind === 'meshcore' || (x.role || 0) > 0).sort((a, b) => a.index - b.index).map(x => ({ index: x.index, name: x.name, uplink: !!x.uplink }))
    };
  }

  snapshot() {
    // my / channels / lora of the top bar and the Meshtastic chat come from a Meshtastic radio when there is one
    const picked = this.pick();
    let act = picked;
    if (act.cfg.kind === 'meshcore') {
      const mt = [...this.links.values()].filter(l => l.cfg.kind !== 'meshcore');
      act = mt.find(l => l.mesh.ready) || mt.find(l => l.cfg.id === this.settings.activeLink) || mt[0] || act;
    }
    const m = act.mesh;
    const nodes = [];
    // 3.9.3: our own radios without GPS get the "my position" from Settings, so map lines, coverage and line of sight work
    const hp = this.settings.homePos, hpOk = hp && isFinite(hp.lat) && isFinite(hp.lon) && Math.abs(hp.lat) <= 90 && Math.abs(hp.lon) <= 180 && !(hp.lat === 0 && hp.lon === 0);
    for (const n of this.nodes.values()) {
      const p = m._pub(n); p.group = this.meta.groups[n.num] || null; p.note = this.meta.notes[n.num] || null;
      if (hpOk && this.shared.isMine(n.num) && !(isFinite(p.lat) && isFinite(p.lon) && p.lat != null && p.lon != null && !(p.lat === 0 && p.lon === 0))) { p.lat = +hp.lat; p.lon = +hp.lon; p.posHome = true; }
      nodes.push(p);
    }
    nodes.sort((a, b) => (b.lastHeard || 0) - (a.lastHeard || 0));
    // messages from all radios, deduplicated (the same packet heard by two radios)
    const seen = new Set(), messages = [], events = [];
    const srcs = [...this.links].concat(this.mqttMesh ? [['M', { mesh: this.mqttMesh }]] : []);
    for (const [id, l] of srcs) {
      for (const x of l.mesh.messages) { const k = x.id + ':' + x.from; if (x.id && seen.has(k)) continue; seen.add(k); messages.push({ ...x, link: id }); }
      for (const e of l.mesh.events) events.push({ ...e, link: id });
    }
    messages.sort((a, b) => a.time - b.time);
    events.sort((a, b) => a.time - b.time);
    let rx = 0, tx = 0;
    const activity = new Map();
    for (const l of this.links.values()) {
      rx += l.mesh.rxCount; tx += l.mesh.txCount;
      for (const a of l.mesh._packetMinutes.slice(-60)) activity.set(a.t, (activity.get(a.t) || 0) + a.n);
    }
    const anyConnected = [...this.links.values()].some(l => l.mesh.state === 'connected');
    const anyConnecting = [...this.links.values()].some(l => l.mesh.state === 'connecting');
    return {
      state: anyConnected ? 'connected' : anyConnecting ? 'connecting' : 'disconnected',
      ready: [...this.links.values()].some(l => l.mesh.ready),
      my: m.my, lora: m.lora, metadata: m.metadata || null, transport: act.cfg.transport,
      link: m.sock === 'serial-bridge' ? 'webserial' : act.cfg.transport,
      activeLink: picked.cfg.id, snapKind: act.cfg.kind || 'meshtastic',
      links: [...this.links.values()].map(l => this.linkInfo(l)),
      nodes,
      channels: [...m.channels.values()].sort((a, b) => a.index - b.index),
      messages: messages.slice(-400),
      events: events.slice(-200),
      activity: [...activity.entries()].sort((a, b) => a[0] - b[0]).map(([t, n]) => ({ t, n })).slice(-60),
      stats: { rx, tx, startedAt: m.startedAt },
      groupNames: this.settings.groupNames, autoDeleteDays: this.settings.autoDeleteDays
    };
  }

  serializeNode(num) {
    const n = this.nodes.get(num >>> 0);
    if (!n) return null;
    return { ...this.pick().mesh._pub(n), group: this.meta.groups[n.num] || null, note: this.meta.notes[n.num] || null, telemetry: n.telemetry };
  }

  /* ---------- persistence ---------- */

  toPersist() {
    const links = {};
    for (const [id, l] of this.links) {
      const p = l.mesh.toPersist();
      links[id] = { messages: p.messages, events: p.events, my: p.my, lora: p.lora, channels: p.channels };
    }
    if (this.mqttMesh) { const p = this.mqttMesh.toPersist(); links.M = { messages: p.messages, events: p.events }; }
    const nodes = this.any().toPersist().nodes.map(n => ({ ...n, firstSeen: (this.nodes.get(n.num) || {}).firstSeen || null, via: (this.nodes.get(n.num) || {}).via || null }));
    return { version: 2, savedAt: nowS(), nodes, meta: this.meta, links };
  }

  loadPersist(s) {
    if (!s || !s.nodes) return;
    const first = this.any();
    // nodes go through the connection's loader (hw/telemetry fixes), then into the shared map
    if (s.version === 2) {
      first.loadPersist({ nodes: s.nodes });
      for (const [id, l] of this.links) {
        const p = (s.links || {})[id];
        if (!p) continue;
        l.mesh.messages = p.messages || []; l.mesh.events = p.events || []; l.mesh.my = p.my || null; l.mesh.lora = p.lora || null;
        for (const c of p.channels || []) l.mesh.channels.set(c.index, { ...c, pskLen: 0 });
      }
      if (this.mqttMesh && s.links && s.links.M) { this.mqttMesh.messages = s.links.M.messages || []; this.mqttMesh.events = s.links.M.events || []; }
      this.meta = { groups: (s.meta && s.meta.groups) || {}, deleted: (s.meta && s.meta.deleted) || {}, notes: (s.meta && s.meta.notes) || {} };
    } else {
      first.loadPersist(s);   // 0.1.5/0.1.6 single-radio file → link A
    }
    const t = nowS();
    for (const n of this.nodes.values()) if (!n.firstSeen) n.firstSeen = n.lastHeard || t;
  }

  // favourites kept in the browser by older versions
  setNote(num, text) {
    const k = num >>> 0, t = String(text || '').trim().slice(0, 500);
    if (t) this.meta.notes[k] = t; else delete this.meta.notes[k];
    return t;
  }

  importFavs(nums) { for (const x of nums || []) if (!this.meta.groups[x >>> 0]) this.meta.groups[x >>> 0] = 'fav'; }
}

module.exports = { LinkManager, MAX_LINKS, GROUPS, KINDS };
