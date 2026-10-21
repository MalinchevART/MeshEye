/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/alarms.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — Alarms (with acknowledge) and the event journal from the database (tab „Събития“) */
'use strict';
(function () {
  const L = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const E = { view: 'alarms', seen: null, list: [] };
  const lvl = (l) => l === 'crit' ? '<span class="alv crit">⛔ ' + L('критично', 'critical') + '</span>' : l === 'warn' ? '<span class="alv warn">⚠ ' + L('внимание', 'warning') + '</span>' : '<span class="alv info">ℹ ' + L('инфо', 'info') + '</span>';
  const dt = (ts) => new Date(ts * 1000).toLocaleString(L('bg-BG', 'en-GB'), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dur = (s) => s < 90 ? s + ' ' + L('сек', 's') : s < 5400 ? Math.round(s / 60) + ' ' + L('мин', 'min') : (s / 3600).toFixed(1) + ' ' + L('ч', 'h');
  const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());

  function showView(v) {
    E.view = v;
    document.querySelectorAll('[data-evt]').forEach(b => b.classList.toggle('on', b.dataset.evt === v));
    $('#evAlarms').hidden = v !== 'alarms'; $('#evJournal').hidden = v !== 'journal'; if ($('#evDevlog')) $('#evDevlog').hidden = v !== 'devlog';
    if (v === 'devlog') { loadDevlog(); return; }
    render();
  }
  // 3.9.6: node log — refreshed every 3 s while visible; important lines highlighted
  async function loadDevlog() {
    const box = $('#devlogBox'); if (!box || E.view !== 'devlog') return;
    try {
      const list = await fetch('/api/devlog').then(r => r.json());
      const esc2 = (x) => String(x).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      box.innerHTML = list.length ? list.slice().reverse().map(x => { const bad = /brownout|guru|watchdog|panic|wifi.*disconn|force close|error|crit/i.test(x.line); return '<div' + (bad ? ' class="bad"' : '') + '>' + new Date(x.t * 1000).toLocaleTimeString() + ' [' + esc2(x.link) + '] ' + esc2(x.line) + '</div>'; }).join('')
        : L('Още няма редове от радиото.', 'No lines from the radio yet.');
    } catch (_) {}
  }
  setInterval(() => { if (E.view === 'devlog' && !document.hidden) loadDevlog(); }, 3000);
  document.querySelectorAll('[data-evt]').forEach(b => b.addEventListener('click', () => showView(b.dataset.evt)));

  async function loadAlarms() {
    const q = new URLSearchParams();
    if ($('#alClosed').checked) q.set('closed', '1');
    if ($('#alLevel').value) q.set('level', $('#alLevel').value);
    let r; try { r = await (await fetch('/api/alarms?' + q)).json(); } catch (_) { return; }
    E.list = r.list || [];
    const now = Math.floor(Date.now() / 1000);
    $('#alBody').innerHTML = E.list.length ? E.list.map(a => `<tr class="${a.closed ? 'dim' : ''} ${!a.ack_ts && !a.closed ? 'alnew' : ''}">
      <td>${lvl(a.level)}</td><td class="muted">${dt(a.opened)}</td>
      <td>${esc(window.__trEv ? window.__trEv(a.text) : a.text)}${a.num ? ` <a href="#" data-alnode="${a.num}">→</a>` : ''}</td>
      <td>${a.closed ? L('затворена след ', 'closed after ') + dur(a.closed - a.opened) : '<b>' + L('отворена ', 'open ') + dur(now - a.opened) + '</b>'}</td>
      <td>${a.ack_ts ? '<span class="muted">✓ ' + L('потвърдена ', 'acknowledged ') + dt(a.ack_ts) + '</span>' : `<button class="btn small" data-ack="${a.id}">${L('Потвърди', 'Acknowledge')}</button>`}</td></tr>`).join('')
      : `<tr><td colspan="5" class="empty">${L('Няма отворени аларми ✓', 'No open alarms ✓')}</td></tr>`;
    $('#alInfo').textContent = L('Отворени: ', 'Open: ') + ((r.summary || {}).crit || 0) + ' ⛔ · ' + ((r.summary || {}).warn || 0) + ' ⚠ · ' + L('непотвърдени: ', 'unacknowledged: ') + ((r.summary || {}).unacked || 0);
    $('#alBody').querySelectorAll('[data-ack]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; await post('/api/alarms/ack', { id: +b.dataset.ack }); loadAlarms(); if (window.refresh) refresh(); }));
    $('#alBody').querySelectorAll('[data-alnode]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); S.selectedNode = +a.dataset.alnode; document.querySelector('#tabs [data-tab="nodes"]').click(); }));
  }
  async function loadJournal() {
    const q = new URLSearchParams({ hours: $('#evHours').value });
    if ($('#evType').value) q.set('type', $('#evType').value);
    if ($('#evLink').value) q.set('link', $('#evLink').value);
    if ($('#evQ').value.trim()) q.set('q', $('#evQ').value.trim());
    let rows; try { rows = await (await fetch('/api/events/history?' + q)).json(); } catch (_) { return; }
    window.__evRows = rows;
    const tr = window.__trEv || ((x) => x);
    $('#eventsBody').innerHTML = rows.length ? rows.map(x => `<tr><td class="muted">${dt(x.ts)}</td><td class="ev-${x.type}">${esc(t('e_' + x.type) || x.type)}</td><td>${esc(tr(x.text))}</td></tr>`).join('')
      : `<tr><td colspan="3" class="empty">${esc(t('no_events'))}</td></tr>`;
    $('#evInfo').textContent = rows.length + L(' записа', ' entries') + (rows.length >= 2000 ? L(' (първите 2000 — стесни филтъра)', ' (first 2000 — narrow the filter)') : '');
  }
  function render() { if (S.tab !== 'events') return; if (E.view === 'alarms') loadAlarms(); else loadJournal(); }
  window.__evRender = render;
  for (const id of ['#alLevel', '#alClosed']) $(id).addEventListener('change', loadAlarms);
  for (const id of ['#evType', '#evHours', '#evLink']) $(id).addEventListener('change', loadJournal);
  let deb = null; $('#evQ').addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(loadJournal, 300); });
  $('#alAckAll').addEventListener('click', async () => { await post('/api/alarms/ack', { all: true }); loadAlarms(); if (window.refresh) refresh(); });
  setInterval(() => { if (S.tab === 'events' && !document.hidden) render(); }, 10000);

  // menu badge + a toast for every new alarm
  setInterval(() => {
    const a = S.snap && S.snap.alarms;
    if (!a) return;
    const nb = $('#navAlarm'), c = $('#alCount');
    nb.hidden = !a.unacked; nb.textContent = a.unacked; nb.classList.toggle('crit', a.crit > 0);
    c.textContent = a.crit + a.warn ? '(' + (a.crit + a.warn) + ')' : '';
    const ids = new Set((a.recent || []).map(x => x.id));
    if (E.seen) for (const x of a.recent || []) if (!E.seen.has(x.id) && window.__toast) window.__toast((x.level === 'crit' ? '⛔ ' : '⚠ ') + L('Аларма', 'Alarm'), window.__trEv ? window.__trEv(x.text) : x.text, 'warn', () => { document.querySelector('#tabs [data-tab="events"]').click(); showView('alarms'); });
    E.seen = ids;
  }, 2000);
})();
