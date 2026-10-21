/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/topology.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — topology: who hears whom (direct, relay, NeighborInfo, traceroute) as a graph and as a map layer */
'use strict';

(function () {
  const cv = $('#tpCanvas');
  if (!cv) return;
  const TP = { range: '24h', data: { nodes: [], edges: [] }, pos: new Map(), view: { x: 0, y: 0, k: 1 }, drag: null, hover: null, sel: null, anim: 0 };
  try { const r = localStorage.getItem('om-tp-range'); if (r) TP.range = r; } catch (_) {}
  const qcol = (snr) => snr == null ? '#7f9dbb' : snr >= 0 ? '#21E66F' : snr >= -7 ? '#facc15' : '#ef4444';
  const f1 = (v) => v == null ? '—' : (Math.round(v * 10) / 10) + ' dB';
  // 3.7: colour by SNR (thresholds), by signal reserve (smooth scale per the network's SF) or by freshness
  try { TP.color = localStorage.getItem('om-tp-color') || 'reserve'; TP.weak = localStorage.getItem('om-tp-weak') === '1'; } catch (_) { TP.color = 'reserve'; }
  const mix = (c1, c2, f) => '#' + [0, 2, 4].map(i => Math.round(parseInt(c1.substr(i + 1, 2), 16) * (1 - f) + parseInt(c2.substr(i + 1, 2), 16) * f).toString(16).padStart(2, '0')).join('');
  const rcol = (r) => r == null ? '#7f9dbb' : r <= -3 ? '#ef4444' : r < 2 ? mix('#ef4444', '#facc15', (r + 3) / 5) : r < 8 ? mix('#facc15', '#21E66F', (r - 2) / 6) : '#21E66F';
  const acol = (ts) => { const age = Date.now() / 1000 - (ts || 0); return age < 3600 ? '#21E66F' : age < 6 * 3600 ? mix('#21E66F', '#38bdf8', (age - 3600) / (5 * 3600)) : age < 86400 ? mix('#38bdf8', '#64748b', (age - 6 * 3600) / (18 * 3600)) : '#475569'; };
  const ecol = (e, dir) => TP.color === 'snr' ? qcol(dir === 'ab' ? e.snrAB : dir === 'ba' ? e.snrBA : e.snr) : TP.color === 'age' ? acol(e.last) : rcol(dir === 'ab' ? e.reserveAB : dir === 'ba' ? e.reserveBA : e.reserve);
  const isWeak = (e) => e.reserve != null ? e.reserve < 3 : e.snr != null && e.snr < -7;
  const fr = (v) => v == null ? '—' : (v >= 0 ? '+' : '') + (Math.round(v * 10) / 10) + ' dB';
  const SRC_BG = { direct: 'директно', relay: 'препредаден', neighbor: 'NeighborInfo', trace: 'traceroute', path: '◆ MeshCore път' };
  const srcTxt = (arr) => arr.map(x => lang === 'bg' ? (SRC_BG[x] || x) : x).join(', ');
  const nodeName = (n) => n ? (n.short || n.name) : '?';

  /* ---------- data ---------- */
  function sources() { return [...document.querySelectorAll('.tpsrc:checked')].map(x => x.value).join(','); }
  async function fetchTopo() {
    try { return await (await fetch(`/api/topology?range=${TP.range}&sources=${sources()}`)).json(); } catch (_) { return null; }
  }

  /* ---------- layout (simple force-directed) ---------- */
  function seed(nodes) {
    const W = cv.clientWidth || 800, H = cv.clientHeight || 600;
    const geo = nodes.filter(n => n.lat != null);
    let minLa = 90, maxLa = -90, minLo = 180, maxLo = -180;
    for (const n of geo) { minLa = Math.min(minLa, n.lat); maxLa = Math.max(maxLa, n.lat); minLo = Math.min(minLo, n.lon); maxLo = Math.max(maxLo, n.lon); }
    for (const n of nodes) {
      if (TP.pos.has(n.num)) continue;
      let x, y;
      if (n.lat != null && geo.length > 1 && maxLa > minLa && maxLo > minLo) {
        x = 80 + (n.lon - minLo) / (maxLo - minLo) * (W - 160);
        y = 80 + (maxLa - n.lat) / (maxLa - minLa) * (H - 160);
      } else { const a = Math.random() * Math.PI * 2, r = 80 + Math.random() * Math.min(W, H) / 3; x = W / 2 + Math.cos(a) * r; y = H / 2 + Math.sin(a) * r; }
      TP.pos.set(n.num, { x, y, vx: 0, vy: 0, fixed: false });
    }
  }
  function step(iter) {
    const nodes = TP.data.nodes, edges = TP.data.edges;
    const W = cv.clientWidth || 800, H = cv.clientHeight || 600;
    for (let it = 0; it < iter; it++) {
      // repulsion only between nodes in neighbouring 240 px cells (a big mesh was O(n²) per step)
      const CELL = 240, grid = new Map(), ps = nodes.map(n => TP.pos.get(n.num));
      ps.forEach((p, i) => { const k = Math.floor(p.x / CELL) + ',' + Math.floor(p.y / CELL); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i], cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const cell = grid.get(gx + ',' + gy); if (!cell) continue;
          for (const j of cell) {
            if (j <= i) continue;
            const q = ps[j];
            let dx = p.x - q.x, dy = p.y - q.y; let d2 = dx * dx + dy * dy; if (d2 < 1) { dx = Math.random(); dy = Math.random(); d2 = 1; }
            const f = 5200 / d2; const d = Math.sqrt(d2);
            p.vx += dx / d * f; p.vy += dy / d * f; q.vx -= dx / d * f; q.vy -= dy / d * f;
          }
        }
        p.vx += (W / 2 - p.x) * 0.002; p.vy += (H / 2 - p.y) * 0.002;
      }
      for (const e of edges) {
        const p = TP.pos.get(e.a), q = TP.pos.get(e.b); if (!p || !q) continue;
        const dx = q.x - p.x, dy = q.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - 140) * 0.02;
        p.vx += dx / d * f; p.vy += dy / d * f; q.vx -= dx / d * f; q.vy -= dy / d * f;
      }
      for (const n of nodes) {
        const p = TP.pos.get(n.num);
        if (p.fixed) { p.vx = p.vy = 0; continue; }
        p.vx *= 0.82; p.vy *= 0.82;
        p.x += Math.max(-25, Math.min(25, p.vx)); p.y += Math.max(-25, Math.min(25, p.vy));
      }
    }
  }

  /* ---------- drawing ---------- */
  function resize() {
    const r = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
    return r;
  }
  const toScreen = (p) => ({ x: p.x * TP.view.k + TP.view.x, y: p.y * TP.view.k + TP.view.y });
  const toWorld = (x, y) => ({ x: (x - TP.view.x) / TP.view.k, y: (y - TP.view.y) / TP.view.k });
  function draw() {
    const r = resize();
    const ctx = cv.getContext('2d');
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
    const cs = getComputedStyle(document.body);
    const txt = cs.getPropertyValue('--text').trim() || '#d9e8f7';
    const byNum = new Map(TP.data.nodes.map(n => [n.num, n]));
    // edges
    for (const e of TP.data.edges) {
      const p = TP.pos.get(e.a), q = TP.pos.get(e.b); if (!p || !q) continue;
      const a = toScreen(p), b = toScreen(q);
      const selE = TP.sel && TP.sel.edge === e;
      const hot = TP.sel && TP.sel.node && (e.a === TP.sel.node || e.b === TP.sel.node);
      const weak = isWeak(e);
      ctx.strokeStyle = ecol(e);
      ctx.globalAlpha = (TP.sel && TP.sel.node && !hot) || (TP.weak && !weak) ? 0.15 : 0.9;
      ctx.lineWidth = Math.min(7, 1.5 + Math.log2(1 + e.n)) * (selE ? 1.8 : 1) * (TP.weak && weak ? 1.6 : 1);
      if (TP.weak && weak) { ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 10; } else ctx.shadowBlur = 0;
      if (e.sources.length === 1 && e.sources[0] === 'relay') ctx.setLineDash([6, 5]); else ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    // nodes
    ctx.font = '14px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center';
    const nbr = new Set(); if (TP.sel && TP.sel.node) for (const e of TP.data.edges) { if (e.a === TP.sel.node) nbr.add(e.b); else if (e.b === TP.sel.node) nbr.add(e.a); }
    for (const n of TP.data.nodes) {
      const p = TP.pos.get(n.num); if (!p) continue;
      const s = toScreen(p);
      const ac = typeof ageClass === 'function' ? ageClass(n) : 'g';
      const col = (typeof AGE_COLOR !== 'undefined' ? AGE_COLOR[ac] : '#21E66F');
      const rad = n.isMe ? 13 : 9;
      const dim = TP.sel && TP.sel.node && TP.sel.node !== n.num && !nbr.has(n.num);
      ctx.globalAlpha = dim ? 0.3 : 1;
      ctx.beginPath(); ctx.arc(s.x, s.y, rad, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
      if (n.isMe || (TP.sel && TP.sel.node === n.num) || TP.hover === n.num) { ctx.lineWidth = 3; ctx.strokeStyle = n.isMe ? '#21E66F' : '#ffffff'; ctx.beginPath(); ctx.arc(s.x, s.y, rad + 5, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = txt;
      ctx.fillText(nodeName(n) + (n.isMe && n.via ? ' [' + n.via + ']' : ''), s.x, s.y - rad - 8);
    }
    ctx.globalAlpha = 1;
  }
  function loop() {
    if (TP.anim > 0) { step(2); TP.anim--; }
    draw();
    if (TP.anim > 0 || TP.drag) requestAnimationFrame(loop); else TP.raf = null;
  }
  const kick = (n) => { TP.anim = Math.max(TP.anim, n || 0); if (!TP.raf) TP.raf = requestAnimationFrame(loop); };

  /* ---------- side panel ---------- */
  function side() {
    const el = $('#tpSide');
    const byNum = new Map(TP.data.nodes.map(n => [n.num, n]));
    if (TP.sel && TP.sel.node != null) {
      const n = byNum.get(TP.sel.node);
      const list = TP.data.edges.filter(e => e.a === TP.sel.node || e.b === TP.sel.node)
        .map(e => { const other = e.a === TP.sel.node ? e.b : e.a; const heardByMe = e.a === TP.sel.node ? e.snrAB : e.snrBA; const iHeard = e.a === TP.sel.node ? e.snrBA : e.snrAB; return { e, other, heardByMe, iHeard }; })
        .sort((x, y) => (y.e.snr ?? -99) - (x.e.snr ?? -99));
      el.innerHTML = `<h3 style="font-size:19px">${esc(n ? n.name : '')} <span class="muted">${esc(n && n.short || '')}</span></h3>
        <div class="muted" style="margin:4px 0 10px">${list.length} ${lang === 'bg' ? 'връзки' : 'links'}</div>
        ${list.map(x => `<div class="row tprow" data-o="${x.other}"><span><b>${esc(nodeName(byNum.get(x.other)))}</b> <small class="muted">${esc(srcTxt(x.e.sources))}${x.e.radios.length ? ' · ' + x.e.radios.join(';') : ''}</small></span>
          <span><span style="color:${qcol(x.heardByMe)}">→ ${f1(x.heardByMe)}</span> · <span style="color:${qcol(x.iHeard)}">← ${f1(x.iHeard)}</span></span></div>`).join('')}
        <p class="muted" style="margin-top:8px;font-size:13.5px">${lang === 'bg' ? '→ SNR, с който другият чува този нод · ← SNR, с който този нод чува другия' : '→ SNR the other hears this node with · ← SNR this node hears the other with'}</p>
        <button class="btn small primary" id="tpOpen">${lang === 'bg' ? 'Отвори нода' : 'Open node'}</button>`;
      el.querySelectorAll('.tprow').forEach(r => r.addEventListener('click', () => { TP.sel = { node: +r.dataset.o }; side(); kick(); }));
      const b = $('#tpOpen'); if (b) b.addEventListener('click', () => { S.selectedNode = TP.sel.node; document.querySelector('[data-tab="nodes"]').click(); });
    } else if (TP.sel && TP.sel.edge) {
      const e = TP.sel.edge, A = byNum.get(e.a), B = byNum.get(e.b);
      el.innerHTML = `<h3 style="font-size:18px">${esc(nodeName(A))} ↔ ${esc(nodeName(B))}</h3>
        <div class="row"><span class="muted">${esc(nodeName(B))} ${lang === 'bg' ? 'чува' : 'hears'} ${esc(nodeName(A))}</span><span style="color:${qcol(e.snrAB)}">${f1(e.snrAB)} · ${e.nAB}×</span></div>
        <div class="row"><span class="muted">${esc(nodeName(A))} ${lang === 'bg' ? 'чува' : 'hears'} ${esc(nodeName(B))}</span><span style="color:${qcol(e.snrBA)}">${f1(e.snrBA)} · ${e.nBA}×</span></div>
        <div class="row"><span class="muted">${lang === 'bg' ? 'Източник' : 'Source'}</span><span>${esc(srcTxt(e.sources))}</span></div>
        <div class="row"><span class="muted">${lang === 'bg' ? 'Радио' : 'Radio'}</span><span>${e.radios.join(';') || '—'}</span></div>
        <div class="row"><span class="muted">${lang === 'bg' ? 'Резерв на сигнала' : 'Signal reserve'}</span><span style="color:${rcol(e.reserve)}">${fr(e.reserve)} <small class="muted">(→ ${fr(e.reserveAB)} · ← ${fr(e.reserveBA)})</small></span></div>
        <div class="row"><span class="muted">${lang === 'bg' ? 'Последно' : 'Last'}</span><span>${relTime(e.last)}</span></div>`;
    } else {
      const weak = TP.data.edges.filter(isWeak).sort((x, y) => (x.reserve ?? x.snr ?? 0) - (y.reserve ?? y.snr ?? 0)).slice(0, 10);
      el.innerHTML = `<div class="empty" style="padding:10px 0">${esc(t('tp_pick'))}</div>
        <h4 style="margin:10px 0 6px">${lang === 'bg' ? 'Най-слабите звена' : 'Weakest links'} <span class="muted">(${TP.data.edges.filter(isWeak).length})</span></h4>
        ${weak.length ? weak.map((e, i) => `<div class="row tpweak" data-i="${TP.data.edges.indexOf(e)}"><span><b>${esc(nodeName(byNum.get(e.a)))}</b> ↔ <b>${esc(nodeName(byNum.get(e.b)))}</b></span><span style="color:${rcol(e.reserve)}">${fr(e.reserve)}</span></div>`).join('')
          : `<div class="muted">${lang === 'bg' ? 'Няма връзки под 3 dB резерв — мрежата е здрава.' : 'No links under 3 dB reserve — the mesh is healthy.'}</div>`}
        <p class="muted" style="font-size:13.5px;margin-top:8px">${lang === 'bg' ? 'Резерв = SNR над прага на приемника за SF на мрежата. Под 0 — пакетите се губят; 0–3 dB — на ръба.' : 'Reserve = SNR above the receiver limit for the network SF. Below 0 packets get lost; 0–3 dB — marginal.'}</p>`;
      el.querySelectorAll('.tpweak').forEach(r => r.addEventListener('click', () => { TP.sel = { edge: TP.data.edges[+r.dataset.i] }; side(); kick(); }));
    }
  }

  /* ---------- interaction ---------- */
  function hitNode(x, y) {
    let best = null, bd = 18;
    for (const n of TP.data.nodes) { const p = TP.pos.get(n.num); if (!p) continue; const s = toScreen(p); const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = n.num; } }
    return best;
  }
  function hitEdge(x, y) {
    let best = null, bd = 7;
    for (const e of TP.data.edges) {
      const p = TP.pos.get(e.a), q = TP.pos.get(e.b); if (!p || !q) continue;
      const a = toScreen(p), b = toScreen(q);
      const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1; let t = ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / L2; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - (a.x + t * (b.x - a.x)), y - (a.y + t * (b.y - a.y)));
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  const evXY = (ev) => { const r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  cv.addEventListener('mousedown', (ev) => {
    const { x, y } = evXY(ev);
    const n = hitNode(x, y);
    TP.drag = n != null ? { node: n, moved: false } : { pan: true, sx: x, sy: y, vx: TP.view.x, vy: TP.view.y, moved: false };
    if (n != null) TP.pos.get(n).fixed = true;
    kick();
  });
  window.addEventListener('mousemove', (ev) => {
    if (!TP.drag) {
      if (S.tab !== 'topology') return;
      const { x, y } = evXY(ev); const h = hitNode(x, y);
      if (h !== TP.hover) { TP.hover = h; cv.style.cursor = h != null ? 'pointer' : 'grab'; kick(); }
      return;
    }
    const { x, y } = evXY(ev);
    TP.drag.moved = true;
    if (TP.drag.node != null) { const w = toWorld(x, y); const p = TP.pos.get(TP.drag.node); p.x = w.x; p.y = w.y; }
    else { TP.view.x = TP.drag.vx + (x - TP.drag.sx); TP.view.y = TP.drag.vy + (y - TP.drag.sy); }
    kick();
  });
  window.addEventListener('mouseup', (ev) => {
    if (!TP.drag) return;
    const d = TP.drag; TP.drag = null;
    if (!d.moved) {
      const { x, y } = evXY(ev);
      if (d.node != null) { TP.pos.get(d.node).fixed = false; TP.sel = { node: d.node }; }
      else { const e = hitEdge(x, y); TP.sel = e ? { edge: e } : null; }
      side();
    }
    kick();
  });
  cv.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const { x, y } = evXY(ev);
    const k0 = TP.view.k, k1 = Math.max(0.3, Math.min(4, k0 * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)));
    TP.view.x = x - (x - TP.view.x) * (k1 / k0); TP.view.y = y - (y - TP.view.y) * (k1 / k0); TP.view.k = k1;
    kick();
  }, { passive: false });

  async function load(relayout) {
    document.querySelectorAll('#tpRanges [data-r]').forEach(b => b.classList.toggle('primary', b.dataset.r === TP.range));
    const d = await fetchTopo(); if (!d) return;
    if (relayout) { TP.pos.clear(); TP.view = { x: 0, y: 0, k: 1 }; }
    TP.data = d;
    seed(d.nodes);
    $('#tpInfo').textContent = `${d.nodes.length} ${lang === 'bg' ? 'нода' : 'nodes'} · ${d.edges.length} ${lang === 'bg' ? 'връзки' : 'links'} · ${d.observations} ${lang === 'bg' ? 'наблюдения' : 'observations'}`;
    if (TP.sel && TP.sel.edge) TP.sel = null;
    side();
    const big = Math.min(1, 300 / Math.max(1, d.nodes.length));       // fewer layout steps for a big mesh
    kick(Math.max(8, Math.round((relayout || !TP.laidOut ? 160 : 20) * big)));
    TP.laidOut = true;
    mapLayer();
  }
  document.querySelectorAll('#tpRanges [data-r]').forEach(b => b.addEventListener('click', () => { TP.range = b.dataset.r; try { localStorage.setItem('om-tp-range', TP.range); } catch (_) {} load(false); }));
  document.querySelectorAll('.tpsrc').forEach(c => c.addEventListener('change', () => load(false)));
  $('#tpRelayout').addEventListener('click', () => load(true));
  (function controls() {
    const bar = $('#tpRelayout').parentElement;
    const box = document.createElement('span'); box.className = 'tpcolor';
    const L2 = (b, e) => lang === 'bg' ? b : e;
    const paint = () => {
      box.innerHTML = `<span class="muted">${L2('Цвят:', 'Colour:')}</span>${[['reserve', L2('резерв', 'reserve')], ['snr', 'SNR'], ['age', L2('свежест', 'freshness')]].map(([k, l]) => `<button class="btn small ${TP.color === k ? 'primary' : ''}" data-tc="${k}">${l}</button>`).join('')}
        <button class="btn small ${TP.weak ? 'primary' : ''}" data-tw="1" title="${L2('Покажи само връзките под 3 dB резерв', 'Show only links under 3 dB reserve')}">⚠ ${L2('слаби звена', 'weak links')}</button>`;
      box.querySelectorAll('[data-tc]').forEach(b => b.addEventListener('click', () => { TP.color = b.dataset.tc; try { localStorage.setItem('om-tp-color', TP.color); } catch (_) {} paint(); legend(); kick(); mapLayer(); }));
      box.querySelector('[data-tw]').addEventListener('click', () => { TP.weak = !TP.weak; try { localStorage.setItem('om-tp-weak', TP.weak ? '1' : '0'); } catch (_) {} paint(); kick(); });
    };
    const legend = () => {
      const lg = document.querySelector('.tplegend'); if (!lg) return;
      lg.innerHTML = TP.color === 'reserve' ? `<span class="tpgrad r"></span> ${L2('резерв: червено ≤ −3 dB · жълто ≈ 2 dB · зелено ≥ 8 dB', 'reserve: red ≤ −3 dB · yellow ≈ 2 dB · green ≥ 8 dB')} · ${L2('пунктир = само препредаден', 'dashed = relayed only')}`
        : TP.color === 'age' ? `<span class="tpgrad a"></span> ${L2('свежест: зелено < 1 ч · синьо < 6 ч · сиво > 24 ч', 'freshness: green < 1 h · blue < 6 h · grey > 24 h')}`
        : esc(t('tp_legend'));
    };
    bar.insertBefore(box, $('#tpRelayout')); paint(); legend();
    $('#btnLang').addEventListener('click', () => setTimeout(() => { paint(); legend(); side(); }, 0));
  })();
  document.querySelectorAll('#tabs .tab[data-tab="topology"]').forEach(b => b.addEventListener('click', () => setTimeout(() => load(false), 50)));
  window.addEventListener('resize', () => { if (S.tab === 'topology') kick(); });
  setInterval(() => { if (S.tab === 'topology') load(false); }, 60000);

  /* ---------- map layer: lines between nodes with positions ---------- */
  // 3.9.3: fresh data every minute (own fetch, all sources, 7 days), follows the map filter row, and says what it could
  // not draw — a line needs a position at BOTH ends (our radio without GPS → Settings → "My position" / 📍 on the map)
  let layer = null, mapData = null, mapAt = 0;
  async function mapLayer(force) {
    const on = $('#mapLinks') && $('#mapLinks').checked;
    if (!S.map || typeof L === 'undefined') return;
    if (!layer) layer = L.layerGroup().addTo(S.map);
    layer.clearLayers();
    const info = $('#linkInfo');
    if (!on) { if (info) info.textContent = ''; return; }
    if (force || !mapData || Date.now() - mapAt > 60000) {
      try { mapData = await (await fetch('/api/topology?range=7d&sources=direct,relay,neighbor,trace,path')).json(); mapAt = Date.now(); } catch (_) {}
    }
    if (!mapData) return;
    const live = new Map((S.snap.nodes || []).map(n => [n.num, n]));        // positions from the live list (incl. "my position")
    const okF = (n) => typeof mapOk !== 'function' || mapOk(n);
    let drawn = 0, noPos = 0, filtered = 0;
    for (const e of mapData.edges) {
      const A = live.get(e.a), B = live.get(e.b);
      if (!A || !B || !(posOk(A) && posOk(B))) { noPos++; continue; }
      if (!okF(A) && !okF(B)) { filtered++; continue; }
      try {
        const line = L.polyline([[A.lat, A.lon], [B.lat, B.lon]], { color: ecol(e), weight: Math.min(7, 2 + Math.log2(1 + e.n)), opacity: .85, dashArray: e.sources.length === 1 && e.sources[0] === 'relay' ? '6 5' : null });
        line.bindPopup(`<b>${esc(nodeName(A))} ↔ ${esc(nodeName(B))}</b><br>${esc(nodeName(B))} ${lang === 'bg' ? 'чува' : 'hears'} ${esc(nodeName(A))}: ${f1(e.snrAB)}<br>${esc(nodeName(A))} ${lang === 'bg' ? 'чува' : 'hears'} ${esc(nodeName(B))}: ${f1(e.snrBA)}<br>${lang === 'bg' ? 'резерв' : 'reserve'} ${fr(e.reserve)}<br>${esc(srcTxt(e.sources))}`);
        line.addTo(layer); drawn++;
      } catch (_) {}
    }
    if (info) {
      const mine = (S.snap.links || []).filter(l => l.node && !posOk(live.get(l.node.num) || {}));
      info.textContent = (lang === 'bg' ? `Връзки (7 д): ${drawn} от ${mapData.edges.length}` : `Links (7 d): ${drawn} of ${mapData.edges.length}`)
        + (noPos ? (lang === 'bg' ? ` · ${noPos} без позиция на някой край` : ` · ${noPos} without a position at one end`) : '')
        + (filtered ? (lang === 'bg' ? ` · ${filtered} скрити от филтъра` : ` · ${filtered} hidden by the filter`) : '')
        + (mine.length ? (lang === 'bg' ? ` · радио ${mine.map(l => l.id).join(', ')} няма позиция — 📍 „Моята позиция“` : ` · radio ${mine.map(l => l.id).join(', ')} has no position — 📍 “My position”`) : '')
        + (!mapData.edges.length ? (lang === 'bg' ? ' · още няма наблюдавани връзки (събират се, докато радиата слушат)' : ' · no links observed yet (collected while the radios listen)') : '');
    }
  }
  window.__mapLinks = mapLayer;
  setInterval(() => { if (S.tab === 'map' && $('#mapLinks') && $('#mapLinks').checked) mapLayer(true); }, 60000);
  const ml = $('#mapLinks');
  if (ml) {
    try { ml.checked = localStorage.getItem('om-maplinks') === '1'; } catch (_) {}
    ml.addEventListener('change', () => { try { localStorage.setItem('om-maplinks', ml.checked ? '1' : '0'); } catch (_) {} mapLayer(true); });
    const inf = document.createElement('span'); inf.className = 'muted'; inf.id = 'linkInfo'; ml.closest('label').after(inf);
  }
  document.querySelectorAll('#tabs .tab[data-tab="map"]').forEach(b => b.addEventListener('click', () => setTimeout(mapLayer, 300)));
})();
