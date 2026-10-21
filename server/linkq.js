/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · linkq.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// IP link quality (3.6): a short ping series to every radio reached over TCP / HTTP — latency, jitter, loss.
// ICMP ping only: a second TCP connection would kick our own client off the Meshtastic node.
'use strict';
const { execFile } = require('child_process');

const WIN = process.platform === 'win32';
const nowS = () => Math.floor(Date.now() / 1000);

// reply lines only (they carry TTL) — the Windows summary "Minimum = 1ms…" must not count as replies when one is lost
function parsePing(out) {
  const times = [];
  for (const line of String(out || '').split(/\r?\n/)) {
    if (!/ttl/i.test(line)) continue;
    const m = /[=<]\s*(\d+(?:[.,]\d+)?)\s*ms/i.exec(line);
    if (m) times.push(parseFloat(m[1].replace(',', '.')));
  }
  return times;
}

function pingSeries(host, count = 3) {
  return new Promise((resolve) => {
    if (!/^[\w.:\-\[\]]+$/.test(host) || host.startsWith('-')) return resolve({ sent: count, times: [] });
    const args = WIN ? ['-n', String(count), '-w', '1000', host] : ['-c', String(count), '-W', '1', '-i', '0.3', host];
    execFile('ping', args, { timeout: 8000, windowsHide: true, encoding: 'latin1' }, (err, out) => {
      if (err && err.code === 'ENOENT') return resolve({ missing: true });
      const times = parsePing(out);
      const got = times.slice(0, count);
      resolve({ sent: count, times: got });
    });
  });
}

class LinkQuality {
  constructor(links, getSettings, alarms) {
    this.links = links; this.settings = getSettings; this.alarms = alarms;
    this.data = new Map();           // link id → { host, series: [{t, times, sent}], missing }
    this.busy = false;
    this.timer = setInterval(() => this.tick().catch(() => {}), 10000);
  }
  targets() {
    const out = [];
    for (const [id, l] of this.links.links) {
      const c = l.cfg;
      if ((c.transport === 'tcp' || c.transport === 'http') && c.host && l.mesh.state !== 'disconnected') out.push({ id, host: c.host });
    }
    return out;
  }
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      const tg = this.targets(), ids = new Set(tg.map(x => x.id));
      for (const id of [...this.data.keys()]) if (!ids.has(id)) { this.data.delete(id); if (this.alarms) this.alarms.close('link:' + id); }
      for (const { id, host } of tg) {
        let d = this.data.get(id);
        if (!d || d.host !== host) { d = { host, series: [] }; this.data.set(id, d); }
        const r = await pingSeries(host);
        if (r.missing) { d.missing = true; continue; }
        d.series.push({ t: nowS(), times: r.times, sent: r.sent });
        if (d.series.length > 30) d.series.shift();
        this.evaluate(id, d);
      }
    } finally { this.busy = false; }
  }
  stats(d) {
    if (!d || !d.series.length) return null;
    const all = d.series.flatMap(s => s.times), sent = d.series.reduce((a, s) => a + s.sent, 0);
    let jit = 0, jn = 0;
    for (const s of d.series) for (let i = 1; i < s.times.length; i++) { jit += Math.abs(s.times[i] - s.times[i - 1]); jn++; }
    const avg = all.length ? all.reduce((a, b) => a + b, 0) / all.length : null;
    return { host: d.host, avg: avg == null ? null : Math.round(avg * 10) / 10, max: all.length ? Math.max(...all) : null, jitter: jn ? Math.round(jit / jn * 10) / 10 : 0,
      loss: sent ? Math.round((1 - all.length / sent) * 1000) / 10 : 0, series: d.series.length, t: d.series[d.series.length - 1].t };
  }
  evaluate(id, d) {
    if (!this.alarms) return;
    const s = this.stats(d), st = this.settings() || {};
    const rtt = st.ipRttMs || 100, jt = st.ipJitterMs || 50, ls = st.ipLossPct ?? 5;
    if (!s || s.series < 6) return;
    const bad = (s.avg != null && s.avg > rtt) || s.jitter > jt || s.loss > ls || s.avg == null;
    const fine = s.avg != null && s.avg < rtt * 0.8 && s.jitter < jt * 0.8 && s.loss < ls * 0.8;
    if (bad) this.alarms.open('link:' + id, 'warn', 'link', `Лоша IP връзка с радио ${id} (${d.host}): ${s.avg == null ? 'няма отговор' : s.avg + ' ms ±' + s.jitter + ', загуби ' + s.loss + ' %'}`, null, id);
    else if (fine) this.alarms.close('link:' + id);
  }
  info() {
    const out = {};
    for (const [id, d] of this.data) out[id] = d.missing ? { missing: true, host: d.host } : this.stats(d);
    return out;
  }
}

module.exports = { LinkQuality, pingSeries, parsePing };
