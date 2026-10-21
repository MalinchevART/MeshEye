/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/telemetry.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — telemetry history from the database: up to 4 nodes compared, 1 h … 30 days, RF triad */
'use strict';

(function () {
  if (!$('#tlBatt') || typeof Chart === 'undefined') return;
  const TL = { nodes: [], range: '24h', charts: {}, data: {}, loading: false };
  const COLORS = ['#21E66F', '#38bdf8', '#facc15', '#c084fc'];
  const RANGE_S = { '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800, '30d': 2592000 };
  try { const s = JSON.parse(localStorage.getItem('om-tele') || 'null'); if (s) { TL.nodes = (s.nodes || []).slice(0, 4); TL.range = s.range || '24h'; } } catch (_) {}
  const save = () => { try { localStorage.setItem('om-tele', JSON.stringify({ nodes: TL.nodes, range: TL.range })); } catch (_) {} };
  const nodeOf = (num) => (S.snap.nodes || []).find(n => n.num === num);
  const label = (num) => { const n = nodeOf(num); return n ? (n.short ? n.short + ' · ' : '') + n.name : '!' + (num >>> 0).toString(16); };

  function fmtTime(ts) {
    const d = new Date(ts * 1000);
    const span = RANGE_S[TL.range];
    const loc = lang === 'bg' ? 'bg-BG' : 'en-GB';
    return span > 86400 ? d.toLocaleDateString(loc, { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  }
  // average points into buckets so 30 days stay readable
  function bucket(points, span) {
    const step = Math.max(1, Math.floor(span / 400));
    if (points.length < 500) return points;
    const out = new Map();
    for (const p of points) { const k = Math.floor(p.x / step) * step; const o = out.get(k) || { x: k, s: 0, n: 0 }; o.s += p.y; o.n++; out.set(k, o); }
    return [...out.values()].map(o => ({ x: o.x + step / 2, y: Math.round(o.s / o.n * 100) / 100 }));
  }
  const series = (rows, key) => rows.filter(r => r[key] != null && !Number.isNaN(+r[key])).map(r => ({ x: r.ts, y: +r[key] }));

  function makeChart(id, yTitle) {
    const cs = getComputedStyle(document.body);
    const v = (n, d) => cs.getPropertyValue(n).trim() || d;
    const text = v('--muted', '#8fb0d0'), grid = v('--border', '#143252');
    if (TL.charts[id]) TL.charts[id].destroy();
    TL.charts[id] = new Chart($('#' + id), {
      type: 'line',
      data: { datasets: [] },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false, parsing: false, normalized: true,
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        scales: {
          x: { type: 'linear', min: Math.floor(Date.now() / 1000) - RANGE_S[TL.range], max: Math.floor(Date.now() / 1000),
            ticks: { color: text, maxTicksLimit: 8, font: { size: 13 }, callback: (val) => fmtTime(val) }, grid: { color: grid } },
          y: { ticks: { color: text, font: { size: 13 } }, grid: { color: grid }, title: { display: !!yTitle, text: yTitle || '', color: text } }
        },
        plugins: {
          legend: { labels: { color: text, font: { size: 14 }, boxWidth: 14 } },
          tooltip: { callbacks: { title: (items) => items.length ? new Date(items[0].parsed.x * 1000).toLocaleString(lang === 'bg' ? 'bg-BG' : 'en-GB') : '' } }
        },
        elements: { point: { radius: 0, hitRadius: 6 }, line: { borderWidth: 2, tension: .25 } }
      }
    });
  }
  function ensureCharts(force) {
    const ids = ['tlBatt', 'tlVolt', 'tlUtil', 'tlAir', 'tlSnr', 'tlRssi', 'tlNoise', 'tlEnv'];
    for (const id of ids) if (force || !TL.charts[id]) makeChart(id);
  }

  async function load() {
    if (TL.loading) return;
    TL.loading = true;
    const span = RANGE_S[TL.range];
    const res = await Promise.all(TL.nodes.map(async (num) => {
      const [te, rf] = await Promise.all([
        fetch(`/api/history/telemetry/${num}?range=${TL.range}`).then(r => r.json()).catch(() => ({ rows: [] })),
        fetch(`/api/history/rf/${num}?range=${TL.range}`).then(r => r.json()).catch(() => ({ rows: [], floor: [] }))
      ]);
      return { num, te: te.rows || [], rf: rf.rows || [], floor: rf.floor || [] };
    }));
    TL.loading = false;
    const now = Math.floor(Date.now() / 1000);
    for (const c of Object.values(TL.charts)) { c.options.scales.x.min = now - span; c.options.scales.x.max = now; c.data.datasets = []; }
    let pts = 0;
    res.forEach((d, i) => {
      const col = COLORS[i % COLORS.length], name = label(d.num);
      const add = (id, data, extra) => { if (!data.length) return; pts += data.length; const bd = bucket(data, span); TL.charts[id].data.datasets.push(Object.assign({ label: name, data: bd, borderColor: col, backgroundColor: col, pointRadius: bd.length < 60 ? 3.5 : 0 }, extra || {})); };
      add('tlBatt', series(d.te, 'batt').filter(p => p.y <= 100));
      add('tlVolt', series(d.te, 'volt').filter(p => p.y > 0));
      add('tlUtil', series(d.te, 'chutil'));
      add('tlAir', series(d.te, 'airutil'));
      add('tlSnr', series(d.rf, 'snr'));
      add('tlRssi', series(d.rf, 'rssi'));
      add('tlNoise', series(d.rf, 'noise'), { label: name + ' · ' + (lang === 'bg' ? 'на пакет' : 'per packet') });
      add('tlNoise', series(d.floor, 'noise'), { label: name + ' · ' + (lang === 'bg' ? 'шумов под' : 'noise floor'), borderDash: [6, 4] });
      add('tlEnv', series(d.te, 'temp'), { label: name + ' · °C' });
      add('tlEnv', series(d.te, 'hum'), { label: name + ' · %', borderDash: [4, 4] });
    });
    for (const c of Object.values(TL.charts)) c.update();
    $('#tlInfo').textContent = TL.nodes.length ? pts + (lang === 'bg' ? ' точки' : ' points') : (lang === 'bg' ? 'Избери нод и натисни „Добави“.' : 'Pick a node and press “Add”.');
  }

  function renderControls() {
    const nodes = (S.snap.nodes || []).slice().sort((a, b) => (b.isMe ? 1 : 0) - (a.isMe ? 1 : 0) || (b.lastHeard || 0) - (a.lastHeard || 0));
    const sel = $('#tlNode');
    const cur = sel.value;
    const opts = nodes.map(n => `<option value="${n.num}">${n.isMe ? '◉ ' : ''}${esc((n.short ? n.short + ' · ' : '') + n.name)}</option>`).join('');
    if (sel.dataset.sig !== String(nodes.length)) { sel.innerHTML = opts; sel.dataset.sig = String(nodes.length); if (cur) sel.value = cur; }
    $('#tlChips').innerHTML = TL.nodes.map((num, i) => `<span class="tlchip" style="border-color:${COLORS[i]}"><i style="background:${COLORS[i]}"></i>${esc(label(num))}<b data-rm="${num}" title="махни">✕</b></span>`).join('');
    $('#tlChips').querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { TL.nodes = TL.nodes.filter(x => x !== +b.dataset.rm); save(); renderControls(); load(); }));
    document.querySelectorAll('#tlRanges [data-r]').forEach(b => b.classList.toggle('primary', b.dataset.r === TL.range));
  }

  $('#tlAdd').addEventListener('click', () => {
    const num = +$('#tlNode').value;
    if (!num || TL.nodes.includes(num)) return;
    if (TL.nodes.length >= 4) TL.nodes.shift();
    TL.nodes.push(num); save(); renderControls(); load();
  });
  document.querySelectorAll('#tlRanges [data-r]').forEach(b => b.addEventListener('click', () => { TL.range = b.dataset.r; save(); renderControls(); ensureCharts(true); load(); }));

  window.__tele = {
    open(force) {
      if (!TL.nodes.length) { const me = (S.snap.nodes || []).find(n => n.isMe); const other = (S.snap.nodes || []).find(n => !n.isMe && n.online); TL.nodes = [me, other].filter(Boolean).map(n => n.num); }
      renderControls(); ensureCharts(force); load();
    },
    tick() { renderControls(); load(); }
  };
})();
