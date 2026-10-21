/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/radio.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — full radio settings (everything the official Meshtastic clients can edit).
   Forms are generated from /api/radio/schema (reflection of the .proto files); values come from
   /api/radio (config dump at connect + admin answers). Saving sends one complete section. */
'use strict';

(function () {
  const root = $('#tab-radio');
  if (!root) return;

  const L = (bg, en) => lang === 'bg' ? bg : en;
  const SEC = {
    owner: ['Потребител (име)', 'User (name)'], channels: ['Канали', 'Channels'], system: ['Система и действия', 'System & actions'],
    device: ['Устройство', 'Device'], position: ['Позиция (GPS)', 'Position (GPS)'], power: ['Захранване', 'Power'],
    network: ['Мрежа (WiFi / Ethernet)', 'Network (WiFi / Ethernet)'], display: ['Дисплей', 'Display'], lora: ['LoRa (радио)', 'LoRa (radio)'],
    bluetooth: ['Bluetooth', 'Bluetooth'], security: ['Сигурност (ключове)', 'Security (keys)'],
    mqtt: ['MQTT', 'MQTT'], serial: ['Сериен модул', 'Serial module'], externalNotification: ['Външно известяване', 'External notification'],
    storeForward: ['Store & Forward', 'Store & Forward'], rangeTest: ['Тест на обхвата', 'Range test'], telemetry: ['Телеметрия', 'Telemetry'],
    cannedMessage: ['Готови съобщения', 'Canned messages'], audio: ['Аудио', 'Audio'], remoteHardware: ['Отдалечен хардуер (GPIO)', 'Remote hardware'],
    neighborInfo: ['Информация за съседи', 'Neighbor info'], ambientLighting: ['Осветление (LED)', 'Ambient lighting'],
    detectionSensor: ['Сензор за засичане', 'Detection sensor'], paxcounter: ['Брояч на хора (Pax)', 'Paxcounter'],
    statusmessage: ['Статус съобщение', 'Status message'], trafficManagement: ['Управление на трафика', 'Traffic management'], tak: ['TAK', 'TAK'], meshBeacon: ['Mesh маяк', 'Mesh beacon']
  };
  // Bulgarian labels (key "section.field" or plain "field"); everything else falls back to the .proto label
  const FBG = {
    enabled: 'Включен', 'device.role': 'Роля', 'device.serialEnabled': 'Сериен конзолен порт', 'device.buttonGpio': 'GPIO на бутона', 'device.buzzerGpio': 'GPIO на зумера',
    'device.rebroadcastMode': 'Режим на препредаване', 'device.nodeInfoBroadcastSecs': 'Излъчване на NodeInfo', 'device.doubleTapAsButtonPress': 'Двойно почукване = бутон',
    'device.isManaged': 'Управляван (само отдалечено)', 'device.disableTripleClick': 'Без троен клик', 'device.tzdef': 'Часова зона (POSIX)', 'device.ledHeartbeatDisabled': 'Без мигане на LED', 'device.buzzerMode': 'Режим на зумера',
    'position.positionBroadcastSecs': 'Излъчване на позиция', 'position.positionBroadcastSmartEnabled': 'Умно излъчване', 'position.fixedPosition': 'Фиксирана позиция',
    'position.gpsUpdateInterval': 'Обновяване на GPS', 'position.positionFlags': 'Полета в позицията', 'position.rxGpio': 'GPS RX GPIO', 'position.txGpio': 'GPS TX GPIO',
    'position.broadcastSmartMinimumDistance': 'Умно: мин. разстояние', 'position.broadcastSmartMinimumIntervalSecs': 'Умно: мин. интервал', 'position.gpsEnGpio': 'GPIO за GPS', 'position.gpsMode': 'Режим на GPS',
    'power.isPowerSaving': 'Пестене на енергия', 'power.onBatteryShutdownAfterSecs': 'Изключване на батерия след', 'power.adcMultiplierOverride': 'Корекция на ADC множителя',
    'power.waitBluetoothSecs': 'Изчакване на Bluetooth', 'power.sdsSecs': 'Супер дълбок сън', 'power.lsSecs': 'Лек сън', 'power.minWakeSecs': 'Мин. време буден', 'power.deviceBatteryInaAddress': 'INA адрес на батерията',
    'network.wifiEnabled': 'WiFi включен', 'network.wifiSsid': 'WiFi мрежа (SSID)', 'network.wifiPsk': 'WiFi парола', 'network.ntpServer': 'NTP сървър', 'network.ethEnabled': 'Ethernet включен',
    'network.addressMode': 'IP режим', 'network.ipv4Config': 'Статичен IPv4', 'network.rsyslogServer': 'Rsyslog сървър', 'network.enabledProtocols': 'Протоколи', 'network.ipv6Enabled': 'IPv6',
    ip: 'IP адрес', gateway: 'Шлюз', subnet: 'Маска', dns: 'DNS',
    'display.screenOnSecs': 'Екранът свети', 'display.autoScreenCarouselSecs': 'Смяна на екраните', 'display.flipScreen': 'Обърни екрана', 'display.units': 'Мерни единици', 'display.oled': 'Тип OLED',
    'display.displaymode': 'Режим на дисплея', 'display.headingBold': 'Удебелено заглавие', 'display.wakeOnTapOrMotion': 'Събуждане при почукване', 'display.compassOrientation': 'Ориентация на компаса', 'display.use12hClock': '12-часов формат', 'display.gpsFormat': 'Формат на координатите',
    'lora.usePreset': 'Използвай пресет', 'lora.modemPreset': 'Пресет на модема', 'lora.bandwidth': 'Честотна лента', 'lora.region': 'Регион', 'lora.hopLimit': 'Брой скокове (hop limit)',
    'lora.txEnabled': 'Предаването е включено', 'lora.txPower': 'Мощност', 'lora.channelNum': 'Честотен слот', 'lora.overrideDutyCycle': 'Без ограничение на duty cycle', 'lora.sx126xRxBoostedGain': 'Усилен приемник (SX126x)',
    'lora.overrideFrequency': 'Ръчна честота', 'lora.paFanDisabled': 'Без вентилатор на PA', 'lora.ignoreIncoming': 'Игнорирани нодове', 'lora.ignoreMqtt': 'Игнорирай пакети от MQTT', 'lora.configOkToMqtt': 'Разреши препращане към MQTT', 'lora.frequencyOffset': 'Отместване на честотата',
    'bluetooth.mode': 'Режим на сдвояване', 'bluetooth.fixedPin': 'Фиксиран PIN',
    'security.publicKey': 'Публичен ключ', 'security.privateKey': 'Частен ключ', 'security.adminKey': 'Админ ключове (по един на ред)', 'security.isManaged': 'Управляван (само отдалечено)',
    'security.serialEnabled': 'Сериен конзолен порт', 'security.debugLogApiEnabled': 'Debug лог през API', 'security.adminChannelEnabled': 'Стар админ канал',
    'mqtt.address': 'Сървър', 'mqtt.username': 'Потребител', 'mqtt.password': 'Парола', 'mqtt.encryptionEnabled': 'Криптирани пакети', 'mqtt.jsonEnabled': 'JSON', 'mqtt.tlsEnabled': 'TLS',
    'mqtt.root': 'Основна тема (root topic)', 'mqtt.proxyToClientEnabled': 'През клиента (прокси)', 'mqtt.mapReportingEnabled': 'Отчет към картата', 'mqtt.mapReportSettings': 'Настройки на отчета',
    'telemetry.deviceUpdateInterval': 'Телеметрия на устройството', 'telemetry.environmentUpdateInterval': 'Сензори на средата — интервал', 'telemetry.environmentMeasurementEnabled': 'Сензори на средата',
    'telemetry.environmentScreenEnabled': 'Сензорите на екрана', 'telemetry.environmentDisplayFahrenheit': 'Фаренхайт', 'telemetry.airQualityEnabled': 'Качество на въздуха', 'telemetry.airQualityInterval': 'Качество на въздуха — интервал',
    'telemetry.powerMeasurementEnabled': 'Измерване на захранването', 'telemetry.powerUpdateInterval': 'Захранване — интервал', 'telemetry.powerScreenEnabled': 'Захранването на екрана', 'telemetry.deviceTelemetryEnabled': 'Изпращай телеметрия на устройството',
    'neighborInfo.updateInterval': 'Интервал', 'neighborInfo.transmitOverLora': 'Изпращай по LoRa', 'rangeTest.sender': 'Изпращач (интервал, 0 = изкл.)', 'rangeTest.save': 'Запис в CSV',
    'storeForward.heartbeat': 'Heartbeat', 'storeForward.records': 'Брой записи', 'storeForward.historyReturnMax': 'Макс. върнати съобщения', 'storeForward.historyReturnWindow': 'Прозорец на историята', 'storeForward.isServer': 'Сървър',
    'serial.echo': 'Ехо', 'serial.rxd': 'RX GPIO', 'serial.txd': 'TX GPIO', 'serial.baud': 'Скорост', 'serial.timeout': 'Таймаут', 'serial.mode': 'Режим', 'serial.overrideConsoleSerialPort': 'Замени конзолния порт',
    'owner.longName': 'Дълго име', 'owner.shortName': 'Кратко име (до 4 знака)', 'owner.isLicensed': 'Радиолюбител с лиценз (изключва криптирането!)', 'owner.isUnmessagable': 'Не приема лични съобщения',
    'ch.name': 'Име (до 11 знака)', 'ch.psk': 'Ключ PSK (base64)', 'ch.uplinkEnabled': 'MQTT нагоре', 'ch.downlinkEnabled': 'MQTT надолу', 'ch.positionPrecision': 'Точност на позицията', 'ch.isMuted': 'Заглушен'
  };
  const CONFIRM = { 'lora': ['region', 'Смяната на региона променя честотите. За България: EU_868 или EU_433. Продължи?', 'Changing the region changes the frequencies. Continue?'], 'security': [null, 'Промяна на ключовете за сигурност — грешен ключ може да спре админ достъпа. Продължи?', 'Changing security keys may lock out admin access. Continue?'] };

  const R = { link: null, schema: null, cfg: null, sec: 'owner', edit: null, dirty: new Set(), busy: false, info: null };
  try { const s = localStorage.getItem('om-radio-sec'); if (s) R.sec = s; } catch (_) {}
  const clone = (o) => JSON.parse(JSON.stringify(o == null ? {} : o));
  const human = (n) => n.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());

  async function api(u) { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
  async function admin(op, extra) {
    const r = await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, link: R.link, ...(extra || {}) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j.result;
  }
  function stat(t, cls) { const el = $('#rdStatus'); if (el) { el.textContent = t; el.className = 'rd-status ' + (cls || ''); } }

  /* ---------- loading ---------- */
  function readyLinks() { return ((S.snap && S.snap.links) || []).filter(l => l.kind !== 'meshcore'); }
  async function load(refreshFromRadio) {
    if (!R.schema) { try { R.schema = await api('/api/radio/schema'); } catch (e) { stat(L('Схемата не се зареди: ', 'Schema failed: ') + e.message, 'err'); return; } }
    const ls = readyLinks();
    if (!ls.length && !R.mcLink) { const mc = ((S.snap && S.snap.links) || []).find(l => l.kind === 'meshcore'); if (mc) { showMc(mc.id); return; } }
    if (R.mcLink) { renderLinks(); return; }
    if (!R.link || !ls.some(l => l.id === R.link)) R.link = (ls.find(l => l.id === (S.snap && S.snap.activeLink) && l.ready) || ls.find(l => l.ready) || ls[0] || {}).id || 'A';
    renderLinks();
    try { R.info = await api('/api/radio?link=' + encodeURIComponent(R.link)); } catch (e) { stat(e.message, 'err'); return; }
    R.cfg = R.info.cfg;
    if (refreshFromRadio || (R.info.ready && !Object.keys(R.cfg.config || {}).length)) {
      if (!R.info.ready) { stat(L('Радиото не е свързано.', 'Radio not connected.'), 'err'); }
      else {
        R.busy = true; renderNav(); stat(L('Чета всички настройки от радиото… (до минута)', 'Reading every setting from the radio… (up to a minute)'), 'wait');
        try {
          const res = await admin('refreshAll');
          R.info = await api('/api/radio?link=' + encodeURIComponent(R.link)); R.cfg = R.info.cfg;
          stat(L('Прочетени ', 'Read ') + res.ok.length + L(' части', ' parts') + (res.failed.length ? L(' · без отговор: ', ' · no answer: ') + res.failed.join(', ') : ' ✓'), res.failed.length ? 'warn' : 'ok');
        } catch (e) { stat(L('Грешка: ', 'Error: ') + e.message, 'err'); }
        R.busy = false;
      }
    } else if (R.info.ready) {
      stat(L('Данните са от радиото', 'Data from the radio') + (R.cfg.updated ? ' · ' + new Date(R.cfg.updated * 1000).toLocaleTimeString() : ''), 'ok');
    } else stat(L('Радиото не е свързано — показвам последните прочетени стойности (ако има).', 'Radio not connected — showing last values (if any).'), 'warn');
    pickSection(R.sec, true);
  }

  // a MeshCore radio replaces the Meshtastic form with its own panel (mcradio.js)
  function showMc(id) {
    R.mcLink = id || null;
    const main = document.querySelector('#tab-radio .rd-main'), mc = $('#mcMain'), rf = $('#rdRefresh'), info = $('#rdInfo'), st = $('#rdStatus');
    const vis = (el, on) => { if (el) { el.hidden = !on; el.style.display = on ? '' : 'none'; } };
    vis(main, !id); vis(mc, !!id); vis(rf, !id); vis(info, !id); vis(st, !id);
    renderLinks();
    if (id && window.__mcRadio) window.__mcRadio.open(id);
  }

  /* ---------- top: radio chips + info ---------- */
  function renderLinks() {
    const ls = readyLinks();
    const mcs = ((S.snap && S.snap.links) || []).filter(l => l.kind === 'meshcore');
    const mcOpen = !!(window.__mcRadio && R.mcLink);
    $('#rdLinks').innerHTML = (ls.length || mcs.length) ? ls.map(l => `<button class="btn ${l.id === R.link && !mcOpen ? 'primary' : ''}" data-rdlink="${l.id}"><b>${esc(l.id)}</b> · ${esc(l.node ? (l.node.name || l.node.short || '') : L('няма', 'none'))} <span class="dot ${l.ready ? 'on' : ''}"></span></button>`).join('')
      + mcs.map(l => `<button class="btn mcchip ${R.mcLink === l.id ? 'primary' : ''}" data-mclink="${l.id}"><b>◆${esc(l.id)}</b> · ${esc(l.node ? (l.node.name || '') : L('няма', 'none'))} <span class="dot ${l.ready ? 'on' : ''}"></span></button>`).join('')
      : `<span class="muted">${L('Няма добавени радиа — „Свържи“ горе.', 'No radios — use Connect.')}</span>`;
    $('#rdLinks').querySelectorAll('[data-rdlink]').forEach(b => b.addEventListener('click', () => { if (R.dirty.size && !confirm(L('Има незаписани промени. Отказ от тях?', 'Discard unsaved changes?'))) return; R.link = b.dataset.rdlink; showMc(null); load(false); }));
    $('#rdLinks').querySelectorAll('[data-mclink]').forEach(b => b.addEventListener('click', () => showMc(b.dataset.mclink)));
    const c = R.cfg, md = c && c.metadata;
    const hw = md && md.hwModel != null && S.snap && S.snap.enums ? '' : '';
    $('#rdInfo').innerHTML = c ? [
      c.owner && c.owner.longName ? `<b>${esc(c.owner.longName)}</b>${c.owner.shortName ? ' (' + esc(c.owner.shortName) + ')' : ''}` : '',
      c.myNodeNum ? '!' + (c.myNodeNum >>> 0).toString(16) : '',
      c.firmware ? L('фърмуер ', 'firmware ') + esc(c.firmware) : '',
      md && md.hasWifi ? 'WiFi' : '', md && md.hasBluetooth ? 'BT' : '', md && md.hasEthernet ? 'ETH' : '', hw
    ].filter(Boolean).join(' · ') : '';
  }

  /* ---------- left navigation ---------- */
  function secList() {
    const s = R.schema; if (!s) return [];
    const have = (k, n) => R.cfg && R.cfg[k] && R.cfg[k][n] != null;
    return [
      { g: L('Основни', 'Basics'), items: [['owner', 'x'], ['channels', 'x'], ['system', 'x']] },
      { g: L('Настройки на радиото', 'Radio config'), items: s.config.filter(c => !c.hidden).map(c => [c.name, 'config', have('config', c.name)]) },
      { g: L('Модули', 'Modules'), items: s.moduleConfig.map(c => [c.name, 'moduleConfig', have('moduleConfig', c.name)]) }
    ];
  }
  function renderNav() {
    $('#rdNav').innerHTML = secList().map(g => `<div class="rd-g">${esc(g.g)}</div>` + g.items.map(([n, k, has]) =>
      `<button class="rd-item ${n === R.sec ? 'active' : ''} ${k !== 'x' && !has ? 'missing' : ''}" data-sec="${n}" ${R.busy ? 'disabled' : ''}>${esc(L(...(SEC[n] || [human(n), human(n)])))}${k !== 'x' && !has ? `<span class="rd-tag">${L('няма данни', 'no data')}</span>` : ''}</button>`).join('')).join('');
    $('#rdNav').querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => pickSection(b.dataset.sec)));
  }
  function secKind(n) { if (!R.schema) return null; if (R.schema.config.some(c => c.name === n)) return 'config'; if (R.schema.moduleConfig.some(c => c.name === n)) return 'moduleConfig'; return 'x'; }
  function pickSection(n, force) {
    if (!force && n !== R.sec && R.dirty.size && !confirm(L('Има незаписани промени. Отказ от тях?', 'Discard unsaved changes?'))) return;
    R.sec = n; try { localStorage.setItem('om-radio-sec', n); } catch (_) {}
    R.dirty.clear();
    renderNav(); renderLinks(); renderForm();
  }

  /* ---------- value helpers ---------- */
  function defOf(f) {
    if (f.repeated) return [];
    return f.kind === 'bool' ? false : f.kind === 'string' || f.kind === 'bytes' ? '' : f.kind === 'message' ? {} : 0;
  }
  const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
  function setP(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null || typeof a[ks[i]] !== 'object') a[ks[i]] = {}; a = a[ks[i]]; } a[ks[ks.length - 1]] = v; }
  const ipStr = (n) => { n = n >>> 0; return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255].join('.'); };
  const ipNum = (s) => { const p = String(s).trim().split('.').map(Number); if (p.length !== 4 || p.some(x => !(x >= 0 && x <= 255))) return null; return ((p[3] << 24) | (p[2] << 16) | (p[1] << 8) | p[0]) >>> 0; };
  const b64len = (s) => { try { return s ? atob(s).length : 0; } catch (_) { return -1; } };

  /* ---------- generic field renderer ---------- */
  function labelOf(sec, f) { return FBG[sec + '.' + f.name] || FBG[f.name] || f.label || human(f.name); }
  function fieldHtml(sec, f, path, val, inIp) {
    if (f.deprecated) return '';
    const id = 'rdf_' + path.replace(/\./g, '_');
    const lab = lang === 'bg' ? labelOf(sec, f) : (f.label || human(f.name));
    const eng = lang === 'bg' && (f.label || human(f.name)) !== lab ? `<span class="rd-en">${esc(f.label || human(f.name))}</span>` : '';
    const tags = (f.unit ? `<span class="rd-unit">${esc(f.unit)}</span>` : '') + (f.diyOnly ? '<span class="rd-tag">DIY</span>' : '') + (f.adminOnly ? '<span class="rd-tag">admin</span>' : '');
    const desc = f.desc ? `<div class="rd-desc" title="${esc(f.desc)}">${esc(f.desc.length > 220 ? f.desc.slice(0, 220) + '…' : f.desc)}</div>` : '';
    const v = val === undefined ? defOf(f) : val;
    let ctl = '';
    const bits = R.schema.bitfields[sec + '.' + f.name];
    if (f.kind === 'message' && !f.repeated) {
      const isIp = f.name === 'ipv4Config';
      return `<fieldset class="rd-fs"><legend>${esc(lab)} ${eng}</legend>${desc}<div class="rd-grid">${(f.fields || []).map(sf => fieldHtml(sec, sf, path + '.' + sf.name, (v || {})[sf.name], isIp)).join('')}</div></fieldset>`;
    } else if (bits) {
      ctl = `<div class="rd-bits">${bits.map(b => `<label class="chk"><input type="checkbox" data-bit="${b.v}" data-path="${path}" data-k="bits" ${((v >>> 0) & b.v) ? 'checked' : ''}> ${esc(b.label || b.n)}</label>`).join('')}</div>`;
    } else if (f.repeated) {
      const lines = (v || []).map(x => f.kind === 'enum' ? ((f.values.find(e => e.v === x) || {}).n || x) : f.kind === 'int' && f.ptype === 'fixed32' ? '!' + (x >>> 0).toString(16) : x).join('\n');
      ctl = `<textarea class="input rd-ta" id="${id}" data-path="${path}" data-k="rep" data-kind="${f.kind}" data-ptype="${f.ptype || ''}" rows="3" placeholder="${L('по един на ред', 'one per line')}">${esc(lines)}</textarea>`;
    } else if (f.kind === 'bool') {
      ctl = `<label class="rd-switch"><input type="checkbox" id="${id}" data-path="${path}" data-k="bool" ${v ? 'checked' : ''}><span>${v ? L('Да', 'Yes') : L('Не', 'No')}</span></label>`;
    } else if (f.kind === 'enum') {
      ctl = `<select class="input" id="${id}" data-path="${path}" data-k="enum">${f.values.map(e => `<option value="${e.v}" ${e.v === (v | 0) ? 'selected' : ''} title="${esc(e.desc || '')}">${esc(e.n)}${e.label && e.label.toUpperCase().replace(/[^A-Z0-9]/g, '') !== e.n.replace(/_/g, '') ? ' — ' + esc(e.label) : ''}</option>`).join('')}${f.values.some(e => e.v === (v | 0)) ? '' : `<option value="${v | 0}" selected>${v | 0}</option>`}</select>`;
    } else if (inIp && f.kind === 'int') {
      ctl = `<input class="input" id="${id}" data-path="${path}" data-k="ip" value="${esc(ipStr(v))}" placeholder="192.168.1.10">`;
    } else if (f.kind === 'int' || f.kind === 'float') {
      ctl = `<input class="input" type="number" id="${id}" data-path="${path}" data-k="${f.kind}" value="${esc(v)}" ${f.min != null ? 'min="' + f.min + '"' : ''} ${f.max != null ? 'max="' + f.max + '"' : ''} step="${f.kind === 'float' ? 'any' : '1'}">`;
    } else if (f.kind === 'bytes') {
      const secret = f.secret;
      ctl = `<div class="rd-row"><input class="input mono" id="${id}" type="${secret ? 'password' : 'text'}" data-path="${path}" data-k="bytes" value="${esc(v)}" placeholder="base64">${secret ? `<button class="btn small" data-show="${id}">${L('Покажи', 'Show')}</button>` : ''}</div>`;
    } else {
      ctl = `<div class="rd-row"><input class="input" id="${id}" type="${f.secret ? 'password' : 'text'}" data-path="${path}" data-k="str" value="${esc(v)}">${f.secret ? `<button class="btn small" data-show="${id}">${L('Покажи', 'Show')}</button>` : ''}</div>`;
    }
    return `<div class="rd-field ${f.kind === 'bool' ? 'is-bool' : ''}" data-fpath="${path}"><label for="${id}" class="rd-lab">${esc(lab)} ${tags}</label>${eng}${ctl}${desc}</div>`;
  }

  function readCtl(el, cur) {
    const k = el.dataset.k;
    if (k === 'bool') return el.checked;
    if (k === 'enum') return +el.value;
    if (k === 'int') return el.value === '' ? 0 : Math.trunc(+el.value);
    if (k === 'float') return el.value === '' ? 0 : +el.value;
    if (k === 'ip') { const n = ipNum(el.value); if (n == null) throw new Error(L('Невалиден IP адрес: ', 'Invalid IP: ') + el.value); return n; }
    if (k === 'bits') { const bit = +el.dataset.bit; return el.checked ? ((cur >>> 0) | bit) >>> 0 : ((cur >>> 0) & ~bit) >>> 0; }
    if (k === 'rep') {
      const lines = el.value.split('\n').map(x => x.trim()).filter(Boolean);
      if (el.dataset.kind === 'int') return lines.map(x => x.startsWith('!') ? parseInt(x.slice(1), 16) >>> 0 : +x).filter(x => !isNaN(x));
      if (el.dataset.kind === 'bool') return lines.map(x => /^(1|true|да|yes)$/i.test(x));
      return lines;
    }
    return el.value;
  }

  /* ---------- section form ---------- */
  function renderForm() {
    const box = $('#rdForm');
    if (!R.schema || !R.cfg) { box.innerHTML = `<div class="empty">${L('Зареждам…', 'Loading…')}</div>`; return; }
    const n = R.sec, kind = secKind(n);
    const title = L(...(SEC[n] || [human(n), human(n)]));
    let body = '', desc = '', foot = '';
    if (kind === 'config' || kind === 'moduleConfig') {
      const sc = R.schema[kind].find(c => c.name === n);
      R.edit = clone(R.cfg[kind][n]);
      const missing = R.cfg[kind][n] == null;
      desc = (missing ? `<div class="rd-warn">${L('Радиото не е изпратило тази секция (стар фърмуер или не е прочетена). Натисни „Прочети всичко от радиото“. Ако пак липсва — фърмуерът не я поддържа.', 'The radio did not send this section. Press “Read everything”. If it is still missing, the firmware does not support it.')}</div>` : '') + (sc.desc && !/^\w+ (module )?config$/i.test(sc.desc) ? `<div class="rd-desc big">${esc(sc.desc)}</div>` : '');
      body = `<div class="rd-grid">${sc.fields.map(f => fieldHtml(n, f, f.name, R.edit[f.name])).join('')}</div>`;
      if (n === 'cannedMessage') body += `<fieldset class="rd-fs"><legend>${L('Текстове на готовите съобщения (разделени с |)', 'Canned message texts (separated by |)')}</legend><div class="rd-row"><input class="input" id="rdCanned" maxlength="200" value="${esc(R.cfg.canned || '')}" placeholder="${L('Здравей|ОК|Връщам се', 'Hi|OK|On my way')}"><button class="btn primary" id="rdCannedSave">${L('Запиши текстовете', 'Save texts')}</button></div></fieldset>`;
      foot = `<button class="btn primary" id="rdSave" disabled>${L('Запиши секцията в радиото', 'Save section to radio')}</button><button class="btn" id="rdUndo" disabled>${L('Отмени промените', 'Undo changes')}</button><span class="muted" id="rdDirty"></span>`;
    } else if (n === 'owner') {
      R.edit = clone(R.cfg.owner || {});
      const uf = (R.schema.user || []).filter(f => ['longName', 'shortName', 'isLicensed', 'isUnmessagable'].includes(f.name));
      body = `<div class="rd-grid">${uf.map(f => fieldHtml('owner', f, f.name, R.edit[f.name])).join('')}</div>` +
        `<div class="rd-desc big">${L('Кратко име до 4 знака, дълго до 39. „Радиолюбител“ изключва криптирането и показва позивната — само ако имаш лиценз.', 'Short name up to 4 chars, long up to 39. “Licensed” disables encryption.')}</div>`;
      foot = `<button class="btn primary" id="rdSave" disabled>${L('Запиши името в радиото', 'Save to radio')}</button><button class="btn" id="rdUndo" disabled>${L('Отмени промените', 'Undo changes')}</button><span class="muted" id="rdDirty"></span>`;
    } else if (n === 'channels') {
      body = channelsHtml();
    } else if (n === 'system') {
      body = systemHtml();
    }
    box.innerHTML = `<div class="rd-head"><h2>${esc(title)}</h2>${R.info && R.info.link ? `<span class="badge">${L('радио', 'radio')} ${esc(R.link)}</span>` : ''}</div>${desc}<div class="rd-body">${body}</div>${foot ? `<div class="rd-foot">${foot}</div>` : ''}`;
    bindForm(kind);
  }

  function markDirty(path, on) {
    if (on) R.dirty.add(path); else R.dirty.delete(path);
    const f = $('#rdForm').querySelector(`[data-fpath="${CSS.escape(path)}"]`); if (f) f.classList.toggle('dirty', on);
    const s = $('#rdSave'), u = $('#rdUndo'), d = $('#rdDirty');
    if (s) s.disabled = !R.dirty.size || !R.info || !R.info.ready; if (u) u.disabled = !R.dirty.size;
    if (d) d.textContent = R.dirty.size ? L('Променени полета: ', 'Changed fields: ') + R.dirty.size : '';
  }

  function bindForm(kind) {
    const box = $('#rdForm');
    const orig = kind === 'config' || kind === 'moduleConfig' ? clone(R.cfg[kind][R.sec]) : R.sec === 'owner' ? clone(R.cfg.owner || {}) : null;
    box.querySelectorAll('[data-path]').forEach(el => {
      const ev = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        try {
          const p = el.dataset.path;
          const v = readCtl(el, getP(R.edit, p));
          setP(R.edit, p, v);
          if (el.dataset.k === 'bool') { const sp = el.parentElement.querySelector('span'); if (sp) sp.textContent = v ? L('Да', 'Yes') : L('Не', 'No'); }
          const ov = getP(orig, p);
          markDirty(p, JSON.stringify(v) !== JSON.stringify(ov === undefined ? (typeof v === 'boolean' ? false : typeof v === 'number' ? 0 : Array.isArray(v) ? [] : '') : ov));
          el.classList.remove('bad');
        } catch (e) { el.classList.add('bad'); stat(e.message, 'err'); }
      });
    });
    box.querySelectorAll('[data-show]').forEach(b => b.addEventListener('click', () => { const i = $('#' + b.dataset.show); i.type = i.type === 'password' ? 'text' : 'password'; }));
    const undo = $('#rdUndo'); if (undo) undo.addEventListener('click', () => { R.dirty.clear(); renderForm(); });
    const save = $('#rdSave'); if (save) save.addEventListener('click', () => saveSection(kind));
    const cs = $('#rdCannedSave'); if (cs) cs.addEventListener('click', async () => {
      try { await admin('setCanned', { a: $('#rdCanned').value }); R.cfg.canned = $('#rdCanned').value; stat(L('Текстовете са изпратени ✓', 'Texts sent ✓'), 'ok'); } catch (e) { stat(L('Грешка: ', 'Error: ') + e.message, 'err'); }
    });
    if (R.sec === 'channels') bindChannels();
    if (R.sec === 'system') bindSystem();
  }

  async function saveSection(kind) {
    if (!R.dirty.size) return;
    if (box().querySelector('.bad')) return stat(L('Има невалидни полета (в червено).', 'Some fields are invalid (red).'), 'err');
    const n = R.sec;
    try {
      if (kind === 'config' || kind === 'moduleConfig') {
        const c = CONFIRM[n];
        if (c && (!c[0] || R.dirty.has(c[0])) && !confirm(L(c[1], c[2]))) return;
        if (n === 'lora' && R.dirty.has('txEnabled') && !R.edit.txEnabled && !confirm(L('Изключваш предаването — радиото няма да праща нищо. Сигурен ли си?', 'You are disabling TX. Sure?'))) return;
        stat(L('Изпращам…', 'Sending…'), 'wait');
        await admin('setSection', { kind, sec: n, a: R.edit });
        R.cfg[kind][n] = clone(R.edit);
      } else if (n === 'owner') {
        if (R.edit.shortName && R.edit.shortName.length > 4) return stat(L('Краткото име е до 4 знака.', 'Short name max 4 chars.'), 'err');
        if (R.dirty.has('isLicensed') && R.edit.isLicensed && !confirm(L('Режим „радиолюбител“ изключва криптирането на всички канали. Продължи?', 'Licensed mode disables encryption. Continue?'))) return;
        stat(L('Изпращам…', 'Sending…'), 'wait');
        await admin('setOwnerFull', { a: R.edit });
        R.cfg.owner = { ...(R.cfg.owner || {}), ...R.edit };
      }
      R.dirty.clear(); renderForm(); renderLinks();
      stat(L('Записано в радиото ✓ — някои настройки рестартират радиото; MeshEye ще се свърже отново само.', 'Saved ✓ — some settings reboot the radio; MeshEye reconnects by itself.'), 'ok');
    } catch (e) { stat(L('Грешка: ', 'Error: ') + e.message, 'err'); }
  }
  const box = () => $('#rdForm');

  /* ---------- channels ---------- */
  function channelsHtml() {
    const chs = R.cfg.channels || {};
    const roles = R.schema.channelRole || [{ n: 'DISABLED', v: 0 }, { n: 'PRIMARY', v: 1 }, { n: 'SECONDARY', v: 2 }];
    const rows = [];
    for (let i = 0; i < 8; i++) {
      const c = chs[i] || { index: i, role: i ? 0 : 1, settings: {} };
      const st = c.settings || {}, ms = st.moduleSettings || {};
      const n = b64len(st.psk);
      const kd = n === 0 ? L('без криптиране', 'no encryption') : n === 1 ? L('ключ по подразбиране', 'default key') : n === 16 ? 'AES-128' : n === 32 ? 'AES-256' : L('невалиден', 'invalid');
      rows.push(`<div class="rd-ch ${c.role ? '' : 'off'}" data-ch="${i}">
        <div class="rd-ch-h"><b>${L('Канал', 'Channel')} ${i}</b>
          <select class="input" data-c="role" ${i === 0 ? 'disabled' : ''}>${roles.map(r => `<option value="${r.v}" ${r.v === (c.role | 0) ? 'selected' : ''}>${esc(r.n)}</option>`).join('')}</select></div>
        <div class="rd-grid ch">
          <div class="rd-field"><label class="rd-lab">${esc(FBG['ch.name'])}</label><input class="input" data-c="name" maxlength="11" value="${esc(st.name || '')}" placeholder="${i === 0 ? 'LongFast' : ''}"></div>
          <div class="rd-field"><label class="rd-lab">${esc(FBG['ch.psk'])} <span class="rd-tag">${kd}</span></label>
            <div class="rd-row"><input class="input mono" data-c="psk" type="password" value="${esc(st.psk || '')}"><button class="btn small" data-chshow>${L('Покажи', 'Show')}</button></div>
            <div class="rd-row"><button class="btn small" data-psk="rand">${L('Нов случаен 256-бит', 'New random 256-bit')}</button><button class="btn small" data-psk="def">${L('По подразбиране (AQ==)', 'Default (AQ==)')}</button><button class="btn small" data-psk="none">${L('Без ключ', 'No key')}</button></div></div>
          <div class="rd-field"><label class="rd-lab">${esc(FBG['ch.positionPrecision'])}</label><input class="input" type="number" min="0" max="32" data-c="prec" value="${ms.positionPrecision | 0}"><div class="rd-desc">${L('0 = не пращай позиция, 32 = пълна точност, 13 ≈ 3 км, 16 ≈ 360 м', '0 = no position, 32 = full, 13 ≈ 3 km, 16 ≈ 360 m')}</div></div>
          <div class="rd-field is-bool"><label class="chk"><input type="checkbox" data-c="up" ${st.uplinkEnabled ? 'checked' : ''}> ${esc(FBG['ch.uplinkEnabled'])}</label><label class="chk"><input type="checkbox" data-c="dn" ${st.downlinkEnabled ? 'checked' : ''}> ${esc(FBG['ch.downlinkEnabled'])}</label><label class="chk"><input type="checkbox" data-c="mute" ${ms.isMuted ? 'checked' : ''}> ${esc(FBG['ch.isMuted'])}</label></div>
        </div>
        <div class="rd-row"><button class="btn primary" data-chsave="${i}" ${R.info && R.info.ready ? '' : 'disabled'}>${L('Запиши канал', 'Save channel')} ${i}</button></div>
      </div>`);
    }
    const urlBox = `<fieldset class="rd-fs"><legend>${L('URL / QR на каналите (като в официалното приложение)', 'Channel URL / QR (same as the official app)')}</legend>
      <div class="rd-urlrow"><div class="rd-qr" id="rdQr"></div><div class="rd-urlcol">
        <div class="rd-row"><input class="input mono" id="rdUrl" readonly value="${L('зареждам…', 'loading…')}"><button class="btn small" id="rdUrlCopy">${L('Копирай', 'Copy')}</button></div>
        <div class="rd-desc">${L('Сканирай QR кода с телефона (Meshtastic приложението) или прати URL-а — другият нод получава същите канали и LoRa настройки.', 'Scan with the phone app or send the URL — the other node gets the same channels and LoRa settings.')}</div>
        <div class="rd-row" style="margin-top:8px"><input class="input mono" id="rdUrlIn" placeholder="https://meshtastic.org/e/#…"><button class="btn small" id="rdUrlCheck">${L('Провери', 'Check')}</button></div>
        <div id="rdUrlPrev" class="rd-desc"></div>
        <div class="rd-row"><button class="btn primary" id="rdUrlReplace" disabled>${L('Замени всички канали', 'Replace all channels')}</button><button class="btn" id="rdUrlAdd" disabled>${L('Добави като допълнителни', 'Add as secondary')}</button></div>
      </div></div></fieldset>`;
    return urlBox + `<div class="rd-desc big">${L('Канал 0 е основният (PRIMARY). Ключът PSK е base64 на 1 байт (ключ по подразбиране), 16 байта (AES-128) или 32 байта (AES-256). Всички нодове в канала трябва да имат едно и също име и ключ.', 'Channel 0 is PRIMARY. PSK is base64 of 1, 16 or 32 bytes. All nodes in a channel need the same name and key.')}</div><div class="rd-chs">${rows.join('')}</div>`;
  }
  function bindChannels() {
    const f = box();
    (async () => {
      try {
        const r = await fetch('/api/radio/channel-url?link=' + encodeURIComponent(R.link)); const j = await r.json();
        if (!r.ok) throw new Error(j.error || r.status);
        $('#rdUrl').value = j.url;
        if (typeof qrcode === 'function') { const qr = qrcode(0, 'M'); qr.addData(j.url); qr.make(); $('#rdQr').innerHTML = qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true }); }
      } catch (e) { $('#rdUrl').value = L('Няма прочетени канали', 'No channels read') + ' (' + e.message + ')'; }
    })();
    $('#rdUrlCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#rdUrl').value); stat(L('URL-ът е копиран ✓', 'URL copied ✓'), 'ok'); } catch (_) { $('#rdUrl').select(); document.execCommand('copy'); } });
    $('#rdUrlCheck').addEventListener('click', async () => {
      const r = await fetch('/api/radio/channel-url/decode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: $('#rdUrlIn').value }) });
      const j = await r.json().catch(() => ({}));
      const ok = r.ok && R.info && R.info.ready;
      $('#rdUrlReplace').disabled = !ok; $('#rdUrlAdd').disabled = !ok;
      if (!r.ok) { $('#rdUrlPrev').textContent = L('Грешка: ', 'Error: ') + (j.error || r.status); return; }
      const reg = j.loraConfig ? (R.schema.config.find(c => c.name === 'lora').fields.find(x => x.name === 'region').values.find(v => v.v === j.loraConfig.region) || {}).n : '';
      const pre = j.loraConfig ? (R.schema.config.find(c => c.name === 'lora').fields.find(x => x.name === 'modemPreset').values.find(v => v.v === j.loraConfig.modemPreset) || {}).n : '';
      $('#rdUrlPrev').innerHTML = `<b>${j.settings.length}</b> ${L('канала', 'channels')}: ${j.settings.map((c, i) => esc(c.name || (i === 0 ? L('(по подразбиране)', '(default)') : '—'))).join(', ')}${j.loraConfig ? ' · LoRa: ' + esc(reg || '') + ' / ' + esc(pre || '') : ''}`;
    });
    const apply = async (mode) => {
      const msg = mode === 'add' ? L('Добави каналите от URL-а в свободните места?', 'Add the channels into free slots?') : L('ЗАМЕНИ всички канали и LoRa настройките с тези от URL-а? Радиото ще се рестартира.', 'REPLACE all channels and LoRa settings? The radio will reboot.');
      if (!confirm(msg)) return;
      try { stat(L('Изпращам…', 'Sending…'), 'wait'); const r = await fetch('/api/radio/channel-url/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link: R.link, url: $('#rdUrlIn').value, mode }) });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status);
        stat(L('Каналите са записани ✓ — радиото може да се рестартира; после натисни „Прочети всичко от радиото“.', 'Channels saved ✓ — then press “Read everything”.'), 'ok');
      } catch (e) { stat(L('Грешка: ', 'Error: ') + e.message, 'err'); }
    };
    $('#rdUrlReplace').addEventListener('click', () => apply('replace'));
    $('#rdUrlAdd').addEventListener('click', () => apply('add'));
    f.querySelectorAll('[data-chshow]').forEach(b => b.addEventListener('click', () => { const i = b.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; }));
    f.querySelectorAll('[data-psk]').forEach(b => b.addEventListener('click', () => {
      const i = b.closest('.rd-field').querySelector('[data-c="psk"]');
      if (b.dataset.psk === 'rand') { const a = new Uint8Array(32); crypto.getRandomValues(a); i.value = btoa(String.fromCharCode(...a)); i.type = 'text'; }
      if (b.dataset.psk === 'def') i.value = 'AQ==';
      if (b.dataset.psk === 'none') { if (!confirm(L('Каналът ще е без криптиране — всеки ще чете съобщенията. Продължи?', 'Channel without encryption. Continue?'))) return; i.value = ''; }
    }));
    f.querySelectorAll('[data-chsave]').forEach(b => b.addEventListener('click', async () => {
      const i = +b.dataset.chsave, card = f.querySelector(`[data-ch="${i}"]`), q = (k) => card.querySelector(`[data-c="${k}"]`);
      const psk = q('psk').value.trim(), n = b64len(psk);
      if (psk && ![1, 16, 32].includes(n)) return stat(L('PSK трябва да е base64 на 1, 16 или 32 байта.', 'PSK must be base64 of 1, 16 or 32 bytes.'), 'err');
      const old = (R.cfg.channels || {})[i] || { settings: {} };
      const ch = clone(old);
      ch.index = i; ch.role = i === 0 ? 1 : +q('role').value;
      ch.settings = ch.settings || {};
      ch.settings.name = q('name').value.trim();
      ch.settings.psk = psk;
      ch.settings.uplinkEnabled = q('up').checked; ch.settings.downlinkEnabled = q('dn').checked;
      ch.settings.moduleSettings = { ...(ch.settings.moduleSettings || {}), positionPrecision: Math.max(0, Math.min(32, +q('prec').value | 0)), isMuted: q('mute').checked };
      try { stat(L('Изпращам…', 'Sending…'), 'wait'); await admin('setChannel', { a: ch }); R.cfg.channels[i] = ch; stat(L('Канал ', 'Channel ') + i + L(' е записан ✓', ' saved ✓'), 'ok'); renderForm(); }
      catch (e) { stat(L('Грешка: ', 'Error: ') + e.message, 'err'); }
    }));
  }

  /* ---------- system / actions ---------- */
  function systemHtml() {
    const ok = R.info && R.info.ready ? '' : 'disabled';
    const pos = R.cfg.config && R.cfg.config.position;
    return `<div class="rd-grid">
      <fieldset class="rd-fs"><legend>${L('Фиксирана позиция', 'Fixed position')}</legend>
        <div class="rd-desc">${L('Задава координати на радиото без GPS. Сега: ', 'Sets coordinates without GPS. Now: ')}<b>${pos && pos.fixedPosition ? L('фиксирана', 'fixed') : L('не е фиксирана', 'not fixed')}</b></div>
        <div class="rd-grid"><div class="rd-field"><label class="rd-lab">${L('Ширина (lat)', 'Latitude')}</label><input class="input" id="rdLat" type="number" step="0.00001" placeholder="42.69751"></div>
        <div class="rd-field"><label class="rd-lab">${L('Дължина (lon)', 'Longitude')}</label><input class="input" id="rdLon" type="number" step="0.00001" placeholder="23.32415"></div>
        <div class="rd-field"><label class="rd-lab">${L('Надм. височина (м)', 'Altitude (m)')}</label><input class="input" id="rdAlt" type="number" step="1" placeholder="550"></div></div>
        <div class="rd-row"><button class="btn primary" id="rdPosSet" ${ok}>${L('Задай позиция', 'Set position')}</button><button class="btn" id="rdPosClr" ${ok}>${L('Махни фиксираната', 'Remove fixed')}</button></div></fieldset>
      <fieldset class="rd-fs"><legend>${L('Часовник', 'Clock')}</legend><div class="rd-desc">${L('Сверява часовника на радиото с компютъра (полезно без GPS).', 'Syncs the radio clock with this PC.')}</div>
        <div class="rd-row"><button class="btn primary" id="rdTime" ${ok}>${L('Сверѝ часа от компютъра', 'Set time from PC')}</button></div></fieldset>
      <fieldset class="rd-fs"><legend>${L('Рестарт и изключване', 'Reboot & shutdown')}</legend>
        <div class="rd-row"><button class="btn" id="rdReboot" ${ok}>${L('Рестартирай радиото', 'Reboot radio')}</button><button class="btn" id="rdShutdown" ${ok}>${L('Изключи радиото', 'Shut down radio')}</button></div></fieldset>
      <fieldset class="rd-fs"><legend>${L('Конфигурация във файл (JSON)', 'Config file (JSON)')}</legend>
        <div class="rd-desc">${L('Сваля всички настройки на това радио във файл. Внасянето ги записва наведнъж (радиото се рестартира веднъж). Ключовете за сигурност НЕ се внасят, освен ако не избереш — иначе две радиа ще имат една и съща самоличност.', 'Saves all settings of this radio to a file. Importing writes them in one go. Security keys are NOT imported unless chosen.')}</div>
        <div class="rd-row"><a class="btn primary" id="rdExport" href="/api/radio/export?link=${encodeURIComponent(R.link)}" download>${L('Свали конфигурацията', 'Download config')}</a>
          <label class="btn" style="flex-direction:row;cursor:pointer">${L('Внеси от файл…', 'Import from file…')}<input type="file" id="rdImport" accept=".json,application/json" hidden></label></div>
        <div class="rd-row"><label class="chk"><input type="checkbox" id="rdImpOwner" checked> ${L('име (потребител)', 'owner name')}</label><label class="chk"><input type="checkbox" id="rdImpCh" checked> ${L('канали', 'channels')}</label><label class="chk"><input type="checkbox" id="rdImpSec"> ${L('секция „Сигурност“', 'security section')}</label><label class="chk"><input type="checkbox" id="rdImpKeys"> ${L('и ключовете (клониране!)', 'and keys (clone!)')}</label></div></fieldset>
      <fieldset class="rd-fs danger"><legend>${L('Опасни действия', 'Dangerous')}</legend>
        <div class="rd-desc">${L('„Изчисти NodeDB“ трие списъка с нодове в радиото (не и в MeshEye). „Фабрични настройки“ връща цялата конфигурация (канали, регион, име) по подразбиране.', 'NodeDB reset clears the radio node list. Factory reset restores all config.')}</div>
        <div class="rd-row"><button class="btn danger" id="rdNodedb" ${ok}>${L('Изчисти NodeDB', 'Reset NodeDB')}</button><button class="btn danger" id="rdFactory" ${ok}>${L('Фабрични настройки', 'Factory reset config')}</button></div></fieldset>
    </div>`;
  }
  function bindSystem() {
    const run = async (op, extra, okText, ask) => { if (ask && !confirm(ask)) return; try { stat(L('Изпращам…', 'Sending…'), 'wait'); await admin(op, extra); stat(okText, 'ok'); } catch (e) { stat(L('Грешка: ', 'Error: ') + e.message, 'err'); } };
    $('#rdPosSet').addEventListener('click', () => {
      const lat = parseFloat($('#rdLat').value), lon = parseFloat($('#rdLon').value), alt = parseInt($('#rdAlt').value || '0', 10);
      if (isNaN(lat) || isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return stat(L('Въведи валидни координати.', 'Enter valid coordinates.'), 'err');
      run('setFixedPosition', { a: { latitudeI: Math.round(lat * 1e7), longitudeI: Math.round(lon * 1e7), altitude: alt || 0 } }, L('Позицията е зададена ✓', 'Position set ✓'));
    });
    $('#rdPosClr').addEventListener('click', () => run('removeFixedPosition', {}, L('Фиксираната позиция е махната ✓', 'Fixed position removed ✓')));
    $('#rdImport').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      let d; try { d = JSON.parse(await f.text()); } catch (_) { return stat(L('Файлът не е JSON.', 'Not a JSON file.'), 'err'); }
      if (d.app !== 'MeshEye' || d.kind !== 'radio-config') return stat(L('Това не е конфигурация на радио от MeshEye.', 'Not a MeshEye radio config.'), 'err');
      const parts = { owner: $('#rdImpOwner').checked, channels: $('#rdImpCh').checked, security: $('#rdImpSec').checked, keys: $('#rdImpKeys').checked };
      const who = d.owner ? (d.owner.longName || '') : '';
      if (!confirm(L('Внеси конфигурацията от „' + who + '“ (' + (d.created || '').slice(0, 10) + ') в радио ' + R.link + '?', 'Import config from “' + who + '” into radio ' + R.link + '?'))) return;
      try {
        stat(L('Записвам всички секции…', 'Writing all sections…'), 'wait');
        const r = await fetch('/api/radio/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link: R.link, data: d, parts }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
        stat(L('Внесени ', 'Imported ') + j.applied.length + L(' части ✓ — радиото ще се рестартира.', ' parts ✓ — the radio will reboot.'), 'ok');
      } catch (er) { stat(L('Грешка: ', 'Error: ') + er.message, 'err'); }
    });
    $('#rdTime').addEventListener('click', () => run('setTime', {}, L('Часът е сверен ✓', 'Time set ✓')));
    $('#rdReboot').addEventListener('click', () => run('reboot', { a: 2 }, L('Рестарт след 2 сек ✓', 'Rebooting ✓'), L('Рестартирай радиото?', 'Reboot the radio?')));
    $('#rdShutdown').addEventListener('click', () => run('shutdown', { a: 5 }, L('Изключване след 5 сек ✓', 'Shutting down ✓'), L('Изключи радиото? Ще трябва да го включиш на ръка.', 'Shut down? You will need to power it on by hand.')));
    $('#rdNodedb').addEventListener('click', () => run('nodedbReset', {}, L('NodeDB е изчистена ✓', 'NodeDB reset ✓'), L('Изтрий всички нодове от паметта на радиото?', 'Clear the radio node DB?')));
    $('#rdFactory').addEventListener('click', () => {
      if (!confirm(L('ФАБРИЧНИ НАСТРОЙКИ: каналите, регионът и името ще се изтрият. Сигурен ли си?', 'FACTORY RESET: channels, region and name will be erased. Sure?'))) return;
      run('factoryResetConfig', {}, L('Фабричните настройки са изпратени ✓ — радиото ще се рестартира.', 'Factory reset sent ✓'), L('Последно потвърждение — продължи?', 'Last confirmation — continue?'));
    });
  }

  /* ---------- wiring ---------- */
  $('#rdRefresh').addEventListener('click', () => load(true));
  const tabBtn = document.querySelector('#tabs [data-tab="radio"]');
  if (tabBtn) tabBtn.addEventListener('click', () => load(false));
  window.__openAdmin = () => { const b = document.querySelector('#tabs [data-tab="radio"]'); if (b) b.click(); };
  const ba = $('#btnAdmin'); if (ba) ba.addEventListener('click', () => window.__openAdmin());
  $('#btnLang').addEventListener('click', () => { if (S.tab === 'radio') { renderNav(); renderLinks(); if (!R.dirty.size) renderForm(); } });
  // the radio may come up after the tab was opened (reconnect after a save that rebooted it)
  let wasReady = null;
  setInterval(() => {
    if (S.tab !== 'radio' || R.busy) return;
    const l = readyLinks().find(x => x.id === R.link);
    const r = !!(l && l.ready);
    if (wasReady === false && r && !R.dirty.size) load(false);
    wasReady = r;
  }, 3000);
})();
