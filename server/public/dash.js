/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/dash.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — dashboard period, network history (hourly averages) and explained network health (3.3) */
'use strict';
(function () {
  const L = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const PER = [[1, '1 ч', '1 h'], [6, '6 ч', '6 h'], [24, '24 ч', '24 h'], [168, '7 д', '7 d'], [720, '30 д', '30 d']];
  const D = { hours: 24, chart: null, health: null, dash: null, busy: false };
  try { D.hours = +localStorage.getItem('om-dash-h') || 24; } catch (_) {}
  const STF = () => ({ ok: ['✓', L('добре', 'good')], warn: ['⚠', L('внимание', 'warning')], bad: ['⛔', L('проблем', 'problem')], unknown: ['?', L('няма данни', 'no data')] });
  const EN = { radios: 'Radio links', air: 'Air utilisation', noise: 'Noise', reserve: 'Signal reserve', activity: 'Node activity' };

  // health panel under the charts
  const hp = document.createElement('div');
  hp.className = 'panel dashhealth'; hp.id = 'dashHealth';
  const graphs = document.getElementById('dashGraphs');
  if (graphs) graphs.parentElement.insertBefore(hp, graphs.nextSibling);

  function perBar() {
    const el = document.getElementById('dashPer'); if (!el) return;
    el.innerHTML = PER.map(([h, bg, en]) => `<button class="btn small ${h === D.hours ? 'primary' : ''}" data-dh="${h}">${L(bg, en)}</button>`).join('');
    el.querySelectorAll('[data-dh]').forEach(b => b.addEventListener('click', () => { D.hours = +b.dataset.dh; try { localStorage.setItem('om-dash-h', D.hours); } catch (_) {} perBar(); load(true); }));
  }

  const col = () => { const cs = getComputedStyle(document.body); const v = (n, d) => cs.getPropertyValue(n).trim() || d; return { mt: v('--accent', '#2dd4bf'), mc: '#fb923c', act: v('--text', '#e5e7eb'), grid: v('--border', '#334155'), muted: v('--muted', '#94a3b8') }; };
  function draw() {
    const d = D.dash; if (!d || typeof Chart === 'undefined') return;
    const c = col();
    const fmt = (t) => { const x = new Date(t * 1000); return d.hours <= 24 ? String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0') : x.getDate() + '.' + (x.getMonth() + 1) + (d.step < 86400 ? ' ' + String(x.getHours()).padStart(2, '0') + 'ч' : ''); };
    const data = {
      labels: d.series.map(s => fmt(s.t)),
      datasets: [
        { type: 'bar', label: 'Meshtastic ' + L('пакети', 'packets'), data: d.series.map(s => s.mt), backgroundColor: c.mt + 'aa', stack: 'p', yAxisID: 'y' },
        { type: 'bar', label: '◆ MeshCore ' + L('пакети', 'packets'), data: d.series.map(s => s.mc), backgroundColor: c.mc + 'aa', stack: 'p', yAxisID: 'y' },
        { type: 'line', label: L('активни нодове', 'active nodes'), data: d.series.map(s => s.active), borderColor: c.act, backgroundColor: c.act, pointRadius: 0, borderWidth: 2, tension: .3, yAxisID: 'y2' }
      ]
    };
    const opts = { animation: false, responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: c.muted, boxWidth: 12, font: { size: 13 } } } },
      scales: { x: { stacked: true, ticks: { color: c.muted, maxTicksLimit: 12 }, grid: { display: false } },
        y: { stacked: true, beginAtZero: true, ticks: { color: c.muted }, grid: { color: c.grid }, title: { display: true, text: L('пакети', 'packets'), color: c.muted } },
        y2: { position: 'right', beginAtZero: true, ticks: { color: c.muted, precision: 0 }, grid: { display: false }, title: { display: true, text: L('нодове', 'nodes'), color: c.muted } } } };
    if (D.chart) { D.chart.data = data; D.chart.options = opts; D.chart.update(); }
    else { const cv = document.getElementById('chHist'); if (cv) D.chart = new Chart(cv, { data, options: opts }); }
    const t = document.getElementById('dashHistTitle');
    if (t) {
      const tr = (v) => v == null ? '' : ` <span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '▲' : '▼'}${Math.abs(v)}%</span>`;
      t.innerHTML = L('История на мрежата', 'Network history') + ` <span class="muted dashtot">· ${d.totals.packets} ${L('пакета', 'packets')}${tr(d.totals.trend.packets)} · ${d.totals.perHour}/${L('ч', 'h')} · ${d.totals.active} ${L('активни', 'active')}${tr(d.totals.trend.active)} · ${d.totals.msgs} ${L('съобщ.', 'msgs')}</span>`;
    }
  }
  window.__dashRecolor = () => { if (D.chart) { D.chart.destroy(); D.chart = null; draw(); } };

  function drawHealth() {
    const h = D.health; if (!h) return;
    const ST = STF();
    hp.innerHTML = `<div class="panel-head"><b>${L('Здраве на мрежата', 'Network health')}</b> <span class="hstate ${esc(h.overall)}">${(ST[h.overall] || ST.unknown)[0]} ${(ST[h.overall] || ST.unknown)[1]}</span><span class="muted" style="margin-left:auto">${L('общото = най-лошият показател', 'overall = the worst indicator')}</span></div>
      <div class="hgrid">${h.items.map(i => `<div class="hitem ${i.state}"><div class="hhead"><span class="hico">${ST[i.state][0]}</span><b>${esc(L(i.name, EN[i.key] || i.name))}</b><span class="hval">${esc(i.value)}</span></div>
        <div class="muted">${esc(L(i.why, i.whyEn || i.why))}</div>${i.todo ? `<div class="htodo">→ ${esc(L(i.todo, i.todoEn || i.todo))}</div>` : ''}</div>`).join('')}</div>`;
    window.__healthCard();
  }
  window.__healthCard = () => {
    const h = D.health, el = document.getElementById('stHealth'), sub = document.getElementById('subHealth'), ST = STF();
    if (!el) return;
    if (!h) { el.textContent = '–'; return; }
    const sv = ST[h.overall] || ST.unknown;
    el.textContent = sv[0] + ' ' + sv[1];
    el.style.color = h.overall === 'ok' ? 'var(--accent)' : h.overall === 'warn' ? 'var(--warn)' : h.overall === 'bad' ? 'var(--danger)' : 'var(--muted)';
    if (sub) sub.textContent = h.items.filter(i => i.state === 'ok').length + ' / ' + h.items.length + L(' показателя добре', ' indicators good');
  };

  async function load(force) {
    if (D.busy || (S.tab !== 'dashboard' && !force)) return;
    D.busy = true;
    try {
      const [d, h] = await Promise.all([fetch('/api/dash?hours=' + D.hours).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }), fetch('/api/healthnet').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })]);
      D.dash = d; D.health = h; draw(); drawHealth();
    } catch (_) {} finally { D.busy = false; }
  }
  perBar(); load(true);
  setInterval(() => { if (!document.hidden) load(false); }, 15000);
  document.querySelectorAll('#tabs [data-tab="dashboard"]').forEach(b => b.addEventListener('click', () => setTimeout(() => load(true), 50)));
  document.getElementById('btnLang').addEventListener('click', () => { perBar(); if (D.chart) { D.chart.destroy(); D.chart = null; } draw(); drawHealth(); });
})();
