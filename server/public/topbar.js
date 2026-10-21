/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/topbar.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — top bar: global search (Ctrl+K), alarm bell, help for the current screen (F1 / ?), text size (3.4) */
'use strict';
(function () {
  const L = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const gs = $('#globalSearch');
  // drop the old "type → node list" behaviour: the field becomes a real search
  const fresh = gs.cloneNode(true); gs.replaceWith(fresh);
  const inp = $('#globalSearch');
  inp.placeholder = L('Търсене… (Ctrl+K)', 'Search… (Ctrl+K)');
  inp.setAttribute('autocomplete', 'off');
  const wrap = document.createElement('div'); wrap.className = 'gswrap';
  inp.parentElement.insertBefore(wrap, inp); wrap.appendChild(inp);
  const drop = document.createElement('div'); drop.className = 'gsdrop'; drop.hidden = true; wrap.appendChild(drop);
  const G = { items: [], sel: -1, t: null, q: '' };

  const go = {
    node: (x) => { S.selectedNode = x.num; document.querySelector('#tabs [data-tab="nodes"]').click(); },
    msg: (x) => { try { S.conv = convKeyForMsg(x); } catch (_) {} document.querySelector('#tabs [data-tab="messages"]').click(); },
    event: () => { document.querySelector('#tabs [data-tab="events"]').click(); const b = document.querySelector('[data-evt="journal"]'); if (b) b.click(); const e = $('#evQ'); if (e) { e.value = G.q; e.dispatchEvent(new Event('input')); } const h = $('#evHours'); if (h) { h.value = '720'; h.dispatchEvent(new Event('change')); } },
    alarm: () => { document.querySelector('#tabs [data-tab="events"]').click(); const b = document.querySelector('[data-evt="alarms"]'); if (b) b.click(); const c = $('#alClosed'); if (c && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change')); } }
  };
  // highlight on the raw text, escape each piece (searching "amp" must not break &amp;)
  const hl = (s) => { const ws = G.q.split(/\s+/).filter(x => x.length > 1).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); if (!ws.length) return esc(s); const re = new RegExp('(' + ws.join('|') + ')', 'gi'); return String(s ?? '').split(re).map((p, i) => i % 2 ? '<mark>' + esc(p) + '</mark>' : esc(p)).join(''); };
  function render(r) {
    G.items = [];
    const sec = (title, arr, kind, fmt) => { if (!arr.length) return ''; return `<div class="gsg">${title}</div>` + arr.map(x => { G.items.push({ kind, x }); const i = G.items.length - 1; return `<div class="gsi" data-i="${i}">${fmt(x)}</div>`; }).join(''); };
    const when = (ts) => ts ? new Date(ts * 1000).toLocaleString(L('bg-BG', 'en-GB'), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const html = sec(L('Нодове', 'Nodes'), r.nodes, 'node', x => `${x.net === 'mc' ? '<span class="mcmark">◆</span>' : ''}<b>${hl(x.name || '!' + (x.num >>> 0).toString(16))}</b> <span class="muted">${hl(x.short || '')} · ${esc(x.role || '')} · !${(x.num >>> 0).toString(16)}</span>${x.note ? ' <span class="muted">📝 ' + hl(x.note.slice(0, 60)) + '</span>' : ''}`)
      + sec(L('Съобщения', 'Messages'), r.messages, 'msg', x => `<span class="muted">${when(x.time)} · ${esc(x.who)}${x.net === 'mc' ? ' · ◆' + esc(x.link || '') : ''}</span><br>${hl(x.text)}`)
      + sec(L('Аларми', 'Alarms'), r.alarms, 'alarm', x => `${x.level === 'crit' ? '⛔' : '⚠'} <span class="muted">${when(x.opened)}${x.closed ? ' · ' + L('затворена', 'closed') : ''}</span> ${hl(x.text)}`)
      + sec(L('Събития', 'Events'), r.events, 'event', x => `<span class="muted">${when(x.ts)} · ${esc(t('e_' + x.type) || x.type)}</span> ${hl(x.text)}`);
    drop.innerHTML = html || `<div class="gsnone">${L('Нищо не е намерено за „', 'Nothing found for “') + esc(G.q) + L('“', '”')}</div>`;
    drop.innerHTML += `<div class="gshint">${L('↑↓ избор · Enter отваря · Esc затваря', '↑↓ select · Enter opens · Esc closes')}</div>`;
    drop.hidden = false; G.sel = G.items.length ? 0 : -1; mark();
    drop.querySelectorAll('.gsi').forEach(el => el.addEventListener('mousedown', (e) => { e.preventDefault(); open(+el.dataset.i); }));
  }
  function mark() { drop.querySelectorAll('.gsi').forEach(el => el.classList.toggle('on', +el.dataset.i === G.sel)); const on = drop.querySelector('.gsi.on'); if (on) on.scrollIntoView({ block: 'nearest' }); }
  function open(i) { const it = G.items[i]; if (!it) return; drop.hidden = true; inp.blur(); go[it.kind](it.x); }
  async function search() {
    G.q = inp.value.trim();
    if (G.q.length < 2) { drop.hidden = true; return; }
    try { const r = await (await fetch('/api/search?q=' + encodeURIComponent(G.q))).json(); if (r.q === inp.value.trim()) render(r); } catch (_) {}
  }
  inp.addEventListener('input', () => { clearTimeout(G.t); G.t = setTimeout(search, 200); });
  inp.addEventListener('focus', () => { if (inp.value.trim().length >= 2) search(); });
  inp.addEventListener('blur', () => setTimeout(() => { drop.hidden = true; }, 150));
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { drop.hidden = true; inp.blur(); return; }
    if (drop.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); G.sel = Math.min(G.items.length - 1, G.sel + 1); mark(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); G.sel = Math.max(0, G.sel - 1); mark(); }
    if (e.key === 'Enter') { e.preventDefault(); if (G.sel >= 0) open(G.sel); }
  });

  /* ---------- bell ---------- */
  const bell = document.createElement('button');
  bell.className = 'btn bellbtn'; bell.id = 'btnBell'; bell.title = L('Аларми', 'Alarms');
  bell.innerHTML = '🔔<span class="bellcnt" id="bellCnt" hidden></span>';
  const bwrap = document.createElement('div'); bwrap.className = 'bellwrap';
  const bdrop = document.createElement('div'); bdrop.className = 'belldrop'; bdrop.hidden = true;
  bwrap.appendChild(bell); bwrap.appendChild(bdrop);
  $('#btnSettings').parentElement.insertBefore(bwrap, $('#btnSettings'));
  let lastUn = 0;
  function bellRender() {
    const a = (S.snap && S.snap.alarms) || { recent: [], unacked: 0, crit: 0 };
    const c = $('#bellCnt'); c.hidden = !a.unacked; c.textContent = a.unacked; c.classList.toggle('crit', a.crit > 0);
    if (a.unacked > lastUn) { bell.classList.remove('ring'); void bell.offsetWidth; bell.classList.add('ring'); }
    lastUn = a.unacked;
    if (bdrop.hidden) return;
    const when = (ts) => new Date(ts * 1000).toLocaleTimeString(L('bg-BG', 'en-GB'), { hour: '2-digit', minute: '2-digit' });
    bdrop.innerHTML = `<div class="bellhead"><b>${L('Отворени аларми', 'Open alarms')}</b> <span class="muted">${a.crit} ⛔ · ${a.warn || 0} ⚠</span></div>`
      + ((a.recent || []).length ? a.recent.map(x => `<div class="bellitem ${x.ack_ts ? 'acked' : ''}">${x.level === 'crit' ? '⛔' : '⚠'} <span class="muted">${when(x.opened)}</span> ${esc(window.__trEv ? window.__trEv(x.text) : x.text)}</div>`).join('') : `<div class="muted bellitem">${L('Няма отворени аларми ✓', 'No open alarms ✓')}</div>`)
      + `<div class="frow" style="padding:8px"><button class="btn small primary" id="bellAck" ${a.unacked ? '' : 'disabled'}>${L('Потвърди всички', 'Acknowledge all')}</button><button class="btn small" id="bellAll">${L('Всички аларми и събития', 'All alarms and events')}</button></div>`;
    $('#bellAck').onclick = async () => { await fetch('/api/alarms/ack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"all":true}' }); await refresh(); bellRender(); };
    $('#bellAll').onclick = () => { bdrop.hidden = true; go.alarm(); };
  }
  bell.addEventListener('click', (e) => { e.stopPropagation(); bdrop.hidden = !bdrop.hidden; bellRender(); });
  document.addEventListener('click', (e) => { if (!bwrap.contains(e.target)) bdrop.hidden = true; });
  setInterval(bellRender, 2000);

  /* ---------- help for the current screen: F1 or ? ---------- */
  const HELP_FOR = { dashboard: ['Табло и здраве', 'Dashboard and health'], nodes: ['Нодове', 'Nodes'], map: ['Карта', 'Map'], messages: ['Съобщения', 'Messages'], packets: ['Пакети', 'Packets'],
    telemetry: ['Телеметрия', 'Telemetry'], events: ['Аларми и журнал', 'Alarms and journal'], rf: ['RF анализ', 'RF analysis'], topology: ['Топология', 'Topology'], radio: ['Настройки на радиото', 'Radio settings'] };
  function helpHere() {
    const from = S.tab;
    document.querySelector('#tabs [data-tab="help"]').click();
    const want = HELP_FOR[from]; if (!want) return;
    const blk = document.querySelector('#tab-help .lang-' + (L('bg', 'en')));
    const card = blk && [...blk.querySelectorAll('.helpgrid > div')].find(d => (d.querySelector('h3') || {}).textContent === L(want[0], want[1]));
    if (card) { setTimeout(() => { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.classList.add('helphl'); setTimeout(() => card.classList.remove('helphl'), 2500); }, 60); }
  }
  const hb = document.createElement('button');
  hb.className = 'btn'; hb.id = 'btnHelpHere'; hb.textContent = '?'; hb.title = L('Справка за този екран (F1)', 'Help for this screen (F1)');
  $('#btnLang').parentElement.insertBefore(hb, $('#btnLang'));
  hb.addEventListener('click', helpHere);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F1') { e.preventDefault(); helpHere(); }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); inp.focus(); inp.select(); }
    if (e.key === '?' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); helpHere(); }
  });

  /* search inside the help */
  const hw = document.querySelector('#tab-help .helpwrap');
  if (hw) {
    const hs = document.createElement('input'); hs.className = 'input helpsearch'; hs.id = 'helpSearch'; hs.placeholder = L('Търсене в справката…', 'Search the help…');
    hw.insertBefore(hs, hw.firstChild);
    hs.addEventListener('input', () => {
      const w = hs.value.trim().toLocaleLowerCase();
      hw.querySelectorAll('.helpgrid > div').forEach(d => { d.hidden = !!w && !d.textContent.toLocaleLowerCase().includes(w); });
    });
  }

  /* ---------- text size (Settings) ---------- */
  const ZOOMS = [[1, 'Нормален', 'Normal'], [1.1, 'Голям', 'Large'], [1.2, 'Много голям', 'Extra large']];
  // the map is excluded from the zoom (Leaflet places clicks and tiles wrongly inside a zoomed page)
  const applyZoom = (z) => {
    document.body.style.zoom = z === 1 ? '' : String(z);
    const m = document.getElementById('map');
    if (m) { m.style.zoom = z === 1 ? '' : String(1 / z); }
    try { if (S.map) setTimeout(() => S.map.invalidateSize(), 50); } catch (_) {}
  };
  let zoom = 1; try { zoom = +localStorage.getItem('om-zoom') || 1; } catch (_) {}
  applyZoom(zoom);
  function buildZoomBlock() {
    const old = document.querySelector('.set-zoom'); if (old) old.remove();
    const body = document.querySelector('#modalSettings .modalbody'); if (!body) return;
    const sec = document.createElement('div'); sec.className = 'set-zoom';
    sec.innerHTML = `<h3>${L('Изглед', 'View')}</h3><div class="frow"><span>${L('Размер на текста', 'Text size')}</span>${ZOOMS.map(([z, bg, en]) => `<button class="btn small ${z === zoom ? 'primary' : ''}" data-zoom="${z}">${L(bg, en)}</button>`).join('')}</div>
      <div class="muted">${L('Помни се за този браузър. Ctrl+K — търсене, F1 или ? — справка за текущия екран.', 'Saved per browser. Ctrl+K — search, F1 or ? — help for the current screen.')}</div>`;
    const first = body.querySelector('h3'); body.insertBefore(sec, first || null);
    sec.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => { zoom = +b.dataset.zoom; try { localStorage.setItem('om-zoom', zoom); } catch (_) {} applyZoom(zoom); buildZoomBlock(); }));
  }
  $('#btnSettings').addEventListener('click', buildZoomBlock);

  /* ---------- new version (only with an address in Settings) ---------- */
  const ub = document.createElement('a'); ub.className = 'updbadge'; ub.id = 'updBadge'; ub.hidden = true; ub.target = '_blank'; ub.rel = 'noopener';
  $('#verTop').parentElement.insertBefore(ub, $('#verTop').nextSibling);
  setInterval(() => {
    const u = S.snap && S.snap.update;
    ub.hidden = !u; if (!u) return;
    ub.textContent = '⬆ v' + u.version; ub.href = /^https?:\/\//i.test(u.url || '') ? u.url : '#'; ub.title = L('Има нова версия', 'A new version is available') + (u.notes ? ': ' + u.notes : '');
  }, 5000);
  function buildUpdBlock() {
    const old = document.querySelector('.set-upd'); if (old) old.remove();
    const body = document.querySelector('#modalSettings .modalbody'); if (!body) return;
    const st = (S.snap && S.snap.settings) || S.settings || {};
    const sec = document.createElement('div'); sec.className = 'set-upd';
    sec.innerHTML = `<h3>${L('Нова версия', 'New version')}</h3><div class="frow"><label style="flex:1"><span>${L('Адрес за проверка (JSON: version, url, notes) — празно = изключено', 'Check address (JSON: version, url, notes) — empty = off')}</span><input class="input" id="setUpdUrl" value="${esc(st.updateUrl || '')}" placeholder="https://…/mesheye-latest.json"></label>
      <button class="btn small" id="setUpdSave" style="align-self:flex-end">${L('Запиши и провери', 'Save and check')}</button></div><div class="muted" id="setUpdRes">${L('Проверява се при старт и на 12 часа. Към адреса не се праща нищо.', 'Checked at start and every 12 hours. Nothing is sent to the address.')}</div>`;
    const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
    body.insertBefore(sec, about || null);
    sec.querySelector('#setUpdSave').addEventListener('click', async () => {
      S.settings = await A.settingsSave({ updateUrl: sec.querySelector('#setUpdUrl').value });
      const r = await (await fetch('/api/update/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
      sec.querySelector('#setUpdRes').textContent = r.error ? L('Грешка: ', 'Error: ') + r.error : r.version ? (r.available ? L('Има нова версия: v', 'New version: v') + r.version : L('Това е последната версия (v', 'This is the latest version (v') + r.version + ')') : L('Изключено.', 'Off.');
      refresh();
    });
  }
  $('#btnSettings').addEventListener('click', buildUpdBlock);

  /* ---------- 3.6: read-only API + IP link quality thresholds ---------- */
  async function buildApiBlock() {
    const old = document.querySelector('.set-api'); if (old) old.remove();
    const body = document.querySelector('#modalSettings .modalbody'); if (!body) return;
    const st = (S.snap && S.snap.settings) || S.settings || {};
    let info = {}; try { info = await (await fetch('/api/apitoken')).json(); } catch (_) {}
    const ts = (x) => x ? new Date(x * 1000).toLocaleString() : '—';
    const base = location.origin + '/api/v1';
    const sec = document.createElement('div'); sec.className = 'set-api';
    sec.innerHTML = `<h3>${L('API (само четене)', 'API (read-only)')}</h3>
      <div class="frow"><span style="flex:1">${info.set ? L('Включено · ключ ', 'On · key ') + esc(info.prefix || '') + '… · ' + L('създаден ', 'created ') + ts(info.created) + ' · ' + L('последно ползван ', 'last used ') + ts(info.lastUsed) + ' · ' + L('заявки: ', 'requests: ') + (info.count || 0) : L('Изключено — няма ключ.', 'Off — no key.')}</span>
        <button class="btn small primary" id="apiNew">${info.set ? L('Нов ключ', 'New key') : L('Създай ключ', 'Create key')}</button>
        ${info.set ? `<button class="btn small" id="apiRevoke">${L('Спри', 'Revoke')}</button>` : ''}</div>
      <div id="apiShow" hidden class="apishow"></div>
      <div class="muted">${L('Само GET: ', 'GET only: ')}<code>${esc(base)}/nodes</code>, <code>/nodes/!id</code>, <code>/messages?since=</code>, <code>/packets?since=</code>, <code>/alarms</code>, <code>/health/net</code>, <code>/radios</code>. ${L('Ключът се праща като „Authorization: Bearer …“, „X-API-Key“ или ?token=. Пази се само отпечатък — ключът се вижда веднъж.', 'Send the key as “Authorization: Bearer …”, “X-API-Key” or ?token=. Only a hash is stored — the key is shown once.')}</div>
      <h3>${L('Качество на IP връзката', 'IP link quality')}</h3><div class="frow">
        <label style="flex:1"><span>${L('Закъснение над, ms', 'Latency above, ms')}</span><input class="input" type="number" id="setIpRtt" min="10" max="2000" value="${st.ipRttMs || 100}"></label>
        <label style="flex:1"><span>${L('Колебание над, ms', 'Jitter above, ms')}</span><input class="input" type="number" id="setIpJit" min="5" max="1000" value="${st.ipJitterMs || 50}"></label>
        <label style="flex:1"><span>${L('Загуби над, %', 'Loss above, %')}</span><input class="input" type="number" id="setIpLoss" min="0" max="100" value="${st.ipLossPct ?? 5}"></label>
        <button class="btn small" id="setIpSave" style="align-self:flex-end">${L('Запиши', 'Save')}</button></div>
      <div class="muted">${L('За радиа през TCP / HTTP: ping на 10 сек. Над прага чипът на радиото става жълт, а след ~1 мин — аларма.', 'For TCP / HTTP radios: ping every 10 s. Above the limit the radio chip turns yellow, after ~1 min an alarm opens.')}</div>`;
    const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
    body.insertBefore(sec, about || null);
    const post = async (b) => (await fetch('/api/apitoken', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
    sec.querySelector('#apiNew').addEventListener('click', async () => {
      if (info.set && !confirm(L('Старият ключ спира да работи. Продължи?', 'The old key stops working. Continue?'))) return;
      const r = await post({ action: 'create' }); if (!r.token) return;
      await buildApiBlock();
      const box = document.querySelector('.set-api #apiShow'); box.hidden = false;
      box.innerHTML = `<b>${L('Копирай сега — няма да се покаже пак:', 'Copy it now — it will not be shown again:')}</b><div class="frow"><input class="input" id="apiTok" readonly value="${esc(r.token)}" style="flex:1;font-family:monospace"><button class="btn small" id="apiCopy">${L('Копирай', 'Copy')}</button></div>
        <div class="muted">${L('Пример:', 'Example:')} <code>curl -H "Authorization: Bearer ${esc(r.token)}" ${esc(base)}/nodes</code></div>`;
      box.querySelector('#apiCopy').addEventListener('click', () => { const i = box.querySelector('#apiTok'); i.select(); try { navigator.clipboard.writeText(i.value); } catch (_) { document.execCommand('copy'); } });
    });
    const rv = sec.querySelector('#apiRevoke');
    if (rv) rv.addEventListener('click', async () => { if (!confirm(L('Да спра API ключа?', 'Revoke the API key?'))) return; await post({ action: 'revoke' }); buildApiBlock(); });
    sec.querySelector('#setIpSave').addEventListener('click', async () => {
      S.settings = await A.settingsSave({ ipRttMs: +sec.querySelector('#setIpRtt').value, ipJitterMs: +sec.querySelector('#setIpJit').value, ipLossPct: +sec.querySelector('#setIpLoss').value });
      if (S.snap) S.snap.settings = S.settings; buildApiBlock();
    });
  }
  $('#btnSettings').addEventListener('click', buildApiBlock);
  $('#btnLang').addEventListener('click', () => { setTimeout(() => { inp.placeholder = L('Търсене… (Ctrl+K)', 'Search… (Ctrl+K)'); hb.title = L('Справка за този екран (F1)', 'Help for this screen (F1)'); const hs = $('#helpSearch'); if (hs) hs.placeholder = L('Търсене в справката…', 'Search the help…'); }, 0); });
})();
