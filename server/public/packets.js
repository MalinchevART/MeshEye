/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/packets.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — Packet Analyzer: live table (SSE), filters, detail with decoded payload + hex */
'use strict';

(function () {
  const PK = { rows: [], max: 1000, paused: false, held: 0, sel: null, ports: {}, loaded: false };
  const tb = $('#pkBody');
  if (!tb) return;
  const names = () => { const m = new Map(); for (const n of (S.snap.nodes || [])) m.set(n.num >>> 0, n); return m; };
  const hex8 = (n) => '!' + ((n >>> 0).toString(16).padStart(8, '0'));
  const nodeLabel = (num, nm) => {
    if ((num >>> 0) === 0xffffffff) return '<span class="muted">' + (lang === 'bg' ? 'всички' : 'all') + '</span>';
    const n = nm.get(num >>> 0);
    return n ? `<span translate="no">${esc(n.short || n.name)}</span> <span class="muted">${n.short ? esc(n.name.slice(0, 18)) : ''}</span>` : `<span class="muted" translate="no">${hex8(num)}</span>`;
  };
  // MeshCore over-the-air types are stored as port 1000 + type
  const MC_T = { 0: 'REQ', 1: 'RESPONSE', 2: 'TXT_MSG', 3: 'ACK', 4: 'ADVERT', 5: 'GRP_TXT', 6: 'GRP_DATA', 7: 'ANON_REQ', 8: 'PATH', 9: 'TRACE', 10: 'MULTIPART', 11: 'CONTROL', 15: 'RAW_CUSTOM' };
  const B = (bg, en) => lang === 'bg' ? bg : en;
  const portName = (p) => p >= 1000 ? '◆ ' + (MC_T[p - 1000] || (p - 1000)) : p === -1 ? 'ENCRYPTED' : (PK.ports[p] || String(p)).replace(/_APP$/, '');
  const ptypeCls = (p) => p >= 1000 ? 'ptype pmc' : 'ptype p' + (p === -1 ? 'm1' : p);
  const sig = (r) => {
    if (r.via_mqtt) return '<span class="muted">MQTT</span>';
    const a = [];
    if (r.snr != null) a.push((+r.snr).toFixed(1) + ' dB');
    if (r.rssi != null) a.push(r.rssi + ' dBm');
    if (r.noise != null) a.push('<span class="muted">' + (lang === 'bg' ? 'шум ' : 'noise ') + r.noise + '</span>');
    return a.join(' · ') || '<span class="muted">' + (lang === 'bg' ? 'локален' : 'local') + '</span>';
  };
  const content = (r) => r.text ? `<span translate="no">${esc(r.text.slice(0, 80))}</span>` : (r.port === -1 ? '<span class="muted">' + B('чужд канал / без ключ', 'other channel / no key') + '</span>' : r.port >= 1000 && r.port !== 1004 && r.port !== 1003 ? '<span class="muted">◆ ' + B('криптирано', 'encrypted') + '</span>' : '');

  function filters() {
    const f = {};
    if (PK.net) f.net = PK.net;
    const port = $('#pkPort').value; if (port !== '') f.port = port;
    const src = $('#pkSrc').value; if (src) f.src = src;
    if ($('#pkEnc').checked) f.enc = '1';
    const q = $('#pkQ').value.trim(); if (q) f.q = q;
    const nv = $('#pkNode').value.trim();
    if (nv) {
      if (/^!?[0-9a-f]{6,8}$/i.test(nv)) f.node = nv.startsWith('!') ? nv : '!' + nv;
      else { const n = (S.snap.nodes || []).find(x => (x.name || '').toLowerCase().includes(nv.toLowerCase()) || (x.short || '').toLowerCase() === nv.toLowerCase()); f.node = n ? String(n.num >>> 0) : '0'; }
    }
    return f;
  }
  function matches(r, f) {
    if (f.port != null && String(r.port) !== String(f.port)) return false;
    if (f.src && r.src !== f.src) return false;
    if (f.net === 'mt' && r.port >= 1000) return false;
    if (f.net === 'mc' && r.port < 1000) return false;
    if (f.enc && r.port !== -1) return false;
    if (f.q && !(r.text || '').toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.node) { const n = f.node.startsWith('!') ? parseInt(f.node.slice(1), 16) >>> 0 : +f.node; if ((r.pfrom >>> 0) !== n && (r.pto >>> 0) !== n) return false; }
    return true;
  }

  function rowHtml(r, nm, isNew) {
    const t = new Date(r.ts * 1000);
    return `<tr data-row="${r.rowid}" class="${PK.sel === r.rowid ? 'sel' : ''} ${isNew ? 'new' : ''}">
      <td>${t.toLocaleTimeString(lang === 'bg' ? 'bg-BG' : 'en-GB')}</td>
      <td>${r.src && r.src.length === 1 ? (r.port >= 1000 ? `<span class="hb k-meshcore on">◆${r.src}</span>` : `<span class="hb on">${r.src}</span>`) : ''}${r.via_mqtt ? '<span class="hb M">M</span>' : ''}<span class="echo" title="${B('чут от толкова наши радиа', 'heard by this many of our radios')}" ${(r.nrx || 1) > 1 ? '' : 'hidden'}>×${r.nrx || 1}</span></td>
      <td>${nodeLabel(r.pfrom, nm)}</td><td>${nodeLabel(r.pto, nm)}</td>
      <td><span class="${ptypeCls(r.port)}">${esc(portName(r.port))}</span>${r.pki ? ' 🔒' : ''}${r.want_ack ? ' <span class="muted">ACK</span>' : ''}</td>
      <td>${r.channel ?? ''}</td><td>${r.hops ?? '—'}</td><td>${sig(r)}</td><td>${r.size ?? ''}</td><td>${content(r)}</td></tr>`;
  }
  function render() {
    const nm = names();
    tb.innerHTML = PK.rows.length ? PK.rows.map(r => rowHtml(r, nm, false)).join('') : `<tr><td colspan="10" class="empty">${lang === 'bg' ? 'Няма пакети по този филтър.' : 'No packets for this filter.'}</td></tr>`;
    info();
  }
  function info() {
    $('#pkInfo').textContent = PK.rows.length + (lang === 'bg' ? ' пакета' : ' packets') + (PK.paused && PK.held ? (lang === 'bg' ? ' · на пауза: +' : ' · paused: +') + PK.held : '');
  }

  async function load() {
    const f = filters();
    const qs = new URLSearchParams({ ...f, limit: 400 }).toString();
    try { PK.rows = (await (await fetch('/api/packets?' + qs)).json()).reverse(); } catch (_) { PK.rows = []; }
    PK.held = 0;
    render();
    loadStats();
  }
  async function loadStats() {
    try {
      const st = await (await fetch('/api/packets/stats?hours=24')).json();
      $('#pkStats').innerHTML = (lang === 'bg' ? '<span class="muted">24 ч:</span>' : '<span class="muted">24 h:</span>') +
        st.slice(0, 12).map(x => `<span class="s" data-port="${x.port}"><span class="${ptypeCls(x.port)}">${esc(portName(x.port))}</span><b>${x.n}</b></span>`).join('');
      $('#pkStats').querySelectorAll('.s').forEach(el => el.addEventListener('click', () => { $('#pkPort').value = el.dataset.port; load(); }));
    } catch (_) {}
  }

  // live packets from the server bus
  const prevSSE = window.__onSSE;
  window.__onSSE = (m) => {
    if (prevSSE) prevSSE(m);
    if (m && m.pkrx && PK.loaded) {      // another radio heard the same packet → its echo count grows
      const r = PK.rows.find(x => x.rowid === m.pkrx.rowid); if (r) r.nrx = m.pkrx.n;
      const cell = tb.querySelector(`tr[data-row="${m.pkrx.rowid}"] .echo`); if (cell) { cell.textContent = '×' + m.pkrx.n; cell.hidden = false; }
      if (PK.sel === m.pkrx.rowid) showDetail(PK.sel);
      return;
    }
    if (!m || !m.pk || !PK.loaded) return;
    if (!matches(m.pk, filters())) return;
    if (PK.paused || S.tab !== 'packets') { PK.held++; PK.pending = PK.pending || []; PK.pending.unshift(m.pk); if (PK.pending.length > PK.max) PK.pending.length = PK.max; info(); return; }
    PK.rows.unshift(m.pk);
    if (PK.rows.length > PK.max) PK.rows.length = PK.max;
    const wrap = $('#pkWrap');
    const atTop = wrap.scrollTop < 40;
    if (tb.querySelector('.empty')) render();
    else tb.insertAdjacentHTML('afterbegin', rowHtml(m.pk, names(), true));
    if (tb.rows.length > PK.max) tb.deleteRow(-1);
    if (!atTop) wrap.scrollTop += tb.rows[0].offsetHeight;
    info();
  };
  function flushPending() {
    if (PK.pending && PK.pending.length) { PK.rows = PK.pending.concat(PK.rows).slice(0, PK.max); PK.pending = []; }
    PK.held = 0; render();
  }

  // detail
  function hexdump(hex) {
    if (!hex) return '—';
    const b = hex.match(/../g) || [];
    const out = [];
    for (let i = 0; i < b.length; i += 16) {
      const chunk = b.slice(i, i + 16);
      const asc = chunk.map(h => { const c = parseInt(h, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : '.'; }).join('');
      out.push(i.toString(16).padStart(4, '0') + '  ' + chunk.join(' ').padEnd(48) + '  ' + asc);
    }
    return out.join('\n');
  }
  // ECHO (3.7): the same packet as each of our radios heard it — who first, by how many ms, signal and reserve per radio
  function echoHtml(r) {
    const rx = r.rx || [];
    if (rx.length < 2) return rx.length ? `<div class="muted" style="margin:6px 0">${B('Чут само от едно наше радио.', 'Heard by only one of our radios.')}</div>` : '';
    const best = rx.filter(x => x.snr != null).sort((a, b) => b.snr - a.snr)[0];
    const lo = -20, hi = 15, w = (v) => v == null ? 0 : Math.max(2, Math.min(100, (v - lo) / (hi - lo) * 100));
    const rc = (v) => v == null ? 'var(--muted)' : v >= 5 ? '#22c55e' : v >= 0 ? '#facc15' : '#ef4444';
    return `<h4>${B('Ехо — кое наше радио как го чу', 'Echo — how each of our radios heard it')}</h4><div class="echobox">${rx.map((x, i) => `
      <div class="echorow"><span class="hb ${x.kind === 'meshcore' ? 'k-meshcore ' : ''}on">${x.kind === 'meshcore' ? '◆' : ''}${esc(x.src)}</span>
        <span class="echodt">${i === 0 ? B('пръв', 'first') : '+' + x.dt + ' ms'}</span>
        <span class="echobar"><i style="width:${w(x.snr)}%;background:${rc(x.reserve)}"></i></span>
        <span class="echoval">SNR ${x.snr ?? '—'} · RSSI ${x.rssi ?? '—'} · ${B('шум', 'noise')} ${x.noise ?? '—'}${x.reserve != null ? ' · ' + B('резерв ', 'reserve ') + (x.reserve >= 0 ? '+' : '') + x.reserve : ''} · ${x.hops ?? '—'} ${B('скока', 'hops')}${x.mqtt ? ' · MQTT' : ''}</span></div>`).join('')}
      ${best ? `<div class="muted">${B('Най-добре го чу ', 'Heard best by ')}<b>${esc(best.src)}</b>${rx.length > 1 && best.snr != null ? ' (' + B('с ', 'by ') + (Math.round((best.snr - Math.min(...rx.filter(x => x.snr != null).map(x => x.snr))) * 10) / 10) + ' dB ' + B('над най-слабото', 'over the weakest') + ')' : ''}</div>` : ''}</div>`;
  }
  async function showDetail(rowid) {
    PK.sel = rowid;
    tb.querySelectorAll('tr.sel').forEach(x => x.classList.remove('sel'));
    const tr = tb.querySelector(`tr[data-row="${rowid}"]`); if (tr) tr.classList.add('sel');
    const el = $('#pkDetail');
    el.innerHTML = '<div class="empty">…</div>';
    let r;
    try { r = await (await fetch('/api/packet/' + rowid)).json(); } catch (_) { el.innerHTML = '<div class="empty">' + (lang === 'bg' ? 'грешка' : 'error') + '</div>'; return; }
    const nm = names();
    const row = (k, v) => `<div class="row"><span class="muted">${k}</span><span>${v}</span></div>`;
    el.innerHTML = `
      ${row(B('Тип', 'Type'), `<span class="${ptypeCls(r.port)}">${esc(r.portName)}</span> (${r.port})`)}
      ${row(B('Време', 'Time'), new Date(r.ts * 1000).toLocaleString(lang === 'bg' ? 'bg-BG' : 'en-GB'))}
      ${row(B('Чуто от радио', 'Heard by radio'), (r.src || '—') + (r.via_mqtt ? B(' · през MQTT', ' · via MQTT') : ''))}
      ${row(B('От', 'From'), nodeLabel(r.pfrom, nm) + ' <span class="muted">' + hex8(r.pfrom) + '</span>')}
      ${row(B('До', 'To'), nodeLabel(r.pto, nm) + ((r.pto >>> 0) !== 0xffffffff ? ' <span class="muted">' + hex8(r.pto) + '</span>' : ''))}
      ${row(B('ID на пакета', 'Packet ID'), (r.id >>> 0) + ' <span class="muted">0x' + (r.id >>> 0).toString(16) + '</span>')}
      ${row(B('Канал', 'Channel'), r.channel ?? '—')}
      ${row(B('Хопове', 'Hops'), (r.hops ?? '—') + (r.hop_start ? ` <span class="muted">(${B('старт', 'start')} ${r.hop_start}, ${B('остават', 'left')} ${r.hop_limit})</span>` : ''))}
      ${row(B('Сигнал', 'Signal'), sig(r))}
      ${r.relay ? row(B('Препредаден от', 'Relayed by'), '<span class="muted">…' + (r.relay & 0xff).toString(16).padStart(2, '0') + B(' (последен байт)', ' (last byte)') + '</span>') : ''}
      ${r.next_hop ? row(B('Следващ хоп', 'Next hop'), '…' + (r.next_hop & 0xff).toString(16).padStart(2, '0')) : ''}
      ${row(B('Флагове', 'Flags'), [r.want_ack ? B('иска ACK', 'wants ACK') : '', r.want_response ? B('иска отговор', 'wants a reply') : '', r.pki ? B('PKI (лично криптирано)', 'PKI (direct encrypted)') : '', r.priority ? B('приоритет ', 'priority ') + r.priority : ''].filter(Boolean).join(' · ') || '—')}
      ${r.request_id ? row(B('Отговор на', 'Reply to'), '0x' + (r.request_id >>> 0).toString(16)) : ''}
      ${row(B('Размер', 'Size'), (r.size ?? 0) + ' B')}
      ${echoHtml(r)}
      <h4>${B('Декодирано', 'Decoded')}</h4><pre>${esc(JSON.stringify(r.decoded, null, 2))}</pre>
      <h4>${B('Суров payload (hex)', 'Raw payload (hex)')}</h4><pre class="hex">${esc(hexdump(r.raw))}</pre>`;
  }
  tb.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-row]'); if (tr) showDetail(+tr.dataset.row); });

  // filters / buttons
  let deb = null;
  const reload = () => { clearTimeout(deb); deb = setTimeout(load, 300); };
  for (const id of ['#pkPort', '#pkSrc', '#pkEnc']) $(id).addEventListener('change', load);
  for (const id of ['#pkNode', '#pkQ']) $(id).addEventListener('input', reload);
  $('#pkPause').addEventListener('click', () => {
    PK.paused = !PK.paused;
    $('#pkPause').textContent = PK.paused ? (lang === 'bg' ? '▶ Продължи' : '▶ Resume') : (lang === 'bg' ? '⏸ Пауза' : '⏸ Pause');
    if (!PK.paused) flushPending();
  });
  $('#pkCsv').addEventListener('click', () => {
    const nm = names();
    const nameOf = (n) => (n >>> 0) === 0xffffffff ? 'broadcast' : ((nm.get(n >>> 0) || {}).name || hex8(n));
    const rows = [['time', 'radio', 'from', 'from_id', 'to', 'type', 'channel', 'hops', 'snr_db', 'rssi_dbm', 'noise_dbm', 'size', 'mqtt', 'text']];
    for (const r of PK.rows) rows.push([new Date(r.ts * 1000).toISOString(), r.src, nameOf(r.pfrom), hex8(r.pfrom), nameOf(r.pto), portName(r.port), r.channel, r.hops ?? '', r.snr ?? '', r.rssi ?? '', r.noise ?? '', r.size, r.via_mqtt ? 1 : 0, r.text || '']);
    download('mesheye-packets.csv', '﻿' + rows.map(x => x.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  });

  // main filter: all / Meshtastic / MeshCore — the radio list follows it
  function fillSrc() {
    const cur = $('#pkSrc').value;
    const ls = (S.snap.links || []).filter(l => !PK.net || (PK.net === 'mc') === (l.kind === 'meshcore'));
    $('#pkSrc').innerHTML = `<option value="">${lang === 'bg' ? 'всички' : 'all'}</option>` + ls.map(l => `<option value="${l.id}">${l.kind === 'meshcore' ? '◆' : ''}${l.id}${l.label ? ' · ' + esc(l.label) : ''}</option>`).join('');
    $('#pkSrc').value = ls.some(l => l.id === cur) ? cur : '';
  }
  document.querySelectorAll('#pkNet button').forEach(b => b.addEventListener('click', () => {
    PK.net = b.dataset.net || '';
    document.querySelectorAll('#pkNet button').forEach(x => x.classList.toggle('on', x === b));
    fillSrc(); load();
  }));

  // first open of the tab
  document.querySelectorAll('#tabs .tab[data-tab="packets"]').forEach(b => b.addEventListener('click', async () => {
    if (window.__pkNode) { $('#pkNode').value = window.__pkNode; window.__pkNode = null; if (PK.loaded) { load(); return; } }
    if (!PK.loaded) {
      PK.loaded = true;
      try {
        const e = await (await fetch('/api/enums')).json();
        for (const x of e.port || []) PK.ports[x.v] = x.n;
        const common = [1, 3, 4, 67, 5, 70, 71, 6, 8, 65, 73, 34];
        const opts = [`<option value="">${lang === 'bg' ? 'всички' : 'all'}</option>`, `<option value="-1">ENCRYPTED</option>`]
          .concat(common.filter(p => PK.ports[p]).map(p => `<option value="${p}">${esc(portName(p))}</option>`))
          .concat((e.port || []).filter(x => !common.includes(x.v) && x.v > 0).map(x => `<option value="${x.v}">${esc(portName(x.v))}</option>`))
          .concat(Object.keys(MC_T).map(k => `<option value="${1000 + +k}">MeshCore ${esc(portName(1000 + +k))}</option>`));
        $('#pkPort').innerHTML = opts.join('');
      } catch (_) {}
      fillSrc();
      load();
    } else if (PK.held) flushPending();
  }));
})();
