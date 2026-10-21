/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/extra.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* Окото на Меша — extra: transports UI, node admin, graphics, official client button */
'use strict';

(function () {

  /* ============ api extensions ============ */
  A.admin = async (op, a, b) => {
    const r = await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, a, b }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j.result;
  };

  /* ============ official client button ============ */
  // official client lives in the sidebar Клиент tab now

  /* ============ settings: transport selector ============ */
  const hostLabel = $('#setHost') ? $('#setHost').closest('label') : null;
  const portLabel = $('#setPort') ? $('#setPort').closest('label') : null;
  if (hostLabel && portLabel) {
    const div = document.createElement('div');
    div.style.width = '100%';
    div.innerHTML = `
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
        <label style="max-width:220px"><span>${lang === 'bg' ? 'Транспорт' : 'Transport'}</span>
          <select id="setTransport" class="input">
            <option value="tcp">TCP (Wi-Fi/Ethernet :4403)</option>
            <option value="http">HTTP (Wi-Fi нод :80)</option>
            <option value="serial">USB Serial</option>
          </select>
        </label>
        <label id="rowSerial" style="display:none;max-width:340px"><span>${lang === 'bg' ? 'Сериен порт' : 'Serial port'}</span>
          <select id="setSerialPath" class="input"></select>
        </label>
        <button id="btnSerialRefresh" class="btn small" style="display:none">${lang === 'bg' ? '↻ Списък' : '↻ List'}</button>
      </div>
      <div class="muted" id="serialNote" style="display:none">${lang === 'bg' ? 'В контейнер: свържи USB-то към WSL с docker-usb.bat, после избери /dev/ttyACM0. Bluetooth към контейнер не е възможно — ползвай нативния старт.' : 'In a container: attach USB to WSL with docker-usb.bat, then pick /dev/ttyACM0. Bluetooth cannot reach a container — use native start.'}</div>`;
    hostLabel.parentElement.insertBefore(div, hostLabel);

    async function refreshSerialPorts() {
      const sel = $('#setSerialPath');
      sel.innerHTML = '<option value="">…</option>';
      try {
        const ports = await fetch('/api/serial/ports').then(r => r.json());
        if (Array.isArray(ports)) {
          for (const p of ports) {
            const o = document.createElement('option');
            o.value = p.path;
            o.textContent = p.path + (p.manufacturer ? ' — ' + p.manufacturer : '');
            sel.appendChild(o);
          }
        }
      } catch (_) {}
    }
    document.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'setTransport') syncTransportUI();
      if (e.target && e.target.id === 'setSerialPath') { /* chosen */ }
    });
    $('#btnSerialRefresh').addEventListener('click', refreshSerialPorts);

    function syncTransportUI() {
      const tr = $('#setTransport').value;
      const isSer = tr === 'serial';
      $('#rowSerial').style.display = isSer ? 'flex' : 'none';
      $('#btnSerialRefresh').style.display = isSer ? 'inline-block' : 'none';
      $('#serialNote').style.display = isSer ? 'block' : 'none';
      hostLabel.style.display = isSer ? 'none' : 'flex';
      portLabel.style.display = isSer ? 'none' : 'flex';
      if (isSer) refreshSerialPorts();
    }
    window.__syncTransportUI = syncTransportUI;
  }

  // fill transport after the original settings handler opens the modal (it is async)
  $('#btnSettings').addEventListener('click', () => {
    setTimeout(() => {
      const sel = $('#setTransport');
      if (sel && !$('#modalSettings').hidden) {
        sel.value = (S.settings && S.settings.transport) || 'tcp';
        const sp = $('#setSerialPath');
        if (sp) sp.value = (S.settings && S.settings.serialPath) || '';
        if (window.__syncTransportUI) window.__syncTransportUI();
      }
    }, 150);
  });

  $('#btnSaveSettings').addEventListener('click', async () => {
    const tr = $('#setTransport') ? $('#setTransport').value : 'tcp';
    const sp = $('#setSerialPath') ? $('#setSerialPath').value : '';
    if (tr !== ((S.settings && S.settings.transport) || 'tcp') || sp !== ((S.settings && S.settings.serialPath) || '')) {
      S.settings = await A.settingsSave({ transport: tr, serialPath: sp });
      if (S.snap.state !== 'disconnected') await A.disconnect();
    }
  });

  /* ============ extra graphics: activity + roles ============ */
  const graphRow = document.createElement('div');
  graphRow.style.cssText = 'display:grid;grid-template-columns:2fr 1fr;gap:14px;height:280px;flex-shrink:0;';
  graphRow.id = 'dashGraphs';
  graphRow.innerHTML = `
    <div class="panel"><div class="panel-head"><b id="dashHistTitle">${lang === 'bg' ? 'История на мрежата' : 'Network history'}</b><span class="dashper" id="dashPer"></span></div><div style="position:relative;flex:1;min-height:0"><canvas id="chHist"></canvas></div></div>
    <div class="panel"><div class="panel-head"><b>${lang === 'bg' ? 'Роли в мрежата' : 'Roles in mesh'}</b></div><canvas id="chRoles" height="110"></canvas></div>`;
  const cards = document.querySelector('#tab-dashboard .cards');
  if (cards) cards.parentElement.insertBefore(graphRow, cards.nextSibling);

  let actChart = null, rolesChart = null;
  function ensureGraphs() {
    if (typeof Chart === 'undefined' || actChart) return;
    const cs = getComputedStyle(document.body);
    const v = (n) => cs.getPropertyValue(n).trim() || '#d4af37';
    actChart = true;     // the history chart is drawn by dash.js
    rolesChart = new Chart($('#chRoles'), {
      type: 'doughnut',
      data: { labels: [], datasets: [{ data: [], backgroundColor: ['#d4af37', '#2dd4bf', '#fbbf24', '#f87171', '#a78bfa', '#38bdf8', '#f472b6'] }] },
      options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { boxWidth: 10, color: v('--muted') } } } }
    });
  }

  const _renderDashboard = renderDashboard;
  renderDashboard = function () { _renderDashboard(); if (S.tab !== 'dashboard') return; ensureGraphs(); if (!actChart) return;
    const counts = {};
    for (const n of (S.snap.nodes || [])) { const k = n.roleText || '?'; counts[k] = (counts[k] || 0) + 1; }
    rolesChart.data.labels = Object.keys(counts);
    rolesChart.data.datasets[0].data = Object.values(counts);
    rolesChart.update();
  };

  /* radio administration moved to its own tab — see radio.js */
  // refresh admin labels on language change
  const _langBtn = $('#btnLang');

  const themeBtn = $('#btnTheme');
  if (themeBtn) themeBtn.addEventListener('click', cycleTheme);

})();
