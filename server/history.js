/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · history.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// Dashboard history and "network health" (3.3).
// stats_hourly keeps one row per hour and network, so 7 / 30 day charts survive the cleaning of old packets.
'use strict';

const nowS = () => Math.floor(Date.now() / 1000);
const PRESET_SF = { LONG_FAST: 11, LONG_SLOW: 12, VERY_LONG_SLOW: 12, LONG_MODERATE: 11, LONG_TURBO: 11, MEDIUM_SLOW: 10, MEDIUM_FAST: 9, SHORT_SLOW: 8, SHORT_FAST: 7, SHORT_TURBO: 7 };
// demodulation limit of LoRa: SF7 −7.5 dB … SF12 −20 dB; reserve = SNR − limit
const snrLimit = (sf) => sf ? -2.5 * (sf - 4) : null;
const med = (arr) => { const v = arr.filter(x => x != null && isFinite(x)).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const r1 = (x) => x == null ? null : Math.round(x * 10) / 10;
const NET = "CASE WHEN port >= 1000 THEN 'mc' ELSE 'mt' END";
const MSG_PORTS = '(1, 1002, 1005)';

class History {
  constructor(db, links, getSettings, alarms) {
    this.db = db; this.links = links; this.settings = getSettings; this.alarms = alarms;
    this.ins = db.prepare('INSERT OR REPLACE INTO stats_hourly (hour, net, packets, msgs, active, rssi, snr, noise, chutil, airutil) VALUES (?,?,?,?,?,?,?,?,?,?)');
    this.t0 = setTimeout(() => { try { this.rollup(); } catch (_) {} }, 3000);
    this.timer = setInterval(() => { try { this.rollup(); } catch (_) {} }, 60000);
  }

  // spreading factor of a radio: the preset (Meshtastic), the custom value, or the MeshCore radio parameters
  sfOf(id) {
    const l = this.links.links.get(id);
    const lo = l && l.mesh.lora;
    if (!lo) return null;
    return lo.sf || PRESET_SF[lo.presetName] || null;
  }
  reserveOf(snr, linkId) { const lim = snrLimit(this.sfOf(linkId)); return snr == null || lim == null ? null : r1(snr - lim); }

  myNums() { const s = []; for (const l of this.links.links.values()) if (l.mesh.my) s.push(l.mesh.my.myNodeNum); return s; }

  // completed hours since the last rolled one (at most 31 days back)
  rollup() {
    const cur = Math.floor(nowS() / 3600) * 3600;
    const last = this.db.prepare('SELECT MAX(hour) h FROM stats_hourly').get().h;
    const first = this.db.prepare('SELECT MIN(ts) t FROM packets').get().t;
    if (first == null) return 0;
    let from = Math.max(last != null ? last + 3600 : Math.floor(first / 3600) * 3600, cur - 31 * 86400);
    if (from >= cur) return 0;
    const rows = this.db.prepare(`SELECT (ts / 3600) * 3600 h, ${NET} net, COUNT(*) n, SUM(CASE WHEN port IN ${MSG_PORTS} THEN 1 ELSE 0 END) msgs,
      COUNT(DISTINCT NULLIF(pfrom, 0)) active, AVG(CASE WHEN hops = 0 THEN rssi END) rssi, AVG(CASE WHEN hops = 0 THEN snr END) snr, AVG(CASE WHEN hops = 0 THEN noise END) noise
      FROM packets WHERE ts >= ? AND ts < ? AND via_mqtt = 0 GROUP BY h, net`).all(from, cur);
    const mine = this.myNums();
    const tele = mine.length ? this.db.prepare(`SELECT (ts / 3600) * 3600 h, AVG(chutil) c, AVG(airutil) a FROM telemetry WHERE ts >= ? AND ts < ? AND num IN (${mine.map(() => '?').join(',')}) GROUP BY h`).all(from, cur, ...mine) : [];
    const tm = new Map(tele.map(t => [t.h, t]));
    const seen = new Set();
    for (const r of rows) {
      const t = r.net === 'mt' ? tm.get(r.h) : null;
      this.ins.run(r.h, r.net, r.n, r.msgs, r.active, r1(r.rssi), r1(r.snr), r1(r.noise), t ? r1(t.c) : null, t ? r1(t.a) : null);
      seen.add(r.h);
    }
    // hours without traffic still count as "rolled" (keeps the next rollup short)
    for (let h = from; h < cur; h += 3600) if (!seen.has(h)) this.ins.run(h, 'none', 0, 0, 0, null, null, null, null, null);
    return rows.length;
  }

  dash(hours) {
    hours = [1, 6, 24, 168, 720].includes(hours) ? hours : 24;
    const now = nowS(), since = now - hours * 3600, prev = since - hours * 3600;
    const step = hours <= 1 ? 300 : hours <= 6 ? 900 : hours <= 168 ? 3600 : 6 * 3600;
    const series = new Map();
    const put = (t, net, n, active) => { const k = Math.floor(t / step) * step; const s = series.get(k) || { t: k, mt: 0, mc: 0, active: 0 }; if (net === 'mt' || net === 'mc') s[net] += n; s.active = Math.max(s.active, active || 0); series.set(k, s); };
    if (hours <= 6) {
      for (const r of this.db.prepare(`SELECT (ts / ${step}) * ${step} b, ${NET} net, COUNT(*) n, COUNT(DISTINCT NULLIF(pfrom, 0)) a FROM packets WHERE ts >= ? GROUP BY b, net`).all(since)) put(r.b, r.net, r.n, r.a);
    } else {
      this.rollup();
      const curH = Math.floor(now / 3600) * 3600;
      for (const r of this.db.prepare("SELECT hour, net, packets, active FROM stats_hourly WHERE hour >= ? AND net != 'none'").all(Math.floor(since / 3600) * 3600)) put(r.hour, r.net, r.packets, r.active);
      for (const r of this.db.prepare(`SELECT ${NET} net, COUNT(*) n, COUNT(DISTINCT NULLIF(pfrom, 0)) a FROM packets WHERE ts >= ? GROUP BY net`).all(curH)) put(curH, r.net, r.n, r.a);
    }
    for (let t = Math.floor(since / step) * step; t <= now; t += step) if (!series.has(t)) series.set(t, { t, mt: 0, mc: 0, active: 0 });
    const tot = (a, b) => this.db.prepare(`SELECT COUNT(*) n, COUNT(DISTINCT NULLIF(pfrom, 0)) active, SUM(CASE WHEN port IN ${MSG_PORTS} THEN 1 ELSE 0 END) msgs FROM packets WHERE ts >= ? AND ts < ?`).get(a, b);
    const cur = tot(since, now + 1), old = tot(prev, since);
    const trend = (a, b) => b ? Math.round((a - b) / b * 100) : null;
    return {
      hours, step,
      totals: { packets: cur.n, perHour: r1(cur.n / hours), active: cur.active, msgs: cur.msgs || 0,
        trend: { packets: trend(cur.n, old.n), active: trend(cur.active, old.active), msgs: trend(cur.msgs || 0, old.msgs || 0) } },
      series: [...series.values()].sort((a, b) => a.t - b.t),
      alarms: this.alarms ? this.alarms.summary() : null
    };
  }

  // five explained indicators: ok / warn / bad / unknown, value, why, what to do
  health() {
    const st = this.settings() || {};
    const now = nowS(), out = [];
    const L = [...this.links.links.values()];
    // 1. radios
    const expected = L.filter(l => (l.cfg.transport === 'serial' ? !!l.cfg.serialPath : !!l.cfg.host));
    const ready = expected.filter(l => l.mesh.ready);
    out.push({ key: 'radios', name: 'Връзка с радиата', state: !expected.length ? 'unknown' : ready.length === expected.length ? 'ok' : ready.length ? 'warn' : 'bad',
      value: expected.length ? ready.length + ' / ' + expected.length : '—',
      why: expected.length ? (ready.length === expected.length ? 'всички добавени радиа са свързани' : 'без връзка: ' + expected.filter(l => !l.mesh.ready).map(l => (l.cfg.kind === 'meshcore' ? '◆' : '') + l.cfg.id).join(', ')) : 'няма добавено радио',
      whyEn: expected.length ? (ready.length === expected.length ? 'every added radio is connected' : 'no link: ' + expected.filter(l => !l.mesh.ready).map(l => (l.cfg.kind === 'meshcore' ? '◆' : '') + l.cfg.id).join(', ')) : 'no radio added',
      todo: ready.length === expected.length ? '' : 'Провери кабела / IP адреса в „Свържи“; виж „Събития“ → Аларми.', todoEn: ready.length === expected.length ? '' : 'Check the cable / IP address in “Connect”; see “Events” → Alarms.' });
    // 2. air (channel utilisation of own Meshtastic radios)
    const high = st.chutilHigh || 40;
    const ch = L.filter(l => !l.mesh.isMeshCore && l.mesh.ready && l.mesh.my).map(l => (this.links.nodes.get(l.mesh.my.myNodeNum) || {}).chUtil).filter(x => x != null);
    const cu = ch.length ? Math.max(...ch) : null;
    out.push({ key: 'air', name: 'Натоварване на ефира', state: cu == null ? 'unknown' : cu < 25 ? 'ok' : cu < high ? 'warn' : 'bad', value: cu == null ? '—' : r1(cu) + ' %',
      why: cu == null ? 'няма данни (Meshtastic радиото праща Channel utilization с телеметрията си)' : cu < 25 ? 'под 25 % — нормално' : cu < high ? 'над 25 % фърмуерът отлага неважните пакети (телеметрия, позиция)' : 'над ' + high + ' % — ефирът е задръстен, пакети се губят',
      whyEn: cu == null ? 'no data (the Meshtastic radio sends Channel utilization with its telemetry)' : cu < 25 ? 'below 25 % — normal' : cu < high ? 'above 25 % the firmware delays unimportant packets (telemetry, position)' : 'above ' + high + ' % — the air is congested, packets are lost',
      todo: cu != null && cu >= 25 ? 'Намали честотата на телеметрията/позицията или броя на нодовете с роля ROUTER/REPEATER наоколо.' : '', todoEn: cu != null && cu >= 25 ? 'Send telemetry/position less often or reduce the ROUTER/REPEATER nodes around.' : '' });
    // 3. noise floor of own Meshtastic radios vs its 24 h median
    let nz = null;
    for (const l of L) {
      if (!l.mesh.my) continue;
      const me = this.links.nodes.get(l.mesh.my.myNodeNum), curN = me && me.local && me.local.noiseFloor;
      if (curN == null) continue;
      const m = med(this.db.prepare('SELECT noise FROM telemetry WHERE num = ? AND ts >= ? AND noise IS NOT NULL').all(l.mesh.my.myNodeNum, now - 86400).map(r => r.noise));
      const d = m == null ? null : curN - m;
      if (!nz || (d ?? -99) > (nz.d ?? -99)) nz = { id: l.cfg.id, cur: curN, med: m, d };
    }
    out.push({ key: 'noise', name: 'Шум', state: !nz ? 'unknown' : nz.d == null ? 'ok' : nz.d <= 3 ? 'ok' : nz.d <= 6 ? 'warn' : 'bad',
      value: nz ? nz.cur + ' dBm' + (nz.d != null ? ' (' + (nz.d >= 0 ? '+' : '') + r1(nz.d) + ' dB)' : '') : '—',
      why: !nz ? 'няма шумов под (идва с LocalStats на Meshtastic радиото или статистиката на MeshCore радиото)' : nz.med == null ? 'още няма история за 24 ч' : 'спрямо медианата за 24 ч ' + r1(nz.med) + ' dBm',
      whyEn: !nz ? 'no noise floor (comes with LocalStats of the Meshtastic radio or the MeshCore radio statistics)' : nz.med == null ? 'no 24 h history yet' : 'against the 24 h median ' + r1(nz.med) + ' dBm',
      todo: nz && nz.d > 3 ? 'Наблизо има смущение: друго радио, захранване, LED осветление. Провери антената и кабела.' : '', todoEn: nz && nz.d > 3 ? 'Interference nearby: another radio, a power supply, LED lighting. Check the antenna and cable.' : '' });
    // 4. signal reserve of directly heard packets in the last hour
    const res = [];
    for (const r of this.db.prepare('SELECT snr, src FROM packets WHERE ts >= ? AND hops = 0 AND snr IS NOT NULL AND via_mqtt = 0').all(now - 3600)) { const v = this.reserveOf(r.snr, r.src); if (v != null) res.push(v); }
    const rm = med(res);
    out.push({ key: 'reserve', name: 'Резерв на сигнала', state: rm == null ? 'unknown' : rm >= 5 ? 'ok' : rm >= 0 ? 'warn' : 'bad', value: rm == null ? '—' : (rm >= 0 ? '+' : '') + r1(rm) + ' dB',
      why: rm == null ? 'няма директно чути пакети за последния час' : 'медиана на (SNR − праг на SF) за ' + res.length + ' директно чути пакета за 1 ч',
      whyEn: rm == null ? 'no directly heard packets in the last hour' : 'median of (SNR − SF limit) for ' + res.length + ' directly heard packets in 1 h',
      todo: rm != null && rm < 5 ? 'Малък резерв: по-висока/по-добра антена, по-къс кабел или по-бавен preset.' : '', todoEn: rm != null && rm < 5 ? 'Low reserve: a higher/better antenna, a shorter cable or a slower preset.' : '' });
    // 5. activity: share of nodes heard in 7 days that are within their automatic packet interval
    const mtOnline = [...this.links.nodes.values()].filter(n => (n.net || 'mt') === 'mt' && now - (n.lastHeard || 0) <= 3600).length;
    let mtH = st.beaconMtHours || 3; if (mtOnline > 40) mtH *= 1 + 0.075 * (mtOnline - 40);
    const week = [...this.links.nodes.values()].filter(n => !this.links.shared.isMine(n.num) && n.lastHeard && now - n.lastHeard <= 7 * 86400);
    const okN = week.filter(n => now - n.lastHeard <= (n.net === 'mc' ? (st.beaconMcHours || 12) : mtH) * 3600 * 1.1).length;
    const share = week.length ? Math.round(okN / week.length * 100) : null;
    out.push({ key: 'activity', name: 'Активност на нодовете', state: share == null ? 'unknown' : share >= 70 ? 'ok' : share >= 40 ? 'warn' : 'bad', value: share == null ? '—' : share + ' % (' + okN + ' / ' + week.length + ')',
      why: share == null ? 'няма нодове, чути за 7 дни' : 'дял от чутите за 7 дни, които са пратили автоматичния си пакет навреме',
      whyEn: share == null ? 'no nodes heard in 7 days' : 'share of the nodes heard in 7 days that sent their automatic packet on time',
      todo: share != null && share < 70 ? 'Много нодове мълчат: изключени, извън обхват или с променена честота/preset.' : '', todoEn: share != null && share < 70 ? 'Many nodes are silent: switched off, out of range or on another frequency/preset.' : '' });
    const order = { bad: 3, warn: 2, ok: 1, unknown: 0 };
    const worst = out.reduce((a, b) => order[b.state] > order[a] ? b.state : a, 'unknown');
    return { overall: worst, items: out, t: now };
  }
}

module.exports = { History, snrLimit, PRESET_SF };
