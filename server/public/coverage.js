/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/coverage.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — simple coverage on the map (3.6): for every own radio with a position — the nodes it hears DIRECTLY
   (0 hops, last 7 days), a line to each coloured by the signal reserve, and rings at the median and the farthest distance */
'use strict';
(function () {
  const L_ = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const bar = document.querySelector('#tab-map .mapbar');
  if (!bar) return;
  const lab = document.createElement('label'); lab.className = 'chk';
  lab.innerHTML = `<input type="checkbox" id="mapCov"> <span>${L_('Покритие (директно чути)', 'Coverage (heard directly)')}</span>`;
  bar.insertBefore(lab, document.getElementById('btnFitMap'));
  const info = document.createElement('span'); info.className = 'muted'; info.id = 'covInfo';
  bar.insertBefore(info, lab);
  const cb = lab.querySelector('input');
  try { cb.checked = localStorage.getItem('om-mapcov') === '1'; } catch (_) {}
  let layer = null;
  const rcol = (r) => r == null ? '#94a3b8' : r >= 5 ? '#22c55e' : r >= 0 ? '#facc15' : '#ef4444';
  const km = (x) => x < 1 ? Math.round(x * 1000) + ' m' : x.toFixed(1).replace('.', L_(',', '.')) + ' km';

  function draw() {
    if (!S.map || typeof L === 'undefined') return;
    if (!layer) layer = L.layerGroup().addTo(S.map);
    layer.clearLayers(); info.textContent = '';
    if (!cb.checked) return;
    const nodes = S.snap.nodes || [], now = Date.now() / 1000, parts = [];
    for (const l of (S.snap.links || [])) {
      const me = l.node && nodes.find(n => n.num === l.node.num);
      if (!me || !posOk(me)) { parts.push(`${l.kind === 'meshcore' ? '◆' : ''}${l.id}: ${L_('радиото няма позиция — 📍 „Моята позиция“', 'the radio has no position — 📍 “My position”')}`); continue; }
      const direct = nodes.filter(n => !n.isMe && posOk(n) && n.hopsAway === 0 && n.heardBy && n.heardBy[l.id] && now - n.heardBy[l.id] < 7 * 86400 && (typeof mapOk !== 'function' || mapOk(n)))
        .map(n => ({ n, d: haversineKm(me.lat, me.lon, n.lat, n.lon) })).sort((a, b) => a.d - b.d);
      if (!direct.length) { parts.push(`${l.kind === 'meshcore' ? '◆' : ''}${l.id}: ${L_('няма директно чути с позиция', 'no directly heard nodes with a position')}`); continue; }
      const far = direct[direct.length - 1], medD = direct[Math.floor(direct.length / 2)].d;
      const col = l.kind === 'meshcore' ? '#fb923c' : '#2dd4bf';
      try {
        L.circle([me.lat, me.lon], { radius: medD * 1000, color: col, weight: 1, fillColor: col, fillOpacity: .08 }).addTo(layer)
          .bindTooltip(L_('медиана ', 'median ') + km(medD));
        L.circle([me.lat, me.lon], { radius: far.d * 1000, color: col, weight: 2, dashArray: '8 6', fill: false }).addTo(layer)
          .bindTooltip(L_('най-далечен директно чут: ', 'farthest heard directly: ') + esc(far.n.name || '') + ' · ' + km(far.d));
        for (const x of direct) {
          L.polyline([[me.lat, me.lon], [x.n.lat, x.n.lon]], { color: rcol(x.n.reserve), weight: 2, opacity: .8 }).addTo(layer)
            .bindTooltip(`${esc(x.n.name || '')} · ${km(x.d)}${x.n.snr != null ? ' · SNR ' + x.n.snr + ' dB' : ''}${x.n.reserve != null ? ' · ' + L_('резерв ', 'reserve ') + (x.n.reserve >= 0 ? '+' : '') + x.n.reserve + ' dB' : ''}`);
        }
      } catch (_) {}
      parts.push(`${l.kind === 'meshcore' ? '◆' : ''}${l.id}: ${direct.length} ${L_('директни', 'direct')} · ${L_('най-далечен', 'farthest')} ${km(far.d)} (${far.n.short || far.n.name || ''}) · ${L_('медиана', 'median')} ${km(medD)}`);
    }
    info.textContent = parts.length ? parts.join('   |   ') : L_('няма свързано радио', 'no connected radio');
  }
  cb.addEventListener('change', () => { try { localStorage.setItem('om-mapcov', cb.checked ? '1' : '0'); } catch (_) {} draw(); });
  setInterval(() => { if (S.tab === 'map' && cb.checked) draw(); }, 15000);
  document.querySelectorAll('#tabs [data-tab="map"]').forEach(b => b.addEventListener('click', () => setTimeout(draw, 300)));
  window.__covDraw = draw;
})();
