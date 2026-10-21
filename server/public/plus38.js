/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/plus38.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye 3.8 — the creative step: wall mode, pulse on the map, node timeline + habit, solar passport, security check,
   inventory, station log (ADIF), new-node card, weekly passport, antenna test, first-run wizard */
'use strict';
(function () {
  const L2 = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const hex8 = (n) => '!' + (n >>> 0).toString(16).padStart(8, '0');
  const get = async (u) => (await fetch(u)).json();
  const nodeOf = (num) => (S.snap.nodes || []).find(n => n.num === num);
  const nm = (n) => n ? (n.short || n.name || hex8(n.num)) : '?';
  const DAYS = () => L2('Пн Вт Ср Чт Пт Сб Нд', 'Mo Tu We Th Fr Sa Su').split(' ');

  /* ================= node tab: Timeline (with the 7×24 habit on top) ================= */
  const prevPlus = window.nodePlus;
  window.nodePlus = (kind, n, el) => kind === 'tl' ? timeline(n, el).catch(() => { el.innerHTML = '<div class="empty">' + L2('грешка', 'error') + '</div>'; }) : prevPlus(kind, n, el);
  const TLC = new Map();
  async function timeline(n, el) {
    const key = 'tl' + n.num, c = TLC.get(key);
    const [h, t] = c && Date.now() - c.t < 30000 ? c.v : await Promise.all([get('/api/habit/' + n.num), get('/api/timeline/' + n.num + '?days=3')]);
    TLC.set(key, { t: Date.now(), v: [h, t] });
    const max = Math.max(1, ...h.grid.flat());
    const d = new Date(), today = (d.getDay() + 6) % 7, hr = d.getHours();
    const grid = `<div class="habit"><div></div>${Array.from({ length: 24 }, (_, i) => `<span class="hax">${i % 3 ? '' : i}</span>`).join('')}
      ${h.grid.map((row, di) => `<span class="hay">${DAYS()[di]}</span>` + row.map((v, hi) => `<i class="${di === today && hi === hr ? 'now' : ''}" style="opacity:${v ? 0.18 + 0.82 * v / max : 0.06}" title="${DAYS()[di]} ${hi}:00 — ${v}"></i>`).join('')).join('')}</div>`;
    const late = h.late ? `<div class="habitlate">⚠ ${L2('Обикновено се чува на всеки', 'Usually heard every')} ${Math.round(h.p90gap / 60)} ${L2('мин — сега мълчи', 'min — silent now')} ${relTime(h.last)}.</div>` : '';
    const IC = { pk: '📦', tele: '🔋', ev: '⚑', msg: '✉' };
    const rows = t.items.map(x => {
      let body = '';
      if (x.kind === 'pk') body = `<b>${esc(x.type)}</b>${x.n > 1 ? ' ×' + x.n : ''} · ${esc(x.srcs.join(';'))}${x.mqtt ? ' · MQTT' : ''}${x.hops != null ? ' · ' + x.hops + ' ' + L2('скока', 'hops') : ''}${x.snr != null ? ' · SNR ' + x.snr : ''}`;
      else if (x.kind === 'tele') body = `${x.batt != null ? (x.batt > 100 ? '⚡' : x.batt + ' %') : ''}${x.volt != null ? ' · ' + (+x.volt).toFixed(2) + ' V' : ''}${x.temp != null ? ' · ' + (+x.temp).toFixed(1) + ' °C' : ''}`;
      else if (x.kind === 'ev') body = esc((window.__trEv || (s => s))(x.text));
      else body = `„${esc(x.text)}“`;
      return `<div class="tlrow k-${x.kind}"><span class="tlt">${new Date(x.t * 1000).toLocaleString(L2('bg-BG', 'en-GB'), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span><span class="tli">${IC[x.kind]}</span><span>${body}</span></div>`;
    }).join('');
    el.innerHTML = `<h4 style="margin:2px 0 6px">${L2('Кога е буден (30 дни)', 'When it is awake (30 days)')} <span class="muted">${h.packets} ${L2('пакета', 'packets')}</span></h4>${grid}${late}
      <h4 style="margin:12px 0 6px">${L2('Хронология (3 дни)', 'Timeline (3 days)')}</h4><div class="tlist">${rows || `<div class="empty">${L2('нищо за 3 дни', 'nothing in 3 days')}</div>`}</div>`;
  }
  /* ================= dashboard: Solar passport · Security · Inventory ================= */
  const host = document.getElementById('dashNoise') || document.getElementById('dashHealth');
  const row = document.createElement('div'); row.className = 'dash38'; row.id = 'dash38';
  if (host) host.parentElement.insertBefore(row, host.nextSibling);
  async function dash38() {
    if (S.tab !== 'dashboard') return;
    let sol = [], sec = { items: [] };
    try { [sol, sec] = await Promise.all([get('/api/solar'), get('/api/security')]); } catch (_) {}
    if (!Array.isArray(sol)) sol = [];
    if (!sec || !Array.isArray(sec.items)) sec = { items: [] };
    const spark = (s) => { if (!s || s.length < 2) return ''; const t0 = s[0][0], t1 = s[s.length - 1][0] || t0 + 1; return `<svg viewBox="0 0 200 40" class="solspark"><polyline fill="none" stroke="currentColor" stroke-width="2" points="${s.map(([t, v]) => ((t - t0) / (t1 - t0) * 200).toFixed(1) + ',' + (40 - v * 0.38).toFixed(1)).join(' ')}"/></svg>`; };
    const solar = sol.filter(x => x.solar), other = sol.filter(x => !x.solar && x.nights != null).slice(0, 4);
    const solCard = (x) => `<div class="solrow ${x.nights != null && x.nights < 2 ? 'bad' : x.balance != null && x.balance < 0 ? 'warn' : 'ok'}" data-num="${x.num}">
      <div><b>${esc(x.short || x.name)}</b> ${x.solar ? '☀' : '🔋'} <span class="muted">${x.now} %${x.volt ? ' · ' + (+x.volt).toFixed(2) + ' V' : ''}</span></div>
      <div class="solnums">${x.dayGain != null ? `<span>☀ +${x.dayGain} %/${L2('ден', 'day')}</span>` : ''}${x.nightLoss != null ? `<span>☾ −${x.nightLoss} %/${L2('нощ', 'night')}</span>` : ''}${x.nights != null ? `<span class="solnights">${x.nights} ${L2('нощи без слънце', 'nights without sun')}</span>` : ''}</div>${spark(x.series)}</div>`;
    const lv = { bad: '⛔', warn: '⚠', info: 'ℹ' };
    const nodes = S.snap.nodes || [], cnt = (f) => { const m = {}; for (const n of nodes) { const k = f(n) || '—'; m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const hw = cnt(n => n.hwModel), roles = cnt(n => n.roleText), nets = cnt(n => n.net === 'mc' ? '◆ MeshCore' : 'Meshtastic');
    const fw = (S.snap.links || []).filter(l => l.node).map(l => `<span class="hb ${l.kind === 'meshcore' ? 'k-meshcore ' : ''}on">${l.kind === 'meshcore' ? '◆' : ''}${l.id}</span> ${esc(l.node.hw || '')} <b>${esc(l.node.fw || '—')}</b>`).join('<br>');
    const bars = (arr) => { const mx = Math.max(1, ...arr.map(x => x[1])); return arr.slice(0, 7).map(([k, v]) => `<div class="invrow"><span>${esc(k)}</span><i style="width:${v / mx * 100}%"></i><b>${v}</b></div>`).join(''); };
    row.innerHTML = `
      <div class="panel"><div class="panel-head"><b>☀ ${L2('Соларен паспорт', 'Solar passport')}</b><span class="muted" style="margin-left:auto">${L2('по батерията за 4 дни', 'from the battery, 4 days')}</span></div>
        <div class="solgrid">${solar.length ? solar.map(solCard).join('') : `<div class="muted" style="padding:6px">${L2('Още няма нод с дневен цикъл на зареждане (трябва ~1,5 дни телеметрия).', 'No node with a daily charge cycle yet (needs ~1.5 days of telemetry).')}</div>`}
        ${other.length ? `<div class="muted" style="margin-top:4px">${L2('На батерия, без слънце:', 'On battery, no sun:')}</div>` + other.map(solCard).join('') : ''}</div></div>
      <div class="panel"><div class="panel-head"><b>🛡 ${L2('Сигурност', 'Security')}</b><span class="muted" style="margin-left:auto">${sec.checked ? sec.checked.nodesWithKey + ' ' + L2('нода с ключ', 'nodes with a key') : ''}</span></div>
        <div class="seclist">${sec.items.length ? sec.items.map(i => `<div class="secrow ${i.level}"><span>${lv[i.level] || '·'}</span><div><b>${esc(L2(i.bg, i.en))}</b><div class="muted">→ ${esc(L2(i.todoBg, i.todoEn))}</div></div></div>`).join('') : `<div class="secrow ok"><span>✓</span><div>${L2('Няма открити проблеми.', 'No issues found.')}</div></div>`}</div></div>
      <div class="panel"><div class="panel-head"><b>🧰 ${L2('Инвентар на мрежата', 'Mesh inventory')}</b><span class="muted" style="margin-left:auto">${nodes.length} ${L2('нода', 'nodes')}</span></div>
        <div class="invgrid"><div><h5>${L2('Хардуер', 'Hardware')}</h5>${bars(hw)}</div><div><h5>${L2('Роли', 'Roles')}</h5>${bars(roles)}</div><div><h5>${L2('Мрежи', 'Networks')}</h5>${bars(nets)}<h5 style="margin-top:8px">${L2('Фърмуер на нашите радиа', 'Firmware of our radios')}</h5><div class="invfw">${fw || '—'}</div></div></div>
        <div style="margin-top:8px"><button class="btn small" id="btnWeek">📰 ${L2('Седмичен паспорт на мрежата', 'Weekly network passport')}</button></div></div>`;
    row.querySelectorAll('.solrow[data-num]').forEach(r => r.addEventListener('click', () => { S.selectedNode = +r.dataset.num; document.querySelector('#tabs [data-tab="nodes"]').click(); }));
    row.querySelector('#btnWeek').addEventListener('click', weekly);
  }
  dash38(); setInterval(() => { if (!document.hidden) dash38(); }, 120000);
  document.querySelectorAll('#tabs [data-tab="dashboard"]').forEach(b => b.addEventListener('click', () => setTimeout(dash38, 120)));

  /* ================= weekly network passport (printable page) ================= */
  async function weekly() {
    const w = window.open('', '_blank'); if (!w) return;
    w.document.write('<p style="font:20px sans-serif;padding:20px">…</p>');
    const [dash, health, sol, sec] = await Promise.all([get('/api/dash?hours=168'), get('/api/healthnet'), get('/api/solar'), get('/api/security')]).catch(() => [null, null, [], { items: [] }]);
    const nodes = S.snap.nodes || [], now = Date.now() / 1000;
    const act = nodes.filter(n => n.lastHeard && now - n.lastHeard < 7 * 86400);
    const me = nodes.find(n => n.isMe && typeof posOk === 'function' && posOk(n));
    let far = null;
    if (me) for (const n of nodes) if (!n.isMe && n.hopsAway === 0 && posOk(n) && n.lastHeard && now - n.lastHeard < 7 * 86400) { const d = haversineKm(me.lat, me.lon, n.lat, n.lon); if (!far || d > far.d) far = { n, d }; }
    const tot = dash && dash.totals ? dash.totals : {};
    const st = { ok: '✓', warn: '⚠', bad: '⛔', unknown: '?' };
    const html = `<!doctype html><html lang="${L2('bg', 'en')}"><head><meta charset="utf-8"><title>${L2('Седмичен паспорт на мрежата', 'Weekly network passport')}</title>
      <style>body{font-family:"Segoe UI",system-ui,sans-serif;margin:0;padding:28px 36px;color:#0f1d2e;font-size:17px}h1{margin:0 0 4px;font-size:30px}h2{font-size:20px;margin:26px 0 8px;border-bottom:2px solid #0891b2;padding-bottom:4px}
      .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.c{border:1px solid #cfdbe7;border-radius:12px;padding:12px 14px}.c b{display:block;font-size:30px}.muted{color:#5a7089}
      table{width:100%;border-collapse:collapse}td,th{padding:6px 8px;border-bottom:1px solid #e4edf6;text-align:left}.ok{color:#15803d}.warn{color:#b45309}.bad{color:#dc2626}@media print{button{display:none}}</style></head><body>
      <h1>📰 ${L2('Седмичен паспорт на мрежата', 'Weekly network passport')}</h1><div class="muted">MeshEye v${esc(S.snap.version || '')} · ${new Date().toLocaleString(L2('bg-BG', 'en-GB'))} · ${L2('последните 7 дни', 'last 7 days')}</div>
      <button onclick="print()" style="float:right;margin-top:-40px;font-size:16px;padding:6px 14px">🖨 ${L2('Печат / PDF', 'Print / PDF')}</button>
      <h2>${L2('Накратко', 'In short')}</h2><div class="grid">
        <div class="c"><b>${act.length}</b>${L2('активни нода', 'active nodes')} <span class="muted">/ ${nodes.length}</span></div>
        <div class="c"><b>${tot.packets ?? '—'}</b>${L2('пакета', 'packets')} <span class="muted">${tot.perHour ?? ''}/${L2('ч', 'h')}</span></div>
        <div class="c"><b>${tot.msgs ?? '—'}</b>${L2('съобщения', 'messages')}</div>
        <div class="c"><b>${far ? far.d.toFixed(1) + ' km' : '—'}</b>${L2('най-далечен директно чут', 'farthest heard directly')}<br><span class="muted">${far ? esc(nm(far.n)) : ''}</span></div></div>
      <h2>${L2('Здраве', 'Health')}</h2><table>${health ? health.items.map(i => `<tr><td class="${i.state}">${st[i.state]}</td><td><b>${esc(L2(i.name, i.key))}</b></td><td>${esc(i.value)}</td><td class="muted">${esc(L2(i.why, i.whyEn || i.why))}</td></tr>`).join('') : ''}</table>
      <h2>${L2('Най-активни нодове', 'Most active nodes')}</h2><table><tr><th>${L2('Нод', 'Node')}</th><th>${L2('Хардуер', 'Hardware')}</th><th>${L2('Скокове', 'Hops')}</th><th>SNR</th><th>${L2('Последно', 'Last')}</th></tr>
        ${act.sort((a, b) => b.lastHeard - a.lastHeard).slice(0, 15).map(n => `<tr><td>${esc(n.name || '')} <span class="muted">${esc(n.short || '')}</span></td><td>${esc(n.hwModel || '')}</td><td>${n.hopsAway ?? '—'}</td><td>${n.snr ?? '—'}</td><td>${new Date(n.lastHeard * 1000).toLocaleString(L2('bg-BG', 'en-GB'))}</td></tr>`).join('')}</table>
      <h2>☀ ${L2('Соларни нодове', 'Solar nodes')}</h2>${sol.filter(x => x.solar).length ? `<table>${sol.filter(x => x.solar).map(x => `<tr><td><b>${esc(x.short || x.name)}</b></td><td>${x.now} %</td><td>+${x.dayGain ?? '—'} % / −${x.nightLoss ?? '—'} %</td><td>${x.nights ?? '—'} ${L2('нощи', 'nights')}</td></tr>`).join('')}</table>` : `<p class="muted">—</p>`}
      <h2>🛡 ${L2('Сигурност', 'Security')}</h2>${sec.items.length ? `<table>${sec.items.map(i => `<tr><td class="${i.level === 'info' ? 'muted' : i.level}">${i.level}</td><td>${esc(L2(i.bg, i.en))}</td></tr>`).join('')}</table>` : `<p class="ok">✓ ${L2('без проблеми', 'no issues')}</p>`}
      <p class="muted" style="margin-top:30px">MeshEye — „Окото на Меша“</p></body></html>`;
    w.document.open(); w.document.write(html); w.document.close();
  }
  window.__weekly = weekly;

  /* ================= wall mode (TV / kiosk) ================= */
  const tb = document.getElementById('btnSettings');
  if (tb) {
    const wb = document.createElement('button'); wb.className = 'btn'; wb.id = 'btnWall'; wb.title = L2('Режим „Стена“ — за монитор/телевизор (Esc — изход)', 'Wall mode — for a monitor/TV (Esc — exit)'); wb.textContent = '📺';
    tb.parentElement.insertBefore(wb, tb);
    const W = { on: false, i: 0, t: null, clock: null };
    const TABS = ['dashboard', 'map', 'nodes', 'topology'];
    const step = () => { const b = document.querySelector(`#tabs [data-tab="${TABS[W.i % TABS.length]}"]`); if (b) b.click(); W.i++; };
    const dim = () => { const h = new Date().getHours(); document.body.classList.toggle('walldim', W.on && (h >= 22 || h < 6)); };
    const clock = document.createElement('div'); clock.className = 'wallclock'; document.body.appendChild(clock);
    const tick = () => { const s = S.snap || {}; const on = (s.nodes || []).filter(n => n.online).length; clock.innerHTML = `<b>${new Date().toLocaleTimeString(L2('bg-BG', 'en-GB'), { hour: '2-digit', minute: '2-digit' })}</b><span>${on} ${L2('на линия', 'online')} · ${(s.nodes || []).length} ${L2('нода', 'nodes')}</span>`; dim(); };
    const set = (on) => {
      W.on = on; document.body.classList.toggle('wall', on); clearInterval(W.t); clearInterval(W.clock);
      if (on) { W.i = 0; step(); W.t = setInterval(step, 30000); W.clock = setInterval(tick, 5000); tick(); try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); } catch (_) {} }
      else { document.body.classList.remove('walldim'); try { document.fullscreenElement && document.exitFullscreen(); } catch (_) {} }
      setTimeout(() => { try { S.map && S.map.invalidateSize(); } catch (_) {} }, 400);
    };
    wb.addEventListener('click', () => set(!W.on));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && W.on) set(false); });
    clock.addEventListener('click', () => set(false));
    window.__wall = set;
  }

  /* ================= pulse on the map: every packet ripples from its node ================= */
  const PC = { 1: '#22d3ee', 3: '#a78bfa', 4: '#34d399', 67: '#fbbf24', 70: '#f472b6', 71: '#60a5fa', 5: '#94a3b8' };
  let pulseOn = true; try { pulseOn = localStorage.getItem('om-pulse') !== '0'; } catch (_) {}
  const mbar = document.querySelector('#tab-map .mapbar');
  if (mbar) {
    const lab = document.createElement('label'); lab.className = 'chk';
    lab.innerHTML = `<input type="checkbox" id="mapPulse" ${pulseOn ? 'checked' : ''}> <span>${L2('Пулс на пакетите', 'Packet pulse')}</span>`;
    mbar.insertBefore(lab, mbar.firstChild.nextSibling);
    lab.querySelector('input').addEventListener('change', (e) => { pulseOn = e.target.checked; try { localStorage.setItem('om-pulse', pulseOn ? '1' : '0'); } catch (_) {} });
  }
  const prevSSE = window.__onSSE;
  window.__onSSE = (m) => {
    if (prevSSE) prevSSE(m);
    if (!m || !m.pk || !pulseOn || S.tab !== 'map' || !S.map || typeof L === 'undefined' || document.hidden) return;
    const n = nodeOf(m.pk.pfrom >>> 0); if (!n || (typeof posOk === 'function' && !posOk(n))) return;
    const col = m.pk.port >= 1000 ? '#fb923c' : PC[m.pk.port] || '#e2e8f0';
    try {
      const icon = L.divIcon({ className: 'pulseicon', html: `<i style="--c:${col}"></i><i style="--c:${col};animation-delay:.35s"></i>`, iconSize: [10, 10] });
      const mk = L.marker([n.lat, n.lon], { icon, interactive: false, keyboard: false }).addTo(S.map);
      setTimeout(() => mk.remove(), 1900);
    } catch (_) {}
  };

  /* ================= station log (QSO style) with ADIF / CSV ================= */
  const chatHead = document.querySelector('.panel.chat .panel-head');
  if (chatHead) {
    const lb = document.createElement('button'); lb.className = 'btn small'; lb.textContent = '📒 ' + L2('Дневник', 'Logbook'); lb.title = L2('Дневник на станцията — личните съобщения като връзки (QSO), износ ADIF / CSV', 'Station logbook — direct messages as contacts (QSO), ADIF / CSV export');
    chatHead.insertBefore(lb, chatHead.querySelector('#btnChatCsv'));
    const modal = document.createElement('div'); modal.className = 'modal'; modal.hidden = true; document.body.appendChild(modal);
    const logRows = () => {
      const mine = new Set((S.snap.links || []).map(l => l.node && l.node.num).filter(Boolean));
      return (S.snap.messages || []).filter(m => m.to !== 0xFFFFFFFF && (mine.has(m.from) || mine.has(m.to)) && !m.emoji)
        .map(m => { const out = mine.has(m.from); const other = out ? m.to : m.from; const n = nodeOf(other); return { t: m.time, out, num: other, call: n ? (n.short || n.name) : hex8(other), name: n ? n.name : '', snr: m.snr, rssi: m.rssi, hops: m.hops, text: m.text, net: m.net || 'mt' }; })
        .sort((a, b) => b.t - a.t);
    };
    const freq = () => { const l = (S.snap.links || []).find(x => x.lora && x.lora.freq); return l ? +l.lora.freq : 869.525; };
    const adif = (rows) => {
      const f = (k, v) => { v = String(v ?? ''); return v ? `<${k}:${new TextEncoder().encode(v).length}>${v} ` : ''; };
      const p2 = (x) => String(x).padStart(2, '0');
      return `MeshEye station log\n<ADIF_VER:5>3.1.4 <PROGRAMID:7>MeshEye <EOH>\n` + rows.map(r => { const d = new Date(r.t * 1000);
        return f('CALL', r.call.replace(/\s+/g, '_')) + f('NAME', r.name) + f('QSO_DATE', d.getUTCFullYear() + p2(d.getUTCMonth() + 1) + p2(d.getUTCDate())) + f('TIME_ON', p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + p2(d.getUTCSeconds()))
          + f('MODE', 'MFSK') + f('SUBMODE', r.net === 'mc' ? 'MESHCORE' : 'MESHTASTIC') + f('FREQ', freq().toFixed(3)) + f('RST_RCVD', r.out ? '' : r.snr ?? '') + f('COMMENT', r.text.slice(0, 200)) + f('APP_MESHEYE_NODE', hex8(r.num)) + f('APP_MESHEYE_DIR', r.out ? 'TX' : 'RX') + '<EOR>'; }).join('\n');
    };
    const dl = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); };
    lb.addEventListener('click', () => {
      const rows = logRows();
      modal.innerHTML = `<div class="modalbox" style="width:min(1200px,96vw)"><div class="modalhead"><b>📒 ${L2('Дневник на станцията', 'Station logbook')} <span class="muted">${rows.length}</span></b>
        <span style="margin-left:auto;display:flex;gap:6px"><button class="btn small" id="logAdif">ADIF</button><button class="btn small" id="logCsv">CSV</button><button class="btn small" id="logX">✕</button></span></div>
        <div class="modalbody"><div class="muted" style="margin-bottom:8px">${L2('Всяко лично съобщение е „връзка“: кой, кога, посока и сигнал. ADIF се отваря в радиолюбителски дневници (режим MFSK / подрежим MESHTASTIC).', 'Each direct message is a “contact”: who, when, direction and signal. ADIF opens in ham logbooks (mode MFSK / submode MESHTASTIC).')}</div>
        <div class="tablewrap"><table><thead><tr><th>UTC</th><th>${L2('Посока', 'Dir')}</th><th>${L2('Нод', 'Node')}</th><th>SNR · RSSI</th><th>${L2('Скокове', 'Hops')}</th><th>${L2('Текст', 'Text')}</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td>${new Date(r.t * 1000).toISOString().replace('T', ' ').slice(0, 16)}</td><td>${r.out ? '→ TX' : '← RX'}</td><td><b>${esc(r.call)}</b> <span class="muted">${esc(r.name)}</span></td><td>${r.out ? '—' : (r.snr ?? '—') + ' · ' + (r.rssi ?? '—')}</td><td>${r.hops ?? '—'}</td><td>${esc(r.text)}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">${L2('Още няма лични съобщения.', 'No direct messages yet.')}</td></tr>`}
        </tbody></table></div></div></div>`;
      modal.hidden = false;
      modal.querySelector('#logX').onclick = () => { modal.hidden = true; };
      modal.querySelector('#logAdif').onclick = () => dl('mesheye-log.adi', adif(rows), 'text/plain');
      modal.querySelector('#logCsv').onclick = () => dl('mesheye-log.csv', '﻿' + [['utc', 'dir', 'node', 'name', 'snr', 'rssi', 'hops', 'text']].concat(rows.map(r => [new Date(r.t * 1000).toISOString(), r.out ? 'TX' : 'RX', r.call, r.name, r.snr ?? '', r.rssi ?? '', r.hops ?? '', r.text])).map(x => x.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
    });
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });
  }

  /* ================= new node card ================= */
  const prevEv = window.__onEvents;
  window.__onEvents = function (evs) {
    // the card replaces the small toast while the page is visible; a hidden page keeps the system notification
    const cfgOn = !window.__notifyCfg || window.__notifyCfg.newnode !== false;
    const rest = [];
    for (const e of evs) { if (e.type === 'newnode' && e.num && nodeOf(e.num) && !document.hidden) { if (cfgOn) newCard(nodeOf(e.num)); } else rest.push(e); }
    if (prevEv) prevEv(rest);
  };
  const cards = document.createElement('div'); cards.className = 'nncards'; document.body.appendChild(cards);
  function newCard(n) {
    const me = (S.snap.nodes || []).find(x => x.isMe && typeof posOk === 'function' && posOk(x));
    const dist = me && posOk(n) ? haversineKm(me.lat, me.lon, n.lat, n.lon) : null;
    const c = document.createElement('div'); c.className = 'nncard';
    c.innerHTML = `<div class="nnhead">✦ ${L2('Нов нод в мрежата', 'New node in the mesh')}<button class="nnx">✕</button></div>
      <div class="nnname">${n.net === 'mc' ? '◆ ' : ''}${esc(n.name || hex8(n.num))} <span class="muted">${esc(n.short || '')}</span></div>
      <div class="nnfacts"><span>${L2('чут от', 'heard by')} <b>${esc(Object.keys(n.heardBy || {}).join(';') || '—')}</b></span>${n.hopsAway != null ? `<span>${n.hopsAway === 0 ? L2('директно', 'direct') : n.hopsAway + ' ' + L2('скока', 'hops')}</span>` : ''}
        ${dist != null ? `<span>${dist < 1 ? Math.round(dist * 1000) + ' m' : dist.toFixed(1) + ' km'}</span>` : ''}${n.snr != null ? `<span>SNR ${n.snr} dB</span>` : ''}${n.hwModel ? `<span>${esc(n.hwModel)}</span>` : ''}${n.roleText ? `<span>${esc(n.roleText)}</span>` : ''}</div>
      <div class="nnacts"><button class="btn small primary" data-a="open">${L2('Отвори', 'Open')}</button>${n.net !== 'mc' ? `<button class="btn small" data-a="hi">👋 ${L2('Поздрави', 'Say hi')}</button>` : ''}</div>`;
    cards.appendChild(c); while (cards.children.length > 3) cards.firstChild.remove();
    c.querySelector('.nnx').onclick = () => c.remove();
    c.querySelector('[data-a="open"]').onclick = () => { S.selectedNode = n.num; document.querySelector('#tabs [data-tab="nodes"]').click(); c.remove(); };
    const hi = c.querySelector('[data-a="hi"]');
    if (hi) hi.onclick = () => { S.conv = 'd' + n.num; document.querySelector('#tabs [data-tab="messages"]').click(); setTimeout(() => { const i = document.getElementById('chatText'); if (i) { i.value = L2('Здравей, ', 'Hi, ') + (n.short || n.name || '') + L2('! 👋 Добре дошъл в мрежата.', '! 👋 Welcome to the mesh.'); i.focus(); } }, 200); c.remove(); };
    setTimeout(() => c.classList.add('out'), 20000); setTimeout(() => c.remove(), 20600);
  }
  window.__newCard = newCard;

  /* ================= RF analysis: antenna test (two windows) ================= */
  const rfc = document.getElementById('rfCards');
  if (rfc) {
    const p = document.createElement('div'); p.className = 'panel abtest'; rfc.parentElement.insertBefore(p, rfc.nextSibling);
    const st = () => { try { return JSON.parse(localStorage.getItem('om-ab') || '{}'); } catch (_) { return {}; } };
    const save = (o) => { try { localStorage.setItem('om-ab', JSON.stringify(o)); } catch (_) {} };
    const fmt = (t) => t ? new Date(t * 1000).toLocaleTimeString(L2('bg-BG', 'en-GB'), { hour: '2-digit', minute: '2-digit' }) : '—';
    const draw = async () => {
      const o = st(), now = Math.floor(Date.now() / 1000);
      const ready = o.a0 && o.a1 && o.b0 && o.b1;
      let res = null; if (ready) { try { res = await get(`/api/abtest?a0=${o.a0}&a1=${o.a1}&b0=${o.b0}&b1=${o.b1}`); } catch (_) {} }
      const btn = (k, label) => `<button class="btn small ${o[k] ? '' : 'primary'}" data-ab="${k}">${label}</button>`;
      p.innerHTML = `<div class="panel-head"><b>🧪 ${L2('Тест на антена (A / B)', 'Antenna test (A / B)')}</b><span class="muted" style="margin-left:auto">${L2('пусни период A със старата антена, после B с новата — сравнява SNR към общите директно чути нодове', 'run period A with the old antenna, then B with the new one — compares SNR to the common directly heard nodes')}</span></div>
        <div class="abbar"><span><b>A</b> ${fmt(o.a0)} → ${fmt(o.a1)}</span>${!o.a0 ? btn('a0', L2('Старт A', 'Start A')) : !o.a1 ? btn('a1', L2('Стоп A', 'Stop A')) : ''}
          <span><b>B</b> ${fmt(o.b0)} → ${fmt(o.b1)}</span>${o.a1 && !o.b0 ? btn('b0', L2('Старт B', 'Start B')) : o.b0 && !o.b1 ? btn('b1', L2('Стоп B', 'Stop B')) : ''}
          <button class="btn small" data-ab="last">${L2('Последният час срещу предишния', 'Last hour vs the one before')}</button><button class="btn small" data-ab="reset">${L2('Изчисти', 'Clear')}</button></div>
        ${res ? `<div class="abres"><div class="abbig ${res.median > 0.5 ? 'ok' : res.median < -0.5 ? 'bad' : ''}">${res.median == null ? '—' : (res.median > 0 ? '+' : '') + res.median + ' dB'}<small>${L2('медиана на разликата B − A', 'median difference B − A')}</small></div>
          <div class="muted">${L2('общи нодове', 'common nodes')}: ${res.common.length} · ${L2('само в A', 'only in A')}: ${res.onlyA} · ${L2('само в B', 'only in B')}: ${res.onlyB}</div>
          <div class="tablewrap"><table><thead><tr><th>${L2('Нод', 'Node')}</th><th>SNR A</th><th>SNR B</th><th>Δ</th><th>RSSI A → B</th><th>${L2('пакети', 'packets')}</th></tr></thead><tbody>${res.common.map(c => `<tr><td><b>${esc(c.name)}</b></td><td>${c.snrA}</td><td>${c.snrB}</td><td style="color:${c.d > 0 ? '#22c55e' : c.d < 0 ? '#ef4444' : 'inherit'}"><b>${c.d > 0 ? '+' : ''}${c.d}</b></td><td>${c.rssiA ?? '—'} → ${c.rssiB ?? '—'}</td><td>${c.nA} / ${c.nB}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">${L2('Няма общи директно чути нодове в двата периода.', 'No common directly heard nodes in both periods.')}</td></tr>`}</tbody></table></div></div>` : ''}`;
      p.querySelectorAll('[data-ab]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.ab, o2 = st(), t = Math.floor(Date.now() / 1000);
        if (k === 'reset') save({}); else if (k === 'last') save({ a0: t - 7200, a1: t - 3600, b0: t - 3600, b1: t }); else { o2[k] = t; save(o2); }
        draw();
      }));
    };
    draw();
    document.querySelectorAll('#tabs [data-tab="rf"]').forEach(b => b.addEventListener('click', () => setTimeout(draw, 100)));
  }

  /* ================= first-run wizard ================= */
  function wizard(force) {
    let done = false; try { done = localStorage.getItem('om-wizard') === '1'; } catch (_) {}
    const links = (S.snap && S.snap.links) || [];
    if (!force && (done || links.some(l => l.ready || l.state === 'connected'))) return;
    const ov = document.createElement('div'); ov.className = 'wizard';
    let step = 0;
    // ===== WIZARD STEPS (3.9.1): welcome + brand → look → radio → MQTT → MeshCore / automation → done =====
    const wzData = { mqtt: null };
    const steps = [
      () => `<div class="wzbrand"><img src="brand/mesheye-horizontal-tagline-${document.body.dataset.theme === 'day' ? 'light' : 'dark'}.svg" alt="MeshEye"></div>
        <h2>${L2('Добре дошъл в MeshEye — Окото на Меша', 'Welcome to MeshEye — Eye of the Mesh')}</h2>
        <p>${L2('Локален монитор и клиент за Meshtastic и ◆ MeshCore: до 4 радиа едновременно + MQTT, нодове, карта, топология, пакети, RF анализ, аларми и чат. Няколко кратки стъпки и си на линия — всичко може да се смени после от Настройки (там е и бутонът за този съветник).', 'A local monitor and client for Meshtastic and ◆ MeshCore: up to 4 radios at once + MQTT, nodes, map, topology, packets, RF analysis, alarms and chat. A few short steps and you are online — everything can be changed later in Settings (the button for this wizard is there too).')}</p>
        <div class="wzrow"><button class="btn ${L2('primary', '')}" data-lang="bg">Български</button><button class="btn ${L2('', 'primary')}" data-lang="en">English</button></div>
        <div class="wzcred"><img src="brand/nm-icon.svg" alt=""><span>${L2('Продукт на <b>N&amp;M Control</b>', 'A product of <b>N&amp;M Control</b>')}</span><img src="brand/malinchev-art.png" alt=""><span>${L2('Автор <b>Malinchev ART</b>', 'Author <b>Malinchev ART</b>')}</span><img src="brand/meshcontrol-icon.svg" alt=""><span>${L2('съвместно с екипа на <b>MeshControl</b>', 'with the <b>MeshControl</b> team')}</span></div>`,
      () => `<h2>🎨 ${L2('Външен вид', 'Look')}</h2><p>${L2('„N&M“ е схемата на бранда (по подразбиране). „Висок контраст“ е най-лесна за четене. Палитрата горе вдясно сменя схемата по всяко време, може и „Следвай слънцето“.', '“N&M” is the brand scheme (default). “High contrast” is the easiest to read. The palette top right changes it any time, also “Follow the sun”.')}</p><div class="wzrow">${['nm', 'night', 'aurora', 'ember', 'phosphor', 'contrast', 'day'].map(k => `<button class="btn ${document.body.dataset.theme === k ? 'primary' : ''}" data-th="${k}">${k === 'nm' ? 'N&M' : k}</button>`).join('')}</div>
        <div class="wzrow"><span>${L2('Размер на текста', 'Text size')}</span>${[[1, '100 %'], [1.1, '110 %'], [1.2, '120 %'], [1.35, '135 %']].map(([z, l]) => `<button class="btn" data-zoom="${z}">${l}</button>`).join('')}</div>`,
      () => `<h2>📡 ${L2('Свържи радио', 'Connect a radio')}</h2><p>${L2('До 4 радиа (A–D), Meshtastic или ◆ MeshCore Companion. Начини: <b>USB / COM порт</b> (сървърът държи порта — остава и при затворен браузър), <b>през браузъра</b> (Web Serial — Chrome/Edge, само на този компютър), <b>Bluetooth</b> (сдвои радиото веднъж в Windows — излиза в списъка с портове, сървърът се свързва сам), <b>Wi-Fi TCP</b> (Meshtastic :4403, MeshCore :5000) и <b>HTTP / HTTPS</b> (само Meshtastic, адрес с порт). „Автоматично търсене“ намира радиа в мрежата, по USB и по Bluetooth.', 'Up to 4 radios (A–D), Meshtastic or ◆ MeshCore Companion. Ways: <b>USB / COM port</b> (the server holds the port — keeps working with the browser closed), <b>via the browser</b> (Web Serial — Chrome/Edge, this computer only), <b>Bluetooth</b> (pair the radio once in Windows — it shows in the port list, the server connects by itself), <b>Wi-Fi TCP</b> (Meshtastic :4403, MeshCore :5000) and <b>HTTP / HTTPS</b> (Meshtastic only, address with port). “Auto search” finds radios on the LAN, on USB and over Bluetooth.')}</p><div class="wzrow"><button class="btn primary" id="wzConn">${L2('Отвори „Свържи“', 'Open “Connect”')}</button></div>`,
      () => `<h2>☁ MQTT <span class="muted">(${L2('по желание', 'optional')})</span></h2><p>${L2('Един брокер като източник „M“: нодове и пакети от интернет мрежата. Uplink (изпращане) е изключен, докато не го включиш; по подразбиране праща <b>криптирани</b> пакети (с ключа на канала).', 'One broker as source “M”: nodes and packets from the internet mesh. Uplink (sending) stays off until you enable it; by default it sends <b>encrypted</b> packets (with the channel key).')}</p>
        <div class="wzform"><label>${L2('Брокер', 'Broker')}<input class="input" id="wzMqHost" placeholder="mqtt.example.org"></label><label>${L2('Порт', 'Port')}<input class="input" id="wzMqPort" type="number" placeholder="1883"></label>
          <label>${L2('Потребител', 'User')}<input class="input" id="wzMqUser" autocomplete="off"></label><label>${L2('Парола', 'Password')}<input class="input" id="wzMqPass" type="password" autocomplete="off"></label>
          <label>Topic<input class="input" id="wzMqTopic" value="msh/EU_868/#"></label><label><span><input type="checkbox" id="wzMqUp"> ${L2('и uplink (криптирано)', 'and uplink (encrypted)')}</span></label></div>
        <div class="wzrow"><button class="btn" id="wzMqSave">${L2('Запиши и свържи', 'Save and connect')}</button><span class="muted" id="wzMqRes"></span></div>`,
      () => `<h2>◆ MeshCore ${L2('и автоматизация', 'and automation')}</h2><p>${L2('Репитри и стаи: Настройки → ◆ MeshCore — обща парола и до 8 акаунта; в детайлите на нода → Заявки „Автоматично“ ги пробва поред, „🧪 Пробвай всички“ показва кой влиза. Паролите остават на сървъра.', 'Repeaters and rooms: Settings → ◆ MeshCore — a common password and up to 8 accounts; in node details → Requests “Automatic” tries them in order, “🧪 Test them all” shows which one gets in. Passwords stay on the server.')}</p>
        <p>${L2('Автоотговор „ping“ (раздел „Автоматизация“, в разработка): някой ти прати лично „ping“ → радиото отговаря само със SNR и скокове.', '“ping” autoreply (in development): someone sends you “ping” directly → the radio answers by itself with SNR and hops.')}</p>
        <div class="wzrow"><label class="chk" style="flex-direction:row"><input type="checkbox" id="wzPing"> ${L2('включи автоотговор „ping“', 'turn on the “ping” autoreply')}</label></div>`,
      () => `<h2>✓ ${L2('Готово', 'Done')}</h2><p>${L2('Полезно: <b>Ctrl+K</b> — търсене навсякъде; <b>F1</b> — справка за текущия екран; <b>📺</b> — режим „Стена“; палитрата горе вдясно — 9 схеми; <b>Справка</b> в менюто — описание на всичко. Ако нещо не тръгне — „Събития“ казва защо.', 'Handy: <b>Ctrl+K</b> — search everywhere; <b>F1</b> — help for the current screen; <b>📺</b> — wall mode; the palette top right — 9 schemes; <b>Help</b> in the menu — everything explained. If something does not start — “Events” tells why.')}</p>`
    ];
    const paint = () => {
      ov.innerHTML = `<div class="wzbox"><div class="wzsteps">${steps.map((_, i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div>${steps[step]()}
        <div class="wznav"><button class="btn" id="wzSkip">${L2('Пропусни', 'Skip')}</button>${step ? `<button class="btn" id="wzBack">← ${L2('Назад', 'Back')}</button>` : ''}<button class="btn primary" id="wzNext">${step === steps.length - 1 ? L2('Започни', 'Start') : L2('Напред', 'Next') + ' →'}</button></div></div>`;
      const close = () => { try { localStorage.setItem('om-wizard', '1'); } catch (_) {} ov.remove(); };
      ov.querySelector('#wzSkip').onclick = close;
      ov.querySelector('#wzNext').onclick = () => { if (step === steps.length - 1) close(); else { step++; paint(); } };
      const bk = ov.querySelector('#wzBack'); if (bk) bk.onclick = () => { step--; paint(); };
      ov.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { if (b.dataset.lang !== (localStorage.getItem('om-lang') || 'bg')) document.getElementById('btnLang').click(); setTimeout(paint, 50); });
      ov.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { window.setTheme(b.dataset.th); paint(); });
      ov.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { try { localStorage.setItem('om-zoom', b.dataset.zoom); } catch (_) {} document.body.style.zoom = b.dataset.zoom === '1' ? '' : b.dataset.zoom; });
      const wc = ov.querySelector('#wzConn'); if (wc) wc.onclick = () => { close(); document.getElementById('btnConnect').click(); };
      const ms = ov.querySelector('#wzMqSave');
      if (ms) ms.onclick = async () => {
        const v = (id) => ov.querySelector(id).value.trim(), res = ov.querySelector('#wzMqRes');
        if (!v('#wzMqHost')) { res.textContent = L2('Попълни адрес на брокера.', 'Fill in the broker address.'); return; }
        const p = { enabled: true, host: v('#wzMqHost'), port: +v('#wzMqPort') || '', user: v('#wzMqUser'), topic: v('#wzMqTopic') || 'msh/EU_868/#', uplink: ov.querySelector('#wzMqUp').checked, uplinkMode: 'encrypted' };
        if (v('#wzMqPass')) p.pass = v('#wzMqPass');
        try { await jf('/api/mqtt', p); res.textContent = '✓ ' + L2('записано — свързвам…', 'saved — connecting…'); } catch (e) { res.textContent = '✗ ' + ((e && e.error) || e); }
      };
      const pg = ov.querySelector('#wzPing');
      if (pg) { pg.checked = !!(((S.snap && S.snap.settings) || {}).autoPing || {}).enabled; pg.onchange = () => { jf('/api/autoping', { enabled: pg.checked }).catch(() => {}); }; }
    };
    paint(); document.body.appendChild(ov);
  }
  setTimeout(() => wizard(false), 2500);
  window.__wizard = wizard;
  // Settings → "Run the setup wizard again"
  const wza = document.getElementById('btnWizardAgain');
  if (wza) wza.addEventListener('click', () => { const m = document.getElementById('modalSettings'); if (m) m.hidden = true; wizard(true); });

  /* ================= phones: a menu button ================= */
  const top = document.getElementById('topbar');
  if (top) {
    const bb = document.createElement('button'); bb.className = 'btn'; bb.id = 'btnBurger'; bb.textContent = '☰'; bb.title = L2('Меню', 'Menu');
    top.insertBefore(bb, top.firstChild);
    bb.addEventListener('click', (e) => { e.stopPropagation(); document.body.classList.toggle('sideopen'); });
    document.addEventListener('click', (e) => { if (document.body.classList.contains('sideopen') && !e.target.closest('#side')) document.body.classList.remove('sideopen'); });
    document.querySelectorAll('#tabs [data-tab]').forEach(b => b.addEventListener('click', () => document.body.classList.remove('sideopen')));
  }
})();
