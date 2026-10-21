/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/backup.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — backup / restore of the whole installation (Settings window) */
'use strict';
function buildBackupBlock() {
  const body = document.querySelector('#modalSettings .modalbody');
  if (!body) return;
  const L = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const sec = document.createElement('div');
  sec.className = 'set-backup';
  sec.innerHTML = `<h3>${L('Архив и възстановяване', 'Backup & restore')}</h3>
    <div class="muted">${L('Архивът съдържа настройките, радиата, групите, паролата (хеш), цялата история (база) и конфигурацията на свързаните радиа.', 'The backup holds settings, radios, groups, password hash, the whole history database and the radio configs.')}</div>
    <div class="frow">
      <a class="btn small primary" id="bkDown" href="/api/backup" download>${L('Свали архив (.zip)', 'Download backup (.zip)')}</a>
      <label class="btn small" style="flex-direction:row;cursor:pointer">${L('Възстанови от архив…', 'Restore from backup…')}<input type="file" id="bkFile" accept=".zip,application/zip" hidden></label>
    </div>
    <div class="muted" id="bkStat"></div>`;
  const about = [...body.querySelectorAll('h3')].find(h => h.getAttribute('data-i18n') === 's_about');
  body.insertBefore(sec, about || null);
  const st = (t, bad) => { const el = sec.querySelector('#bkStat'); el.textContent = t; el.style.color = bad ? 'var(--danger)' : ''; };
  sec.querySelector('#bkFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (!confirm(L('Възстанови „' + f.name + '“? Текущите данни ще бъдат заменени (пазят се в папка _before-restore).', 'Restore “' + f.name + '”? Current data will be replaced (kept in _before-restore).'))) return;
    st(L('Качвам…', 'Uploading…'));
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    const r = await fetch('/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: btoa(bin) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return st(L('Грешка: ', 'Error: ') + (j.error || r.status), true);
    st(j.autoRestart
      ? L('Архивът (v' + j.version + ') е приет — MeshEye се рестартира сам. Обнови страницата след 10 секунди.', 'Accepted — MeshEye restarts by itself. Reload in 10 s.')
      : L('Архивът (v' + j.version + ', ' + (j.created || '').slice(0, 16).replace('T', ' ') + ') е приет. Рестартирай MeshEye (СТОП-ОКОТО.bat, после СТАРТ-ОКОТО.bat) — тогава се прилага.', 'Accepted. Restart MeshEye to apply it.'));
  });
}
buildBackupBlock();
document.getElementById('btnLang').addEventListener('click', () => { const o = document.querySelector('.set-backup'); if (o) o.remove(); buildBackupBlock(); });
