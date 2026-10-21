// Fake MeshCore companion radio over TCP (for tests). usage: node fake-meshcore.js [port]
// Answers APP_START, DEVICE_QUERY, SET_DEVICE_TIME, GET_CONTACTS, GET_CHANNEL, GET_BATT_AND_STORAGE,
// SYNC_NEXT_MESSAGE, GET_CONTACT_BY_KEY, REMOVE_CONTACT; pushes an advert of a new repeater 1.5 s after sync.
'use strict';
const net = require('net');
const port = +(process.argv[2] || 15000);
const nowS = () => Math.floor(Date.now() / 1000);

function key(seed) { const k = Buffer.alloc(32); for (let i = 0; i < 32; i++) k[i] = (seed * 31 + i * 7) & 0xff; k[0] = seed; k[1] = 0xc0; k[2] = 0xde; k[3] = seed; return k; }
function str(s, n) { const b = Buffer.alloc(n); Buffer.from(s, 'utf8').copy(b, 0, 0, n - 1); return b; }
function contact(code, c) {
  const b = Buffer.alloc(1 + 32 + 3 + 64 + 32 + 16);
  let o = 0; b[o++] = code; c.key.copy(b, o); o += 32; b[o++] = c.type; b[o++] = 0; b[o++] = c.path; if (c.route) Buffer.from(c.route).copy(b, o); o += 64;
  str(c.name, 32).copy(b, o); o += 32;
  b.writeUInt32LE(c.advert, o); o += 4; b.writeInt32LE(Math.round(c.lat * 1e6), o); o += 4; b.writeInt32LE(Math.round(c.lon * 1e6), o); o += 4; b.writeUInt32LE(c.advert, o);
  return b;
}
const SELF = key(0x11);
const contacts = [
  { key: key(0x21), type: 1, path: 0, name: 'Иван чат', advert: nowS() - 600, lat: 42.6977, lon: 23.3219 },
  { key: key(0x22), type: 2, path: 1, route: [0x99], name: 'Витоша Repeater', advert: nowS() - 120, lat: 42.5640, lon: 23.2800 },
  { key: key(0x23), type: 3, path: 1, route: [0x22], name: 'Стая София', advert: nowS() - 3600, lat: 0, lon: 0 },
  { key: key(0x24), type: 4, path: 0xff, name: 'Сензор 1', advert: nowS() - 86400, lat: 0, lon: 0 }
];
// queued messages for SYNC_NEXT_MESSAGE (V3: snr×4, 2 reserved, …)
function dmV3(c, text, snr4) { const h = Buffer.alloc(16); h[0] = 16; h.writeInt8(snr4, 1); c.key.copy(h, 4, 0, 6); h[10] = 1; h[11] = 0; h.writeUInt32LE(nowS() - 30, 12); return Buffer.concat([h, Buffer.from(text)]); }
function chV3(idx, text, snr4) { const h = Buffer.alloc(11); h[0] = 17; h.writeInt8(snr4, 1); h[4] = idx; h[5] = 2; h[6] = 0; h.writeUInt32LE(nowS() - 20, 7); return Buffer.concat([h, Buffer.from(text)]); }
// raw over-the-air packets for LOG_RX_DATA (0x88, snr×4, rssi, raw)
function rxlog(snr4, rssi, raw) { const h = Buffer.alloc(3); h[0] = 0x88; h.writeInt8(snr4, 1); h.writeInt8(rssi, 2); return Buffer.concat([h, raw]); }
function advertRaw(c) { const p = Buffer.alloc(101); c.key.copy(p, 0); p.writeUInt32LE(nowS(), 32); p[100] = 0x80 | c.type; return Buffer.concat([Buffer.from([0x11, 0]), p, Buffer.from(c.name)]); }
function floodTxtRaw(viaSeed, destSeed, srcSeed) { return Buffer.concat([Buffer.from([0x09, 1, viaSeed, destSeed, srcSeed, 0xaa, 0xbb]), Buffer.alloc(16, 0x5a)]); }
let queue = null;
const ME = { name: 'Тест Кора', lat: 42.6977, lon: 23.3219, freq: 869.525, bw: 250, sf: 11, cr: 5, tx: 22, multi: 0, locPol: 0, tel: 0, manual: 0 };
const chans = [{ name: 'Public', secret: Buffer.alloc(16, 1) }, { name: 'Пловдив', secret: Buffer.alloc(16, 2) }];
const LATE = { key: key(0x25), type: 2, path: 0, name: 'Нов репитър', advert: nowS(), lat: 42.70, lon: 23.33 };

net.createServer((s) => {
  let buf = Buffer.alloc(0);
  const send = (body) => { const h = Buffer.alloc(3); h[0] = 0x3e; h.writeUInt16LE(body.length, 1); s.write(Buffer.concat([h, body])); };
  s.write('boot log line\r\n');           // debug text before frames must be ignored
  s.on('error', () => {});
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      const i = buf.indexOf(0x3c);
      if (i < 0 || buf.length < i + 3) return;
      const l = buf.readUInt16LE(i + 1);
      if (buf.length < i + 3 + l) return;
      const b = buf.subarray(i + 3, i + 3 + l); buf = buf.subarray(i + 3 + l);
      const c = b[0];
      console.log('CMD', c);
      if (c === 1) {            // APP_START → SELF_INFO
        const r = Buffer.alloc(58); r[0] = 5; r[1] = 1; r[2] = ME.tx; r[3] = 22; SELF.copy(r, 4);
        r.writeInt32LE(Math.round(ME.lat * 1e6), 36); r.writeInt32LE(Math.round(ME.lon * 1e6), 40); r.writeUInt32LE(Math.round(ME.freq * 1000), 48); r.writeUInt32LE(Math.round(ME.bw * 1000), 52); r[56] = ME.sf; r[57] = ME.cr; r[44] = ME.multi; r[45] = ME.locPol; r[46] = ME.tel; r[47] = ME.manual;
        send(Buffer.concat([r, Buffer.from(ME.name)]));
      } else if (c === 22) {    // DEVICE_QUERY → DEVICE_INFO
        const r = Buffer.alloc(80); r[0] = 13; r[1] = 8; r[2] = 175; r[3] = 8;
        str('12 Sep 2026', 12).copy(r, 8); str('Heltec V3', 40).copy(r, 20); str('v1.9.0', 20).copy(r, 60);
        send(r);
      } else if (c === 6) send(Buffer.from([0]));
      else if (c === 4) {        // GET_CONTACTS
        const st = Buffer.alloc(5); st[0] = 2; st.writeUInt32LE(contacts.length, 1); send(st);
        for (const k of contacts) send(contact(3, k));
        const e = Buffer.alloc(5); e[0] = 4; e.writeUInt32LE(nowS(), 1); send(e);
      } else if (c === 31) {     // GET_CHANNEL (8 slots, empty ones zeroed)
        const idx = b[1];
        if (idx > 7) { send(Buffer.from([1, 2])); continue; }
        const r = Buffer.alloc(50); r[0] = 18; r[1] = idx;
        if (chans[idx]) { str(chans[idx].name, 32).copy(r, 2); chans[idx].secret.copy(r, 34); }
        send(r);
      } else if (c === 32) {     // SET_CHANNEL
        const idx = b[1], name = b.subarray(2, 34).toString().replace(/\0.*$/, ''), sec = Buffer.from(b.subarray(34, 50));
        chans[idx] = name ? { name, secret: sec } : null; console.log('SETCHAN', idx, name); send(Buffer.from([0]));
      } else if (c === 8) { ME.name = b.subarray(1).toString(); console.log('SETNAME', ME.name); send(Buffer.from([0])); }
      else if (c === 14) { ME.lat = b.readInt32LE(1) / 1e6; ME.lon = b.readInt32LE(5) / 1e6; send(Buffer.from([0])); }
      else if (c === 11) { ME.freq = b.readUInt32LE(1) / 1000; ME.bw = b.readUInt32LE(5) / 1000; ME.sf = b[9]; ME.cr = b[10]; console.log('SETRADIO', ME.freq, ME.bw, ME.sf, ME.cr); send(Buffer.from([0])); }
      else if (c === 12) { ME.tx = b[1]; send(Buffer.from([0])); }
      else if (c === 7) { console.log('ADVERT', b[1]); send(Buffer.from([0])); }
      else if (c === 17) {       // EXPORT_CONTACT → the advert packet
        const k = b.length >= 33 ? contacts.find(x => x.key.equals(b.subarray(1, 33))) : { key: SELF, type: 1, name: ME.name };
        send(k ? Buffer.concat([Buffer.from([11]), advertRaw(k)]) : Buffer.from([1, 2]));
      } else if (c === 18) {     // IMPORT_CONTACT
        const raw = b.subarray(1), key = Buffer.from(raw.subarray(2, 34)), name = raw.subarray(103).toString();
        if (!contacts.some(x => x.key.equals(key))) contacts.push({ key, type: raw[102] & 15, path: 0xff, name, advert: nowS(), lat: 0, lon: 0 });
        console.log('IMPORT', name); send(Buffer.from([0]));
      } else if (c === 19) { console.log('REBOOT');
      } else if (c === 20) { const r = Buffer.alloc(11); r[0] = 12; r.writeUInt16LE(3950, 1); send(r); }
      else if (c === 10) {
        if (!queue) {
          // room post: signed text (txt_type 2) with the author's 4-byte key prefix
          const room = dmV3(contacts[2], '', 12); room[11] = 2;
          queue = [dmV3(contacts[0], 'Здрасти от Иван', 30), chV3(1, 'Пешо: Сбирка в 20ч', -6), Buffer.concat([room, contacts[0].key.subarray(0, 4), Buffer.from('Пост в стаята')])];
        }
        if (queue.length) { send(queue.shift()); continue; }
        send(Buffer.from([10]));
        if (!s._pushed) { s._pushed = true; setTimeout(() => {
          send(contact(0x8a, LATE)); const a = Buffer.alloc(33); a[0] = 0x80; contacts[0].key.copy(a, 1); send(a);
          send(rxlog(37, -88, advertRaw(contacts[1])));                 // repeater heard directly
          send(rxlog(-10, -115, floodTxtRaw(0x22, 0x11, 0x21)));       // Иван → me, relayed by the repeater
          queue.push(dmV3(contacts[0], 'Второ съобщение', 20)); send(Buffer.from([0x83]));   // MSG_WAITING
        }, 1500); }
      } else if (c === 26 || c === 27 || c === 39 || c === 36) {
        const sent = Buffer.alloc(10); sent[0] = 6; sent[1] = 1; sent.writeUInt32LE(0x1234, 2); sent.writeUInt32LE(4000, 6); send(sent);
        const keyOf = (off) => contacts.concat([LATE]).find(x => x.key.equals(b.subarray(off, off + 32)));
        if (c === 26) {                                       // LOGIN: 'тайна' = admin, '' = guest, else fail
          const k = keyOf(1), pwd = b.subarray(33).toString();
          console.log('LOGIN', pwd);
          setTimeout(() => { const r = Buffer.alloc(8); r[0] = pwd === 'тайна' || pwd === '' ? 0x85 : 0x86; r[1] = pwd === 'тайна' ? 1 : 0; k.key.copy(r, 2, 0, 6); send(r); }, 200);
        } else if (c === 27) {                                // STATUS
          const k = keyOf(1);
          setTimeout(() => { const r = Buffer.alloc(60); r[0] = 0x87; k.key.copy(r, 2, 0, 6); let o = 8;
            r.writeUInt16LE(4012, o); r.writeUInt16LE(1, o + 2); r.writeInt16LE(-117, o + 4); r.writeInt16LE(-92, o + 6); r.writeUInt32LE(5000, o + 8); r.writeUInt32LE(3100, o + 12);
            r.writeUInt32LE(720, o + 16); r.writeUInt32LE(86400 * 3 + 3600, o + 20); r.writeUInt32LE(2000, o + 24); r.writeUInt32LE(1100, o + 28); r.writeUInt32LE(4200, o + 32); r.writeUInt32LE(800, o + 36);
            r.writeUInt16LE(2, o + 40); r.writeInt16LE(26, o + 42); r.writeUInt16LE(5, o + 44); r.writeUInt16LE(40, o + 46); r.writeUInt32LE(1500, o + 48); send(r); }, 200);
        } else if (c === 39) {                                // TELEMETRY (Cayenne LPP: ch1 voltage 3.95 V, ch2 temp 21.5 °C, ch2 humidity 55 %)
          const k = keyOf(4);
          setTimeout(() => { const h = Buffer.alloc(8); h[0] = 0x8b; k.key.copy(h, 2, 0, 6);
            send(Buffer.concat([h, Buffer.from([1, 116, 0x01, 0x8b, 2, 103, 0x00, 0xd7, 2, 104, 110])])); }, 200);
        } else {                                              // TRACE: tag, auth, flags, path → answer with SNRs
          const tag = b.readUInt32LE(1), path = b.subarray(10);
          console.log('TRACE', path.toString('hex'));
          setTimeout(() => { const h = Buffer.alloc(12); h[0] = 0x89; h[2] = path.length; h[3] = 0; h.writeUInt32LE(tag, 4);
            const snr = Buffer.from(Array.from({ length: path.length + 1 }, (_, i) => (40 - i * 8) & 0xff)); send(Buffer.concat([h, path, snr])); }, 300);
        }
      } else if (c === 13) { console.log('RESETPATH'); send(Buffer.from([0])); }
      else if (c === 52) {        // PATH DISCOVERY → SENT, then the path there (via the repeater) and back
        const k = contacts.find(x => x.key.equals(b.subarray(2, 34)));
        const r = Buffer.alloc(10); r[0] = 6; r[1] = 1; r.writeUInt32LE(0x5555, 2); r.writeUInt32LE(3000, 6); send(r);
        console.log('DISCOVER');
        if (k) setTimeout(() => { const h = Buffer.alloc(8); h[0] = 0x8d; k.key.copy(h, 2, 0, 6); send(Buffer.concat([h, Buffer.from([1, 0x22, 2, 0x22, 0x21])])); }, 300);
      } else if (c === 56) {      // GET_STATS radio: noise −112 dBm, last RSSI −90, SNR 6, air 120 s / 900 s
        if (b[1] !== 1) { send(Buffer.from([1, 1])); continue; }
        const r = Buffer.alloc(14); r[0] = 24; r[1] = 1; r.writeInt16LE(-112, 2); r.writeInt8(-90, 4); r.writeInt8(24, 5); r.writeUInt32LE(120, 6); r.writeUInt32LE(900, 10); send(r);
      } else if (c === 38) { ME.manual = b[1]; ME.tel = b[2]; ME.locPol = b[3]; ME.multi = b[4]; console.log('OTHER', b[1], b[2], b[3], b[4]); send(Buffer.from([0])); }
      else if (c === 2) {      // SEND_TXT_MSG → SENT, then confirmation
        const r = Buffer.alloc(10); r[0] = 6; r[1] = 0; r.writeUInt32LE(0xabcdef01, 2); r.writeUInt32LE(3000, 6); send(r);
        console.log('DM', b.subarray(13).toString());
        if (b.subarray(13).toString() === 'trigger-ping') setTimeout(() => { queue.push(dmV3(contacts[0], 'Ping', 22)); queue[queue.length - 1].writeUInt32LE(nowS(), 12); send(Buffer.from([0x83])); }, 400);   // test: Иван asks "Ping" now
        setTimeout(() => { const k = Buffer.alloc(9); k[0] = 0x82; k.writeUInt32LE(0xabcdef01, 1); k.writeUInt32LE(850, 5); send(k); }, 300);
      } else if (c === 3) { console.log('CHAN', b[2], b.subarray(7).toString()); send(Buffer.from([0])); }
      else if (c === 30) {
        const k = contacts.concat([LATE]).find(x => x.key.equals(b.subarray(1, 33)));
        send(k ? contact(3, k) : Buffer.from([1, 2]));
      } else if (c === 15) {
        const n = contacts.findIndex(x => x.key.equals(b.subarray(1, 33)));
        if (n >= 0) { contacts.splice(n, 1); send(Buffer.from([0])); console.log('REMOVED'); } else send(Buffer.from([1, 2]));
      } else send(Buffer.from([1, 1]));
    }
  });
}).listen(port, '127.0.0.1', () => console.log('fake MeshCore on', port));
