/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/auth.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — optional password: login overlay on 401 + password settings (in the Settings window) */
'use strict';
(function () {
  const bg = () => (localStorage.getItem('om-lang') || 'bg') === 'bg';
  const L = (b, e) => bg() ? b : e;
  let shown = false;
  function overlay() {
    if (shown) return; shown = true;
    const d = document.createElement('div');
    d.id = 'authOverlay';
    d.innerHTML = `<form class="auth-box" id="authForm">
      <img src="brand/mesheye-horizontal-tagline-dark.svg" alt="MeshEye" style="width:260px;height:auto">
      <p>${L('Вход в MeshEye', 'Log in to MeshEye')}</p>
      <input class="input" type="text" id="authUser" placeholder="${L('Потребител (празно = admin)', 'User (empty = admin)')}" autocomplete="username" autofocus>
      <input class="input" type="password" id="authPw" placeholder="${L('Парола', 'Password')}" autocomplete="current-password">
      <button class="btn primary" type="submit">${L('Вход', 'Log in')}</button>
      <div class="auth-err" id="authErr"></div>
      <div class="muted" style="margin-top:8px">${L('Продукт на N&amp;M Control · Автор Malinchev ART', 'A product of N&amp;M Control · Author Malinchev ART')}</div></form>`;
    document.body.appendChild(d);
    d.querySelector('#authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await _fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: d.querySelector('#authUser').value.trim(), password: d.querySelector('#authPw').value }) });
      if (r.ok) location.reload();
      else d.querySelector('#authErr').textContent = r.status === 429 ? L('Твърде много опити — изчакай минута.', 'Too many tries — wait a minute.') : L('Грешно име или парола.', 'Wrong user or password.');
    });
  }
  const _fetch = window.fetch.bind(window);
  window.fetch = async function (u, o) {
    const r = await _fetch(u, o);
    if (r.status === 401 && typeof u === 'string' && u.startsWith('/api/') && !u.startsWith('/api/auth')) overlay();
    return r;
  };
  _fetch('/api/auth').then(r => r.json()).then(a => { if (a.enabled && !a.ok) overlay(); window.__auth = a; }).catch(() => {});

  // password block inside the Settings window
  function buildAuthBlock() {
    const old = document.querySelector('.set-auth'); if (old) old.remove();
    const body = document.querySelector('#modalSettings .modalbody');
    if (!body) return;
    const sec = document.createElement('div');
    sec.className = 'set-auth';
    sec.innerHTML = `<h3>${L('Вход и защита', 'Login and protection')}</h3>
      <div class="muted" id="auState">–</div>
      <div class="frow">
        <label><span>${L('Нова парола (поне 4 знака)', 'New password (min 4 chars)')}</span><input id="auPw" class="input" type="password" autocomplete="new-password"></label>
        <label class="chk" style="flex-direction:row;align-items:center"><input type="checkbox" id="auLocal" checked> ${L('Без парола от този компютър (localhost)', 'No password from this computer (localhost)')}</label>
      </div>
      <div class="frow"><button class="btn small primary" id="auSave">${L('Запази паролата', 'Save password')}</button>
      <button class="btn small danger" id="auClear">${L('Махни паролата', 'Remove password')}</button>
      <button class="btn small" id="auLogout">${L('Изход', 'Log out')}</button></div>`;
    const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
    body.insertBefore(sec, about || null);
    const st = (t) => { sec.querySelector('#auState').textContent = t; };
    const refresh = () => _fetch('/api/auth').then(r => r.json()).then(a => {
      window.__auth = a;
      sec.querySelector('#auLocal').checked = a.localNoPass;
      st(a.enabled ? L('Входът е ВКЛЮЧЕН', 'Login is ON') + (a.users ? ' · ' + a.users + L(' потребител(я)', ' user(s)') : '') + (a.localNoPass ? L(' · от този компютър не се иска', ' · not asked on this computer') : '') : L('Без парола — всеки в мрежата може да отвори MeshEye.', 'No password — anyone on the network can open MeshEye.'));
    });
    refresh();
    const send = async (b) => {
      const r = await _fetch('/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) st(L('Грешка: ', 'Error: ') + (j.error || r.status)); else { sec.querySelector('#auPw').value = ''; refresh(); }
    };
    sec.querySelector('#auSave').addEventListener('click', () => {
      const pw = sec.querySelector('#auPw').value;
      if (!pw && !(window.__auth && window.__auth.enabled)) return st(L('Въведи парола.', 'Enter a password.'));
      send({ password: pw, localNoPass: sec.querySelector('#auLocal').checked });
    });
    sec.querySelector('#auClear').addEventListener('click', () => { if (confirm(L('Махни паролата?', 'Remove the password?'))) send({ clear: true }); });
    sec.querySelector('#auLogout').addEventListener('click', async () => { await _fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); location.reload(); });

    // 3.9.3: user accounts — for access from other computers (admin = everything, viewer = only looks)
    const ub = document.createElement('div'); ub.className = 'set-users';
    sec.appendChild(ub);
    const post = (b) => _fetch('/api/auth/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw j; return j; });
    const drawUsers = async () => {
      let list = [];
      try { const r = await _fetch('/api/auth/users'); if (r.ok) list = await r.json(); else { ub.innerHTML = `<div class="muted">${L('Потребителите се управляват само от администратор.', 'Only an administrator manages users.')}</div>`; return; } } catch (_) {}
      const me = window.__auth || {};
      ub.innerHTML = `<h3>${L('Потребители (вход от други компютри)', 'Users (login from other computers)')}</h3>
        <div class="muted">${L('С поне един потребител MeshEye иска вход от всеки друг компютър (а и от този, ако махнеш отметката горе). „Администратор“ може всичко; „Наблюдател“ само гледа — не сменя нищо и не тегли архива. Паролите се пазят само като солен хеш.', 'With at least one user MeshEye asks for a login from every other computer (and from this one if you clear the box above). “Administrator” can do everything; “Viewer” only looks — changes nothing and cannot download the backup. Passwords are kept only as salted hashes.')}${me.user ? ' ' + L('Влязъл си като', 'Logged in as') + ' <b>' + me.user + '</b> (' + me.role + ').' : ''}</div>
        ${list.map(x => `<div class="frow uacc" data-n="${x.name}"><b style="flex:1">${x.name}</b>
          <select class="input" data-a="role" style="max-width:190px"><option value="admin" ${x.role === 'admin' ? 'selected' : ''}>${L('Администратор', 'Administrator')}</option><option value="viewer" ${x.role === 'viewer' ? 'selected' : ''}>${L('Наблюдател', 'Viewer')}</option></select>
          <input class="input" type="password" placeholder="${L('нова парола', 'new password')}" autocomplete="new-password" style="max-width:180px"><button class="btn small" data-a="pw">${L('Смени', 'Change')}</button><button class="btn small" data-a="rm">✕</button></div>`).join('') || `<div class="muted">${L('Няма потребители.', 'No users yet.')}</div>`}
        <div class="frow"><input class="input" id="uName" placeholder="${L('име', 'name')}" style="flex:1"><input class="input" id="uPw" type="password" placeholder="${L('парола (поне 4 знака)', 'password (min 4)')}" autocomplete="new-password" style="flex:1">
          <select class="input" id="uRole" style="max-width:190px"><option value="admin">${L('Администратор', 'Administrator')}</option><option value="viewer">${L('Наблюдател', 'Viewer')}</option></select><button class="btn small primary" id="uAdd">＋ ${L('Добави', 'Add')}</button></div>
        <div class="auth-err" id="uErr"></div>`;
      const err = (e) => { ub.querySelector('#uErr').textContent = (e && e.error) || String(e || ''); };
      ub.querySelector('#uAdd').onclick = () => post({ action: 'add', name: ub.querySelector('#uName').value.trim(), password: ub.querySelector('#uPw').value, role: ub.querySelector('#uRole').value }).then(() => { refresh(); drawUsers(); }).catch(err);
      ub.querySelectorAll('.uacc').forEach(row => {
        const n = row.dataset.n;
        row.querySelector('[data-a="role"]').onchange = (e) => post({ action: 'role', name: n, role: e.target.value }).then(drawUsers).catch((x) => { err(x); drawUsers(); });
        row.querySelector('[data-a="pw"]').onclick = () => post({ action: 'password', name: n, password: row.querySelector('input').value }).then(drawUsers).catch(err);
        row.querySelector('[data-a="rm"]').onclick = () => { if (confirm(L('Да махна ли потребител ', 'Remove user ') + n + '?')) post({ action: 'remove', name: n }).then(() => { refresh(); drawUsers(); }).catch(err); };
      });
    };
    drawUsers();
  }
  document.addEventListener('DOMContentLoaded', () => { buildAuthBlock(); const bl = document.getElementById('btnLang'); if (bl) bl.addEventListener('click', buildAuthBlock); });
})();
