/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/rf.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — RF analysis: per radio (A–D) and node ↔ radio link quality, SNR · RSSI · noise */
'use strict';

(function () {
  if (!$('#rfCards') || typeof Chart === 'undefined') return;
  const RF = { range: '24h', charts: {}, loaded: false };
  const COLORS = { A: '#21E66F', B: '#38bdf8', C: '#facc15', D: '#c084fc' };
  const col = (src) => COLORS[src] || '#94a3b8';
  try { const r = localStorage.getItem('om-rf-range'); if (r) RF.range = r; } catch (_) {}
  const f1 = (v, u) => v == null ? '—' : (Math.round(v * 10) / 10) + (u ? ' ' + u : '');
  // LoRa link quality by SNR: ≥ 0 dB good, −7…0 fair, below −7 weak (close to the sensitivity limit of LONG/MEDIUM presets)
  const q = (snr) => snr == null ? '' : snr >= 0 ? 'q-good' : snr >= -7 ? 'q-fair' : 'q-weak';

  function chartBase(stacked) {
    const cs = getComputedStyle(document.body);
    const text = cs.getPropertyValue('--muted').trim() || '#8fb0d0', grid = cs.getPropertyValue('--border').trim() || '#143252';
    return {
      animation: false, responsive: true, maintainAspectRatio: false,
      scales: { x: { stacked: !!stacked, ticks: { color: text, font: { size: 13 }, maxTicksLimit: 12 }, grid: { color: grid } }, y: { beginAtZero: true, ticks: { color: text, font: { size: 13 } }, grid: { color: grid } } },
      plugins: { legend: { labels: { color: text, font: { size: 14 } } } }
    };
  }
  function draw(data) {
    // SNR histogram: bins −20…15 dB, one bar series per radio
    const bins = []; for (let b = -20; b <= 15; b++) bins.push(b);
    if (RF.charts.h) RF.charts.h.destroy();
    RF.charts.h = new Chart($('#rfHist'), { type: 'bar', data: { labels: bins.map(b => b + ' dB'), datasets: data.radios.map(r => ({ label: r.src + (r.node ? ' · ' + (r.node.short || r.node.name) : ''), data: bins.map(b => r.hist[b] || 0), backgroundColor: col(r.src) + 'cc' })) }, options: chartBase(false) });
    // packets over time
    const keys = new Set(); data.radios.forEach(r => Object.keys(r.perHour).forEach(k => keys.add(+k)));
    const xs = [...keys].sort((a, b) => a - b);
    const fmt = (ts) => { const d = new Date(ts * 1000); const loc = lang === 'bg' ? 'bg-BG' : 'en-GB'; return RF.range === '1h' || RF.range === '24h' ? d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(loc, { day: '2-digit', month: '2-digit' }) + ' ' + d.getHours() + 'ч'; };
    if (RF.charts.r) RF.charts.r.destroy();
    RF.charts.r = new Chart($('#rfRate'), { type: 'bar', data: { labels: xs.map(fmt), datasets: data.radios.map(r => ({ label: r.src, data: xs.map(x => r.perHour[x] || 0), backgroundColor: col(r.src) + 'cc' })) }, options: chartBase(true) });
  }
  function cards(data) {
    $('#rfCards').innerHTML = data.radios.length ? data.radios.map(r => `
      <div class="rfcard" style="border-color:${col(r.src)}">
        <div class="rfh"><span class="hb k-${r.kind || 'meshtastic'} on">${r.kind === 'meshcore' ? '◆' : ''}${r.src}</span> <b>${esc(r.node ? r.node.name : (r.label || ''))}</b> <span class="muted">${esc(r.node && r.node.short || '')}</span></div>
        <div class="rfgrid">
          <div><span class="muted">${lang === 'bg' ? 'Пакети' : 'Packets'}</span><b>${r.n}</b></div>
          <div><span class="muted">${lang === 'bg' ? 'Нода' : 'Nodes'}</span><b>${r.nodes}</b></div>
          <div><span class="muted">SNR ${lang === 'bg' ? 'медиана' : 'median'}</span><b class="${q(r.snr)}">${f1(r.snr, 'dB')}</b><small class="muted">${f1(r.snrP10)} … ${f1(r.snrP90)}</small></div>
          <div><span class="muted">RSSI</span><b>${f1(r.rssi, 'dBm')}</b></div>
          <div><span class="muted">${lang === 'bg' ? 'Шум на пакет' : 'Noise per packet'}</span><b>${f1(r.noise, 'dBm')}</b></div>
          <div><span class="muted">${lang === 'bg' ? 'Шумов под' : 'Noise floor'}</span><b>${f1(r.floor, 'dBm')}</b><small class="muted">${lang === 'bg' ? 'сега' : 'now'} ${f1(r.floorNow)}</small></div>
          <div><span class="muted">${lang === 'bg' ? 'Канал-времене' : 'Channel util.'}</span><b>${f1(r.chUtil, '%')}</b></div>
          <div><span class="muted">${lang === 'bg' ? 'Ефир TX' : 'Airtime TX'}</span><b>${f1(r.airUtilTx, '%')}</b></div>
        </div>
      </div>`).join('') : `<div class="empty">${lang === 'bg' ? 'Няма пакети с RSSI за този период.' : 'No packets with RSSI in this period.'}</div>`;
  }
  function matrix(data) {
    const srcs = data.radios.map(r => r.src);
    const two = srcs.length >= 2;
    $('#rfHead').innerHTML = `<tr><th>${lang === 'bg' ? 'Нод' : 'Node'}</th>${srcs.map(s => `<th><span class="hb on" style="border-color:${col(s)};color:${col(s)}">${s}</span></th>`).join('')}${two ? `<th>${lang === 'bg' ? 'Разлика SNR' : 'SNR diff'} ${srcs[0]}−${srcs[1]}</th>` : ''}<th>${lang === 'bg' ? 'Последно' : 'Last'}</th></tr>`;
    $('#rfBody').innerHTML = data.nodes.length ? data.nodes.slice(0, 300).map(n => {
      const last = Math.max(...Object.values(n.per).map(v => v.last || 0));
      const cells = srcs.map(s => { const v = n.per[s]; return v ? `<td class="${q(v.snr)}"><b>${f1(v.snr, 'dB')}</b> <small class="muted">(${f1(v.snrMin)}…${f1(v.snrMax)})</small><br><small>${f1(v.rssi, 'dBm')} · ${lang === 'bg' ? 'шум' : 'noise'} ${f1(v.noise)} · ${v.n}×</small></td>` : '<td class="muted">—</td>'; }).join('');
      let diff = '';
      if (two) { const a = n.per[srcs[0]], b = n.per[srcs[1]]; diff = a && b && a.snr != null && b.snr != null ? `<td><b>${(a.snr - b.snr > 0 ? '+' : '') + f1(a.snr - b.snr, 'dB')}</b></td>` : '<td class="muted">—</td>'; }
      return `<tr data-num="${n.num}"><td><span translate="no">${esc(n.short || '')}</span> <span class="muted">${esc(n.name || '!' + (n.num >>> 0).toString(16))}</span></td>${cells}${diff}<td>${relTime(last)}</td></tr>`;
    }).join('') : `<tr><td class="empty">${lang === 'bg' ? 'Няма данни.' : 'No data.'}</td></tr>`;
    $('#rfBody').querySelectorAll('tr[data-num]').forEach(tr => tr.addEventListener('click', () => { S.selectedNode = +tr.dataset.num; document.querySelector('[data-tab="nodes"]').click(); }));
  }
  async function load() {
    document.querySelectorAll('#rfRanges [data-r]').forEach(b => b.classList.toggle('primary', b.dataset.r === RF.range));
    let data;
    try { data = await (await fetch(`/api/rf/summary?range=${RF.range}&direct=${$('#rfDirect').checked ? 1 : 0}`)).json(); } catch (_) { return; }
    $('#rfInfo').textContent = data.packets + (lang === 'bg' ? ' пакета с RSSI' : ' packets with RSSI');
    cards(data); draw(data); matrix(data);
  }
  document.querySelectorAll('#rfRanges [data-r]').forEach(b => b.addEventListener('click', () => { RF.range = b.dataset.r; try { localStorage.setItem('om-rf-range', RF.range); } catch (_) {} load(); }));
  $('#rfDirect').addEventListener('change', load);
  document.querySelectorAll('#tabs .tab[data-tab="rf"]').forEach(b => b.addEventListener('click', load));
  setInterval(() => { if (S.tab === 'rf') load(); }, 60000);
})();
