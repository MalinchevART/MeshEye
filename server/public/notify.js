/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/notify.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — notifications: in-page toasts (always) + browser notifications (when allowed), per-browser choices */
'use strict';
(function () {
  const L = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const DEF = { newnode: true, lowbatt: true, offline: true, online: false, dm: true, chan: false, sound: true, groupsOnly: true };
  let cfg = { ...DEF };
  try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem('om-notify') || '{}') }; } catch (_) {}
  const save = () => { try { localStorage.setItem('om-notify', JSON.stringify(cfg)); } catch (_) {} };
  Object.defineProperty(window, '__notifyCfg', { get: () => cfg, configurable: true });

  /* ---------- toast stack ---------- */
  const box = document.createElement('div');
  box.id = 'toasts';
  document.body.appendChild(box);
  let audio = null;
  function beep(kind) {
    if (!cfg.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = kind === 'warn' ? 520 : 880; g.gain.value = 0.06;
      o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.18);
    } catch (_) {}
  }
  function toast(title, body, kind, onClick) {
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.innerHTML = `<b></b><span></span><button aria-label="x">✕</button>`;
    t.querySelector('b').textContent = title; t.querySelector('span').textContent = body || '';
    t.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); t.remove(); });
    if (onClick) t.addEventListener('click', () => { onClick(); t.remove(); });
    box.appendChild(t);
    while (box.children.length > 5) box.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 9000);
    setTimeout(() => t.remove(), 9600);
    beep(kind);
  }
  function show(title, body, kind, onClick) {
    if (window.__trEv) body = window.__trEv(body);
    toast(title, body, kind, onClick);
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { const n = new Notification(title, { body, icon: 'icon.png' }); if (onClick) n.onclick = () => { window.focus(); onClick(); }; } catch (_) {}
    }
  }
  window.__toast = toast;

  const nodeOf = (num) => (S.snap.nodes || []).find(n => n.num === num);
  const inGroup = (num) => { const n = nodeOf(num); return !!(n && n.group); };
  const openNode = (num) => () => { S.selectedNode = num; const b = document.querySelector('#tabs [data-tab="nodes"]'); if (b) b.click(); };
  const myNums = () => new Set((S.snap.links || []).map(l => l.node && l.node.num).filter(Boolean));

  // called from app.js refresh() with the events that are new since the last snapshot
  window.__onEvents = function (evs) {
    for (const e of evs) {
      if (e.type === 'newnode' && cfg.newnode) show(L('Нов нод', 'New node'), e.text, '', e.num ? openNode(e.num) : null);
      if (e.type === 'lowbatt' && cfg.lowbatt && (!cfg.groupsOnly || !e.num || inGroup(e.num))) show(L('Ниска батерия', 'Low battery'), e.text, 'warn', e.num ? openNode(e.num) : null);
      if (e.type === 'offline' && cfg.offline && (!cfg.groupsOnly || (e.num && inGroup(e.num)))) show(L('Нод офлайн', 'Node offline'), e.text, 'warn', e.num ? openNode(e.num) : null);
      if (e.type === 'online' && cfg.online && (!cfg.groupsOnly || (e.num && inGroup(e.num)))) show(L('Нод на линия', 'Node online'), e.text, 'ok', e.num ? openNode(e.num) : null);
    }
  };
  // new chat messages (direct to one of my radios, or on a channel)
  window.__onMessages = function (prev, next) {
    if (!prev || !next) return;
    const seen = new Set(prev.map(m => m.id + ':' + m.from));
    const mine = myNums();
    for (const m of next) {
      if (seen.has(m.id + ':' + m.from) || mine.has(m.from)) continue;
      const n = m.from ? nodeOf(m.from) : null, who = n ? (n.name || n.short) : (m.fromName || '!' + (m.from >>> 0).toString(16));
      const dm = mine.has(m.to);
      const goMsgs = () => { try { if (typeof convKeyForMsg === 'function') S.conv = convKeyForMsg(m); } catch (_) {} const b = document.querySelector('#tabs [data-tab="messages"]'); if (b) b.click(); };
      if (dm && cfg.dm) show(L('Лично съобщение от ', 'Direct message from ') + who, m.text, 'msg', goMsgs);
      else if (!dm && cfg.chan) show(L('Канал ', 'Channel ') + (m.net === 'mc' ? '◆' + m.link + ' ' : '') + m.channel + ' · ' + who, m.text, 'msg', goMsgs);
    }
  };

  /* ---------- settings block ---------- */
  function buildBlock() {
  const old = document.querySelector('.set-notify'); if (old) old.remove();
  const body = document.querySelector('#modalSettings .modalbody');
  if (!body) return;
  const sec = document.createElement('div');
  sec.className = 'set-notify';
  const opt = (k, bg, en) => `<label class="chk" style="flex-direction:row;align-items:center"><input type="checkbox" data-nk="${k}" ${cfg[k] ? 'checked' : ''}> ${L(bg, en)}</label>`;
  sec.innerHTML = `<h3>${L('Известия', 'Notifications')}</h3>
    <div class="muted">${L('Изскачат долу вдясно в MeshEye. Ако разрешиш и известията на браузъра — идват и когато табът е скрит. Изборът е за този браузър.', 'Shown bottom-right; with browser permission also when the tab is hidden. Saved per browser.')}</div>
    <div class="frow" style="flex-wrap:wrap;gap:6px 18px">
      ${opt('newnode', 'нов нод', 'new node')}${opt('lowbatt', 'ниска батерия', 'low battery')}${opt('offline', 'нод изгубен (офлайн)', 'node offline')}${opt('online', 'нод на линия', 'node online')}
      ${opt('dm', 'лични съобщения', 'direct messages')}${opt('chan', 'съобщения в канали', 'channel messages')}${opt('sound', 'звук', 'sound')}
      ${opt('groupsOnly', 'офлайн/батерия само за нодове в група (Любими, Група 1/2)', 'offline/battery only for grouped nodes')}
    </div>
    <div class="frow"><button class="btn small primary" id="ntPerm"></button><button class="btn small" id="ntTest">${L('Пробно известие', 'Test notification')}</button></div>`;
  const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
  body.insertBefore(sec, about || null);
  const permText = () => {
    const b = sec.querySelector('#ntPerm');
    const p = 'Notification' in window ? Notification.permission : 'unsupported';
    b.textContent = p === 'granted' ? L('Известията на браузъра са разрешени ✓', 'Browser notifications allowed ✓') : p === 'denied' ? L('Браузърът ги е забранил (виж катинара до адреса)', 'Blocked by the browser (see the lock icon)') : p === 'unsupported' ? L('Браузърът не поддържа известия', 'Not supported') : L('Разреши известията на браузъра', 'Allow browser notifications');
    b.disabled = p !== 'default';
  };
  permText();
  sec.querySelector('#ntPerm').addEventListener('click', async () => { try { await Notification.requestPermission(); } catch (_) {} permText(); });
  sec.querySelectorAll('[data-nk]').forEach(c => c.addEventListener('change', () => { cfg[c.dataset.nk] = c.checked; save(); }));
  sec.querySelector('#ntTest').addEventListener('click', () => show(L('Пробно известие', 'Test notification'), L('Така ще изглеждат известията.', 'This is how notifications look.'), 'ok'));
  }
  buildBlock();
  document.getElementById('btnLang').addEventListener('click', buildBlock);
})();
