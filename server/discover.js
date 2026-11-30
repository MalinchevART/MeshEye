/* ════════════════════════════════════════════════════════════════════════════
 * MeshEye („Окото на Меша“ / Eye of the Mesh) · discover.js
 * A product of N&M Control · Author: Malinchev ART · co-developed with the MeshControl team
 * Open source · GPL-3.0 · Meshtastic + MeshCore local monitor and client
 * ════════════════════════════════════════════════════════════════════════════ */
// Auto-discovery of radios: mDNS (_meshtastic._tcp), LAN TCP :4403 (Meshtastic) and :5000 (MeshCore) scan with protocol check, USB serial ports by chip.
const os = require('os');
const net = require('net');
const dgram = require('dgram');

// USB VID:PID of chips used on Meshtastic boards
const USB_CHIPS = {
  '303a': 'ESP32-S2/S3 (вграден USB)', '10c4': 'CP210x (ESP32)', '1a86': 'CH340/CH9102 (ESP32)', '0403': 'FTDI',
  '239a': 'nRF52840 (Adafruit/RAK/T-Echo)', '2886': 'Seeed (nRF52/ESP32)', '1915': 'Nordic nRF52', '2e8a': 'RP2040 (Pico)',
  '0483': 'STM32', '1209': 'Open-source USB'
};

function lanBases() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/vEthernet|WSL|docker|veth|br-|virbr|VirtualBox|VMware|Hyper-V|Loopback|tailscale|ZeroTier/i.test(name)) continue;
    for (const n of list || []) {
      if (n.family !== 'IPv4' || n.internal) continue;
      const a = n.address.split('.').map(Number);
      const priv = a[0] === 10 || (a[0] === 192 && a[1] === 168) || (a[0] === 172 && a[1] >= 16 && a[1] <= 31);
      if (priv && !out.some(o => o.base === a.slice(0, 3).join('.'))) out.push({ base: a.slice(0, 3).join('.'), self: n.address, iface: name });
    }
  }
  return out.slice(0, 3);
}

// minimal mDNS PTR query for _meshtastic._tcp.local — firmware with Wi-Fi announces it
function mdns(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const found = new Map();
    let sock;
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch (_) { return resolve([]); }
    const name = ['_meshtastic', '_tcp', 'local'];
    const q = [Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0])];
    for (const p of name) { q.push(Buffer.from([p.length])); q.push(Buffer.from(p)); }
    q.push(Buffer.from([0, 0, 12, 0, 1]));       // end, type PTR, class IN
    const pkt = Buffer.concat(q);
    sock.on('message', (msg, rinfo) => {
      if (msg.includes(Buffer.from('_meshtastic'))) {
        // instance name is usually "Meshtastic_xxxx" — take printable runs as a hint
        const txt = msg.toString('latin1').match(/Meshtastic[_ -][0-9a-zA-Z]{2,8}/);
        found.set(rinfo.address, { ip: rinfo.address, name: txt ? txt[0] : '', via: 'mDNS' });
      }
    });
    sock.on('error', () => {});
    sock.bind(0, () => {
      try { sock.setMulticastTTL(255); } catch (_) {}
      try { sock.send(pkt, 5353, '224.0.0.251'); setTimeout(() => { try { sock.send(pkt, 5353, '224.0.0.251'); } catch (_) {} }, 600); } catch (_) {}
    });
    setTimeout(() => { try { sock.close(); } catch (_) {} resolve([...found.values()]); }, timeoutMs);
  });
}

function portOpen(ip, port, ms) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host: ip, port });
    const done = (ok) => { s.destroy(); resolve(ok); };
    s.setTimeout(ms, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

// connect, ask for the config and read the first frames: confirms a Meshtastic node and gets its name
function probeMeshtastic(ip, mc, ms = 2500) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host: ip, port: 4403 });
    let buf = Buffer.alloc(0), my = null, name = '', short = '', hw = '', ok = false, fin = false;
    const done = () => { if (fin) return; fin = true; s.destroy(); resolve(ok ? { ip, name, short, hw, num: my, via: 'TCP' } : null); };
    s.setTimeout(ms, done);
    s.once('error', done);
    s.on('connect', () => {
      const body = Buffer.from(mc.t.ToRadio.encode(mc.t.ToRadio.fromObject({ wantConfigId: 69421 })).finish()); // 69421 = node list only
      const len = Buffer.alloc(2); len.writeUInt16BE(body.length);
      s.write(Buffer.concat([Buffer.from([0x94, 0xc3]), len, body]));
    });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const i = buf.indexOf(Buffer.from([0x94, 0xc3]));
        if (i < 0 || buf.length < i + 4) break;
        const l = buf.readUInt16BE(i + 2);
        if (buf.length < i + 4 + l) break;
        try {
          const f = mc.t.FromRadio.decode(buf.subarray(i + 4, i + 4 + l));
          ok = true;
          if (f.myInfo) my = f.myInfo.myNodeNum >>> 0;
          if (f.nodeInfo && my != null && (f.nodeInfo.num >>> 0) === my && f.nodeInfo.user) {
            name = f.nodeInfo.user.longName || ''; short = f.nodeInfo.user.shortName || ''; hw = mc.hwName(f.nodeInfo.user.hwModel);
            return done();
          }
        } catch (_) {}
        buf = buf.subarray(i + 4 + l);
      }
    });
  });
}

// MeshCore Wi-Fi companion (TCP :5000): send APP_START, expect SELF_INFO (code 5) with the radio name
function probeMeshCore(ip, port = 5000, ms = 2500) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host: ip, port });
    let buf = Buffer.alloc(0), fin = false;
    const done = (r) => { if (fin) return; fin = true; s.destroy(); resolve(r || null); };
    s.setTimeout(ms, () => done(null));
    s.once('error', () => done(null));
    s.on('connect', () => {
      const body = Buffer.concat([Buffer.from([1, 3]), Buffer.from('      '), Buffer.from('MeshEye')]);
      const h = Buffer.alloc(3); h[0] = 0x3c; h.writeUInt16LE(body.length, 1);
      s.write(Buffer.concat([h, body]));
    });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const i = buf.indexOf(0x3e);
      if (i < 0 || buf.length < i + 3) return;
      const l = buf.readUInt16LE(i + 1);
      if (buf.length < i + 3 + l) return;
      const b = buf.subarray(i + 3, i + 3 + l);
      if (b[0] !== 5 || b.length < 58) return done(null);
      const nb = b.subarray(58); const z = nb.indexOf(0);
      done({ ip, port, net: 'meshcore', name: (z < 0 ? nb : nb.subarray(0, z)).toString('utf8').trim(), via: 'TCP' });
    });
  });
}

async function discover(mc, skipIps = []) {
  const bases = lanBases();
  const mdnsP = mdns();
  // 1) fast scan of :4403 on the local /24 networks (limited parallelism — Windows dislikes 250 sockets at once)
  const open = [], openMc = [];
  for (const b of bases) {
    const ips = [];
    for (let i = 1; i <= 254; i++) { const ip = b.base + '.' + i; if (ip !== b.self) ips.push(ip); }
    let k = 0;
    await Promise.all(Array.from({ length: 64 }, async () => {
      while (k < ips.length) {
        const ip = ips[k++];
        if (skipIps.includes(ip)) { ((skipIps.mc || []).includes(ip) ? openMc : open).push(ip); continue; }   // a MeshCore radio of ours stays MeshCore               // 3.9.8: ours — never touched (even a bare connect kicks our link)
        const [a, c] = await Promise.all([portOpen(ip, 4403, 700), portOpen(ip, 5000, 700)]);
        if (a) open.push(ip);
        if (c) openMc.push(ip);
      }
    }));
  }
  const fromMdns = await mdnsP;
  for (const m of fromMdns) if (!open.includes(m.ip)) open.push(m.ip);
  // 2) protocol check (skips radios we are already connected to — a second TCP client would kick ours)
  const found = [];
  for (const ip of open) {
    if (skipIps.includes(ip)) { found.push({ ip, name: '', via: 'TCP', connected: true }); continue; }
    const r = await probeMeshtastic(ip, mc);
    const m = fromMdns.find(x => x.ip === ip);
    if (r) found.push({ ...r, mdns: !!m });
    else if (m) found.push({ ip, name: m.name, via: 'mDNS', unconfirmed: true });
  }
  for (const ip of openMc) {
    if (skipIps.includes(ip)) { found.push({ ip, port: 5000, net: 'meshcore', name: '', via: 'TCP', connected: true }); continue; }
    const r = await probeMeshCore(ip);
    if (r) found.push(r);
  }
  return { bases: bases.map(b => b.base + '.0/24 (' + b.iface + ')'), mdns: fromMdns.length, found };
}

function annotatePorts(ports) {
  if (!Array.isArray(ports)) return ports;
  return ports.map(p => {
    const vid = String(p.vendorId || '').toLowerCase();
    const chip = USB_CHIPS[vid] || '';
    return { ...p, chip, likely: !!chip };
  }).sort((a, b) => (b.likely ? 1 : 0) - (a.likely ? 1 : 0));
}

module.exports = { discover, annotatePorts, lanBases, probeMeshCore };
