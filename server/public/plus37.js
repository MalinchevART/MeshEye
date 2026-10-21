/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/plus37.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye 3.7 — node route ribbon and packet strip, noise thermometer, palette picker (8 schemes + by the sun),
   copy any table for Excel, line-of-sight profile on the map */
'use strict';
(function () {
  const L2 = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const hex8 = (n) => '!' + (n >>> 0).toString(16).padStart(8, '0');
  const rcol = (r) => r == null ? '#94a3b8' : r >= 5 ? '#22c55e' : r >= 0 ? '#facc15' : '#ef4444';
  const fr = (v) => v == null ? '—' : (v >= 0 ? '+' : '') + v + ' dB';

  /* ================= node tabs: Route and Packets ================= */
  const cache = new Map();
  async function cached(key, url, ttl) {
    const c = cache.get(key);
    if (c && Date.now() - c.t < ttl) return c.v;
    const v = await (await fetch(url)).json();
    cache.set(key, { t: Date.now(), v });
    return v;
  }
  let portNames = null;
  async function ports() {
    if (portNames) return portNames;
    portNames = {};
    try { const e = await (await fetch('/api/enums')).json(); for (const x of e.port || []) portNames[x.v] = x.n; } catch (_) {}
    return portNames;
  }
  const MCN = { 0: 'REQ', 1: 'RESPONSE', 2: 'TXT_MSG', 3: 'ACK', 4: 'ADVERT', 5: 'GRP_TXT', 6: 'GRP_DATA', 7: 'ANON_REQ', 8: 'PATH', 9: 'TRACE' };
  const pname = (p) => p === -1 ? 'ENCRYPTED' : p >= 1000 ? '◆ ' + (MCN[p - 1000] || p - 1000) : (portNames && portNames[p]) || String(p);
  const PCOL = { 1: '#22d3ee', 3: '#a78bfa', 4: '#34d399', 67: '#fbbf24', 70: '#f472b6', 71: '#60a5fa', 5: '#94a3b8', '-1': '#64748b' };
  const pcol = (p) => p >= 1000 ? '#fb923c' : PCOL[p] || '#e2e8f0';

  async function routeTab(n, el) {
    let d;
    try { d = await cached('rt' + n.num, '/api/route/' + n.num + '?days=7', 30000); } catch (_) { d = null; }
    if (!d || !Array.isArray(d.routes)) { el.innerHTML = '<div class="empty">' + L2('грешка', 'error') + '</div>'; return; }
    if (!d.routes.length) { el.innerHTML = `<div class="empty">${L2('Няма свързано радио.', 'No connected radio.')}</div>`; return; }
    const nm = (x) => esc(x.short || x.name || hex8(x.num));
    el.innerHTML = d.routes.map((r, i) => {
      if (!r.found) return `<div class="rtcard"><div class="rthead"><span class="hb on">${esc(r.radio)}</span> ${L2('Няма наблюдаван път до това радио за 7 дни.', 'No observed path to this radio in 7 days.')}</div></div>`;
      const weakest = r.hops.reduce((a, h, j) => (h.reserve ?? h.snr ?? 99) < (r.hops[a].reserve ?? r.hops[a].snr ?? 99) ? j : a, 0);
      const chain = r.nodes.map((x, j) => {
        const node = `<span class="rtnode ${j === 0 ? 'src' : j === r.nodes.length - 1 ? 'dst' : ''}" title="${esc(x.name || '')} ${hex8(x.num)}">${nm(x)}</span>`;
        if (j === r.nodes.length - 1) return node;
        const h = r.hops[j];
        return node + `<span class="rthop ${j === weakest && r.hops.length > 1 ? 'weak' : ''}" style="--c:${rcol(h.reserve)}" title="SNR ${h.snr ?? '—'} dB · ${h.n}× · ${relTime(h.last)}"><i></i><b>${fr(h.reserve)}</b></span>`;
      }).join('');
      return `<div class="rtcard"><div class="rthead"><span class="hb on">${esc(r.radio)}</span> ${r.hops.length} ${L2(r.hops.length === 1 ? 'скок' : 'скока', r.hops.length === 1 ? 'hop' : 'hops')} ·
        ${L2('тясно място', 'bottleneck')} <b style="color:${rcol(r.bottleneck)}">${fr(r.bottleneck)}</b>
        ${r.nodes.every(x => x.lat != null) ? `<button class="btn small" data-rtmap="${i}" style="margin-left:auto">${L2('Покажи на картата', 'Show on map')}</button>` : ''}</div>
        <div class="rtchain">${chain}</div></div>`;
    }).join('') + `<div class="muted" style="margin-top:8px">${L2('Пътят с най-силно „най-слабо звено“ по наблюдаваните връзки за 7 дни (кой кого е чул). Числото на стрелката е резервът на сигнала; оранжевата рамка — тясното място.', 'The path with the strongest “weakest link” over the links observed in 7 days (who heard whom). The number on each arrow is the signal reserve; the orange frame marks the bottleneck.')}</div>`;
    el.querySelectorAll('[data-rtmap]').forEach(b => b.addEventListener('click', () => showRouteOnMap(d.routes[+b.dataset.rtmap])));
  }
  let rtLayer = null, rtCtl = null;
  function showRouteOnMap(r) {
    document.querySelector('#tabs [data-tab="map"]').click();
    setTimeout(() => {
      if (!S.map || typeof L === 'undefined') return;
      if (rtLayer) rtLayer.remove();
      if (rtCtl) { rtCtl.remove(); rtCtl = null; }
      rtLayer = L.layerGroup().addTo(S.map);
      const pts = r.nodes.map(x => [x.lat, x.lon]);
      r.hops.forEach((h, j) => {
        L.polyline([pts[j], pts[j + 1]], { color: rcol(h.reserve), weight: 6, opacity: .9, dashArray: '12 8', className: 'rtanim' }).addTo(rtLayer)
          .bindTooltip(`${esc(r.nodes[j].short || r.nodes[j].name)} → ${esc(r.nodes[j + 1].short || r.nodes[j + 1].name)} · ${L2('резерв', 'reserve')} ${fr(h.reserve)}`, { sticky: true });
      });
      r.nodes.forEach((x, j) => L.circleMarker([x.lat, x.lon], { radius: j === 0 || j === pts.length - 1 ? 11 : 8, color: '#fff', weight: 3, fillColor: j === 0 ? '#f472b6' : j === pts.length - 1 ? '#22c55e' : '#fbbf24', fillOpacity: 1 }).addTo(rtLayer)
        .bindTooltip(esc(x.short || x.name), { permanent: true, direction: 'top', className: 'rtlabel' }));
      const close = rtCtl = L.control({ position: 'topright' });
      close.onAdd = () => { const d = L.DomUtil.create('button', 'btn small primary'); d.textContent = '✕ ' + L2('Скрий маршрута', 'Hide route'); d.onclick = () => { if (rtLayer) rtLayer.remove(); rtLayer = null; close.remove(); rtCtl = null; }; return d; };
      close.addTo(S.map);
      try { S.map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 14 }); } catch (_) {}
    }, 400);
  }

  async function packetsTab(n, el) {
    await ports();
    let rows;
    try { rows = await cached('pk' + n.num, '/api/packets?node=' + n.num + '&limit=400', 15000); } catch (_) { rows = null; }
    if (!Array.isArray(rows)) { el.innerHTML = '<div class="empty">' + L2('грешка', 'error') + '</div>'; return; }
    rows = rows.filter(r => (r.pfrom >>> 0) === (n.num >>> 0)).reverse();
    if (!rows.length) { el.innerHTML = `<div class="empty">${L2('Няма записани пакети от този нод (до 30 дни).', 'No stored packets from this node (up to 30 days).')}</div>`; return; }
    const now = Date.now() / 1000, day = rows.filter(r => r.ts > now - 86400);
    const types = {}; for (const r of day) types[r.port] = (types[r.port] || 0) + 1;
    const dots = day.map(r => `<i style="left:${(1 - (now - r.ts) / 86400) * 100}%;background:${pcol(r.port)}" title="${esc(pname(r.port))} · ${new Date(r.ts * 1000).toLocaleTimeString()}"></i>`).join('');
    el.innerHTML = `<div class="pkstrip"><div class="pkstripbar">${dots}</div><div class="pkstripax"><span>−24 ${L2('ч', 'h')}</span><span>−12 ${L2('ч', 'h')}</span><span>${L2('сега', 'now')}</span></div></div>
      <div class="pklegend">${Object.entries(types).sort((a, b) => b[1] - a[1]).map(([p, c]) => `<span><i style="background:${pcol(+p)}"></i>${esc(pname(+p))} ${c}</span>`).join('') || `<span class="muted">${L2('нищо за 24 ч', 'nothing in 24 h')}</span>`}</div>
      <div style="overflow-x:auto"><table class="pkmini"><thead><tr><th>${L2('Време', 'Time')}</th><th>${L2('Тип', 'Type')}</th><th>${L2('Радио', 'Radio')}</th><th>${L2('Скок.', 'Hops')}</th><th>SNR · RSSI · ${L2('шум', 'noise')}</th></tr></thead><tbody>
      ${rows.slice(0, 40).map(r => `<tr data-pk="${r.rowid}"><td>${relTime(r.ts)}</td><td><i class="pkdot" style="background:${pcol(r.port)}"></i>${esc(pname(r.port))}</td><td>${esc(r.src || '')}${r.nrx > 1 ? ' <span class="echo">×' + r.nrx + '</span>' : ''}${r.via_mqtt ? ' M' : ''}</td><td>${r.hops ?? '—'}</td><td>${r.snr ?? '—'} · ${r.rssi ?? '—'} · ${r.noise ?? '—'}</td></tr>`).join('')}
      </tbody></table></div><button class="btn small" id="ntPkAll" style="margin-top:6px">${L2('Всички в „Пакети“ →', 'All in “Packets” →')}</button>`;
    el.querySelector('#ntPkAll').addEventListener('click', () => { window.__pkNode = hex8(n.num); document.querySelector('[data-tab="packets"]').click(); });
  }
  window.nodePlus = (kind, n, el) => (kind === 'rt' ? routeTab : packetsTab)(n, el).catch(() => {});

  /* ================= dashboard: noise thermometer ================= */
  const nb = document.createElement('div'); nb.className = 'panel noiseband'; nb.id = 'dashNoise';
  const hp = document.getElementById('dashHealth') || document.getElementById('dashGraphs');
  if (hp) hp.parentElement.insertBefore(nb, hp.nextSibling);
  async function noise() {
    if (S.tab !== 'dashboard') return;
    let d; try { d = await (await fetch('/api/noiseband')).json(); } catch (_) { return; }
    if (!Array.isArray(d)) return;
    const lo = -125, hi = -85, y = (v) => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
    const spark = (h) => { const v = h.map((x, i) => x == null ? null : [i, x]).filter(Boolean); if (v.length < 2) return ''; return `<svg viewBox="0 0 230 50" class="nbspark"><polyline fill="none" stroke="currentColor" stroke-width="2.5" points="${v.map(([i, x]) => (i * 10) + ',' + (50 - y(x) / 2).toFixed(1)).join(' ')}"/></svg>`; };
    nb.innerHTML = `<div class="panel-head"><b>${L2('Шумов термометър', 'Noise thermometer')}</b><span class="muted" style="margin-left:auto">${L2('шумов под на всяко наше радио: сега · медиана 24 ч · обхват 7 дни', 'noise floor of each of our radios: now · median 24 h · range 7 days')}</span></div>
      <div class="nbgrid">${d.length ? d.map(r => {
        const rise = r.now != null && r.med24 != null ? Math.round((r.now - r.med24) * 10) / 10 : null;
        const st = rise == null ? '' : rise >= 6 ? 'bad' : rise >= 3 ? 'warn' : 'ok';
        return `<div class="nbitem ${st}"><div class="nbtube"><div class="nbrange" style="bottom:${y(r.min7 ?? lo)}%;height:${Math.max(2, y(r.max7 ?? lo) - y(r.min7 ?? lo))}%"></div>
          ${r.med24 != null ? `<div class="nbmed" style="bottom:${y(r.med24)}%"></div>` : ''}<div class="nbfill" style="height:${r.now != null ? y(r.now) : 0}%"></div></div>
          <div class="nbtxt"><div class="nbtitle"><span class="hb ${r.kind === 'meshcore' ? 'k-meshcore ' : ''}on">${r.kind === 'meshcore' ? '◆' : ''}${esc(r.id)}</span> ${esc(r.label || '')}</div>
          <div class="nbnow">${r.now != null ? r.now + ' <small>dBm</small>' : '—'}</div>
          <div class="muted">${L2('медиана 24 ч', 'median 24 h')}: <b>${r.med24 ?? '—'}</b> · 7 ${L2('д', 'd')}: ${r.min7 ?? '—'} … ${r.max7 ?? '—'}</div>
          ${rise != null ? `<div class="nbrise">${rise > 0 ? '▲' : rise < 0 ? '▼' : '='} ${Math.abs(rise)} dB ${L2('спрямо медианата', 'vs the median')}</div>` : ''}
          <div class="muted" style="font-size:13px">${r.from === 'floor' ? L2('от шумовия под на радиото', 'from the radio noise floor') : r.n ? L2('оценка от пакетите (RSSI − SNR)', 'estimated from packets (RSSI − SNR)') : L2('няма данни още', 'no data yet')}</div>
          ${spark(r.hours)}</div></div>`;
      }).join('') : `<div class="empty">${L2('Няма свързано радио.', 'No connected radio.')}</div>`}</div>`;
  }
  noise(); setInterval(() => { if (!document.hidden) noise(); }, 60000);
  document.querySelectorAll('#tabs [data-tab="dashboard"]').forEach(b => b.addEventListener('click', () => setTimeout(noise, 80)));

  /* ================= palette: 8 schemes, swatches, follow the sun ================= */
  const THEMES = [
    ['nm', 'N&M', 'N&M', '#0F1216', '#00E5FF'],
    ['night', 'MeshEye класик', 'MeshEye classic', '#050d18', '#22d3ee'], ['abyss', 'Бездна', 'Abyss', '#04070f', '#38bdf8'],
    ['neon', 'Неон', 'Neon', '#0a0614', '#e879f9'], ['aurora', 'Аврора', 'Aurora', '#03100f', '#34d399'],
    ['ember', 'Жарава', 'Ember', '#120a05', '#f59e0b'], ['phosphor', 'Фосфор', 'Phosphor', '#020a03', '#39ff6a'],
    ['contrast', 'Висок контраст', 'High contrast', '#000000', '#00e5ff'], ['day', 'Ден', 'Day', '#eef3f9', '#0891b2']
  ];
  const DESC = { nm: ['графит, електрик циан и синьо — цветовете на N&M Control', 'graphite, electric cyan and blue — the N&M Control colours'], night: ['тъмносиньо и циан', 'dark blue and cyan'], abyss: ['дълбоко синьо', 'deep blue'], neon: ['виолетово и магента', 'violet and magenta'],
    aurora: ['северно сияние — зелено и тюркоаз', 'northern lights — green and teal'], ember: ['кехлибар като скалата на лампово радио', 'amber like a valve radio dial'],
    phosphor: ['зелен фосфор на стар терминал', 'green phosphor of an old terminal'], contrast: ['черно и ярко — за слабо зрение', 'black and bright — for low vision'], day: ['светла', 'light'] };
  const recolor = () => {
    if (Object.keys(S.charts || {}).length) { S.charts = {}; if (S.tab === 'telemetry' && typeof initCharts === 'function') initCharts(); }
    if (window.__dashRecolor) window.__dashRecolor();
    try { renderAll(); } catch (_) {}
  };
  function apply(name, save) {
    document.body.dataset.theme = name;
    if (save) { try { localStorage.setItem('om-theme', name); } catch (_) {} }
    recolor();
  }
  window.setTheme = (name) => { try { localStorage.setItem('om-theme-auto', '0'); } catch (_) {} apply(name, true); };
  window.cycleTheme = () => { const cur = document.body.dataset.theme; const i = THEMES.findIndex(x => x[0] === cur); window.setTheme(THEMES[(i + 1) % THEMES.length][0]); };
  // sunrise / sunset (NOAA, simplified) at the position of our radio or Sofia
  function sunTimes(lat, lon, d) {
    const rad = Math.PI / 180, day = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
    const g = 2 * Math.PI / 365 * (day - 1);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
    const ha = Math.acos(Math.max(-1, Math.min(1, Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec)) - Math.tan(lat * rad) * Math.tan(dec)))) / rad;
    const mid = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return { rise: mid + (720 - 4 * (lon + ha) - eq) * 60000, set: mid + (720 - 4 * (lon - ha) - eq) * 60000 };
  }
  window.__sunTimes = sunTimes;
  function autoTick() {
    let on = false; try { on = localStorage.getItem('om-theme-auto') === '1'; } catch (_) {}
    if (!on) return;
    const me = (S.snap && S.snap.nodes || []).find(n => n.isMe && typeof posOk === 'function' && posOk(n));
    const t = sunTimes(me ? me.lat : 42.7, me ? me.lon : 23.32, new Date());
    let dark = 'night'; try { dark = localStorage.getItem('om-theme-dark') || 'night'; } catch (_) {}
    const want = Date.now() > t.rise && Date.now() < t.set ? 'day' : dark;
    if (document.body.dataset.theme !== want) apply(want, false);
  }
  setInterval(autoTick, 60000); setTimeout(autoTick, 1500);
  const btn = document.getElementById('btnTheme');
  if (btn) {
    const fresh = btn.cloneNode(true); btn.replaceWith(fresh);            // drop the old "cycle 3" handler
    const pop = document.createElement('div'); pop.className = 'palpop'; pop.hidden = true; document.body.appendChild(pop);
    const paint = () => {
      const cur = document.body.dataset.theme; let auto = false; try { auto = localStorage.getItem('om-theme-auto') === '1'; } catch (_) {}
      pop.innerHTML = `<div class="palhead">${L2('Цветова схема', 'Colour scheme')}</div><div class="palgrid">${THEMES.map(([k, bg, en, c1, c2]) => `<button class="palsw ${k === cur ? 'on' : ''}" data-th="${k}">
          <span class="palchip" style="background:linear-gradient(135deg, ${c1} 55%, ${c2} 55%)"></span><span><b>${L2(bg, en)}</b><small>${L2(DESC[k][0], DESC[k][1])}</small></span></button>`).join('')}</div>
        <label class="palauto"><input type="checkbox" id="palAuto" ${auto ? 'checked' : ''}> ${L2('Следвай слънцето: „Ден“ от изгрев до залез, тъмната схема нощем', 'Follow the sun: “Day” from sunrise to sunset, the dark scheme at night')}</label>
        <div class="muted" style="font-size:13px">Alt+T — ${L2('следваща схема', 'next scheme')}</div>`;
      pop.querySelectorAll('[data-th]').forEach(b => b.addEventListener('click', () => {
        if (b.dataset.th !== 'day') { try { localStorage.setItem('om-theme-dark', b.dataset.th); } catch (_) {} }
        window.setTheme(b.dataset.th); paint();
      }));
      pop.querySelector('#palAuto').addEventListener('change', (e) => { try { localStorage.setItem('om-theme-auto', e.target.checked ? '1' : '0'); } catch (_) {} autoTick(); paint(); });
    };
    fresh.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!pop.hidden) { pop.hidden = true; return; }
      paint(); const r = fresh.getBoundingClientRect(), z = parseFloat(document.body.style.zoom) || 1;
      pop.style.top = (r.bottom / z + 8) + 'px'; pop.style.right = Math.max(8, (window.innerWidth - r.right) / z) + 'px'; pop.hidden = false;
    });
    pop.addEventListener('click', (e) => e.stopPropagation());       // a swatch repaints the popup — its click must not close it
    document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target)) pop.hidden = true; });
  }
  // the select in Settings gets the new schemes too
  const sel = document.getElementById('setThemeSel');
  if (sel) {
    for (const [k, bg, en] of THEMES) if (![...sel.options].some(o => o.value === k)) { const o = document.createElement('option'); o.value = k; o.textContent = L2(bg, en) + ' (' + L2(DESC[k][0], DESC[k][1]) + ')'; sel.insertBefore(o, sel.querySelector('option[value="day"]')); }
    sel.value = document.body.dataset.theme;
    sel.addEventListener('change', () => { try { localStorage.setItem('om-theme-auto', '0'); if (sel.value !== 'day') localStorage.setItem('om-theme-dark', sel.value); } catch (_) {} });
  }

  /* ================= copy any table for Excel ================= */
  function addCopy() {
    document.querySelectorAll('.tablewrap').forEach(w => {
      const panel = w.closest('.panel'); if (!panel || panel.querySelector('.tcopy')) return;
      const head = panel.querySelector('.panel-head'); if (!head) return;
      const b = document.createElement('button'); b.className = 'btn small tcopy'; b.textContent = '📋'; b.title = L2('Копирай таблицата (за Excel / LibreOffice)', 'Copy the table (for Excel / LibreOffice)');
      b.addEventListener('click', async () => {
        const t = w.querySelector('table'); if (!t) return;
        const vis = (c) => c.offsetParent !== null || c.getClientRects().length;
        // text pieces joined with spaces (badges/spans would glue together), hidden language twins skipped, CSS uppercase ignored
        const txt1 = (el) => { const out = []; const walk = (nd) => { for (const c of nd.childNodes) { if (c.nodeType === 3) { const v = c.nodeValue.trim(); if (v) out.push(v); } else if (c.nodeType === 1 && getComputedStyle(c).display !== 'none' && c.tagName !== 'INPUT') walk(c); } }; walk(el); return out.join(' ').replace(/\s+/g, ' '); };
        const rowsEl = [...t.querySelectorAll('tr')].filter(tr => vis(tr));
        const head = rowsEl.find(tr => tr.querySelector('th'));
        const keep = head ? [...head.children].filter(vis).map(c => !!txt1(c)) : null;
        const lines = rowsEl.map(tr => [...tr.children].filter(vis).filter((c, i) => !keep || keep[i] !== false).map(txt1).join('\t')).filter(x => x.trim());
        const txt = lines.join('\r\n');
        try { await navigator.clipboard.writeText(txt); } catch (_) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
        b.textContent = '✓ ' + (lines.length - 1); setTimeout(() => { b.textContent = '📋'; }, 1800);
      });
      head.appendChild(b);
    });
  }
  addCopy(); setTimeout(addCopy, 3000);

  /* ================= line of sight on the map ================= */
  const bar = document.querySelector('#tab-map .mapbar');
  if (bar) {
    const lb = document.createElement('button'); lb.className = 'btn small'; lb.id = 'btnLos'; lb.textContent = '📐 ' + L2('Видимост', 'Line of sight');
    lb.title = L2('Кликни две точки или два нода на картата — профил на терена, кривина на Земята и зона на Френел', 'Click two points or nodes on the map — terrain profile, earth curvature and Fresnel zone');
    bar.insertBefore(lb, document.getElementById('btnFitMap'));
    const LOS = { on: false, pts: [], layer: null };
    const panel = document.createElement('div'); panel.className = 'lospanel'; panel.hidden = true;
    const mapEl = document.getElementById('map'); mapEl.parentElement.style.position = 'relative'; mapEl.parentElement.appendChild(panel);
    const stop = () => { LOS.on = false; lb.classList.remove('primary'); if (S.map) S.map.getContainer().style.cursor = ''; };
    lb.addEventListener('click', () => {
      if (LOS.on) { stop(); return; }
      if (!S.map) return;
      LOS.on = true; LOS.pts = []; lb.classList.add('primary'); S.map.getContainer().style.cursor = 'crosshair';
      if (LOS.layer) LOS.layer.clearLayers(); else LOS.layer = L.layerGroup().addTo(S.map);
      panel.hidden = false; panel.innerHTML = `<div class="loshead"><b>${L2('Видимост', 'Line of sight')}</b> — ${L2('кликни първата точка (или нод)', 'click the first point (or node)')}<button class="btn small" id="losX" style="margin-left:auto">✕</button></div>`;
      panel.querySelector('#losX').onclick = () => { stop(); panel.hidden = true; if (LOS.layer) LOS.layer.clearLayers(); };
      if (!LOS.bound) {
        LOS.bound = true;
        S.map.on('click', (ev) => {
          if (!LOS.on) return;
          // snap to a node within ~25 px
          let p = { lat: ev.latlng.lat, lon: ev.latlng.lng, name: null };
          const px = S.map.latLngToContainerPoint(ev.latlng);
          let bestD = 25;
          for (const n of (S.snap.nodes || [])) {
            if (typeof posOk === 'function' && !posOk(n)) continue;
            const q = S.map.latLngToContainerPoint([n.lat, n.lon]), dd = Math.hypot(q.x - px.x, q.y - px.y);
            if (dd < bestD) { bestD = dd; p = { lat: n.lat, lon: n.lon, name: n.short || n.name }; }
          }
          LOS.pts.push(p);
          L.circleMarker([p.lat, p.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#f472b6', fillOpacity: 1 }).addTo(LOS.layer);
          if (LOS.pts.length === 1) { panel.querySelector('.loshead').firstChild.nextSibling.textContent = ' — ' + L2('кликни втората точка', 'click the second point'); return; }
          stop(); losCalc(LOS.pts[0], LOS.pts[1]);
        });
      }
    });
    async function losCalc(a, b, hA, hB) {
      hA = hA ?? 2; hB = hB ?? 2;
      const N = 100, pts = [];
      for (let i = 0; i < N; i++) { const f = i / (N - 1); pts.push([a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f]); }
      L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: '#f472b6', weight: 3, dashArray: '8 6' }).addTo(LOS.layer);
      panel.innerHTML = `<div class="loshead"><b>${L2('Видимост', 'Line of sight')}</b> — ${L2('височини…', 'elevations…')}</div>`;
      let el;
      try {
        const r = await fetch('/api/elevation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: pts }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); el = j.elevation;
      } catch (e) { panel.innerHTML = `<div class="loshead"><b>${L2('Видимост', 'Line of sight')}</b> — ${L2('няма връзка с услугата за височини (нужен е интернет)', 'the elevation service is unreachable (internet is needed)')}<button class="btn small" id="losX" style="margin-left:auto">✕</button></div>`; panel.querySelector('#losX').onclick = () => { panel.hidden = true; LOS.layer.clearLayers(); }; return; }
      const D = haversineKm(a.lat, a.lon, b.lat, b.lon);
      const link = (S.snap.links || []).find(l => l.lora && l.lora.freq);
      const fMHz = link && link.lora.freq ? +link.lora.freq : 869.525;
      const R = 6371, k = 4 / 3;
      const h0 = el[0] + hA, h1 = el[N - 1] + hB;
      let worst = Infinity, worstI = 0;
      const prof = el.map((e, i) => {
        const d1 = D * i / (N - 1), d2 = D - d1;
        const bulge = d1 * d2 / (2 * k * R) * 1000;                       // m
        const los = h0 + (h1 - h0) * i / (N - 1);
        const fz = i === 0 || i === N - 1 ? 0 : 17.32 * Math.sqrt(d1 * d2 / (fMHz / 1000 * D));
        const ground = e + bulge;
        const clr = fz ? (los - ground) / fz : 9;
        if (clr < worst) { worst = clr; worstI = i; }
        return { d: d1, ground, los, fz };
      });
      const verdict = worst >= 0.6 ? ['ok', L2('Чиста видимост — 60 % от зоната на Френел са свободни', 'Clear line of sight — 60 % of the Fresnel zone is free')]
        : worst >= 0 ? ['warn', L2('Частично — лъчът минава, но зоната на Френел е закачена (по-слаб сигнал)', 'Partial — the ray passes, but the Fresnel zone is touched (weaker signal)')]
        : ['bad', L2('Закрито — терен пресича правата линия', 'Blocked — terrain cuts the straight line')];
      const W = 900, H = 230, ymin = Math.min(...prof.map(p => p.ground)) - 10, ymax = Math.max(...prof.map(p => Math.max(p.los + p.fz * 0.2, p.ground))) + 15;
      const X = (d) => (d / D * W).toFixed(1), Y = (v) => (H - (v - ymin) / (ymax - ymin) * H).toFixed(1);
      const terr = `M0,${H} ` + prof.map(p => `L${X(p.d)},${Y(p.ground)}`).join(' ') + ` L${W},${H} Z`;
      const fres = prof.map(p => `${X(p.d)},${Y(p.los - p.fz)}`).join(' ');
      const fres6 = prof.map(p => `${X(p.d)},${Y(p.los - p.fz * 0.6)}`).join(' ');
      const nm = (p) => esc(p.name || (p.lat.toFixed(4) + ', ' + p.lon.toFixed(4)));
      panel.innerHTML = `<div class="loshead"><b>${nm(a)} → ${nm(b)}</b> · ${D < 1 ? Math.round(D * 1000) + ' m' : D.toFixed(2).replace('.', L2(',', '.')) + ' km'} · ${fMHz} MHz
          <span class="losv ${verdict[0]}">${verdict[1]}</span><button class="btn small" id="losX" style="margin-left:auto">✕</button></div>
        <svg viewBox="0 0 ${W} ${H}" class="lossvg" preserveAspectRatio="none"><path d="${terr}" class="losterr"/><polyline points="${fres}" class="losfz"/><polyline points="${fres6}" class="losfz6"/>
          <line x1="0" y1="${Y(h0)}" x2="${W}" y2="${Y(h1)}" class="losline"/><circle cx="${X(prof[worstI].d)}" cy="${Y(prof[worstI].ground)}" r="6" class="losworst"/></svg>
        <div class="losfoot"><span>${L2('Антена', 'Antenna')} A <input type="number" id="losHa" class="input" value="${hA}" min="0" max="300"> m</span>
          <span>B <input type="number" id="losHb" class="input" value="${hB}" min="0" max="300"> m</span>
          <span class="muted">${L2('терен', 'terrain')} A ${Math.round(el[0])} m · B ${Math.round(el[N - 1])} m · ${L2('най-тясно', 'tightest')} ${(prof[worstI].d).toFixed(1)} km (${Math.round(worst * 100)} % ${L2('от зоната', 'of the zone')}) · ${L2('кривина k=4/3', 'curvature k=4/3')}</span>
          <button class="btn small primary" id="losRe">${L2('Преизчисли', 'Recalculate')}</button></div>`;
      panel.querySelector('#losX').onclick = () => { panel.hidden = true; LOS.layer.clearLayers(); };
      panel.querySelector('#losRe').onclick = () => { LOS.layer.clearLayers(); [a, b].forEach(p => L.circleMarker([p.lat, p.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#f472b6', fillOpacity: 1 }).addTo(LOS.layer)); losCalc(a, b, +panel.querySelector('#losHa').value || 0, +panel.querySelector('#losHb').value || 0); };
    }
    window.__losCalc = (a, b, hA, hB) => { if (!LOS.layer) LOS.layer = L.layerGroup().addTo(S.map); panel.hidden = false; return losCalc(a, b, hA, hB); };
  }

  /* ================= dashboard: live event ribbon ================= */
  const cards = document.querySelector('#tab-dashboard .cards');
  if (cards) {
    const tk = document.createElement('div'); tk.className = 'evribbon'; tk.title = L2('Последните събития — клик отваря журнала', 'Latest events — click opens the journal');
    cards.parentElement.insertBefore(tk, cards);
    const ICON = { newnode: '✦', online: '●', offline: '○', lowbatt: '🔋', alarm: '⚠', sys: '⚙', msg: '✉' };
    let last = '';
    const draw = () => {
      if (S.tab !== 'dashboard') return;
      const ev = (S.snap && S.snap.events || []).slice(-6).reverse();
      const key = ev.map(e => e.time + e.text).join('|') + L2('b', 'e'); if (key === last) return; last = key;
      tk.innerHTML = `<span class="evlive">● ${L2('На живо', 'Live')}</span>` + (ev.length ? ev.map((e, i) => `<span class="evitem ev-${esc(e.type)} ${i === 0 ? 'fresh' : ''}"><small>${hhmm(e.time)}</small> ${ICON[e.type] || '·'} ${esc(String((window.__trEv || (x => x))(e.text)).slice(0, 90))}</span>`).join('') : `<span class="muted">${L2('още няма събития', 'no events yet')}</span>`);
    };
    tk.addEventListener('click', () => document.querySelector('#tabs [data-tab="events"]').click());
    setInterval(draw, 3000); setTimeout(draw, 800);
  }
})();
