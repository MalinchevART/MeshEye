/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/demo.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// Демо режим за уеб интерфейса (?demo=1) — симулира Meshtastic мрежа.
(function () {
  if (!new URLSearchParams(location.search).has('demo')) return;
  const rand = (a, b) => a + Math.random() * (b - a);
  const now = () => Math.floor(Date.now() / 1000);
  const ROLE_TEXT_BG = { 0: 'Клиент', 2: 'Роутер', 3: 'Роутер/Клиент', 5: 'Трекер', 7: 'Сензор' };

  const defs = [
    ['Базова станция', 'БАЗ', 3, 88], ['Колибата', 'КОЛ', 2, 45], ['Хайдушка', 'ХАЙ', 0, 62],
    ['Витоша-север', 'ВИТ', 0, 71], ['Лифта', 'ЛИФ', 3, 30], ['Хижа Алейко', 'ХАЛ', 2, 95],
    ['Велосипед', 'ВЕЛ', 5, 55, true], ['Метео-сензор', 'МЕТ', 7, 100], ['Гараж', 'ГАР', 0, 78],
    ['Слънчев панел', 'СЛП', 3, 101], ['Скрит ретранслатор', 'РТР', 2, 91], ['Дядо коледе?', 'ДСД', 0, 64]
  ];
  let myNum = 0x9a4c1e;
  const nodes = [];
  const messages = [];
  const events = [{ time: now() - 3600, type: 'sys', text: 'Свързано с демо мрежата — 12 нода в базата.' }];
  const channels = [{ index: 0, role: 1, name: '' }, { index: 1, role: 2, name: 'семейство' }, { index: 2, role: 2, name: 'планина' }];
  const settings = { host: 'demo.meshtastic', port: 4403, offlineAfterMin: 30, lowBatteryPct: 15, autoConnect: true };
  const stats = { rx: 120, tx: 4, startedAt: now() - 7200 };
  const activity = [];
  for (let k = 60; k ; k--) activity.push({ t: Math.floor(now() / 60) - k, n: Math.floor(rand(2, 40)) });
  activity.push({ t: Math.floor(now() / 60), n: 8 });

  defs.forEach(([name, short, role, batt, move], i) => {
    const lat = 42.65 + rand(-.18, .18), lon = 23.35 + rand(-.25, .25);
    const dev = [];
    let b = Math.max(10, Math.min(100, batt - rand(0, 6))), v = batt === 101 ? 4.15 : rand(3.6, 4.15);
    for (let k = 48; k > 0; k--) {
      b = Math.max(8, Math.min(100, b + rand(-.1, .14)));
      v = Math.max(3.35, Math.min(4.2, v + rand(-.012, .011)));
      dev.push({ t: now() - k * 450, batt: Math.round(b), volt: +v.toFixed(2), chUtil: rand(1, 26), airUtilTx: rand(.5, 10), uptime: 3600 * rand(3, 80) });
    }
    const lastHeard = i < 8 ? now() - Math.floor(rand(10, 900)) : now() - Math.floor(rand(2000, 30000));
    const last = dev[dev.length - 1];
    nodes.push({
      num: 0x900000 + i * 7919 + 13, name, short, role, roleText: ROLE_TEXT_BG[role] || '',
      hwModel: ['TBEAM', 'HELTEC_V3', 'RAK4631', 'T_DECK'][i % 4], mac: 'e4:5f:01:' + (10 + i) + ':aa:' + (20 + i),
      snr: (now() - lastHeard) < 900 ? rand(4, 11) : null, lastHeard, lastPacket: lastHeard,
      batt: last.batt, volt: last.volt, chUtil: last.chUtil, airUtilTx: last.airUtilTx, uptime: last.uptime,
      lat, lon, alt: Math.round(rand(550, 2200)), sats: Math.round(rand(5, 12)), posTime: lastHeard, move,
      online: (now() - lastHeard) < 1800,
      telemetry: { device: dev, env: i === 7 ? dev.map(x => ({ t: x.t, temp: rand(-2, 17), hum: rand(45, 90), press: rand(695, 720) })) : [] }
    });
  });
  [['Всички на линия ли сте?', 0], ['Да, сигналът е чист днес.', 0], ['Кой е на величина?', 2], ['Изкачвам се към хижата.', 2], ['Среща в 18:00 на площадката.', 1]].forEach(([text, ch], i) => {
    messages.push({ id: 100 + i, from: nodes[(i % 5) + 1].num, to: 0xFFFFFFFF, channel: ch, text, time: now() - (5 - i) * 900, ack: 'ok' });
  });

  const listeners = {};
  const emit = (fn) => { if (listeners.tick) listeners.tick.forEach(f => f()); };
  setInterval(() => {
    stats.rx += Math.floor(rand(0, 6));
    for (const n of nodes) {
      if (!n.online) continue;
      if (Math.random() < .5) n.lastHeard = now();
      const last = n.telemetry.device[n.telemetry.device.length - 1];
      if (Math.random() < .3 && last) {
        const nb = { t: now(), batt: last.batt, volt: last.volt, chUtil: rand(1, 26), airUtilTx: rand(.5, 10), uptime: last.uptime + 450 };
        if (n.batt !== 101) { nb.batt = Math.max(8, Math.min(100, nb.batt + rand(-.5, .4))); nb.volt = Math.max(3.35, Math.min(4.2, nb.volt + rand(-.01, .01))); }
        n.telemetry.device.push(nb);
        if (n.telemetry.device.length > 500) n.telemetry.device.shift();
        n.batt = Math.round(nb.batt); n.volt = +nb.volt.toFixed(2);
      }
      if (n.move === true) { n.lat += rand(-.0015, .0015); n.lon += rand(-.002, .002); n.lastHeard = now(); }
      const was = n.online;
      n.online = (now() - n.lastHeard) < 30 * 60;
      if (was !== n.online) events.push({ time: now(), type: n.online ? 'online' : 'offline', text: `${n.name}` });
    }
    emit();
  }, 5000);

  window.__demoApi = {
    snapshot: async () => ({ state: 'connected', ready: true, my: { myNodeNum: myNum, firmwareVersion: '2.6.4 (demo)', model: 'TBEAM' }, lora: { region: 5, modemPreset: 0, hopLimit: 3 }, nodes: nodes.slice().sort((a, b) => b.lastHeard - a.lastHeard), channels, messages: messages.slice(-400), events: events.slice(-200), stats, activity, settings, deploying: false }),
    node: async (num) => nodes.find(n => n.num === num) || null,
    sendText: async (dest, channel, text) => {
      const id = 500 + messages.length;
      messages.push({ id, from: myNum, to: dest, channel, text, time: now(), ack: 'sent' });
      setTimeout(() => { const m = messages.find(x => x.id === id); if (m) m.ack = 'ok'; }, 1500 + rand(0, 2000));
      return { ok: true };
    },
    connect: async () => { }, disconnect: async () => { },
    settingsGet: async () => settings,
    settingsSave: async (p) => { Object.assign(settings, p); return settings; },
    tilesStatus: async () => ({ count: 0, bytes: 0, deployedAt: null, job: null }),
    tilesDeploy: async () => { return { ok: true }; },
    tilesCancel: async () => { }, tilesDelete: async () => { },
    openExternal: (url) => window.open(url, '_blank')
  };
})();
