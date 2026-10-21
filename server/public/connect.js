/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/connect.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — connect modal (Meshtastic|MeshCore), 4 palettes selector */
'use strict';

(function () {
  // dedupe legacy duplicate theme buttons (keep the first)
  const dups = document.querySelectorAll('#btnTheme');
  for (let i = 1; i < dups.length; i++) dups[i].remove();

  /* ============ palette selector in settings ============ */
  const THEMES4 = ['night', 'abyss', 'neon', 'day'];
  const sel = $('#setThemeSel');
  if (sel) {
    sel.value = document.body.dataset.theme || 'night';
    sel.addEventListener('change', () => {
      document.body.dataset.theme = sel.value;
      localStorage.setItem('om-theme', sel.value);
      if (Object.keys(S.charts).length) { S.charts = {}; if (S.tab === 'telemetry') initCharts(); }
      if (window.__dashRecolor) window.__dashRecolor();
      renderAll();
    });
    // keep select in sync if user cycles with Alt+T / 🎨
    const obs = new MutationObserver(() => { sel.value = document.body.dataset.theme || 'night'; });
    obs.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
  }

  /* ============ connect modal (radios A–D) ============ */
  const btn = $('#btnConnect');
  const fresh = btn.cloneNode(true);
  btn.replaceWith(fresh);
  fresh.addEventListener('click', (e) => { e.preventDefault(); openConnect(); });

  // the radio being edited in the window: an id (A–D) or 'new'
  const CM = { link: null };
  window.__cmLink = () => CM.link;
  window.__cmSetLink = (id) => { CM.link = id; fillLinkSelect(); };
  const linksNow = () => (S.snap && S.snap.links) || [];
  const curCfg = () => linksNow().find(l => l.id === CM.link) || null;

  function fillLinkSelect() {
    const ls = linksNow();
    const stTxt = (l) => l.state === 'connected' && l.ready ? '● ' : l.state !== 'disconnected' ? '◌ ' : '○ ';
    const nm = (l) => l.node ? (l.node.name + (l.node.short ? ' (' + l.node.short + ')' : '')) : (l.transport === 'serial' ? (l.serialPath === 'BLE' ? 'Bluetooth LE' : l.serialPath === 'WEB' ? 'USB през браузъра' : l.serialPath || 'USB') : (l.host || '—'));
    $('#cmLink').innerHTML = ls.map(l => `<option value="${l.id}">${stTxt(l)}${l.kind === 'meshcore' ? '◆' : ''}${l.id}${l.label ? ' · ' + esc(l.label) : ''} — ${esc(nm(l))}</option>`).join('')
      + (ls.length < 4 ? `<option value="new">${esc(t('new_dev'))}</option>` : '');
    $('#cmLink').value = CM.link;
    $('#cmRemove').hidden = CM.link === 'new' || ls.length <= 1;
  }

  function fillFromSettings() {
    const st = curCfg() || { transport: 'tcp', host: '', port: 4403, label: '' };
    $('#cmLabel').value = st.label || '';
    $('#cmNet').value = st.kind || 'meshtastic';
    $('#cmProto').value = st.transport === 'serial' && st.serialPath === 'BLE' ? 'ble' : (st.transport || 'tcp');
    $('#cmHost').value = st.transport === 'tcp' ? (st.host || '') : '';
    $('#cmPort').value = st.port && st.transport === 'tcp' ? st.port : 4403;
    $('#cmGentle').checked = st.gentle !== false;
    $('#cmHttpHost').value = (st.transport === 'http' && st.host) ? ((st.port === 443 ? 'https://' : 'http://') + st.host + (st.port && st.port !== 80 && st.port !== 443 ? ':' + st.port : '')) : '';
    syncNet();
    syncProto();
  }
  $('#cmLink').addEventListener('change', () => { CM.link = $('#cmLink').value; fillLinkSelect(); fillFromSettings(); liveStatus(); });
  $('#cmRemove').addEventListener('click', async () => {
    if (!CM.link || CM.link === 'new') return;
    if (!confirm((lang === 'bg' ? 'Да махна ли устройство ' : 'Remove device ') + CM.link + '?')) return;
    try { await A.linkRemove(CM.link); } catch (_) {}
    await refresh();
    CM.link = S.snap.activeLink; fillLinkSelect(); fillFromSettings();
  });

  // MeshCore: no HTTP, TCP default port 5000
  function syncNet() {
    const mc = $('#cmNet').value === 'meshcore';
    if ($('#cmGentleL')) $('#cmGentleL').hidden = mc;
    const h = $('#cmProto').querySelector('option[value="http"]');
    if (h) h.disabled = mc;
    if (mc && $('#cmProto').value === 'http') $('#cmProto').value = 'tcp';
    const port = +$('#cmPort').value;
    if (mc && (!port || port === 4403)) $('#cmPort').value = 5000;
    if (!mc && port === 5000) $('#cmPort').value = 4403;
    $('#cmNetHint').hidden = !mc;
    const tcp = $('#cmProto').querySelector('option[value="tcp"]');
    if (tcp) tcp.textContent = 'TCP (Wi-Fi/Ethernet :' + (mc ? '5000' : '4403') + ')';
  }
  $('#cmNet').addEventListener('change', () => { syncNet(); syncProto(); });

  function syncProto() {
    const p = $('#cmProto').value;
    $('#cmTcp').style.display = p === 'tcp' ? 'flex' : 'none';
    $('#cmSerial').style.display = p === 'serial' ? 'flex' : 'none';
    $('#cmHttp').style.display = p === 'http' ? 'flex' : 'none';
    $('#cmBleHint').hidden = p !== 'ble';
    if (p === 'serial') refreshSerial();
  }
  $('#cmProto').addEventListener('change', syncProto);

  // first choice: the browser opens the port (works also when the server runs in Docker / on another PC)
  const WEB_OPT = '<option value="WEB" data-kind="web">' + (lang === 'bg' ? 'През браузъра (Web Serial — Chrome/Edge)' : 'Via the browser (Web Serial — Chrome/Edge)') + '</option>';
  // 3.9.4: a paired Bluetooth radio is a normal choice: "COM5 Bluetooth — <device name>"
  function portLabel(p) {
    if (p.ble) {                                       // Bluetooth LE radio paired in the OS, opened by the server
      return 'Bluetooth — ' + (p.btName || p.btAddr || p.path.replace(/^BT:/, '')) + (p.btNet === 'meshcore' ? '  ◆ MeshCore' : p.btNet ? '  · Meshtastic' : '') + (p.rssi ? '  · ' + p.rssi + ' dBm' : '')
        + (p.inUse ? (lang === 'bg' ? '  · зает от ' : '  · used by ') + p.inUse : '');
    }
    if (p.kind === 'bluetooth') {
      const nm = p.btName || (p.btAddr && !p.btIn ? p.btAddr.match(/../g).join(':') : '');
      return p.path + ' Bluetooth' + (nm ? ' — ' + nm : '') + (p.btIn ? (lang === 'bg' ? '  · входящ (не се ползва)' : '  · incoming (not used)') : '')
        + (p.inUse ? (lang === 'bg' ? '  · зает от ' : '  · used by ') + p.inUse : '');
    }
    const kindTxt = p.kind === 'usb' ? t('kind_usb') : t('kind_other');
    return p.path + (p.chip ? ' — ' + p.chip : p.friendlyName ? ' — ' + p.friendlyName : p.manufacturer ? ' — ' + p.manufacturer : '')
      + '  [' + kindTxt + ']' + (p.inUse ? (lang === 'bg' ? '  · зает от ' : '  · used by ') + p.inUse : '') + (p.likely ? '  ★' : '');
  }
  let bleState = '';
  // 3.9.4: tell the user why no Bluetooth radio is listed
  function bleHint() {
    const bg = lang === 'bg';
    if (bleState === 'no-lib') return bg ? 'Bluetooth: тази инсталация няма Bluetooth модула — на Linux пусни инсталатора наново (linux/install.sh), на Windows ползвай инсталатора / портативната версия.' : 'Bluetooth: this install has no Bluetooth module — on Linux run the installer again (linux/install.sh), on Windows use the Setup / Portable version.';
    if (bleState === 'no-bluez') return bg ? 'Bluetooth: няма връзка с BlueZ. Linux: sudo systemctl enable --now bluetooth. Docker: инсталирай с Bluetooth (linux/install.sh --docker — сам добавя docker-compose.bluetooth.yml). Docker Desktop на Windows няма Bluetooth — ползвай „през браузъра“.' : 'Bluetooth: no BlueZ connection. Linux: sudo systemctl enable --now bluetooth. Docker: install with Bluetooth (linux/install.sh --docker adds docker-compose.bluetooth.yml). Docker Desktop on Windows has no Bluetooth — use “via the browser”.';
    if (bleState === 'adapter-off') return bg ? 'Bluetooth: адаптерът е изключен или липсва — включи Bluetooth в Windows.' : 'Bluetooth: the adapter is off or missing — turn Bluetooth on in Windows.';
    return bg ? 'Bluetooth радио не се вижда: сдвои го в Windows (Настройки → Bluetooth) или на Linux (mesheye pair), PIN-ът е на екрана му (MeshCore 123456); включи го, дръж го наблизо и го изключи от телефона (официалното приложение) — после „Обнови“.' : 'No Bluetooth radio in sight: pair it in Windows (Settings → Bluetooth) or on Linux (mesheye pair), PIN on its screen (MeshCore 123456); turn it on, keep it close and disconnect it from the phone app — then “Refresh”.';
  }
  async function refreshSerial() {
    const s = $('#cmPortSel');
    s.innerHTML = WEB_OPT;
    $('#cmKind').textContent = lang === 'bg' ? 'Търся портове и Bluetooth радиа… (до 5 сек)' : 'Looking for ports and Bluetooth radios… (up to 5 s)';
    try {
      const rs = await fetch('/api/serial/ports'); bleState = rs.headers.get('X-Ble-State') || '';
      const ports = await rs.json();
      $('#cmKind').textContent = '';
      if (!Array.isArray(ports)) { $('#cmKind').textContent = ports.error || ''; return; }
      ports.sort((a, b) => (a.btIn ? 1 : 0) - (b.btIn ? 1 : 0));
      for (const p of ports) {
        const o = document.createElement('option');
        o.value = p.path; o.textContent = portLabel(p); o.dataset.kind = p.kind || ''; if (p.btNet) o.dataset.net = p.btNet;
        s.appendChild(o);
      }
      const cur = curCfg();
      const want = cur && cur.transport === 'serial' ? cur.serialPath : '';
      const firstLikely = ports.find(p => p.likely && !p.inUse) || ports.find(p => p.kind === 'bluetooth' && !p.btIn && !p.inUse);
      s.value = want && [...s.options].some(o => o.value === want) ? want : (firstLikely ? firstLikely.path : 'WEB');
      s.dispatchEvent(new Event('change'));
      if (!ports.some(p => p.kind === 'bluetooth') && s.value === 'WEB') $('#cmKind').textContent = bleHint();
    } catch (_) {}
  }
  $('#cmPortSel').addEventListener('change', () => {
    const o = $('#cmPortSel').selectedOptions[0];
    const k = o ? (o.dataset.kind || '') : '';
    if (o && o.dataset.net) { const want = o.dataset.net === 'meshcore' ? 'meshcore' : 'meshtastic'; if ($('#cmNet').value !== want) { $('#cmNet').value = want; syncNet(); } }
    $('#cmKind').textContent = k === 'bluetooth' ? (lang === 'bg' ? 'Bluetooth радио, сдвоено в Windows / Linux — сървърът се свързва сам (до 20 сек), браузърът не е нужен и може да се затвори. Радиото трябва да е включено, в обхват и да не е свързано с телефон.' : 'Bluetooth radio paired in Windows / Linux — the server connects by itself (up to 20 s); the browser is not needed and can be closed. The radio must be on, in range and not connected to a phone.')
      : k === 'web' ? (lang === 'bg' ? 'Браузърът държи порта — табът трябва да остане отворен. Работи само на http://localhost.' : 'The browser holds the port — keep this tab open. Works only on http://localhost.')
      : k ? (lang === 'bg' ? 'Сървърът отваря порта сам — връзката остава и след затваряне на браузъра.' : 'The server opens the port itself — survives closing the browser.') : '';
  });

  // auto-discovery: LAN (mDNS + TCP :4403 with protocol check) and USB ports by chip
  $('#cmAuto').addEventListener('click', async () => {
    const box = $('#cmFound');
    box.innerHTML = '';
    $('#cmAutoRes').textContent = t('auto_running');
    const items = [];
    const [lan, ports] = await Promise.all([
      fetch('/api/discover').then(r => r.json()).catch(() => null),
      fetch('/api/serial/ports').then(r => r.json()).catch(() => null)
    ]);
    if (lan && lan.found) for (const f of lan.found) {
      const nm = f.name ? f.name + (f.short ? ' (' + f.short + ')' : '') + (f.hw ? ' · ' + f.hw : '') : (f.connected ? (lang === 'bg' ? 'вече свързан' : 'already connected') : 'Meshtastic');
      const mc = f.net === 'meshcore';
      items.push({ txt: (mc ? '◆ ' : '📶 ') + f.ip + (mc ? ':' + (f.port || 5000) + ' — MeshCore' + (f.name ? ' · ' + f.name : '') : ' — ' + nm + (f.unconfirmed ? ' (mDNS, без отговор)' : '')), act: () => { $('#cmNet').value = mc ? 'meshcore' : 'meshtastic'; $('#cmProto').value = 'tcp'; syncNet(); syncProto(); $('#cmHost').value = f.ip; $('#cmPort').value = mc ? (f.port || 5000) : 4403; } });
    }
    if (Array.isArray(ports)) for (const p of ports.filter(p => p.kind === 'usb' || p.likely || (p.kind === 'bluetooth' && !p.btIn))) {
      items.push({ txt: (p.kind === 'bluetooth' ? 'ᛒ ' : '🔌 ') + portLabel(p), act: async () => { if (p.btNet) { $('#cmNet').value = p.btNet === 'meshcore' ? 'meshcore' : 'meshtastic'; syncNet(); } $('#cmProto').value = 'serial'; syncProto(); await refreshSerial(); $('#cmPortSel').value = p.path; $('#cmPortSel').dispatchEvent(new Event('change')); } });
    }
    box.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.className = 'btn small'; b.textContent = it.txt;
      // pick = fill the form AND connect right away
      b.addEventListener('click', async () => { await it.act(); $('#cmStatus').textContent = (lang === 'bg' ? 'Свързвам с ' : 'Connecting to ') + it.txt.replace(/^\S+\s/, '') + '…'; $('#cmConnect').click(); });
      box.appendChild(b);
    }
    const nets = lan && lan.bases && lan.bases.length ? (lang === 'bg' ? ' Сканирани мрежи: ' : ' Scanned: ') + lan.bases.join(', ') : (lang === 'bg' ? ' Няма локална мрежа за сканиране.' : ' No LAN to scan.');
    $('#cmAutoRes').textContent = (items.length ? t('auto_found') + ' ' + items.length + ' — ' + (lang === 'bg' ? 'клик на устройство = свързване.' : 'click a device to connect.') : t('auto_none')) + nets;
  });

  // „Свържи“ / „Изключи“ се обслужват от serial-bridge.js (там е и Web Serial мостът)

  $('#cmOnline').addEventListener('click', () => window.open('https://client.meshtastic.org', '_blank'));
  $('#cmLocal').addEventListener('click', () => {
    $('#modalConnect').hidden = true;
    document.querySelector('[data-tab="client"]').click();
  });

  function openConnect(linkId) {
    CM.link = linkId || (S.snap && S.snap.activeLink) || 'A';
    fillLinkSelect();
    fillFromSettings();
    $('#cmStatus').textContent = '';
    $('#cmFound').innerHTML = '';
    $('#cmAutoRes').textContent = '';
    liveStatus();
    $('#modalConnect').hidden = false;
  }

  function liveStatus() {
    if ($('#modalConnect').hidden) return;
    const l = curCfg();
    const st = l ? l.state : 'disconnected';
    const el = $('#cmStatus');
    if (!el.dataset.busy) {
      el.textContent = l && st === 'connected' && l.ready ? '✓ ' + t('st_conn') + (l.node ? ' — ' + l.node.name : '') : st === 'connecting' || (st === 'connected' && !l.ready) ? '⏳ ' + t('st_wait') : t('st_off');
      el.classList.toggle('ok', !!(l && st === 'connected' && l.ready));
    }
    const lv = $('#cmLive');
    if (lv) {
      const ev = (S.snap.events || []).filter(x => !CM.link || CM.link === 'new' || !x.link || x.link === CM.link).slice(-5).reverse();
      lv.innerHTML = ev.length ? ev.map(x => '<div>' + new Date(x.time * 1000).toLocaleTimeString() + ' — ' + esc(x.text) + '</div>').join('') : '–';
    }
    const sel = $('#cmLink');
    if (sel && document.activeElement !== sel) { const v = CM.link; fillLinkSelect(); CM.link = v; sel.value = v; }
  }
  setInterval(liveStatus, 2000);
  $('#btnCloseConnect').addEventListener('click', () => { $('#modalConnect').hidden = true; });
  $('#modalConnect').addEventListener('click', (e) => { if (e.target === $('#modalConnect')) $('#modalConnect').hidden = true; });

  window.__openConnect = openConnect;
})();
