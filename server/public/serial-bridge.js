/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · public/serial-bridge.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
/* MeshEye — „Свържи“ бутонът + Web Serial мост (браузърът държи COM порта, както официалният клиент) */
'use strict';

(function () {
  const WS = { port: null, writer: null, reader: null, ping: null, link: null };
  const b64ToU8 = (b64) => { const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
  const u8ToB64 = (u8) => { let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(bin); };
  const post = (url, body, extra) => fetch(url, Object.assign({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }, extra || {}));
  const status = (txt, ok) => { const el = $('#cmStatus'); if (!el) return; el.textContent = txt; el.classList.toggle('ok', !!ok); };

  // SSE live bus — also carries server→browser serial writes
  let es = null;
  function ensureSSE() {
    if (es) return;
    try {
      es = new EventSource('/api/stream');
      es.onmessage = (ev) => {
        let m = null;
        try { m = JSON.parse(ev.data); } catch (_) { return; }
        const mine = !m.link || m.link === WS.link;
        if (m.sw && WS.writer && mine) WS.writer.write(b64ToU8(m.sw)).catch(() => {});
        if (m.swClose && WS.port && mine) wsClose(false);
        if (typeof window.__onSSE === 'function') { try { window.__onSSE(m); } catch (_) {} }
      };
    } catch (_) {}
  }
  ensureSSE();

  // visible demo state — so nobody tests a real node on the demo tab
  if (DEMO) {
    const b = document.createElement('div');
    b.style.cssText = 'background:#3a2a00;color:#fbbf24;padding:9px;text-align:center;font-size:16px;font-weight:700;position:fixed;top:0;left:0;right:0;z-index:100';
    b.textContent = 'ДЕМО РЕЖИМ — симулирани данни. Бутонът „Свържи“ те извежда в истинския режим.';
    document.body.prepend(b);
  }

  async function wsOpen(link) {
    if (!navigator.serial) {
      status(window.isSecureContext
        ? 'Браузърът няма Web Serial — ползвай Chrome или Edge.'
        : 'Web Serial работи само на http://localhost (или https). Отвори MeshEye на компютъра, към който е вързан нодът, или избери COM порт от списъка.');
      return false;
    }
    let port;
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200, bufferSize: 4096 });
    } catch (e) {
      status('Портът не се отвори: ' + (e.message || e) + (/(open|busy|access)/i.test(String(e.message)) ? ' — затвори официалния клиент или друга програма, която го държи.' : ''));
      return false;
    }
    try { await port.setSignals({ dataTerminalReady: true, requestToSend: false }); } catch (_) {}
    WS.port = port;
    WS.link = link;
    WS.writer = port.writable.getWriter();      // writer is ready BEFORE the server sends want_config
    await post('/api/serial/opened', { link });
    // reader loop → server
    (async () => {
      const reader = port.readable.getReader();
      WS.reader = reader;
      try {
        while (WS.port === port) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length) {
            const r = await post('/api/serial/feed', { link, b64: u8ToB64(value) }).then(x => x.json()).catch(() => null);
            if (r && r.active === false) { await wsClose(false); break; }   // server dropped the bridge
          }
        }
      } catch (_) {}
      finally { try { reader.releaseLock(); } catch (_) {} }
      if (WS.port === port) await wsClose(true);   // cable pulled / device reset
    })();
    // keep-alive: server closes the bridge if this tab disappears
    WS.ping = setInterval(() => { if (WS.port) post('/api/serial/feed', { link, b64: '' }).catch(() => {}); }, 15000);
    return true;
  }

  /* ---------- 3.9.3: Bluetooth LE through the browser (Web Bluetooth — Chrome / Edge, localhost or https) ----------
     The browser talks GATT; to the server it looks exactly like the Web Serial bridge:
     Meshtastic — FromRadio payloads are framed as 0x94 0xC3 len16BE + data; the server's framed ToRadio is unwrapped
     and written to the toRadio characteristic, then fromRadio is drained (the official clients do the same).
     MeshCore (Companion, Nordic UART) — notifications become '>' len16LE + data; the server's '<' frames are unwrapped. */
  const MT_SVC = '6ba1b218-15a8-461f-9fa8-5dcae273eafd', MT_TO = 'f75c76d2-129e-4dad-a1dd-7866124401e7',
    MT_FROM = '2c55e69e-4993-11ed-b878-0242ac120002', MT_NUM = 'ed9da18c-a800-4f66-a670-aa7547e34453';
  const NUS_SVC = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e', NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  async function bleOpen(link, kind) {
    if (!navigator.bluetooth) {
      status(window.isSecureContext
        ? (lang === 'bg' ? 'Браузърът няма Web Bluetooth — ползвай Chrome или Edge (на Windows с включен Bluetooth).' : 'This browser has no Web Bluetooth — use Chrome or Edge (Windows with Bluetooth on).')
        : (lang === 'bg' ? 'Bluetooth работи само на http://localhost (или https) — отвори MeshEye на компютъра с Bluetooth адаптера.' : 'Bluetooth works only on http://localhost (or https) — open MeshEye on the computer with the Bluetooth adapter.'));
      return false;
    }
    const mc = kind === 'meshcore';
    let device, gatt;
    try {
      status(lang === 'bg' ? 'избери радиото в прозореца на браузъра…' : 'pick the radio in the browser window…');
      device = await navigator.bluetooth.requestDevice(mc
        ? { filters: [{ services: [NUS_SVC] }, { namePrefix: 'MeshCore' }], optionalServices: [NUS_SVC] }
        : { filters: [{ services: [MT_SVC] }], optionalServices: [MT_SVC] });
      status((lang === 'bg' ? 'свързвам с ' : 'connecting to ') + (device.name || 'Bluetooth') + '…');
      gatt = await device.gatt.connect();
    } catch (e) {
      status((lang === 'bg' ? 'Bluetooth: ' : 'Bluetooth: ') + (e.message || e) + (/pair|auth|security/i.test(String(e.message)) ? (lang === 'bg' ? ' — сдвои радиото в Windows (Настройки → Bluetooth), PIN-ът е на екрана му (MeshCore по подразбиране 123456).' : ' — pair the radio in Windows first (PIN on its screen; MeshCore default 123456).') : ''));
      return false;
    }
    const feed = (u8) => post('/api/serial/feed', { link, b64: u8ToB64(u8) }).then(x => x.json()).then(r => { if (r && r.active === false) wsClose(false); }).catch(() => {});
    let chunk = new Uint8Array(0), queue = Promise.resolve();
    const cat = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
    try {
      if (mc) {
        const svc = await gatt.getPrimaryService(NUS_SVC), rx = await svc.getCharacteristic(NUS_RX), tx = await svc.getCharacteristic(NUS_TX);
        tx.addEventListener('characteristicvaluechanged', (ev) => {
          const v = new Uint8Array(ev.target.value.buffer.slice(ev.target.value.byteOffset, ev.target.value.byteOffset + ev.target.value.byteLength));
          const f = new Uint8Array(3 + v.length); f[0] = 0x3e; f[1] = v.length & 255; f[2] = v.length >> 8; f.set(v, 3); feed(f);
        });
        await tx.startNotifications();
        WS.writer = { write: async (u8) => {
          chunk = cat(chunk, u8);
          while (chunk.length >= 3 && chunk[0] === 0x3c) {
            const n = chunk[1] | (chunk[2] << 8); if (chunk.length < 3 + n) break;
            const body = chunk.slice(3, 3 + n); chunk = chunk.slice(3 + n);
            queue = queue.then(() => rx.writeValue(body)).catch(() => {});
          }
          if (chunk.length && chunk[0] !== 0x3c) chunk = new Uint8Array(0);
        }, releaseLock() {} };
      } else {
        const svc = await gatt.getPrimaryService(MT_SVC);
        const to = await svc.getCharacteristic(MT_TO), from = await svc.getCharacteristic(MT_FROM), num = await svc.getCharacteristic(MT_NUM);
        let draining = false, again = false;
        const drain = async () => {
          if (draining) { again = true; return; }
          draining = true;
          try {
            for (let i = 0; i < 400; i++) {                       // read until the radio says "empty"
              const dv = await from.readValue(); if (!dv.byteLength) break;
              const v = new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
              const f = new Uint8Array(4 + v.length); f[0] = 0x94; f[1] = 0xc3; f[2] = v.length >> 8; f[3] = v.length & 255; f.set(v, 4); await feed(f);
            }
          } catch (_) {}
          draining = false;
          if (again) { again = false; drain(); }
        };
        num.addEventListener('characteristicvaluechanged', () => drain());
        try { await num.startNotifications(); } catch (_) {}
        WS.writer = { write: async (u8) => {
          chunk = cat(chunk, u8);
          while (chunk.length >= 4 && chunk[0] === 0x94 && chunk[1] === 0xc3) {
            const n = (chunk[2] << 8) | chunk[3]; if (chunk.length < 4 + n) break;
            const body = chunk.slice(4, 4 + n); chunk = chunk.slice(4 + n);
            queue = queue.then(() => to.writeValue(body)).then(() => drain()).catch(() => {});
          }
          if (chunk.length >= 2 && !(chunk[0] === 0x94 && chunk[1] === 0xc3)) chunk = new Uint8Array(0);
        }, releaseLock() {} };
        WS.bleTimer = setInterval(drain, 2500);                  // fallback when a notification is missed
      }
    } catch (e) {
      status('Bluetooth: ' + (e.message || e)); try { gatt.disconnect(); } catch (_) {} return false;
    }
    WS.port = { ble: true, close: async () => { try { device.gatt.disconnect(); } catch (_) {} } };
    WS.link = link;
    device.addEventListener('gattserverdisconnected', () => { if (WS.port && WS.port.ble) wsClose(true); });
    await post('/api/serial/opened', { link, ble: true });
    WS.ping = setInterval(() => { if (WS.port) post('/api/serial/feed', { link, b64: '' }).catch(() => {}); }, 15000);
    return true;
  }

  async function wsClose(tellServer) {
    const p = WS.port; WS.port = null;
    if (WS.ping) { clearInterval(WS.ping); WS.ping = null; }
    if (WS.bleTimer) { clearInterval(WS.bleTimer); WS.bleTimer = null; }
    try { if (WS.reader) await WS.reader.cancel(); } catch (_) {}
    try { if (WS.writer) { WS.writer.releaseLock(); } } catch (_) {}
    WS.reader = null; WS.writer = null;
    if (p) { try { await p.close(); } catch (_) {} }
    if (tellServer) { try { await post('/api/serial/closed', { link: WS.link }); } catch (_) {} }
  }
  window.addEventListener('beforeunload', () => { if (WS.port) post('/api/serial/closed', { link: WS.link }, { keepalive: true }).catch(() => {}); });

  function follow(id, maxSec) {
    let n = 0;
    const t0 = Math.floor(Date.now() / 1000) - 2;
    const el = $('#cmStatus'); el.dataset.busy = '1';
    const iv = setInterval(async () => {
      n++;
      await refresh();
      const l = (S.snap.links || []).find(x => x.id === id) || {};
      const st = l.state;
      // the server's own words about this radio since the click (errors with hints)
      const evs = (S.snap.events || []).filter(e => e.link === id && e.type === 'sys' && e.time >= t0);
      const last = evs.length ? evs[evs.length - 1].text : '';
      const reBad = /Грешка|грешка|зает|отказа|затвори|няма такъв|няма връзка|не идват|Липсва|Error/i;
      const badEv = [...evs].reverse().find(e => reBad.test(e.text));
      if (st !== 'connected' && badEv) { status('✖ ' + badEv.text + (st === 'connecting' ? (lang === 'bg' ? ' — опитвам пак…' : ' — retrying…') : ''), false); el.classList.add('err'); }
      else { el.classList.remove('err'); status(st === 'connected' ? (l.ready ? '✓ ' + t('st_conn') + (l.node ? ' — ' + l.node.name + (l.node.short ? ' (' + l.node.short + ')' : '') : '') : '⏳ връзката е отворена — тегля конфигурацията… ' + (last && !/Свързване/.test(last) ? '(' + last + ')' : '')) : st === 'connecting' ? '⏳ ' + t('st_wait') + (last ? ' — ' + last : '') : t('st_off'), st === 'connected' && l.ready); }
      if ((st === 'connected' && l.ready) || n >= maxSec) { clearInterval(iv); delete el.dataset.busy; }
    }, 1000);
  }

  async function cmConnect() {
    if (DEMO) {
      if (confirm('Това е ДЕМО таб (симулирани данни). Превключвам към истинския режим…')) location.href = location.pathname;
      return;
    }
    const proto = $('#cmProto').value;
    let id = window.__cmLink ? window.__cmLink() : null;
    const label = ($('#cmLabel') && $('#cmLabel').value.trim()) || '';
    const kind = ($('#cmNet') && $('#cmNet').value) || 'meshtastic';
    const save = async (patch) => { const c = await A.linkSave(Object.assign({ label, kind }, id && id !== 'new' ? { id } : {}, patch)); id = c.id; await refresh(); if (window.__cmSetLink) window.__cmSetLink(id); return c; };
    try {
      if (kind === 'meshcore' && proto === 'http') { status(lang === 'bg' ? 'MeshCore няма HTTP връзка — избери USB / COM порт или TCP (порт 5000).' : 'MeshCore has no HTTP link — choose USB or TCP (port 5000).'); return; }
      if (proto === 'ble') {
        if (WS.port && WS.link !== id) { status(lang === 'bg' ? 'Този таб вече държи връзка за устройство ' + WS.link + '. Отвори нов таб за второ устройство през браузъра.' : 'This tab already holds a browser link.'); return; }
        await save({ transport: 'serial', serialPath: 'BLE' });
        await A.disconnect(id).catch(() => {});
        if (WS.port && WS.link === id) await wsClose(false);
        if (!(await bleOpen(id, kind))) return;
        status(lang === 'bg' ? 'Bluetooth е свързан — тегля конфигурацията…' : 'Bluetooth connected — downloading the configuration…');
        follow(id, 40);
        return;
      }
      if (proto === 'serial') {
        const path = $('#cmPortSel').value || 'WEB';
        if (path === 'WEB') {
          if (WS.port && WS.link !== id) { status(lang === 'bg' ? 'Този таб вече държи COM порт за устройство ' + WS.link + '. Отвори нов таб за второ USB устройство.' : 'This tab already holds a COM port.'); return; }
          await save({ transport: 'serial', serialPath: 'WEB' });
          status('избери порта в прозореца на браузъра…');
          await A.disconnect(id).catch(() => {});
          if (!(await wsOpen(id))) return;
          status('COM портът е отворен — декодирам протокола…');
          follow(id, 20);
          return;
        }
        // the server opens the COM port itself (native serialport) — survives closing the browser
        await save({ transport: 'serial', serialPath: path });
      } else {
        const patch = { transport: proto };
        if (proto === 'tcp') { patch.host = $('#cmHost').value.trim(); patch.port = +$('#cmPort').value || (kind === 'meshcore' ? 5000 : 4403); const g = $('#cmGentle'); if (g) { patch.gentle = g.checked; patch.httpFallback = g.checked; } }
        if (proto === 'http') {
          // keep the scheme and the port: https:// → 443 (self-signed certificate accepted), http://host:8080 → 8080
          const raw = $('#cmHttpHost').value.trim(), tls = /^https:\/\//i.test(raw);
          const hp = raw.replace(/^https?:\/\//i, '').replace(/\/.*$/, ''), m = hp.match(/^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/);
          patch.host = m ? m[1] : hp; patch.port = m && m[2] ? +m[2] : (tls ? 443 : 80);
        }
        if (!patch.host) { status(t('need')); return; }
        await save(patch);
      }
      if (WS.port && WS.link === id) await wsClose(true);
      status(t('sending'));
      await A.connect(id);
      if (window.__openConnect) { /* keep the window on this radio */ }
      follow(id, proto === 'http' ? 25 : 15);
    } catch (e) {
      status('Грешка: ' + (e && e.error || e && e.message || e));
    }
  }

  // rebind the modal buttons (single owner of connect / disconnect)
  for (const id of ['#cmConnect', '#cmDisconnect']) { const old = $(id); const fresh = old.cloneNode(true); old.replaceWith(fresh); }
  $('#cmConnect').addEventListener('click', cmConnect);
  $('#cmDisconnect').addEventListener('click', async () => {
    const id = window.__cmLink ? window.__cmLink() : null;
    if (WS.port && (!id || WS.link === id)) await wsClose(false);
    await A.disconnect(id && id !== 'new' ? id : undefined).catch(() => {});
    status(t('st_off'));
    refresh();
  });

  navigator.serial && navigator.serial.addEventListener('disconnect', () => { if (WS.port) wsClose(true); });
})();
