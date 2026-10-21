/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/client.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — клиент таб: локален хостван официален клиент + онлайн */
'use strict';

(function () {
  const frame = $('#clientFrame');
  if (!frame) return;

  function srcMode() {
    const r = document.querySelector('input[name="csrc"]:checked');
    return r ? r.value : 'local';
  }

  async function refreshStatus() {
    try {
      const st = await (await fetch('/api/client/status')).json();
      const el = $('#clientStatus');
      if (!el) return;
      el.textContent = st.deployed
        ? `локален клиент: деплойнат (${st.files} файла, ${new Date(st.deployedAt * 1000).toLocaleString('bg-BG')})`
        : 'локален клиент: не е деплойнат — натисни „⤓ Деплой“ (еднократно, тегли от client.meshtastic.org)';
      $('#btnClientDeploy').hidden = false;
      return st;
    } catch (_) { return null; }
  }

  function applySource() {
    if (srcMode() === 'local') {
      frame.src = '/client/';
    } else {
      frame.src = 'https://client.meshtastic.org/';
    }
  }

  document.querySelectorAll('input[name="csrc"]').forEach(r => r.addEventListener('change', applySource));

  $('#btnClientDeploy').addEventListener('click', async () => {
    const st0 = await refreshStatus();
    if (st0 && st0.deployed && !confirm('Локалният клиент вече е деплойнат. Пресваляне с нова версия?')) return;
    const el = $('#clientStatus');
    el.textContent = '⏳ деплой: свалям официалния клиент (GitHub, meshtastic/web)…';
    try {
      const r = await (await fetch('/api/client/deploy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
      if (r.ok) el.textContent = `✓ деплой завършен: ${r.files} файла${r.failed ? ' · неуспешни: ' + r.failed : ''}`;
      else el.textContent = 'Грешка: ' + (r.error || '?');
      if (r.ok && srcMode() === 'local') { frame.src = '/client/?t=' + Date.now(); }
    } catch (e) {
      el.textContent = 'Грешка: ' + e.message;
    }
    refreshStatus();
  });

  $('#btnClientNew').addEventListener('click', () => {
    window.open(srcMode() === 'local' ? '/client/' : 'https://client.meshtastic.org', '_blank');
  });

  // when the tab becomes active, load the chosen source
  document.querySelectorAll('#tabs .tab[data-tab]').forEach(b => {
    b.addEventListener('click', () => {
      if (b.dataset.tab === 'client') {
        refreshStatus();
        if (!frame.getAttribute('src') || frame.getAttribute('src') === 'about:blank') applySource();
      }
    });
  });

  refreshStatus();
})();
