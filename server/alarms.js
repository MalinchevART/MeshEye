/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · alarms.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// Alarms (3.2): states that need attention, with levels and "acknowledge".
// Evaluated every few seconds from the live state — an alarm opens when its condition holds and closes by itself when it clears.
//   radio:<id>  critical  the radio has no link for > 20 s (USB) / 45 s (TCP, HTTP) — not after a manual disconnect
//   offline:<n> warning   a node in a group (Favorites / Group 1 / Group 2) was online and is lost
//   batt:<n>    warning   low battery on an own radio or a grouped node
//   noise:<id>  warning   the noise floor of an own radio (Meshtastic LocalStats / MeshCore stats) rose X dB above its 24 h median
'use strict';

const nowS = () => Math.floor(Date.now() / 1000);

class Alarms {
  constructor(db, links, getSettings) {
    this.db = db; this.links = links; this.settings = getSettings;
    this.listeners = [];
    this.downSince = new Map();
    this.readySeen = new Set();
    this.seenOnline = new Set();
    this.noiseCache = new Map();
    // a restart starts clean: whatever was open is closed (the conditions are checked again)
    try { db.prepare("UPDATE alarms SET closed = ?, text = text || ' (затворена при рестарт)' WHERE closed IS NULL").run(nowS()); } catch (_) {}
    this.q = {
      open: db.prepare('SELECT * FROM alarms WHERE key = ? AND closed IS NULL'),
      ins: db.prepare('INSERT INTO alarms (key, level, kind, num, link, text, opened) VALUES (?,?,?,?,?,?,?)'),
      upd: db.prepare('UPDATE alarms SET text = ? WHERE id = ?'),
      close: db.prepare('UPDATE alarms SET closed = ? WHERE key = ? AND closed IS NULL'),
      openAll: db.prepare('SELECT key FROM alarms WHERE closed IS NULL')
    };
    links.on('ready', (id) => this.readySeen.add(id));
    links.on('notice', (id, n) => { try { if (n && n.text) this.open('notice:' + id + ':' + n.key, n.level === 'crit' ? 'crit' : 'warn', 'radio', n.text, null, id); } catch (_) {} });   // 3.9.8 К13/К14
    this.timer = setInterval(() => { try { this.tick(); } catch (_) {} }, 5000);
  }

  on(fn) { this.listeners.push(fn); }
  _emit(ev, a) { for (const fn of this.listeners) { try { fn(ev, a); } catch (_) {} } }

  open(key, level, kind, text, num, link) {
    const cur = this.q.open.get(key);
    if (cur) { if (cur.text !== text) this.q.upd.run(text, cur.id); return; }
    const r = this.q.ins.run(key, level, kind, num ?? null, link ?? null, text, nowS());
    this._emit('open', { id: Number(r.lastInsertRowid), key, level, kind, num, link, text, opened: nowS() });
  }
  close(key) { const r = this.q.close.run(nowS(), key); if (r.changes) this._emit('close', { key }); }

  tick() {
    const st = this.settings() || {};
    const now = nowS(), openKeys = new Set(this.q.openAll.all().map(x => x.key));
    const want = new Set();
    // 1) radios
    for (const [id, l] of this.links.links) {
      const m = l.mesh, c = l.cfg;
      const name = (m.my && this.links.nodes.get(m.my.myNodeNum) || {}).name || c.label || '';
      const ok = m.state === 'connected' && m.ready;
      const expected = !m._manual && (this.readySeen.has(id) || c.autoConnect) && (c.transport === 'serial' ? !!c.serialPath : !!c.host);
      if (ok || !expected) { this.downSince.delete(id); continue; }
      if (!this.downSince.has(id)) this.downSince.set(id, now);
      const thr = c.transport === 'serial' ? (st.alarmUsbSec || 20) : (st.alarmIpSec || 45);
      if (now - this.downSince.get(id) >= thr) {
        want.add('radio:' + id);
        this.open('radio:' + id, 'crit', 'radio', `Радио ${c.kind === 'meshcore' ? '◆' : ''}${id}${name ? ' (' + name + ')' : ''} няма връзка`, null, id);
      }
    }
    const anyReady = [...this.links.links.values()].some(l => l.mesh.ready);
    const mesh = this.links.any();
    const groups = this.links.meta.groups || {};
    const thrB = st.lowBatteryPct ?? 15;
    // 2) grouped nodes lost / low battery (also own radios)
    for (const n of this.links.nodes.values()) {
      const mine = this.links.shared.isMine(n.num), grouped = !!groups[n.num];
      if (!mine && !grouped) continue;
      const online = mesh.isOnline(n) || this.links.shared.isMineReady(n.num);
      if (online) this.seenOnline.add(n.num);
      if (grouped && !mine && anyReady && !online && this.seenOnline.has(n.num)) {
        want.add('offline:' + n.num);
        this.open('offline:' + n.num, 'warn', 'node', `${n.name || '!' + (n.num >>> 0).toString(16)} е изгубен от мрежата`, n.num, n.via);
      }
      const k = 'batt:' + n.num;
      if (n.batt != null && n.batt > 0 && n.batt <= 100 && (now - (n.lastHeard || 0)) < 86400) {
        if (n.batt <= thrB || (openKeys.has(k) && n.batt <= thrB + 5)) { want.add(k); this.open(k, 'warn', 'batt', `Ниска батерия ${n.batt}% — ${n.name || '!' + (n.num >>> 0).toString(16)}`, n.num, n.via); }
      }
    }
    // 3) noise floor of own Meshtastic radios (LocalStats) against the median of the last 24 h
    const rise = st.noiseRiseDb ?? 6;
    if (rise > 0) for (const [id, l] of this.links.links) {
      const m = l.mesh;
      if (!m.ready || !m.my) continue;            // Meshtastic LocalStats or MeshCore radio statistics
      const me = this.links.nodes.get(m.my.myNodeNum);
      const cur = me && me.local && me.local.noiseFloor;
      if (cur == null) continue;
      let c = this.noiseCache.get(id);
      if (!c || now - c.t > 300) {
        const rows = this.db.prepare('SELECT noise FROM telemetry WHERE num = ? AND ts >= ? AND noise IS NOT NULL ORDER BY noise').all(m.my.myNodeNum, now - 86400).map(r => r.noise);
        c = { t: now, med: rows.length >= 6 ? rows[rows.length >> 1] : null };
        this.noiseCache.set(id, c);
      }
      if (c.med == null) continue;
      const key = 'noise:' + id, d = Math.round((cur - c.med) * 10) / 10;
      if (d >= rise || (openKeys.has(key) && d >= rise - 2)) { want.add(key); this.open(key, 'warn', 'noise', `Шумът при радио ${id} се вдигна: ${cur} dBm (+${d} dB над средното за 24 ч ${c.med} dBm)`, null, id); }
    }
    for (const k of openKeys) if (!want.has(k) && !k.startsWith('link:') && !k.startsWith('notice:')) this.close(k);   // notice:* (radio warnings) stay until acknowledged     // link:<id> belongs to linkq.js
  }

  list(o = {}) {
    const where = [], args = [];
    if (!o.closed) where.push('closed IS NULL');
    if (o.level) { where.push('level = ?'); args.push(o.level); }
    if (o.unacked) where.push('ack_ts IS NULL');
    return this.db.prepare('SELECT * FROM alarms' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY (closed IS NULL) DESC, opened DESC LIMIT ?').all(...args, Math.min(1000, o.limit || 300));
  }
  ack(id, all) {
    const r = all ? this.db.prepare('UPDATE alarms SET ack_ts = ? WHERE ack_ts IS NULL').run(nowS())
      : this.db.prepare('UPDATE alarms SET ack_ts = ? WHERE id = ? AND ack_ts IS NULL').run(nowS(), id | 0);
    return r.changes;
  }
  summary() {
    const open = this.db.prepare('SELECT id, level, kind, num, link, text, opened, ack_ts FROM alarms WHERE closed IS NULL ORDER BY opened DESC').all();
    const unacked = this.db.prepare('SELECT COUNT(*) n FROM alarms WHERE ack_ts IS NULL AND (closed IS NULL OR closed >= ?)').get(nowS() - 86400).n;
    return { crit: open.filter(a => a.level === 'crit').length, warn: open.filter(a => a.level === 'warn').length, unacked, recent: open.slice(0, 10) };
  }
}

module.exports = { Alarms };
