// Fake Meshtastic node for tests: TCP :4403 (stream framing) + HTTP API (/api/v1/toradio|fromradio).
// Replays a recorded config stream (data/stream.bin) and answers admin requests.
// usage: node fake-node.js <server-dir> <stream.bin> [tcpPort] [httpPort]
const net = require('net');
const http = require('http');
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const { MeshConnection } = require(path.join(dir, 'connection.js'));
const mc = new MeshConnection({});
const T = mc.t;
const TCP_PORT = +process.argv[4] || 14403, HTTP_PORT = +process.argv[5] || 18080;

// split recorded stream into FromRadio messages
const rec = fs.readFileSync(process.argv[3]);
const frames = [];
for (let i = 0; i < rec.length - 4;) {
  if (rec[i] === 0x94 && rec[i + 1] === 0xc3) {
    const len = rec.readUInt16BE(i + 2);
    if (len > 0 && len <= 512 && i + 4 + len <= rec.length) {
      try { frames.push(T.FromRadio.decode(rec.subarray(i + 4, i + 4 + len))); i += 4 + len; continue; } catch (_) {}
    }
  }
  i++;
}
const MY0 = (frames.find(f => f.myInfo) || {}).myInfo.myNodeNum >>> 0;
const MY = process.argv[6] ? (parseInt(process.argv[6], 16) >>> 0) : MY0;   // optional: pretend to be another radio
console.log('fake-node: frames', frames.length, 'my', MY.toString(16));
const now = () => Math.floor(Date.now() / 1000);
const enc = (obj) => Buffer.from(T.FromRadio.encode(T.FromRadio.fromObject(obj)).finish());
const frame = (b) => { const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([Buffer.from([0x94, 0xc3]), l, b]); };
let lastToRadio = [];

// 3.9.6: current firmware knows two special nonces — 69420 = settings only, 69421 = node list only.
// 7th argument "old" = pretend to be older firmware (ignores them, always sends everything).
const OLD_FW = process.argv[7] === 'old';
const nonces = [];
function configStream(nonce) {
  const out = [];
  nonces.push(nonce);
  const only = OLD_FW ? 0 : nonce === 69420 ? 'cfg' : nonce === 69421 ? 'nodes' : 0;
  for (const f of frames) {
    if (f.packet || f.queueStatus) continue;
    const isNode = !!f.nodeInfo, mineNode = isNode && ((f.nodeInfo.num >>> 0) === MY0);
    if (only === 'cfg' && isNode && !mineNode) continue;
    if (only === 'nodes' && !isNode && !f.configCompleteId) continue;
    if (f.configCompleteId) { out.push(enc({ configCompleteId: nonce })); continue; }
    if (MY !== MY0 && f.myInfo) { out.push(enc({ myInfo: { ...T.FromRadio.toObject(f).myInfo, myNodeNum: MY } })); continue; }
    if (MY !== MY0 && f.nodeInfo && (f.nodeInfo.num >>> 0) === MY0) { const o = T.FromRadio.toObject(f, { bytes: String }); o.nodeInfo.num = MY; o.nodeInfo.user = { ...(o.nodeInfo.user || {}), longName: 'Fake Radio B', shortName: 'FKB' }; out.push(enc(o)); continue; }
    out.push(Buffer.from(T.FromRadio.encode(f).finish()));
  }
  return out;
}
function livePackets() {
  const peer = 0x31bf2d18;
  const tele = T.Telemetry.encode(T.Telemetry.fromObject({ time: 1441, deviceMetrics: { batteryLevel: 77, voltage: 3.95, channelUtilization: 4.5, airUtilTx: 0.7, uptimeSeconds: 999 } })).finish();
  const stats = T.Telemetry.encode(T.Telemetry.fromObject({ time: 50, localStats: { noiseFloor: -118, numOnlineNodes: 5, numTotalNodes: 25, numPacketsRx: 300, numPacketsTx: 40 } })).finish();
  return [
    enc({ packet: { from: peer, to: 0xffffffff, id: 1001 + Math.floor(Math.random() * 1e6), channel: 0, rxTime: 1441, rxSnr: 6.25, rxRssi: -97, hopStart: 3, hopLimit: 3, decoded: { portnum: 1, payload: Buffer.from('здравей от теста') } } }),
    enc({ packet: { from: peer, to: 0xffffffff, id: 2001 + Math.floor(Math.random() * 1e6), channel: 0, rxTime: 1441, rxSnr: 6.25, rxRssi: -97, hopStart: 3, hopLimit: 2, decoded: { portnum: 67, payload: tele } } }),
    enc({ packet: { from: MY, to: 0xffffffff, id: 3001 + Math.floor(Math.random() * 1e6), channel: 0, decoded: { portnum: 67, payload: stats } } }),
    enc({ packet: { from: peer, to: 0xffffffff, id: 5001 + Math.floor(Math.random() * 1e6), channel: 0, rxSnr: 6.25, rxRssi: -97, hopStart: 3, hopLimit: 2, decoded: { portnum: 71, payload: mc.root.lookupType('meshtastic.NeighborInfo').encode({ nodeId: peer, neighbors: [{ nodeId: 0x11223344, snr: 4.5 }, { nodeId: MY, snr: 7 }] }).finish() } } }),
    enc({ logRecord: { message: 'WiFi disconnected (test line)', level: 40, source: 'WiFi' } }),
    enc({ packet: { from: 0x11223344, to: 0xffffffff, id: 4001, channel: 3, rxSnr: -12.5, rxRssi: -121, hopStart: 3, hopLimit: 1, encrypted: Buffer.from('0123456789abcdef') } })
  ];
}
// reaction to a ToRadio from the client
function onToRadio(tr, push) {
  lastToRadio.push(Object.keys(tr.toJSON()));
  if (tr.heartbeat) console.log('fake-node: HB nonce=' + (tr.heartbeat.nonce || 0));
  if (tr.disconnect) console.log('fake-node: BYE');
  if (tr.wantConfigId) { for (const b of configStream(tr.wantConfigId)) push(b); setTimeout(() => livePackets().forEach(push), 300); return; }
  if (tr.packet && tr.packet.decoded) {
    const d = tr.packet.decoded;
    if (d.portnum === 6) {
      const a = T.AdminMessage.decode(d.payload);
      let resp = null;
      const has = (k) => Object.prototype.hasOwnProperty.call(a, k);
      const CFG_SECS = mc.root.lookupType('meshtastic.Config').oneofs.payloadVariant.oneof;
      const MOD_SECS = mc.root.lookupType('meshtastic.ModuleConfig').oneofs.payloadVariant.oneof;
      if (has('getConfigRequest')) {
        const sec = CFG_SECS[a.getConfigRequest | 0];
        const cfg = (frames.find(f => f.config && f.config[sec]) || {}).config;
        if (cfg) resp = { getConfigResponse: T.FromRadio.toObject(T.FromRadio.fromObject({ config: cfg }), { defaults: false }).config };
      } else if (has('getModuleConfigRequest')) {
        const sec = MOD_SECS[a.getModuleConfigRequest | 0];
        const mcf = (frames.find(f => f.moduleConfig && f.moduleConfig[sec]) || {}).moduleConfig;
        if (mcf) resp = { getModuleConfigResponse: T.FromRadio.toObject(T.FromRadio.fromObject({ moduleConfig: mcf }), { defaults: false }).moduleConfig };
      } else if (has('getOwnerRequest')) {
        resp = { getOwnerResponse: { id: '!' + MY.toString(16), longName: MY === MY0 ? 'Fake Owner' : 'Fake Radio B', shortName: 'FKO' } };
      } else if (has('getDeviceMetadataRequest')) {
        resp = { getDeviceMetadataResponse: { firmwareVersion: '2.7.0.fake', hwModel: 43, role: 0, hasWifi: true, hasBluetooth: true } };
      } else if (has('getCannedMessageModuleMessagesRequest')) {
        resp = { getCannedMessageModuleMessagesResponse: 'Здравей|ОК|Връщам се' };
      } else if (a.getChannelRequest) {
        const ch = (frames.find(f => f.channel && (f.channel.index | 0) === a.getChannelRequest - 1) || {}).channel;
        if (ch) resp = { getChannelResponse: T.FromRadio.toObject(T.FromRadio.fromObject({ channel: ch }), { defaults: false }).channel };
      } else if (a.setOwner || a.setConfig || a.setModuleConfig || a.setChannel || a.rebootSeconds || has('setCannedMessageModuleMessages') || has('beginEditSettings') || has('commitEditSettings') || has('setTimeOnly') || has('nodedbReset') || has('factoryResetConfig')) {
        console.log('fake-node: SET', JSON.stringify(T.AdminMessage.toObject(a, { enums: String, bytes: String })));
      }
      if (resp && d.wantResponse) {
        const payload = T.AdminMessage.encode(T.AdminMessage.fromObject(resp)).finish();
        push(enc({ packet: { from: MY, to: MY, id: 9000 + Math.floor(Math.random() * 1e5), decoded: { portnum: 6, payload, requestId: tr.packet.id } } }));
      }
    }
    // remote node answers our requests (position / telemetry / nodeinfo / traceroute)
    if (d.wantResponse && [3, 4, 67, 70].includes(d.portnum) && tr.packet.to !== MY) {
      const to = tr.packet.to >>> 0;
      let payload;
      if (d.portnum === 3) payload = T.Position.encode(T.Position.fromObject({ latitudeI: 426800000, longitudeI: 233300000, altitude: 600, time: 1441 })).finish();
      if (d.portnum === 4) payload = T.User.encode(T.User.fromObject({ id: '!' + to.toString(16), longName: 'Отговорил нод', shortName: 'OTG', hwModel: 43 })).finish();
      if (d.portnum === 67) payload = T.Telemetry.encode(T.Telemetry.fromObject({ deviceMetrics: { batteryLevel: 55, voltage: 3.8 } })).finish();
      if (d.portnum === 70) payload = mc.root.lookupType('meshtastic.RouteDiscovery').encode({ route: [0x11223344], snrTowards: [24, 30], routeBack: [0x11223344], snrBack: [20, 28] }).finish();
      setTimeout(() => push(enc({ packet: { from: to, to: MY, id: 8000 + Math.floor(Math.random() * 1e5), rxSnr: 5, rxRssi: -101, hopStart: 3, hopLimit: 2, decoded: { portnum: d.portnum, payload, requestId: tr.packet.id } } })), 250);
    }
    if (d.portnum === 1) {
      console.log('fake-node: TEXT to', (tr.packet.to >>> 0).toString(16), Buffer.from(d.payload).toString());
      // routing ACK from the destination
      const payload = T.Routing.encode(T.Routing.fromObject({ errorReason: 0 })).finish();
      setTimeout(() => push(enc({ packet: { from: tr.packet.to === 0xffffffff ? MY : tr.packet.to, to: MY, id: 7000, decoded: { portnum: 5, payload, requestId: tr.packet.id } } })), 200);
    }
  }
}

// --- TCP (stream API) — junk debug text between frames on purpose
net.createServer((s) => {
  console.log('fake-node: TCP client');
  let buf = Buffer.alloc(0);
  const push = (b) => { s.write(Buffer.from('INFO | 12:00:00 [Router] log line\r\n')); s.write(frame(b)); };
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4) {
      const i = buf.indexOf(Buffer.from([0x94, 0xc3])); if (i < 0) { buf = Buffer.alloc(0); break; }
      buf = buf.subarray(i); if (buf.length < 4) break;
      const len = buf.readUInt16BE(2); if (buf.length < 4 + len) break;
      try { onToRadio(T.ToRadio.decode(buf.subarray(4, 4 + len)), push); } catch (e) { console.log('bad toradio', e.message); }
      buf = buf.subarray(4 + len);
    }
  });
  s.on('error', () => {});
}).listen(TCP_PORT, '127.0.0.1');

// --- HTTP API
const q = [];
http.createServer((req, res) => {
  if (req.url.startsWith('/api/v1/toradio') && req.method === 'PUT') {
    const ch = []; req.on('data', c => ch.push(c)); req.on('end', () => {
      try { onToRadio(T.ToRadio.decode(Buffer.concat(ch)), (b) => q.push(b)); } catch (e) { console.log('bad http toradio', e.message); }
      res.writeHead(200); res.end();
    }); return;
  }
  if (req.url === '/test/nonces') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(nonces)); return; }
  if (req.url.startsWith('/api/v1/fromradio')) { const b = q.shift(); res.writeHead(200, { 'Content-Type': 'application/x-protobuf' }); res.end(b || Buffer.alloc(0)); return; }
  res.writeHead(404); res.end();
}).listen(HTTP_PORT, '127.0.0.1');
console.log('fake-node: tcp', TCP_PORT, 'http', HTTP_PORT);
