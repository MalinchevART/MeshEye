// Test double for @stoprocent/noble: two "paired" radios that advertise.
//   Meshtastic_fa11  → GATT bridge to a fake-node TCP port   (FAKE_BLE_MT, default 14406)
//   MeshCore-fa22    → Nordic UART bridge to fake-meshcore   (FAKE_BLE_MC, default 15001)
// The bridge turns GATT writes into the TCP stream framing and back, exactly what a radio does.
const { EventEmitter } = require('events');
const net = require('net');
const MT_PORT = +process.env.FAKE_BLE_MT || 14406, MC_PORT = +process.env.FAKE_BLE_MC || 15001;

class Char extends EventEmitter { constructor(uuid) { super(); this.uuid = uuid; } async subscribeAsync() { this.sub = true; } }

function mtPeripheral() {
  const p = new EventEmitter();
  Object.assign(p, { id: 'fa11fa11fa11', address: 'fa:11:fa:11:fa:11', rssi: -60, advertisement: { localName: 'Meshtastic_fa11', serviceUuids: ['6ba1b21815a8461f9fa85dcae273eafd'] } });
  let sock, q = [], buf = Buffer.alloc(0);
  const to = new Char('f75c76d2129e4dada1dd7866124401e7'), from = new Char('2c55e69e499311edb8780242ac120002'), num = new Char('ed9da18ca8004f66a670aa7547e34453');
  p.connectAsync = () => new Promise((res, rej) => {
    sock = net.connect(MT_PORT, '127.0.0.1', res); sock.on('error', rej);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4) {
        const i = buf.indexOf(Buffer.from([0x94, 0xc3])); if (i < 0) { buf = Buffer.alloc(0); break; }
        buf = buf.subarray(i); if (buf.length < 4) break;
        const n = buf.readUInt16BE(2); if (buf.length < 4 + n) break; q.push(Buffer.from(buf.subarray(4, 4 + n))); buf = buf.subarray(4 + n);
      }
      if (num.sub) num.emit('data', Buffer.from([q.length & 255, 0, 0, 0]), true);
    });
    sock.on('close', () => p.emit('disconnect'));
  });
  to.writeAsync = async (b) => { const l = Buffer.alloc(4); l[0] = 0x94; l[1] = 0xc3; l.writeUInt16BE(b.length, 2); sock.write(Buffer.concat([l, b])); };
  from.readAsync = async () => q.shift() || Buffer.alloc(0);
  p.discoverSomeServicesAndCharacteristicsAsync = async () => ({ services: [], characteristics: [to, from, num] });
  p.disconnectAsync = async () => { try { sock.destroy(); } catch (_) {} };
  return p;
}

function mcPeripheral() {
  const p = new EventEmitter();
  Object.assign(p, { id: 'fa22fa22fa22', address: 'fa:22:fa:22:fa:22', rssi: -70, advertisement: { localName: 'MeshCore-fa22', serviceUuids: ['6e400001b5a3f393e0a9e50e24dcca9e'] } });
  let sock, buf = Buffer.alloc(0);
  const rx = new Char('6e400002b5a3f393e0a9e50e24dcca9e'), tx = new Char('6e400003b5a3f393e0a9e50e24dcca9e');
  p.connectAsync = () => new Promise((res, rej) => {
    sock = net.connect(MC_PORT, '127.0.0.1', res); sock.on('error', rej);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 3) {
        const i = buf.indexOf(0x3e); if (i < 0) { buf = Buffer.alloc(0); break; } buf = buf.subarray(i); if (buf.length < 3) break; const n = buf.readUInt16LE(1); if (buf.length < 3 + n) break; tx.emit('data', Buffer.from(buf.subarray(3, 3 + n)), true); buf = buf.subarray(3 + n); }
    });
    sock.on('close', () => p.emit('disconnect'));
  });
  rx.writeAsync = async (b) => { const l = Buffer.alloc(3); l[0] = 0x3c; l.writeUInt16LE(b.length, 1); sock.write(Buffer.concat([l, b])); };
  p.discoverSomeServicesAndCharacteristicsAsync = async () => ({ services: [], characteristics: [rx, tx] });
  p.disconnectAsync = async () => { try { sock.destroy(); } catch (_) {} };
  return p;
}

const n = new EventEmitter();
n.state = 'poweredOn';
const radios = [mtPeripheral(), mcPeripheral()];
n.startScanningAsync = async () => { setTimeout(() => radios.forEach(r => n.emit('discover', r)), 50); };
n.stopScanningAsync = async () => {};
module.exports = n;
