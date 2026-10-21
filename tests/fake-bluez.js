// Fake BlueZ (org.bluez on a private "system" D-Bus) for the Linux Bluetooth path.
// Exposes one adapter (hci0) and two PAIRED radios, exactly the objects bluetoothd would show:
//   Meshtastic_fa33  → GATT bridge to a fake-node TCP port      (argv[2], default 14407)
//   MeshCore-fa44    → Nordic UART bridge to fake-meshcore      (argv[3], default 15002)
// usage: DBUS_SYSTEM_BUS_ADDRESS=unix:path=/tmp/x.sock node fake-bluez.js [mtPort] [mcPort]
// needs the dbus-next package (installed next to the server by the Linux installer).
const path = require('path');
const dbus = require(require.resolve('dbus-next', { paths: [path.join(__dirname, '..', 'server')] }));
const net = require('net');
const { Interface, ACCESS_READ } = dbus.interface;
const { Variant } = dbus;
const MT_PORT = +process.argv[2] || 14407, MC_PORT = +process.argv[3] || 15002;

const bus = dbus.systemBus();
const objects = new Map();          // path → { iface: {prop: Variant} }
const ADAPTER = '/org/bluez/hci0';

class ObjMgr extends Interface {
  GetManagedObjects() { const o = {}; for (const [p, ifs] of objects) o[p] = ifs; return o; }
  InterfacesAdded(p, ifs) { return [p, ifs]; }
}
ObjMgr.configureMembers({ methods: { GetManagedObjects: { outSignature: 'a{oa{sa{sv}}}' } }, signals: { InterfacesAdded: { signature: 'oa{sa{sv}}' } } });

class Adapter extends Interface {
  get Address() { return '00:11:22:33:44:55'; } get Powered() { return true; } get Discovering() { return this._d || false; }
  StartDiscovery() { this._d = true; } StopDiscovery() { this._d = false; } SetDiscoveryFilter() {}
}
Adapter.configureMembers({ properties: { Address: { signature: 's', access: ACCESS_READ }, Powered: { signature: 'b', access: ACCESS_READ }, Discovering: { signature: 'b', access: ACCESS_READ } },
  methods: { StartDiscovery: {}, StopDiscovery: {}, SetDiscoveryFilter: { inSignature: 'a{sv}' } } });

class Char extends Interface {
  constructor(uuid, svc, flags) { super('org.bluez.GattCharacteristic1'); this._uuid = uuid; this._svc = svc; this._flags = flags; this._v = Buffer.alloc(0); this.onWrite = () => {}; this.onRead = () => Buffer.alloc(0); }
  get UUID() { return this._uuid; } get Service() { return this._svc; } get Flags() { return this._flags; } get Value() { return this._v; } get Notifying() { return !!this._n; }
  ReadValue() { return this.onRead(); }
  WriteValue(v) { this.onWrite(Buffer.from(v)); }
  StartNotify() { this._n = true; } StopNotify() { this._n = false; }
  notify(b) { this._v = b; if (this._n) Interface.emitPropertiesChanged(this, { Value: b }, []); }
}
Char.configureMembers({ properties: { UUID: { signature: 's', access: ACCESS_READ }, Service: { signature: 'o', access: ACCESS_READ }, Flags: { signature: 'as', access: ACCESS_READ }, Value: { signature: 'ay', access: ACCESS_READ }, Notifying: { signature: 'b', access: ACCESS_READ } },
  methods: { ReadValue: { inSignature: 'a{sv}', outSignature: 'ay' }, WriteValue: { inSignature: 'aya{sv}' }, StartNotify: {}, StopNotify: {} } });

class Svc extends Interface {
  constructor(uuid, dev) { super('org.bluez.GattService1'); this._u = uuid; this._d = dev; }
  get UUID() { return this._u; } get Device() { return this._d; } get Primary() { return true; }
}
Svc.configureMembers({ properties: { UUID: { signature: 's', access: ACCESS_READ }, Device: { signature: 'o', access: ACCESS_READ }, Primary: { signature: 'b', access: ACCESS_READ } } });

class Device extends Interface {
  constructor(o) { super('org.bluez.Device1'); Object.assign(this, o); this._c = false; this._r = false; }
  get Address() { return this.addr; } get AddressType() { return 'random'; } get Name() { return this.name; } get Alias() { return this.name; }
  get Paired() { return true; } get Trusted() { return true; } get Connected() { return this._c; } get ServicesResolved() { return this._r; }
  get UUIDs() { return [this.svcUuid]; } get RSSI() { return -55; } get Adapter() { return ADAPTER; }
  async Connect() { await this.link(); this._c = true; Interface.emitPropertiesChanged(this, { Connected: true }, []); setTimeout(() => { this._r = true; Interface.emitPropertiesChanged(this, { ServicesResolved: true }, []); }, 50); }
  Disconnect() { this.unlink(); this._c = false; this._r = false; Interface.emitPropertiesChanged(this, { Connected: false, ServicesResolved: false }, []); }
}
Device.configureMembers({ properties: Object.fromEntries([['Address', 's'], ['AddressType', 's'], ['Name', 's'], ['Alias', 's'], ['Paired', 'b'], ['Trusted', 'b'], ['Connected', 'b'], ['ServicesResolved', 'b'], ['UUIDs', 'as'], ['RSSI', 'n'], ['Adapter', 'o']].map(([k, s]) => [k, { signature: s, access: ACCESS_READ }])),
  methods: { Connect: {}, Disconnect: {} } });

// D-Bus a{sv} snapshot of an exported interface (for the ObjectManager)
function snap(iface, sigs) { const o = {}; for (const [k, s] of Object.entries(sigs)) o[k] = new Variant(s, iface[k]); return o; }
const CHS = { UUID: 's', Service: 'o', Flags: 'as', Value: 'ay', Notifying: 'b' };

function addRadio(devName, addr, svcUuid, chars, bridge) {
  const dpath = `${ADAPTER}/dev_${addr.replace(/:/g, '_')}`, spath = dpath + '/service0010';
  const dev = new Device({ addr, name: devName, svcUuid });
  const svc = new Svc(svcUuid, dpath);
  const cs = chars.map(([u, f], i) => new Char(u, spath, f));
  bus.export(dpath, dev); bus.export(spath, svc);
  cs.forEach((c, i) => bus.export(spath + '/char00' + (11 + i), c));
  objects.set(dpath, { 'org.bluez.Device1': snap(dev, { Address: 's', AddressType: 's', Name: 's', Alias: 's', Paired: 'b', Trusted: 'b', Connected: 'b', ServicesResolved: 'b', UUIDs: 'as', RSSI: 'n', Adapter: 'o' }) });
  objects.set(spath, { 'org.bluez.GattService1': snap(svc, { UUID: 's', Device: 'o', Primary: 'b' }) });
  cs.forEach((c, i) => objects.set(spath + '/char00' + (11 + i), { 'org.bluez.GattCharacteristic1': snap(c, CHS) }));
  bridge(dev, cs);
}

// Meshtastic: toRadio (write) → framed TCP; TCP frames → fromRadio queue + fromNum notify
addRadio('Meshtastic_fa33', 'FA:33:FA:33:FA:33', '6ba1b218-15a8-461f-9fa8-5dcae273eafd',
  [['f75c76d2-129e-4dad-a1dd-7866124401e7', ['write']], ['2c55e69e-4993-11ed-b878-0242ac120002', ['read']], ['ed9da18c-a800-4f66-a670-aa7547e34453', ['read', 'notify']]],
  (dev, [to, from, num]) => {
    let sock, q = [], buf = Buffer.alloc(0);
    dev.link = () => new Promise((res, rej) => {
      sock = net.connect(MT_PORT, '127.0.0.1', res); sock.on('error', rej);
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 4) {
          const i = buf.indexOf(Buffer.from([0x94, 0xc3])); if (i < 0) { buf = Buffer.alloc(0); break; }
          buf = buf.subarray(i); if (buf.length < 4) break;
          const n = buf.readUInt16BE(2); if (buf.length < 4 + n) break; q.push(Buffer.from(buf.subarray(4, 4 + n))); buf = buf.subarray(4 + n);
        }
        num.notify(Buffer.from([q.length & 255, 0, 0, 0]));
      });
    });
    dev.unlink = () => { try { sock.destroy(); } catch (_) {} };
    to.onWrite = (b) => { const h = Buffer.from([0x94, 0xc3, b.length >> 8, b.length & 255]); sock.write(Buffer.concat([h, b])); };
    from.onRead = () => q.shift() || Buffer.alloc(0);
  });

// MeshCore Companion: Nordic UART — RX (write) → '<' frames, '>' frames → TX notify
addRadio('MeshCore-fa44', 'FA:44:FA:44:FA:44', '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  [['6e400002-b5a3-f393-e0a9-e50e24dcca9e', ['write', 'write-without-response']], ['6e400003-b5a3-f393-e0a9-e50e24dcca9e', ['notify']]],
  (dev, [rx, tx]) => {
    let sock, buf = Buffer.alloc(0);
    dev.link = () => new Promise((res, rej) => {
      sock = net.connect(MC_PORT, '127.0.0.1', res); sock.on('error', rej);
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 3) {
          const i = buf.indexOf(0x3e); if (i < 0) { buf = Buffer.alloc(0); break; } buf = buf.subarray(i); if (buf.length < 3) break;
          const n = buf.readUInt16LE(1); if (buf.length < 3 + n) break; tx.notify(Buffer.from(buf.subarray(3, 3 + n))); buf = buf.subarray(3 + n);
        }
      });
    });
    dev.unlink = () => { try { sock.destroy(); } catch (_) {} };
    rx.onWrite = (b) => { const h = Buffer.alloc(3); h[0] = 0x3c; h.writeUInt16LE(b.length, 1); sock.write(Buffer.concat([h, b])); };
  });

objects.set(ADAPTER, { 'org.bluez.Adapter1': { Address: new Variant('s', '00:11:22:33:44:55'), Powered: new Variant('b', true) } });
bus.export(ADAPTER, new Adapter('org.bluez.Adapter1'));
bus.export('/', new ObjMgr('org.freedesktop.DBus.ObjectManager'));
bus.requestName('org.bluez', 0).then(() => console.log('fake-bluez ready')).catch((e) => { console.log('fake-bluez: ' + e.message); process.exit(1); });
