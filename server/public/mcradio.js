/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/mcradio.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — settings of a MeshCore companion radio (tab „Настройки на радиото“, ◆ chips) */
'use strict';
(function () {
  const L = (b, e) => (localStorage.getItem('om-lang') || 'bg') === 'bg' ? b : e;
  const M = { link: null, info: null, busy: false };
  const BWS = [7.8, 10.4, 15.6, 20.8, 31.25, 41.7, 62.5, 125, 250, 500];
  const PRESETS = [
    ['eu_narrow', 'EU/UK Narrow — 869.618 · 62.5 · SF8 · CR8', 869.618, 62.5, 8, 8],
    ['eu_wide', 'EU 868 (стар) — 869.525 · 250 · SF11 · CR5', 869.525, 250, 11, 5]
  ];
  const box = () => document.getElementById('mcMain');

  async function op(name, extra) {
    const r = await fetch('/api/mc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ op: name, link: M.link }, extra || {})) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j.result;
  }
  function stat(t, cls) { const el = document.getElementById('mcStatus'); if (el) { el.textContent = t; el.className = 'rd-status ' + (cls || ''); } }
  async function run(label, fn) {
    if (M.busy) return;
    M.busy = true; stat(label + '…', 'wait');
    try { const r = await fn(); stat(label + ' ✓', 'ok'); return r; }
    catch (e) { stat(L('Грешка: ', 'Error: ') + e.message, 'err'); }
    finally { M.busy = false; }
  }
  const randKey = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };

  async function open(id) {
    M.link = id;
    const b = box(); if (!b) return;
    b.innerHTML = `<div class="rd-status" id="mcStatus">${L('Чета от радиото…', 'Reading from the radio…')}</div>`;
    try { M.info = await op('info'); render(); stat(L('Данните са от радиото', 'Data from the radio'), 'ok'); }
    catch (e) { b.innerHTML = `<div class="rd-status err" id="mcStatus">${esc(e.message)}</div>`; }
  }

  function render() {
    const i = M.info, sf = i.self || {}, dv = i.device || {};
    const opt = (v, cur, txt) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(txt != null ? txt : v)}</option>`;
    const chans = [];
    for (let k = 0; k < (i.maxChannels || 8); k++) chans.push(i.channels.find(c => c.index === k) || { index: k, name: '', secret: '' });
    box().innerHTML = `
      <div class="mc-head">
        <div><b class="mc-big">◆ ${esc(sf.name || '—')}</b> <span class="muted">${esc(dv.model || '')} · ${esc(dv.version || '')}${dv.build ? ' (' + esc(dv.build) + ')' : ''}</span></div>
        <div class="muted">${L('ключ', 'key')} ${esc((sf.key || '').slice(0, 16))}… · ${L('контакти', 'contacts')} ${i.contacts}${dv.maxContacts ? ' / ' + dv.maxContacts : ''}
          ${i.battery && i.battery.volt ? ' · ' + L('батерия', 'battery') + ' ' + i.battery.volt.toFixed(2) + ' V' : ''}${i.storage ? ' · ' + L('памет', 'storage') + ' ' + i.storage.usedKb + ' / ' + i.storage.totalKb + ' KB' : ''}${i.stats ? ' · ' + L('шумов под', 'noise floor') + ' ' + i.stats.noise + ' dBm · ' + L('ефир TX/RX', 'air TX/RX') + ' ' + Math.round(i.stats.txAir / 60) + ' / ' + Math.round(i.stats.rxAir / 60) + ' ' + L('мин', 'min') : ''}</div>
        <div class="rd-status" id="mcStatus">–</div>
      </div>
      <div class="mc-grid">
        <section class="mc-card"><h3>${L('Име и позиция', 'Name and position')}</h3>
          <label>${L('Име (вижда се в адверта)', 'Name (shown in the advert)')}<input class="input" id="mcName" maxlength="31" value="${esc(sf.name || '')}"></label>
          <div class="frow"><label>${L('Ширина', 'Latitude')}<input class="input" id="mcLat" type="number" step="0.000001" value="${sf.lat || ''}"></label>
          <label>${L('Дължина', 'Longitude')}<input class="input" id="mcLon" type="number" step="0.000001" value="${sf.lon || ''}"></label></div>
          <div class="frow"><button class="btn primary" id="mcSaveName">${L('Запиши името', 'Save name')}</button><button class="btn" id="mcSavePos">${L('Запиши позицията', 'Save position')}</button></div>
          <div class="frow"><button class="btn" id="mcAdv0">${L('Адверт zero-hop (само съседите)', 'Advert zero-hop (neighbours)')}</button><button class="btn" id="mcAdv1">${L('Адверт flood (през репитрите)', 'Advert flood (via repeaters)')}</button></div>
        </section>
        <section class="mc-card"><h3>${L('Радио', 'Radio')}</h3>
          <label>${L('Готови настройки', 'Presets')}<select class="input" id="mcPreset"><option value="">${L('— ръчно —', '— manual —')}</option>${PRESETS.map(p => opt(p[0], '', p[1])).join('')}</select></label>
          <div class="frow"><label>${L('Честота, MHz', 'Frequency, MHz')}<input class="input" id="mcFreq" type="number" step="0.001" value="${sf.freq || ''}"></label>
          <label>BW, kHz<select class="input" id="mcBw">${BWS.map(v => opt(v, sf.bw)).join('')}</select></label></div>
          <div class="frow"><label>SF<select class="input" id="mcSf">${[5, 6, 7, 8, 9, 10, 11, 12].map(v => opt(v, sf.sf)).join('')}</select></label>
          <label>CR<select class="input" id="mcCr">${[5, 6, 7, 8].map(v => opt(v, sf.cr, '4/' + v)).join('')}</select></label>
          <label>${L('Мощност, dBm', 'TX power, dBm')}<input class="input" id="mcTx" type="number" min="1" max="${sf.maxTx || 22}" value="${sf.txPower || ''}"></label></div>
          <div class="muted">${L('Всички радиа в мрежата трябва да са на същите честота, BW, SF и CR — иначе не се чуват. Максимум за това радио: ', 'Every radio in the mesh needs the same frequency, BW, SF and CR. Max for this radio: ')}${sf.maxTx || '?'} dBm.</div>
          <div class="frow"><button class="btn primary" id="mcSaveRadio">${L('Запиши радиото', 'Save radio')}</button><button class="btn" id="mcSaveTx">${L('Запиши мощността', 'Save power')}</button></div>
        </section>
        <section class="mc-card"><h3>${L('Контакти (карти)', 'Contacts (cards)')}</h3>
          <div class="frow"><button class="btn" id="mcMyCard">${L('Моята карта', 'My card')}</button><button class="btn" id="mcCopy" disabled>${L('Копирай', 'Copy')}</button></div>
          <textarea class="input mono" id="mcCard" rows="3" placeholder="meshcore://…"></textarea>
          <div class="frow"><button class="btn primary" id="mcImport">${L('Внеси картата като контакт', 'Import card as contact')}</button></div>
          <div class="muted">${L('Постави картата на друг нод (meshcore://…), за да го добавиш като контакт. „Моята карта“ я даваш на другите.', 'Paste another node’s card (meshcore://…) to add it. Give “My card” to others.')}</div>
        </section>
        <section class="mc-card"><h3>${L('Конфигурация във файл', 'Config file')}</h3>
          <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcWithKeys"> ${L('с ключовете на каналите', 'with channel keys')}</label>
          <div class="frow"><button class="btn" id="mcExport">${L('Свали (.json)', 'Download (.json)')}</button>
          <label class="btn" style="cursor:pointer">${L('Внеси от файл…', 'Import from file…')}<input type="file" id="mcFile" accept=".json,application/json" hidden></label></div>
          <div class="frow" style="flex-wrap:wrap;gap:6px 16px">
            <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcPName" checked> ${L('име', 'name')}</label>
            <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcPPos"> ${L('позиция', 'position')}</label>
            <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcPRadio"> ${L('радио и мощност', 'radio and power')}</label>
            <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcPCh" checked> ${L('канали (само тези с ключ)', 'channels (only with keys)')}</label></div>
          <h3 style="margin-top:14px">${L('Други параметри', 'Other parameters')}</h3>
          <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcManual" ${sf.manualAddContacts ? 'checked' : ''}> ${L('ръчно добавяне на контакти (новите адверти не влизат сами)', 'manual contact add (new adverts are not added by themselves)')}</label>
          <label class="chk" style="flex-direction:row"><input type="checkbox" id="mcAdvLoc" ${sf.advertLocPolicy ? 'checked' : ''}> ${L('позицията се праща в адверта', 'position is sent in the advert')}</label>
          <div class="frow">${[['mcTelB', 0, L('Телеметрия: основна', 'Telemetry: basic')], ['mcTelL', 2, L('позиция', 'location')], ['mcTelE', 4, L('сензори', 'environment')]].map(([id, sh, lab]) => `<label>${lab}<select class="input" id="${id}">${[[0, L('отказ', 'deny')], [1, L('по флаг на контакта', 'per contact flag')], [2, L('на всички', 'everyone')]].map(([v, tx]) => opt(v, ((sf.telemetryModes || 0) >> sh) & 3, tx)).join('')}</select></label>`).join('')}
            <label>Multi-ACK<select class="input" id="mcMulti">${[0, 1, 2].map(v => opt(v, sf.multiAcks || 0)).join('')}</select></label></div>
          <div class="frow"><button class="btn" id="mcSaveOther">${L('Запиши параметрите', 'Save parameters')}</button></div>
          <h3 style="margin-top:14px">${L('Радиото', 'The radio')}</h3>
          <div class="frow"><button class="btn danger" id="mcReboot">${L('Рестарт на радиото', 'Reboot the radio')}</button><button class="btn" id="mcReload">${L('Прочети пак', 'Read again')}</button></div>
        </section>
        <section class="mc-card wide"><h3>${L('Канали', 'Channels')}</h3>
          <div class="muted">${L('Ключът е 16 байта (32 hex знака). Слот 0 обикновено е Public с общия ключ. Празно име = изтрит канал.', 'The key is 16 bytes (32 hex). Slot 0 is usually Public with the shared key. Empty name = deleted.')}</div>
          <table class="mc-ch"><thead><tr><th>#</th><th>${L('Име', 'Name')}</th><th>${L('Ключ (hex)', 'Key (hex)')}</th><th></th></tr></thead><tbody>
          ${chans.map(c => `<tr data-ch="${c.index}"><td>${c.index}</td><td><input class="input" data-k="name" maxlength="31" value="${esc(c.name || '')}"></td>
            <td><input class="input mono" data-k="secret" type="password" maxlength="32" value="${esc(c.secret && /[1-9a-f]/.test(c.secret) ? c.secret : '')}" placeholder="${L('няма', 'none')}"></td>
            <td class="mc-chbtn"><button class="btn small" data-a="show" title="${L('покажи / скрий', 'show / hide')}">👁</button><button class="btn small" data-a="rand" title="${L('нов случаен ключ', 'new random key')}">🎲</button><button class="btn small primary" data-a="save">${L('Запиши', 'Save')}</button>${c.name ? `<button class="btn small danger" data-a="del">${L('Изтрий', 'Delete')}</button>` : ''}</td></tr>`).join('')}
          </tbody></table>
        </section>
      </div>`;
    wire();
  }

  function wire() {
    const $$ = (id) => document.getElementById(id);
    const upd = (r) => { if (r && r.self) { M.info = r; render(); stat(L('Записано ✓', 'Saved ✓'), 'ok'); } };
    $$('mcSaveName').onclick = () => run(L('Записвам името', 'Saving name'), () => op('setName', { name: $$('mcName').value })).then(upd);
    $$('mcSavePos').onclick = () => run(L('Записвам позицията', 'Saving position'), () => op('setPos', { lat: +$$('mcLat').value || 0, lon: +$$('mcLon').value || 0 })).then(upd);
    $$('mcAdv0').onclick = () => run(L('Адверт zero-hop', 'Advert zero-hop'), () => op('advert', { flood: false }));
    $$('mcAdv1').onclick = () => run(L('Адверт flood', 'Advert flood'), () => op('advert', { flood: true }));
    $$('mcPreset').onchange = () => { const p = PRESETS.find(x => x[0] === $$('mcPreset').value); if (!p) return; $$('mcFreq').value = p[2]; $$('mcBw').value = String(p[3]); $$('mcSf').value = String(p[4]); $$('mcCr').value = String(p[5]); };
    $$('mcSaveRadio').onclick = () => {
      if (!confirm(L('Смяна на радио параметрите — ако не съвпадат с мрежата, радиото спира да чува другите. Продължи?', 'Changing radio parameters — if they differ from the mesh, the radio stops hearing it. Continue?'))) return;
      run(L('Записвам радиото', 'Saving radio'), () => op('setRadio', { freq: +$$('mcFreq').value, bw: +$$('mcBw').value, sf: +$$('mcSf').value, cr: +$$('mcCr').value })).then(upd);
    };
    $$('mcSaveTx').onclick = () => run(L('Записвам мощността', 'Saving power'), () => op('setTxPower', { power: +$$('mcTx').value })).then(upd);
    box().querySelectorAll('tr[data-ch]').forEach(tr => {
      const idx = +tr.dataset.ch, nm = tr.querySelector('[data-k="name"]'), sc = tr.querySelector('[data-k="secret"]');
      tr.querySelector('[data-a="show"]').onclick = () => { sc.type = sc.type === 'password' ? 'text' : 'password'; };
      tr.querySelector('[data-a="rand"]').onclick = () => { sc.value = randKey(); sc.type = 'text'; };
      tr.querySelector('[data-a="save"]').onclick = () => run(L('Записвам канал ', 'Saving channel ') + idx, () => op('setChannel', { index: idx, name: nm.value, secret: sc.value })).then(upd);
      const d = tr.querySelector('[data-a="del"]');
      if (d) d.onclick = () => { if (confirm(L('Да изтрия ли канал ', 'Delete channel ') + idx + '?')) run(L('Трия канал ', 'Deleting channel ') + idx, () => op('setChannel', { index: idx, name: '' })).then(upd); };
    });
    $$('mcMyCard').onclick = () => run(L('Взимам картата', 'Getting the card'), () => op('exportSelf')).then(r => { if (r) { $$('mcCard').value = r.card; $$('mcCopy').disabled = false; } });
    $$('mcCopy').onclick = () => { try { navigator.clipboard.writeText($$('mcCard').value); stat(L('Копирано ✓', 'Copied ✓'), 'ok'); } catch (_) { $$('mcCard').select(); } };
    $$('mcImport').onclick = () => run(L('Внасям картата', 'Importing the card'), () => op('importCard', { card: $$('mcCard').value })).then(r => { if (r) stat(L('Контактът е внесен ✓ (контакти: ', 'Contact imported ✓ (contacts: ') + r.contacts + ')', 'ok'); });
    $$('mcExport').onclick = async () => {
      const r = await run(L('Подготвям файла', 'Preparing the file'), () => op('exportConfig', { withKeys: $$('mcWithKeys').checked }));
      if (!r) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
      a.download = 'meshcore-' + (r.name || 'radio').replace(/[^\w.-]+/g, '_') + '.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    $$('mcFile').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      let data; try { data = JSON.parse(await f.text()); } catch (_) { stat(L('Файлът не е JSON', 'Not a JSON file'), 'err'); return; }
      const parts = { name: $$('mcPName').checked, pos: $$('mcPPos').checked, radio: $$('mcPRadio').checked, channels: $$('mcPCh').checked };
      if (!confirm(L('Да внеса ли избраните части от „', 'Import the selected parts of “') + f.name + L('“ в радиото?', '” into the radio?'))) return;
      const r = await run(L('Внасям', 'Importing'), () => op('importConfig', { data, parts }));
      if (r) { stat(L('Внесено: ', 'Imported: ') + (r.done.join(', ') || '—') + (r.failed.length ? L(' · неуспешно: ', ' · failed: ') + r.failed.join('; ') : ''), r.failed.length ? 'warn' : 'ok'); M.info = await op('info'); render(); }
    };
    $$('mcSaveOther').onclick = () => run(L('Записвам параметрите', 'Saving parameters'), () => op('setOther', { manualAdd: $$('mcManual').checked, advertLoc: $$('mcAdvLoc').checked, telBase: +$$('mcTelB').value, telLoc: +$$('mcTelL').value, telEnv: +$$('mcTelE').value, multiAcks: +$$('mcMulti').value })).then(upd);
    $$('mcReboot').onclick = () => { if (confirm(L('Рестарт на MeshCore радиото?', 'Reboot the MeshCore radio?'))) run(L('Рестарт', 'Reboot'), () => op('reboot')); };
    $$('mcReload').onclick = () => open(M.link);
  }

  window.__mcRadio = { open, link: () => M.link };
})();
