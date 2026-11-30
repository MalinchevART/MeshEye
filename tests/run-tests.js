// End-to-end test: fake node (TCP + HTTP) ↔ MeshEye server API.
// usage: node tests/run-tests.js   (optional: <server-dir> <stream.bin> <data-dir>)
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const dir = process.argv[2] || path.join(__dirname, '..', 'server');
const rec = process.argv[3] || path.join(__dirname, 'fixtures', 'stream.bin');
const data = process.argv[4] || fs.mkdtempSync(path.join(os.tmpdir(), 'mesheye-test-'));
const SP = 18099;
const base = 'http://127.0.0.1:' + SP;
let ok = 0, bad = 0;
const check = (name, cond, extra) => { if (cond) { ok++; console.log('  OK  ', name); } else { bad++; console.log('  FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const get = (u) => fetch(base + u).then(r => r.json());
const post = (u, b, ct = 'application/json') => fetch(base + u, { method: 'POST', headers: { 'Content-Type': ct }, body: JSON.stringify(b || {}) }).then(async r => ({ status: r.status, j: await r.json().catch(() => null) }));
async function waitFor(fn, ms = 15000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (_) {} await sleep(300); } return false; }

(async () => {
  fs.mkdirSync(data, { recursive: true });
  let fake = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14403', '18080'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let fakeLog = ''; fake.stdout.on('data', d => fakeLog += d); fake.stderr.on('data', d => fakeLog += d);
  let elevHits = 0;
  const elevSrv = require('http').createServer((rq, rs) => { elevHits++; const u = new URL(rq.url, 'http://x'); const n = u.searchParams.get('latitude').split(',').length; rs.setHeader('Content-Type', 'application/json'); rs.end(JSON.stringify({ elevation: Array.from({ length: n }, (_, i) => 600 + i * 10) })); }).listen(18299, '127.0.0.1');
  const srv = spawn(process.execPath, [path.join(dir, 'server.js')], { env: { ...process.env, PORT: String(SP), HOST: '127.0.0.1', DATA_DIR: data, ELEV_URL: 'http://127.0.0.1:18299/elev', MESHEYE_BLE_LIB: path.join(__dirname, 'fake-noble.js') }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvLog = ''; srv.stdout.on('data', d => srvLog += d); srv.stderr.on('data', d => srvLog += d);
  try {
    check('server starts', await waitFor(() => get('/api/health').then(h => h.version === '3.9.8')));

    {
      const V = (fs.readFileSync(path.join(dir, 'server.js'), 'utf8').match(/const VERSION = '([^']+)'/) || [])[1];
      const wv = (fs.readFileSync(path.join(dir, 'public', 'app.js'), 'utf8').match(/const WEB_VERSION = '([^']+)'/) || [])[1];
      const qv = [...new Set((fs.readFileSync(path.join(dir, 'public', 'index.html'), 'utf8').match(/\?v=[0-9.]+/g) || []))];
      check('version in all places: server = page (WEB_VERSION) = ?v= cache key = package.json', V && wv === V && qv.length === 1 && qv[0] === '?v=' + V && require(path.join(dir, 'package.json')).version === V, { V, wv, qv });
    }
    console.log('— security');
    let r = await post('/api/settings', { host: 'evil' }, 'text/plain');
    check('cross-site text/plain POST blocked (403)', r.status === 403, r);
    r = await fetch(base + '/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
    check('foreign Origin blocked (403)', r.status === 403);
    r = await fetch(base + '/api/health');
    check('no CORS * header', !r.headers.get('access-control-allow-origin'));
    r = await fetch(base + '/..%2f..%2fserver.js');
    check('path traversal blocked', r.status === 403 || r.status === 404);

    console.log('— settings (partial update)');
    await post('/api/settings', { transport: 'tcp', host: '127.0.0.1', port: 14403, autoConnect: false, offlineAfterMin: 45 });
    r = await post('/api/settings', { transport: 'tcp' });
    check('partial update keeps host/port/offline', r.j.host === '127.0.0.1' && r.j.port === 14403 && r.j.offlineAfterMin === 45, r.j);

    console.log('— TCP transport');
    await post('/api/nodes/autoclean', { days: 0 });     // keep the recorded (old) node list for the decode checks
    await post('/api/connect');
    check('TCP connects and syncs config', await waitFor(() => get('/api/snapshot').then(s => s.state === 'connected' && s.ready)), srvLog);
    await sleep(1200);
    let s = await get('/api/snapshot');
    check('nodes decoded (>=20)', s.nodes.length >= 20, s.nodes.length);
    const hydra = s.nodes.find(n => /Hydra/.test(n.name));
    check('hwModel from proto enum (DIY_V1)', hydra && hydra.hwModel === 'DIY_V1', hydra && hydra.hwModel);
    check('roleText from proto enum', s.nodes.every(n => typeof n.roleText === 'string' && n.roleText.length), s.nodes.map(n => n.roleText));
    check('lora region name', s.lora && s.lora.regionName, s.lora);
    const peer = s.nodes.find(n => n.num === 0x31bf2d18);
    check('RF triad on node (snr/rssi/noise)', peer && peer.snr === 6.25 && peer.rssi === -97 && Math.abs(peer.noise + 103.25) < 0.1, peer);
    check('hopsAway from packet', peer && peer.hopsAway === 1, peer && peer.hopsAway);
    check('text message received with PC time', s.messages.some(m => m.text === 'здравей от теста' && Math.abs(m.time - Date.now() / 1000) < 60));
    check('debug text between frames ignored (no junk nodes)', !s.nodes.some(n => /INFO/.test(n.name)));
    const me = s.nodes.find(n => n.isMe);
    check('local stats noise floor on my node', me && me.local && me.local.noiseFloor === -118, me && me.local);
    const pk = await get('/api/packets?limit=50');
    check('packets stored incl. encrypted (port -1)', pk.some(p => p.port === -1) && pk.some(p => p.port === 1), pk.map(p => p.port));
    check('packet noise stored', pk.some(p => p.noise != null && Math.abs(p.noise + 103.25) < 0.1));
    const th = await get('/api/history/telemetry/' + 0x31bf2d18 + '?range=1h');
    check('telemetry history with PC timestamps', th.points >= 1 && th.rows.every(x => x.ts > 1600000000), th);

    const meNode = s.nodes.find(n => n.isMe);
    check('own connected radio is online (green)', meNode && meNode.online, meNode);
    check('links info names the connected radio', s.links && s.links[0].node && /Hydra/.test(s.links[0].node.name), s.links);

    console.log('— packet analyzer');
    check('heardBy marks radio A', peer && peer.heardBy && peer.heardBy.A > 0, peer && peer.heardBy);
    let pp = await get('/api/packets?port=1');
    check('filter by port (TEXT)', pp.length >= 1 && pp.every(x => x.port === 1), pp.map(x => x.port));
    let det = await get('/api/packet/' + pp[pp.length - 1].rowid);
    check('packet detail decodes text', det.decoded && det.decoded.text === 'здравей от теста' && det.portName === 'TEXT_MESSAGE_APP', det);
    pp = await get('/api/packets?port=67');
    det = await get('/api/packet/' + pp[0].rowid);
    check('packet detail decodes telemetry + hex', det.decoded && det.decoded.Telemetry && det.raw && det.raw.length > 4, det.decoded);
    pp = await get('/api/packets?enc=1');
    det = await get('/api/packet/' + pp[0].rowid);
    check('encrypted packet: raw kept, marked encrypted', det.port === -1 && det.decoded.encrypted && det.raw === Buffer.from('0123456789abcdef').toString('hex'), det);
    pp = await get('/api/packets?node=!31bf2d18');
    check('filter by node', pp.length >= 2 && pp.every(x => x.pfrom === 0x31bf2d18 || x.pto === 0x31bf2d18));
    pp = await get('/api/packets?src=A&limit=5');
    check('filter by radio + limit', pp.length > 0 && pp.length <= 5 && pp.every(x => x.src === 'A'));
    const pst = await get('/api/packets/stats?hours=24');
    check('packet stats per type', pst.some(x => x.portName === 'TELEMETRY_APP'), pst);

    const rfh = await get('/api/history/rf/' + 0x31bf2d18 + '?range=1h');
    check('RF history (SNR/RSSI/noise per packet)', rfh.rows.length >= 1 && rfh.rows[0].rssi === -97 && rfh.rows[0].src === 'A', rfh.rows[0]);
    const meNum = s.nodes.find(n => n.isMe).num;
    const flo = await get('/api/history/rf/' + meNum + '?range=1h');
    check('noise floor history of own radio', flo.floor.length >= 1 && flo.floor[0].noise === -118, flo.floor);
    const rs = await get('/api/rf/summary?range=24h');
    check('RF summary per radio (A) with SNR/RSSI', rs.radios.length >= 1 && rs.radios[0].src === 'A' && rs.radios[0].rssi != null, rs.radios[0]);
    check('RF summary node ↔ radio matrix', rs.nodes.some(n => n.num === 0x31bf2d18 && n.per.A && n.per.A.n >= 1), rs.nodes.slice(0, 2));
    check('RF noise floor of radio A', rs.radios[0].floor === -118, rs.radios[0].floor);
    console.log('— node requests');
    for (const kind of ['position', 'telemetry', 'nodeinfo', 'traceroute']) {
      r = await post('/api/nodes/request', { num: 0x31bf2d18, kind });
      check('request ' + kind + ' sent', r.status === 200 && r.j.ok, r.j);
    }
    r = await post('/api/nodes/request', { num: 0x31bf2d18, kind: 'position' });
    check('repeat request throttled', r.status === 409, r.j);
    check('all requests answered', await waitFor(async () => { const n = await get('/api/node/' + 0x31bf2d18); return n && ['position', 'telemetry', 'nodeinfo', 'traceroute'].every(k => n.req[k] && n.req[k].state === 'ok'); }, 6000), (await get('/api/node/' + 0x31bf2d18)).req);
    let nn = await get('/api/node/' + 0x31bf2d18);
    check('position answer updates node', Math.abs(nn.lat - 42.68) < 0.001, { lat: nn.lat });
    check('traceroute route + SNR parsed', nn.req.traceroute.route[0] === 0x11223344 && nn.req.traceroute.snrTowards[0] === 6, nn.req.traceroute);
    check('nodeinfo answer updates name', nn.name === 'Отговорил нод', nn.name);

    console.log('— topology');
    const tp = await get('/api/topology?range=24h');
    const e1 = tp.edges.find(e => (e.a === 0x31bf2d18 || e.b === 0x31bf2d18) && e.sources.includes('direct'));
    check('topology: direct reception edge (peer → our radio)', !!e1 && e1.snr != null, tp.edges);
    check('topology: NeighborInfo edges', tp.edges.some(e => e.sources.includes('neighbor') && (e.a === 0x11223344 || e.b === 0x11223344)), tp.edges.map(e => e.sources));
    check('topology: traceroute hops as edges', tp.edges.some(e => e.sources.includes('trace')), tp.edges.map(e => e.sources));
    check('topology: nodes carry names', tp.nodes.some(n => n.isMe) && tp.nodes.length >= 3, tp.nodes.length);
    const tp2 = await get('/api/topology?range=24h&sources=neighbor');
    check('topology source filter', tp2.edges.every(e => e.sources.every(x => x === 'neighbor')));

    console.log('— groups / delete / auto-clean');
    const oldOnes = s.nodes.filter(n => !n.isMe && n.lastHeard && n.lastHeard < Date.now() / 1000 - 40 * 86400).map(n => n.num);
    const keep = oldOnes.slice(0, 2);
    r = await post('/api/nodes/group', { nums: [keep[0]], group: 'fav' });
    await post('/api/nodes/group', { nums: [keep[1]], group: 'g2' });
    r = await post('/api/nodes/autoclean', { days: 30 });
    s = await get('/api/snapshot');
    check('auto-clean removes old nodes without group', r.j.deleted >= 3 && !s.nodes.some(n => n.num === oldOnes[3]), r.j);
    check('grouped nodes survive auto-clean', s.nodes.some(n => n.num === keep[0] && n.group === 'fav') && s.nodes.some(n => n.num === keep[1] && n.group === 'g2'));
    check('own radio never auto-deleted', s.nodes.some(n => n.isMe));
    r = await post('/api/nodes/delete', { nums: [keep[1], meNode.num] });
    s = await get('/api/snapshot');
    check('manual delete (own radio protected)', r.j.deleted === 1 && !s.nodes.some(n => n.num === keep[1]) && s.nodes.some(n => n.isMe), r.j);
    // 3.9.8: Wi-Fi heartbeat every 10 s with a fresh nonce (never 0/1), goodbye frame on disconnect
    await waitFor(() => (fakeLog.match(/HB nonce=\d+/g) || []).length >= 2, 25000);
    { const hb = (fakeLog.match(/HB nonce=(\d+)/g) || []).map(x => +x.split('=')[1]);
      check('heartbeat carries a changing nonce ≥ 2', hb.length >= 2 && hb.every(n => n >= 2) && new Set(hb).size === hb.length, hb); }
    await post('/api/disconnect'); await sleep(600);
    check('disconnect sends ToRadio.disconnect (frees the radio API slot)', /fake-node: BYE/.test(fakeLog));
    await post('/api/connect');
    await waitFor(() => get('/api/snapshot').then(s => s.ready));
    await sleep(800);
    s = await get('/api/snapshot');
    check('deleted node not resurrected by the device node list', !s.nodes.some(n => n.num === keep[1]));
    check('live packet brings a deleted node back', s.nodes.some(n => n.num === 0x31bf2d18));

    console.log('— messages');
    r = await post('/api/send', { dest: 0x31bf2d18, channel: 0, text: 'тест ДМ' });
    check('send DM', r.status === 200 && r.j.ok, r);
    check('delivery ACK → ok', await waitFor(async () => (await get('/api/snapshot')).messages.some(m => m.text === 'тест ДМ' && m.ack === 'ok'), 5000));
    r = await post('/api/send', { channel: 0, text: 'x'.repeat(201) });
    check('over 200 bytes rejected', r.status === 503);

    console.log('— admin');
    r = await post('/api/admin', { op: 'getConfig', a: 5 });
    check('admin getConfig LORA returns result (was ReferenceError plainMsg)', r.status === 200 && r.j.result && r.j.result.getConfigResponse && r.j.result.getConfigResponse.lora, r);
    r = await post('/api/admin', { op: 'getChannel', a: 0 });
    check('admin getChannel 0 (index+1 protocol)', r.status === 200 && r.j.result.getChannelResponse && (r.j.result.getChannelResponse.index | 0) === 0, r.j);
    const ch0 = r.j && r.j.result && r.j.result.getChannelResponse;
    r = await post('/api/admin', { op: 'setChannel', a: ch0 });
    check('admin setChannel round-trip (base64 psk) accepted', r.status === 200, r);
    r = await post('/api/admin', { op: 'setOwner', a: 'Тест нод', b: 'TST' });
    check('admin setOwner no timeout', r.status === 200, r);
    r = await post('/api/admin', { op: 'setFixedPosition', a: { latitudeI: 426975100, longitudeI: 233241500 } });
    check('admin setFixedPosition supported', r.status === 200, r);
    const en = await get('/api/enums');
    check('enums: EU_868 = 3, LONG_MODERATE = 7', en.region.find(x => x.n === 'EU_868').v === 3 && en.preset.find(x => x.n === 'LONG_MODERATE').v === 7);
    await sleep(500);
    check('fake node received SET commands', /SET .*setOwner/.test(fakeLog) && /SET .*setChannel/.test(fakeLog), fakeLog.slice(-600));

    console.log('— radio settings (full config)');
    const sch = await get('/api/radio/schema');
    check('schema: all config sections incl. lora/security', ['device', 'position', 'power', 'network', 'display', 'lora', 'bluetooth', 'security'].every(n => sch.config.some(c => c.name === n)));
    check('schema: module sections (mqtt, telemetry, extnotif…)', ['mqtt', 'serial', 'externalNotification', 'storeForward', 'rangeTest', 'telemetry', 'cannedMessage', 'neighborInfo'].every(n => sch.moduleConfig.some(c => c.name === n)));
    const lf = sch.config.find(c => c.name === 'lora').fields;
    check('schema: lora.region is enum with EU_868, labels from field_metadata', lf.find(f => f.name === 'region').values.some(v => v.n === 'EU_868') && lf.find(f => f.name === 'usePreset').label === 'Use Preset');
    check('schema: position flags bitfield', (sch.bitfields['position.positionFlags'] || []).some(v => v.n === 'ALTITUDE'));
    let rc = await get('/api/radio');
    check('radio cfg from config dump: 8 config + 13 module sections', Object.keys(rc.cfg.config).length >= 8 && Object.keys(rc.cfg.moduleConfig).length >= 13, Object.keys(rc.cfg.config));
    check('radio cfg: 8 channels with psk (base64)', Object.keys(rc.cfg.channels).length === 8 && typeof rc.cfg.channels[0].settings.psk === 'string');
    check('radio cfg: owner + metadata', rc.cfg.owner && rc.cfg.owner.longName && rc.cfg.metadata && rc.cfg.metadata.firmwareVersion, rc.cfg.owner);
    check('radio cfg: lora keeps defaults (hopLimit, txPower present)', rc.cfg.config.lora && 'hopLimit' in rc.cfg.config.lora && 'txPower' in rc.cfg.config.lora);
    r = await post('/api/admin', { op: 'getModuleConfig', a: 5 });
    check('admin getModuleConfig TELEMETRY', r.status === 200 && r.j.result.getModuleConfigResponse && r.j.result.getModuleConfigResponse.telemetry, r.j);
    r = await post('/api/admin', { op: 'refreshAll' });
    check('refreshAll reads every section (no failures)', r.status === 200 && r.j.result.ok.length >= 30 && r.j.result.failed.length === 0, r.j && r.j.result && r.j.result.failed);
    rc = await get('/api/radio');
    check('refreshAll: canned messages read', rc.cfg.canned === 'Здравей|ОК|Връщам се', rc.cfg.canned);
    const tele = { ...rc.cfg.moduleConfig.telemetry, deviceUpdateInterval: 1800 };
    r = await post('/api/admin', { op: 'setSection', kind: 'moduleConfig', sec: 'telemetry', a: tele });
    check('setSection moduleConfig.telemetry accepted', r.status === 200, r);
    const pos = { ...rc.cfg.config.position, positionBroadcastSecs: 900 };
    r = await post('/api/admin', { op: 'setSection', kind: 'config', sec: 'position', a: pos });
    check('setSection config.position accepted', r.status === 200, r);
    r = await post('/api/admin', { op: 'setSection', kind: 'config', sec: 'nope', a: {} });
    check('setSection unknown section rejected', r.status !== 200);
    r = await post('/api/admin', { op: 'setOwnerFull', a: { longName: 'Тест пълен', shortName: 'TP', isLicensed: false } });
    check('setOwnerFull accepted', r.status === 200, r);
    r = await post('/api/admin', { op: 'setCanned', a: 'А|Б' });
    check('setCanned accepted', r.status === 200, r);
    r = await post('/api/admin', { op: 'setTime' });
    check('setTime accepted', r.status === 200, r);
    rc = await get('/api/radio');
    check('cache updated after set (position 900 s, owner name)', rc.cfg.config.position.positionBroadcastSecs === 900 && rc.cfg.owner.longName === 'Тест пълен');
    await sleep(500);
    check('fake node got setModuleConfig telemetry 1800', /SET .*setModuleConfig.*deviceUpdateInterval":1800/.test(fakeLog), fakeLog.slice(-400));
    check('fake node got setConfig position 900', /SET .*setConfig.*positionBroadcastSecs":900/.test(fakeLog));
    check('fake node got canned + time', /SET .*setCannedMessageModuleMessages/.test(fakeLog) && /SET .*setTimeOnly/.test(fakeLog));

    console.log('— channel URL / radio export-import');
    r = await get('/api/radio/channel-url');
    check('channel URL like the official apps', typeof r.url === 'string' && r.url.startsWith('https://meshtastic.org/e/#') && !/[+/=]/.test(r.url.split('#')[1]), r);
    const curl = r.url;
    rc = await get('/api/radio');
    const enabledCh = Object.values(rc.cfg.channels).filter(c => c.role > 0).length;
    r = await post('/api/radio/channel-url/decode', { url: curl });
    check('URL decodes back: same number of channels + LoRa', r.status === 200 && r.j.settings.length === enabledCh && r.j.loraConfig && r.j.loraConfig.region === rc.cfg.config.lora.region, r.j);
    r = await post('/api/radio/channel-url/decode', { url: 'https://example.com/' });
    check('bad URL rejected', r.status === 400);
    fakeLog = '';
    r = await post('/api/radio/channel-url/apply', { url: curl, mode: 'replace' });
    check('apply URL (replace) → 8 channels + lora', r.status === 200 && r.j.channels === 8 && r.j.lora === true, r.j);
    await sleep(400);
    check('apply URL wrapped in begin/commit edit', /beginEditSettings/.test(fakeLog) && /commitEditSettings/.test(fakeLog) && (fakeLog.match(/setChannel/g) || []).length === 8, fakeLog.slice(0, 300));
    const ex = await fetch(base + '/api/radio/export');
    const exj = await ex.json();
    check('radio export JSON (attachment) has owner/config/modules/channels', /attachment/.test(ex.headers.get('content-disposition') || '') && exj.app === 'MeshEye' && exj.config.lora && exj.moduleConfig.telemetry && Object.keys(exj.channels).length === 8 && !exj.config.sessionkey);
    fakeLog = '';
    r = await post('/api/radio/import', { data: exj, parts: { channels: false } });
    check('radio import applies sections, skips security by default', r.status === 200 && r.j.applied.includes('config.lora') && r.j.applied.includes('module.mqtt') && !r.j.applied.includes('config.security') && !r.j.applied.some(x => x.startsWith('channel.')), r.j);
    r = await post('/api/radio/import', { data: { app: 'x' } });
    check('foreign JSON rejected', r.status === 400);

    console.log('— reconnect');
    fake.kill(); await sleep(800);
    check('link drop detected', await waitFor(() => get('/api/snapshot').then(s => s.state !== 'connected'), 8000));
    fake = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14403', '18080'], { stdio: 'ignore' });
    check('auto-reconnect after node returns', await waitFor(() => get('/api/snapshot').then(s => s.state === 'connected' && s.ready), 20000), (await get('/api/snapshot')).events.slice(-5));
    await post('/api/disconnect'); await sleep(3000);
    s = await get('/api/snapshot');
    check('manual disconnect stays disconnected', s.state === 'disconnected', s.state);

    console.log('— HTTP transport');
    await post('/api/settings', { transport: 'http', host: '127.0.0.1', port: 18080 });
    await post('/api/connect');
    check('HTTP connects and syncs config', await waitFor(() => get('/api/snapshot').then(s => s.state === 'connected' && s.ready), 20000), (await get('/api/snapshot')).events.slice(-5));
    await post('/api/disconnect');

    console.log('— Web Serial bridge');
    await post('/api/serial/opened');
    s = await get('/api/snapshot');
    check('bridge opened → connected', s.state === 'connected' && s.link === 'webserial', s.state);
    const recBuf = fs.readFileSync(rec);
    for (let i = 0; i < recBuf.length; i += 700) await post('/api/serial/feed', { b64: recBuf.subarray(i, i + 700).toString('base64') });
    await sleep(300);
    s = await get('/api/snapshot');
    check('bridge feed decodes frames (rx>50)', s.stats.rx > 50, s.stats);
    await post('/api/serial/closed');
    s = await get('/api/snapshot');
    r = await post('/api/serial/feed', { b64: '' });
    check('bridge closed → disconnected, feed inactive', s.state === 'disconnected' && r.j.active === false, { st: s.state, r: r.j });

    console.log('— multiple radios');
    const fakeB = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14404', '18081', 'b0b0b0b0', 'old'], { stdio: 'ignore' });
    await sleep(800);
    await post('/api/settings', { transport: 'tcp', host: '127.0.0.1', port: 14403 });
    r = await post('/api/links', { transport: 'tcp', host: '127.0.0.1', port: 14404, label: 'Втори' });
    check('second radio added as B', r.status === 200 && r.j.id === 'B', r.j);
    await post('/api/connect', { link: 'A' }); await post('/api/connect', { link: 'B' });
    check('both radios connected', await waitFor(() => get('/api/snapshot').then(s => s.links.length === 2 && s.links.every(l => l.ready)), 20000), (await get('/api/snapshot')).links);
    s = await get('/api/snapshot');
    check('two own radios in the shared list', s.nodes.filter(n => n.isMe).length === 2, s.nodes.filter(n => n.isMe).map(n => n.name));
    r = await post('/api/send', { link: 'B', channel: 0, text: 'от B' });
    check('send via radio B', r.status === 200);
    console.log('— 3.7: echo, route, noise thermometer, topology reserve, elevation');
    check('echo: a packet heard by A and B is stored once with two receptions', await waitFor(async () => (await get('/api/packets?limit=500')).some(p => p.nrx >= 2), 8000));
    const ep = (await get('/api/packets?limit=500')).find(p => p.nrx >= 2);
    const epd = ep ? await get('/api/packet/' + ep.rowid) : null;
    check('echo detail: per radio rx with delay and reserve', epd && epd.rx.length >= 2 && epd.rx[0].dt === 0 && epd.rx.map(x => x.src).sort().join('') === 'AB' && 'reserve' in epd.rx[1], epd && epd.rx);
    s = await get('/api/snapshot');
    const other = s.nodes.find(n => !n.isMe && n.num === 0x31bf2d18) || s.nodes.find(n => !n.isMe);
    const rt = await get('/api/route/' + other.num);
    check('route to us: a path to A and to B', rt.routes.length === 2 && rt.routes.every(r => r.found && r.nodes[0].num === other.num && r.hops.length >= 1 && r.bottleneck != null), rt.routes);
    const nb = await get('/api/noiseband');
    check('noise thermometer: both radios, now / median / 24 hourly points', nb.length === 2 && nb.every(r => r.now != null && r.med24 != null && r.hours.length === 24), nb.map(r => [r.id, r.now, r.med24]));
    const tp37 = await get('/api/topology?range=7d');
    check('topology edges carry the signal reserve', tp37.edges.length > 0 && tp37.edges.some(e => typeof e.reserve === 'number' && 'reserveAB' in e), tp37.edges[0]);
    r = await post('/api/elevation', { points: [[42.6, 23.2], [42.7, 23.3], [0, 0], ['x', 1]] });
    check('elevation via the service (mock): valid points only, cached', r.status === 200 && r.j.elevation.length === 2 && r.j.elevation[0] === 600, r.j);
    const hitsBefore = elevHits;
    r = await post('/api/elevation', { points: [[42.6, 23.2]] });
    check('elevation: second ask comes from the cache', r.status === 200 && elevHits === hitsBefore);
    r = await post('/api/elevation', { points: [] });
    check('elevation: no points → 400', r.status === 400);
    r = await fetch(base + '/plus37.js');
    check('3.7 UI script served', r.status === 200 && /nodePlus/.test(await r.text()));
    console.log('— 3.8: solar, security, habit, timeline, antenna test, reactions');
    {
    {
      const { DatabaseSync } = require('node:sqlite');
      const tdb = new DatabaseSync(path.join(data, 'mesheye.db'));
      const now = Math.floor(Date.now() / 1000), ins = tdb.prepare('INSERT INTO telemetry (ts, num, batt, volt) VALUES (?,?,?,?)');
      for (let t = now - 3 * 86400; t < now; t += 1200) { const h = new Date(t * 1000).getHours(); const day = h >= 8 && h <= 17; ins.run(t, 0x31bf2d18, Math.max(5, Math.round(60 + (day ? (h - 8) * 3 : -((h + 24 - 18) % 24) * 1.5))), 3.9); }
      tdb.close();
    }
    const sol = await get('/api/solar');
    const sn = sol.find(x => x.num === 0x31bf2d18);
    check('solar passport: daily cycle recognised, gain / night loss / nights', sn && sn.solar && sn.dayGain > 10 && sn.nightLoss > 5 && sn.nights > 0 && sn.series.length > 20, sn && { ...sn, series: sn.series.length });
    const secr = await get('/api/security');
    check('security: public-key channels and the shared key of the two fake radios', secr.items.some(i => i.what === 'channel') && secr.items.some(i => i.what === 'dupkey' && i.nums.length === 2) && secr.checked.nodesWithKey > 0, secr.items.map(i => i.what));
    check('security: the hash/keys never leave the server', !JSON.stringify(secr).match(/[0-9a-f]{40,}/));
    const hb = await get('/api/habit/' + 0x31bf2d18);
    check('habit: 7 × 24 grid with this node’s packets', hb.grid.length === 7 && hb.grid.every(r => r.length === 24) && hb.grid.flat().reduce((a, b) => a + b, 0) === hb.packets && hb.packets > 0);
    const tl = await get('/api/timeline/' + 0x31bf2d18 + '?days=3');
    check('timeline: packets (collapsed), telemetry and events in one list, newest first', tl.items.some(x => x.kind === 'pk') && tl.items.some(x => x.kind === 'tele') && tl.items.every((x, i, a) => !i || a[i - 1].t >= x.t), tl.items.slice(0, 3));
    const nowS = Math.floor(Date.now() / 1000);
    const ab = await get(`/api/abtest?a0=${nowS - 7200}&a1=${nowS - 1}&b0=${nowS - 7200}&b1=${nowS + 5}`);
    check('antenna test: same window twice → common nodes, Δ = 0', ab.common.length > 0 && ab.median === 0, ab);
    r = await fetch(base + '/api/abtest?a0=5&a1=1&b0=1&b1=2');
    check('antenna test: bad windows → 400', r.status === 400);
    s = await get('/api/snapshot');
    const firstIn = s.messages.find(x => x.text && !x.reply);
    r = await post('/api/send', { link: 'A', channel: firstIn.channel, text: '👍', reply: firstIn.id, emoji: true });
    check('reaction sent (reply id + emoji flag)', r.status === 200);
    s = await get('/api/snapshot');
    check('reaction kept in the messages with reply and emoji', s.messages.some(x => x.reply === firstIn.id && x.emoji === true && x.text === '👍'));
    r = await fetch(base + '/plus38.js');
    check('3.8 UI script served', r.status === 200 && /nodePlus/.test(await r.text()));
    }
    console.log('— 3.9.6: gentle fetch over Wi-Fi (two steps), drop report, TCP → HTTP fallback');
    {
      const nA = await fetch('http://127.0.0.1:18080/test/nonces').then(r => r.json());
      const i1 = nA.lastIndexOf(69420), i2 = nA.lastIndexOf(69421);
      check('TCP radio: settings first (69420), then the node list (69421)', i1 >= 0 && i2 > i1, nA);
      const nB = await fetch('http://127.0.0.1:18081/test/nonces').then(r => r.json());
      check('older firmware (ignores the special nonces): one step, no second request', nB.includes(69420) && !nB.includes(69421), nB);
      s = await get('/api/snapshot');
      check('two-step fetch logged, both radios ready with their node lists', s.events.some(e => /две стъпки/.test(e.text)) && s.links.every(l => l.ready) && s.nodes.length > 5, s.events.slice(-8).map(e => e.text));
      // a node that drops every TCP connection (choking) — after 2 drops the radio switches to its HTTP port
      const choke = require('net').createServer(c => { c.on('error', () => {}); setTimeout(() => c.destroy(), 300); }).listen(14409, '127.0.0.1');
      const fH = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14410', '18089', 'c0c0c0c0'], { stdio: 'ignore' });
      await sleep(700);
      r = await post('/api/links', { transport: 'tcp', host: '127.0.0.1', port: 14409, httpPort: 18089, label: 'Покрив' });
      const fid = r.j.id;
      await post('/api/connect', { link: fid });
      const okFb = await waitFor(() => get('/api/snapshot').then(s => { const l = s.links.find(x => x.id === fid); return l && l.ready && l.link === 'http'; }), 30000);
      s = await get('/api/snapshot');
      const ev = s.events.map(e => e.text);
      check('drop report: how long it held and how much came', ev.some(t => /Връзката държа \d+ сек · получени 0 рамки/.test(t)), ev.slice(-12));
      check('after 2 TCP drops → HTTP fallback, radio ready over HTTP', okFb && ev.some(t => /минавам на HTTP/.test(t)), { links: s.links.find(x => x.id === fid), ev: ev.slice(-12) });
      const lk = (await get('/api/links')).find(x => x.id === fid);
      check('link info shows the fallback (httpNow) and keeps TCP as the setting', lk && lk.httpNow === true && lk.transport === 'tcp' && lk.gentle === true, lk);
      const dl = await get('/api/devlog');
      check('node log: LogRecord over the API → /api/devlog (Events → Node log)', dl.some(x => /ERROR \[WiFi\] WiFi disconnected/.test(x.line)), dl.slice(-3));
      await post('/api/disconnect', { link: fid }); await post('/api/links/remove', { link: fid });
      choke.close(); fH.kill();
    }
    console.log('— MeshCore companion (TCP)');
    const fakeMc = spawn(process.execPath, [path.join(__dirname, 'fake-meshcore.js'), '15000'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let mcLog = ''; fakeMc.stdout.on('data', d => mcLog += d);
    await sleep(600);
    r = await post('/api/links', { kind: 'meshcore', label: 'MC', transport: 'tcp', host: '127.0.0.1', port: 15000 });
    check('MeshCore radio added as C (kind kept)', r.status === 200 && r.j.kind === 'meshcore' && r.j.id === 'C', r.j);
    await post('/api/connect', { link: 'C' });
    check('MeshCore connects and syncs', await waitFor(() => get('/api/snapshot').then(s => { const c = s.links.find(l => l.id === 'C'); return c && c.ready; }), 15000), mcLog + srvLog.slice(-1500));
    s = await get('/api/snapshot');
    const lc = s.links.find(l => l.id === 'C');
    check('links info carries kind', lc.kind === 'meshcore');
    check('MeshCore own node named from SELF_INFO', lc.node && lc.node.name === 'Тест Кора', lc.node);
    const mcNodes = s.nodes.filter(n => n.net === 'mc');
    check('MeshCore contacts in the shared list (4 + me)', mcNodes.length >= 5, mcNodes.map(n => n.name));
    const rep = s.nodes.find(n => n.name === 'Витоша Repeater');
    check('repeater type + hops + position', rep && rep.roleText === 'Repeater' && rep.hopsAway === 1 && Math.abs(rep.lat - 42.564) < 0.001, rep);
    check('heard by C', rep && rep.heardBy && rep.heardBy.C > 0, rep && rep.heardBy);
    check('Meshtastic nodes keep net=mt', s.nodes.filter(n => n.net === 'mt').length >= 2 && s.nodes.filter(n => n.net === 'mt').length + mcNodes.length === s.nodes.length, s.nodes.map(n => n.net + ':' + n.name).slice(0, 12));
    const meMc = s.nodes.find(n => n.isMe && n.net === 'mc');
    check('battery from GET_BATT (3.95 V)', meMc && meMc.volt === 3.95 && meMc.batt > 60, meMc);
    check('firmware / model from DEVICE_INFO', /v1\.9\.0/.test(JSON.stringify(s.links.find(l => l.id === 'C'))) || (meMc && meMc.hwModel === 'Heltec V3'), meMc && meMc.hwModel);
    check('push NEW_ADVERT adds a contact', await waitFor(() => get('/api/snapshot').then(s => s.nodes.some(n => n.name === 'Нов репитър')), 6000));
    console.log('— MeshCore messages / signal / packets');
    s = await get('/api/snapshot');
    const ivan = s.nodes.find(n => n.name === 'Иван чат');
    const mdm = s.messages.find(m => m.text === 'Здрасти от Иван');
    check('MC direct message from SYNC (from contact, SNR 7.5)', mdm && mdm.net === 'mc' && mdm.link === 'C' && mdm.from === ivan.num && mdm.snr === 7.5, mdm);
    const mch = s.messages.find(m => m.text === 'Сбирка в 20ч');
    check('MC channel message: sender name split, channel 1', mch && mch.fromName === 'Пешо' && mch.channel === 1 && mch.to === 0xFFFFFFFF, mch);
    check('MC channels listed on the link', (s.links.find(l => l.id === 'C').channels || []).map(c => c.name).join(',') === 'Public,Пловдив', s.links.find(l => l.id === 'C').channels);
    check('MSG_WAITING push → second message synced', await waitFor(() => get('/api/snapshot').then(s => s.messages.some(m => m.text === 'Второ съобщение')), 6000));
    r = await post('/api/send', { link: 'C', dest: ivan.num, text: 'ехо до Иван' });
    check('MC send DM accepted', r.status === 200, r.j);
    check('MC DM confirmed (✓✓)', await waitFor(() => get('/api/snapshot').then(s => { const m = s.messages.find(x => x.text === 'ехо до Иван'); return m && m.ack === 'ok' && m.net === 'mc'; }), 5000));
    r = await post('/api/send', { link: 'C', dest: '', channel: 1, text: 'здравей канал' });
    check('MC send to channel → sent', r.status === 200 && await waitFor(() => get('/api/snapshot').then(s => { const m = s.messages.find(x => x.text === 'здравей канал'); return m && m.ack === 'sent' && m.channel === 1; }), 4000) && /CHAN 1 здравей канал/.test(mcLog), mcLog.slice(-200));
    r = await post('/api/send', { link: 'C', dest: ivan.num, text: 'х'.repeat(100) });
    check('MC message over 150 bytes refused', r.status === 503);
    s = await get('/api/snapshot');
    const rep2 = s.nodes.find(n => n.name === 'Витоша Repeater');
    const iv2 = s.nodes.find(n => n.name === 'Иван чат');
    check('RX log: signal goes to the node heard directly (relaying repeater, not the author)', rep2 && rep2.snr === -2.5 && rep2.rssi === -115 && rep2.noise != null && iv2.rssi !== -115, rep2 && { snr: rep2.snr, rssi: rep2.rssi, noise: rep2.noise });
    const pks = await get('/api/packets?src=C');
    const pAdv = pks.find(x => x.port === 1004), pTxt = pks.find(x => x.port === 1002);
    check('RX log → packet table (advert + text, MC types)', pAdv && pTxt && pAdv.pfrom === rep2.num && pAdv.hops === 0 && pTxt.hops === 1 && pTxt.pfrom === ivan.num, pks.slice(-3));
    const pd = await get('/api/packet/' + pAdv.rowid);
    check('packet detail decodes MC advert', pd.portName === 'MC_ADVERT' && pd.decoded && pd.decoded.advertName === 'Витоша Repeater' && pd.decoded.network === 'MeshCore', pd.decoded);
    const st = await get('/api/packets/stats');
    check('packet stats name MC types', st.some(x => x.portName === 'MC_TXT_MSG'), st);

    console.log('— MeshCore repeater / room / sensor');
    s = await get('/api/snapshot');
    const repN = s.nodes.find(n => n.name === 'Витоша Repeater'), roomN = s.nodes.find(n => n.name === 'Стая София'), senN = s.nodes.find(n => n.name === 'Сензор 1');
    const rpost = s.messages.find(m => m.text === 'Пост в стаята');
    check('room post: author from the signed prefix, chat = the room', rpost && rpost.author === 'Иван чат' && rpost.from === roomN.num, rpost);
    check('contact out path kept (room via repeater)', roomN.mc && roomN.mc.path && roomN.mc.path.join() === '22' && roomN.hopsAway === 1, roomN.mc);
    const reqMc = (num, kind, extra) => post('/api/nodes/request', Object.assign({ num, kind }, extra || {}));
    const reqOf = async (num, kind) => { const n = (await get('/api/snapshot')).nodes.find(x => x.num === num); return (n.req || {})[kind] || {}; };
    r = await reqMc(repN.num, 'mc_login', { password: 'грешна' });
    check('login request accepted (C picked for a MeshCore node)', r.status === 200 && r.j.link === 'C', r.j);
    check('wrong password → error shown', await waitFor(async () => (await reqOf(repN.num, 'mc_login')).detail === 'грешна парола', 4000));
    r = await reqMc(repN.num, 'mc_login', { password: 'тайна', remember: true });
    check('right password → admin login', await waitFor(async () => { const q = await reqOf(repN.num, 'mc_login'); return q.state === 'ok' && q.admin === true; }, 4000));
    s = await get('/api/snapshot');
    check('saved password: flag only, never sent to the browser', (s.settings.mcSavedPass || []).includes(repN.num) && !JSON.stringify(s).includes('тайна') && fs.readFileSync(path.join(data, 'settings.json'), 'utf8').includes('тайна'));
    mcLog = mcLog.replace(/LOGIN/g, 'login');
    await reqMc(repN.num, 'mc_login', {});
    check('empty field → the saved password is used', await waitFor(async () => /LOGIN тайна/.test(mcLog), 3000), mcLog.slice(-200));
    await post('/api/settings', { mcDefaultPass: 'обща' });
    s = await get('/api/snapshot');
    check('common password set (flag only)', s.settings.mcDefaultPassSet === true && !JSON.stringify(s).includes('обща'));
    await reqMc(roomN.num, 'mc_login', {});
    check('no saved password → the common one is used', await waitFor(async () => /LOGIN обща/.test(mcLog), 3000));
    await post('/api/settings', { mcDefaultPass: '' });
    // 3.8.6: several login accounts, tried one after another; test mode tries them all
    await waitFor(async () => (await reqOf(roomN.num, 'mc_login')).done === true, 6000);
    r = await post('/api/mc/accounts', { action: 'add', name: 'Клуб', password: 'клуб' });
    r = await post('/api/mc/accounts', { action: 'add', name: 'Админ', password: 'тайна' });
    check('accounts: names only, never the passwords', r.status === 200 && r.j.mcAccounts.length === 2 && r.j.mcAccounts[0].name === 'Клуб' && !JSON.stringify(r.j).includes('клуб') && !JSON.stringify(await get('/api/snapshot')).includes('"тайна"'), r.j);
    const accAdm = r.j.mcAccounts[1].id;
    r = await reqMc(roomN.num, 'mc_login', { account: 'test' });
    check('test all accounts started', r.status === 200 && r.j.chain === 3, r.j);
    let lgq = {};
    check('test: Клуб wrong, Админ admin, гост guest', await waitFor(async () => { lgq = await reqOf(roomN.num, "mc_login"); return lgq.done && (lgq.tests || []).map(x => x.name + ':' + x.res).join() === 'Клуб:wrong,Админ:admin,гост:guest'; }, 8000), lgq);
    s = await get('/api/snapshot');
    check('the account that got in is remembered for the node', s.settings.mcNodeAcc[roomN.num] === accAdm, s.settings.mcNodeAcc);
    mcLog = mcLog.replace(/LOGIN/g, 'login');
    r = await reqMc(roomN.num, 'mc_login', {});
    check('auto: the remembered account is tried first and stops there', await waitFor(async () => { const q = await reqOf(roomN.num, 'mc_login'); return q.done && q.tests.length === 1 && q.tests[0].name === 'Админ'; }, 6000) && (mcLog.match(/LOGIN /g) || []).length === 1, mcLog.slice(-120));
    r = await reqMc(roomN.num, 'mc_login', { account: 'guest' });
    check('explicit guest login (empty password)', await waitFor(async () => { const q = await reqOf(roomN.num, 'mc_login'); return q.state === 'ok' && q.admin === false; }, 4000));
    await post('/api/mc/accounts', { action: 'remove', id: accAdm });
    s = await get('/api/snapshot');
    check('removing an account forgets it for the nodes', s.settings.mcAccounts.length === 1 && !s.settings.mcNodeAcc[roomN.num], s.settings);
    // 3.9.0: "ping" autoreply (the simplest automation) — direct message only, once a minute per sender
    {
      const ivan = (await get('/api/snapshot')).nodes.find(x => x.name === 'Иван чат');
      // 3.9.7: only the ticked radios answer — radio A only → the MeshCore radio C stays silent
      r = await post('/api/autoping', { enabled: true, word: 'ping', reply: 'pong {name} SNR {snr}', links: ['A'], dm: true, chList: [0, 2] });
      check('autoping: radios, direct messages and channel list saved', r.status === 200 && r.j.autoPing.links.join() === 'A' && r.j.autoPing.dm === true && r.j.autoPing.chList.join() === '0,2' && r.j.autoPing.savedAt > 0, r.j.autoPing);
      await post('/api/send', { link: 'C', dest: ivan.num, channel: 0, text: 'trigger-ping' });
      await sleep(2500);
      check('autoping: a radio that is not ticked does not answer', !/DM pong/.test(mcLog), mcLog.slice(-200));
      r = await post('/api/autoping', { enabled: true, word: 'ping', reply: 'pong {name} SNR {snr}', links: ['C'] });
      check('autoping saved', r.status === 200 && r.j.autoPing && r.j.autoPing.enabled === true && r.j.autoPing.chList.join() === '0,2', r.j.autoPing);
      mcLog = mcLog.replace(/DM pong/g, 'dm pong');
      await post('/api/send', { link: 'C', dest: ivan.num, channel: 0, text: 'trigger-ping' });
      check('"Ping" from Иван → automatic "pong" with his name and SNR', await waitFor(async () => /DM pong Иван SNR 5\.5/.test(mcLog), 6000), mcLog.slice(-300));
      await post('/api/autoping', { enabled: false });
    }
    await reqMc(repN.num, 'mc_status');
    check('repeater status (noise floor, uptime, battery, counters)', await waitFor(async () => { const n = (await get('/api/snapshot')).nodes.find(x => x.num === repN.num); const st = n.mc && n.mc.status; return st && st.noiseFloor === -117 && st.uptime === 262800 && n.volt === 4.012 && st.lastSnr === 6.5 && st.recvFlood === 4200; }, 4000), (await get('/api/snapshot')).nodes.find(x => x.num === repN.num).mc);
    await reqMc(senN.num, 'mc_telemetry');
    check('sensor telemetry (Cayenne LPP: 3.95 V, 21.5 °C, 55 %)', await waitFor(async () => { const n = (await get('/api/snapshot')).nodes.find(x => x.num === senN.num); const it = (n.mc && n.mc.tele && n.mc.tele.items) || []; const v = (t) => (it.find(x => x.type === t) || {}).value; return v('voltage') === 3.95 && v('temperature') === 21.5 && v('humidity') === 55 && n.volt === 3.95; }, 4000));
    await reqMc(roomN.num, 'mc_trace');
    check('trace there and back along the path (22 23 22) with SNR per hop', await waitFor(async () => { const q = await reqOf(roomN.num, 'mc_trace'); return q.state === 'ok' && q.nums && q.nums[0] === repN.num && q.nums[1] === roomN.num && q.snrs.join() === '10,8,6,4'; }, 4000) && /TRACE 222322/.test(mcLog), await reqOf(roomN.num, 'mc_trace'));
    const topo = await get('/api/topology');
    const tpE = (topo.edges || []).filter(e => (e.a === roomN.num || e.b === roomN.num) && (e.a === repN.num || e.b === repN.num));
    check('topology: MeshCore path + trace edges room ↔ repeater', tpE.length === 1 && tpE[0].sources.includes('path') && tpE[0].sources.includes('trace'), tpE);
    await reqMc(roomN.num, 'mc_resetpath');
    check('reset path', await waitFor(async () => { const n = (await get('/api/snapshot')).nodes.find(x => x.num === roomN.num); return n.mc.path === null && (n.req.mc_resetpath || {}).state === 'ok'; }, 3000) && /RESETPATH/.test(mcLog));
    await reqMc(roomN.num, 'mc_discover');
    check('path discovery → new path to the room (via the repeater)', await waitFor(async () => { const n = (await get('/api/snapshot')).nodes.find(x => x.num === roomN.num); return (n.req.mc_discover || {}).state === 'ok' && n.mc.path && n.mc.path.join() === '22'; }, 4000) && /DISCOVER/.test(mcLog));
    check('own MeshCore radio: noise floor from GET_STATS', (await get('/api/snapshot')).nodes.find(n => n.isMe && n.net === 'mc').local.noiseFloor === -112);
    r = await post('/api/mc', { op: 'exportContact', link: 'C', num: repN.num });
    check('contact card of a node (meshcore://)', r.status === 200 && /^meshcore:\/\//.test(r.j.result.card), r.j);
    const tl = await get('/api/history/telemetry/' + repN.num + '?hours=1').catch(() => null);
    check('status goes to the telemetry history', JSON.stringify(tl).includes('-117'), JSON.stringify(tl).slice(0, 200));

    console.log('— MeshCore radio settings (2.0)');
    const mcop = (op, extra) => post('/api/mc', Object.assign({ op, link: 'C' }, extra || {}));
    r = await mcop('info');
    check('MC info: self, device, channels with keys', r.status === 200 && r.j.result.self.name === 'Тест Кора' && r.j.result.device.model === 'Heltec V3' && r.j.result.channels.length === 2 && r.j.result.channels[0].secret === '01'.repeat(16) && r.j.result.maxChannels === 8, r.j);
    r = await mcop('setName', { name: 'Кора 2' });
    check('set name → radio + top chip', r.status === 200 && r.j.result.self.name === 'Кора 2' && /SETNAME Кора 2/.test(mcLog) && (await get('/api/snapshot')).links.find(l => l.id === 'C').node.name === 'Кора 2', r.j);
    r = await mcop('setRadio', { freq: 869.618, bw: 63, sf: 8, cr: 8 });
    check('radio params validated (bad bandwidth → 400)', r.status === 400, r.j);
    r = await mcop('setRadio', { freq: 869.618, bw: 62.5, sf: 8, cr: 8 });
    check('radio params set (869.618 / 62.5 / SF8 / CR8)', r.status === 200 && r.j.result.self.freq === 869.618 && r.j.result.self.bw === 62.5 && r.j.result.self.sf === 8 && /SETRADIO 869.618 62.5 8 8/.test(mcLog), r.j);
    r = await mcop('setTxPower', { power: 30 });
    check('TX power over the radio maximum → 400', r.status === 400);
    r = await mcop('setTxPower', { power: 20 });
    check('TX power set', r.status === 200 && r.j.result.self.txPower === 20);
    r = await mcop('setPos', { lat: 42.15, lon: 24.75 });
    check('position set', r.status === 200 && r.j.result.self.lat === 42.15);
    r = await mcop('setChannel', { index: 2, name: 'Тест', secret: 'zz' });
    check('channel key validated', r.status === 400);
    r = await mcop('setChannel', { index: 2, name: 'Тест', secret: 'ab'.repeat(16) });
    check('channel added (slot 2) and listed on the link', r.status === 200 && r.j.result.channels.some(c => c.index === 2 && c.name === 'Тест') && (await get('/api/snapshot')).links.find(l => l.id === 'C').channels.some(c => c.name === 'Тест'));
    r = await mcop('setChannel', { index: 2, name: '' });
    check('channel deleted', r.status === 200 && !r.j.result.channels.some(c => c.index === 2));
    r = await mcop('advert', { flood: true });
    check('flood advert sent', r.status === 200 && /ADVERT 1/.test(mcLog));
    r = await mcop('exportSelf');
    check('own contact card (meshcore://…)', r.status === 200 && /^meshcore:\/\/11/.test(r.j.result.card), r.j);
    const card = Buffer.alloc(103 + Buffer.byteLength('Внесен')); card[0] = 0x11; card[1] = 0; card.fill(0x77, 2, 34); card[102] = 0x81; Buffer.from('Внесен').copy(card, 103);
    r = await mcop('importCard', { card: 'meshcore://' + card.toString('hex') });
    check('import contact card → contact appears', r.status === 200 && await waitFor(() => get('/api/snapshot').then(s => s.nodes.some(n => n.name === 'Внесен')), 4000), r.j);
    r = await mcop('importCard', { card: 'глупости' });
    check('bad card refused', r.status === 400);
    r = await mcop('exportConfig');
    const cfgMc = r.j.result;
    check('config export without keys by default', cfgMc.kind === 'meshcore-config' && cfgMc.radio.sf === 8 && cfgMc.channels.every(c => !c.secret), cfgMc);
    r = await mcop('exportConfig', { withKeys: true });
    const cfgK = r.j.result; cfgK.radio = { freq: 869.525, bw: 250, sf: 11, cr: 5 };
    r = await mcop('importConfig', { data: cfgK, parts: { radio: true } });
    check('config import (radio part only)', r.status === 200 && r.j.result.done.includes('радио') && /SETRADIO 869.525 250 11 5/.test(mcLog), r.j);
    r = await mcop('setOther', { manualAdd: true, advertLoc: true, telBase: 2, telLoc: 0, telEnv: 1, multiAcks: 1 });
    check('other parameters (manual add, advert location, telemetry modes, multi-ack)', r.status === 200 && r.j.result.self.manualAddContacts === 1 && r.j.result.self.advertLocPolicy === 1 && r.j.result.self.telemetryModes === (2 | (1 << 4)) && r.j.result.self.multiAcks === 1 && /OTHER 1 18 1 1/.test(mcLog), r.j.result && r.j.result.self);
    check('MC info carries radio stats', r.j.result.stats && r.j.result.stats.noise === -112);
    r = await post('/api/mc', { op: 'info', link: 'A' });
    check('MC endpoint never touches a Meshtastic radio', r.status === 200 && r.j.link === 'C');

    r = await post('/api/nodes/delete', { nums: [ivan.num], fromDevice: true });
    check('delete from device sends REMOVE_CONTACT', await waitFor(async () => /REMOVED/.test(mcLog), 4000), mcLog.slice(-300));
    check('Meshtastic radios still fine', (await get('/api/snapshot')).links.filter(l => l.id !== 'C').every(l => l.ready));
    r = await post('/api/links', { id: 'C', kind: 'meshtastic' });
    check('kind change recreates the connector', r.status === 200 && r.j.kind === 'meshtastic');
    fakeMc.kill();
    await post('/api/links/remove', { link: 'C' });
    for (let i = 0; i < 3; i++) await post('/api/links', {});
    s = await get('/api/snapshot');
    r = await post('/api/links', {});
    check('max 4 radios', s.links.length === 4 && r.status === 400, { n: s.links.length, r: r.j });
    await post('/api/links/remove', { link: 'D' }); await post('/api/links/remove', { link: 'C' });
    await post('/api/disconnect', { all: true });
    fakeB.kill();
    const ds = await get('/api/discover');
    check('discovery answers (bases listed)', Array.isArray(ds.found) && Array.isArray(ds.bases), ds);

    console.log('— 3.1: notes, lights');
    s = await get('/api/snapshot');
    const noteN = s.nodes.find(n => !n.isMe);
    r = await post('/api/nodes/note', { num: noteN.num, text: '  На покрива на блок 5  ' });
    check('node note saved (trimmed) and shown in the list', r.status === 200 && r.j.note === 'На покрива на блок 5' && (await get('/api/snapshot')).nodes.find(n => n.num === noteN.num).note === 'На покрива на блок 5', r.j);
    check('note in node details', (await get('/api/node/' + noteN.num)).note === 'На покрива на блок 5');
    r = await post('/api/nodes/note', { num: 123456789, text: 'x' });
    check('note for unknown node → 404', r.status === 404);
    r = await post('/api/nodes/note', { num: noteN.num, text: '' });
    check('empty note deletes it', r.status === 200 && !(await get('/api/snapshot')).nodes.find(n => n.num === noteN.num).note);
    r = await post('/api/settings', { beaconMtHours: 100, beaconMcHours: 1 });
    check('beacon intervals clamped (48 h / 3 h)', r.j.beaconMtHours === 48 && r.j.beaconMcHours === 3, r.j);
    r = await post('/api/settings', { beaconMtHours: 3, beaconMcHours: 12 });
    check('beacon intervals saved', r.j.beaconMtHours === 3 && r.j.beaconMcHours === 12);

    console.log('— events carry node numbers (notifications)');
    const evsn = (await get('/api/snapshot')).events || [];
    check('online/newnode/offline events have num', evsn.filter(e => ['online', 'newnode', 'offline', 'lowbatt'].includes(e.type)).length > 0 && evsn.filter(e => ['online', 'newnode', 'offline', 'lowbatt'].includes(e.type)).every(e => typeof e.num === 'number'), evsn.slice(-5));

    console.log('— 3.3: dashboard history, health, reserve');
    let dh = await get('/api/dash?hours=24');
    check('dash 24 h: totals + hourly series', dh.hours === 24 && dh.step === 3600 && dh.series.length >= 24 && dh.totals.packets > 0 && dh.series.some(x => x.mt > 0), dh.totals);
    dh = await get('/api/dash?hours=1');
    check('dash 1 h: 5 min buckets, MeshCore counted apart', dh.step === 300 && dh.series.length >= 12 && dh.series.some(x => x.mc > 0), dh.series.slice(-3));
    dh = await get('/api/dash?hours=720');
    check('dash 30 d: 6 h buckets', dh.step === 21600 && dh.series.length >= 120);
    dh = await get('/api/dash?hours=5');
    check('dash: unknown period → 24 h', dh.hours === 24);
    const hn = await get('/api/healthnet');
    check('health: 5 explained indicators + overall', hn.items.length === 5 && hn.items.every(i => ['ok', 'warn', 'bad', 'unknown'].includes(i.state) && i.why && i.whyEn) && ['ok', 'warn', 'bad', 'unknown'].includes(hn.overall), hn);
    check('health: radios indicator counts links', /\d+ \/ \d+/.test(hn.items[0].value), hn.items[0]);
    s = await get('/api/snapshot');
    const rv = s.nodes.find(n => n.snr != null && n.reserve != null && !n.isMe);
    check('node reserve = SNR − SF limit (SF7 −7.5 … SF12 −20)', rv && [7, 8, 9, 10, 11, 12].some(sf => Math.abs(rv.reserve - (rv.snr + 2.5 * (sf - 4))) < 0.06), rv && { snr: rv.snr, reserve: rv.reserve, via: rv.via, lora: s.links.find(l => l.id === rv.via).lora });

    {
      // unit: hourly rollup from old packets (separate database)
      const { openDb } = require(path.join(dir, 'db.js'));
      const { History } = require(path.join(dir, 'history.js'));
      const udir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesheye-hist-'));
      const udb = openDb(udir);
      const h0 = Math.floor(Date.now() / 1000 / 3600) * 3600 - 3 * 3600;
      const ins = udb.prepare('INSERT INTO packets (ts, src, id, pfrom, pto, port, hops, snr, rssi, noise, channel, size, via_mqtt) VALUES (?,?,?,?,?,?,?,?,?,?,0,10,0)');
      for (let i = 0; i < 6; i++) ins.run(h0 + 60 * i, 'A', i + 1, 100 + (i % 3), 0xffffffff, i === 0 ? 1 : 67, 0, 5, -100, -105);
      for (let i = 0; i < 4; i++) ins.run(h0 + 3600 + 60 * i, 'C', 50 + i, 200 + i, 0xffffffff, 1004, 1, null, null, null);
      const fakeLinks = { links: new Map(), nodes: new Map(), shared: { isMine: () => false } };
      const hist = new History(udb, fakeLinks, () => ({}), null);
      clearInterval(hist.timer); clearTimeout(hist.t0);
      hist.rollup();
      const rows = udb.prepare("SELECT * FROM stats_hourly WHERE net != 'none' ORDER BY hour, net").all();
      check('rollup: hourly rows per network (MT msgs, active, avg SNR of direct)', rows.length === 2 && rows[0].net === 'mt' && rows[0].packets === 6 && rows[0].msgs === 1 && rows[0].active === 3 && rows[0].snr === 5 && rows[1].net === 'mc' && rows[1].packets === 4 && rows[1].snr === null, rows);
      const again = hist.rollup();
      check('rollup: completed hours are not rolled twice', again === 0);
      udb.close();
    }

    console.log('— 3.4: global search');
    let sr = await get('/api/search?q=hydra');
    check('search nodes, case-insensitive (hydra → Hydra)', sr.nodes.some(n => /Hydra/.test(n.name)), sr.nodes);
    sr = await get('/api/search?q=' + encodeURIComponent('ЗДРАВЕЙ теста'));
    check('search messages, Cyrillic case-insensitive, all words', sr.messages.some(m => /здравей от теста/.test(m.text)) && sr.messages.every(m => m.from != null && m.channel != null), sr.messages);
    sr = await get('/api/search?q=' + encodeURIComponent('синхронизирано'));
    check('search events from the database', sr.events.length > 0);
    sr = await get('/api/search?q=' + encodeURIComponent('!31bf2d18'));
    check('search by !id', sr.nodes.some(n => n.num === 0x31bf2d18));
    sr = await get('/api/search?q=x');
    check('one letter → no search', !sr.nodes.length && !sr.messages.length);

    console.log('— 3.5: update check');
    const http = require('http');
    const upd = http.createServer((q2, r2) => { r2.setHeader('Content-Type', 'application/json'); r2.end(JSON.stringify({ version: '99.0.0', url: 'https://example.org/mesheye', notes: 'тест' })); }).listen(18190, '127.0.0.1');
    await sleep(200);
    await post('/api/settings', { updateUrl: 'http://127.0.0.1:18190/latest.json' });
    r = await post('/api/update/check');
    check('update check: newer version found', r.j.available === true && r.j.version === '99.0.0', r.j);
    check('snapshot carries the update', (await get('/api/snapshot')).update.version === '99.0.0');
    await post('/api/settings', { updateUrl: '' });
    r = await post('/api/update/check');
    check('update check off without an address', r.j.available === false && !(await get('/api/snapshot')).update);
    upd.close();

    console.log('— 3.2: alarms and the event journal');
    await post('/api/settings', { alarmIpSec: 10 });
    const fakeAl = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14405', '18082', 'a1a1a1a1'], { stdio: 'ignore' });
    await sleep(800);
    r = await post('/api/links', { transport: 'tcp', host: '127.0.0.1', port: 14405, label: 'Аларма' });
    const alId = r.j.id;
    await post('/api/connect', { link: alId });
    check('test radio for alarms connects', await waitFor(() => get('/api/snapshot').then(s => s.links.find(l => l.id === alId).ready), 15000));
    fakeAl.kill();
    check('radio lost > 10 s → critical alarm', await waitFor(() => get('/api/snapshot').then(s => s.alarms && s.alarms.crit >= 1 && s.alarms.recent.some(a => a.kind === 'radio' && a.link === alId)), 25000), (await get('/api/snapshot')).alarms);
    let al = await get('/api/alarms');
    const radioAl = al.list.find(a => a.kind === 'radio' && a.link === alId);
    check('alarm listed, not acknowledged yet', radioAl && !radioAl.ack_ts && radioAl.level === 'crit', al.list);
    r = await post('/api/alarms/ack', { id: radioAl.id });
    check('acknowledge one alarm', r.j.acked === 1 && (await get('/api/alarms')).list.find(a => a.id === radioAl.id).ack_ts > 0);
    const jr = await get('/api/events/history?hours=1&type=alarm');
    check('alarm written to the event journal (DB)', jr.some(e => /няма връзка/.test(e.text)), jr.slice(0, 3));
    const jq = await get('/api/events/history?hours=24&q=' + encodeURIComponent('Синхронизирано'));
    check('journal text search', jq.length > 0 && jq.every(e => /Синхронизирано/.test(e.text)));
    const fakeAl2 = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14405', '18082', 'a1a1a1a1'], { stdio: 'ignore' });
    check('radio back → alarm closes by itself', await waitFor(async () => { const l = await get('/api/alarms?closed=1'); const a = l.list.find(x => x.id === radioAl.id); return a && a.closed > 0; }, 40000));
    await post('/api/disconnect', { link: alId });
    await sleep(500);
    check('manual disconnect → no new alarm', !(await get('/api/snapshot')).alarms.recent.some(a => a.link === alId && a.kind === 'radio'));
    await post('/api/links/remove', { link: alId });
    fakeAl2.kill();
    r = await post('/api/settings', { alarmUsbSec: 1, alarmIpSec: 9999, noiseRiseDb: 6 });
    check('alarm thresholds clamped', r.j.alarmUsbSec === 5 && r.j.alarmIpSec === 600, r.j);
    await post('/api/settings', { alarmUsbSec: 20, alarmIpSec: 45 });

    console.log('— 3.8.1: review fixes');
    {
      const http = require('http');
      const hostReq = (host) => new Promise((ok) => { const rq = http.request({ host: '127.0.0.1', port: SP, path: '/api/snapshot', headers: { Host: host } }, (rs) => { rs.resume(); ok(rs.statusCode); }); rq.on('error', () => ok(0)); rq.end(); });
      check('DNS rebinding: unknown public host name refused (421) without a password', await hostReq('evil.example.com') === 421);
      check('LAN names still work: IP, bare name, .local', (await hostReq('192.168.1.20:8080')) === 200 && (await hostReq('okoto')) === 200 && (await hostReq('mesheye.local')) === 200);
      const { DatabaseSync } = require('node:sqlite');
      const t2 = new DatabaseSync(path.join(data, 'mesheye.db'));
      const idx = t2.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map(x => x.name);
      t2.close();
      check('migration 8: per-node indexes', ['ix_packets_from', 'ix_packets_to', 'ix_tele_num'].every(x => idx.includes(x)), idx);
      const { prune } = require(path.join(dir, 'db.js'));
      const mem = new DatabaseSync(':memory:');
      mem.exec('CREATE TABLE packets (ts INTEGER); CREATE TABLE telemetry (ts INTEGER); CREATE TABLE events (ts INTEGER); CREATE TABLE packet_rx (prow INTEGER); INSERT INTO packet_rx VALUES (5),(6);');
      prune(mem, 30);
      check('prune: no packets left → their receptions go too', mem.prepare('SELECT COUNT(*) c FROM packet_rx').get().c === 0);
      const { pingSeries } = require(path.join(dir, 'linkq.js'));
      const pr = await pingSeries('-f', 1);
      check('ping: a host that looks like an option is never run', pr.times.length === 0 && !pr.missing);
    }
    console.log('— 3.8.2: packets main filter');
    {
      const all = await get('/api/packets?limit=2000');
      const mt = await get('/api/packets?limit=2000&net=mt');
      const mc = await get('/api/packets?limit=2000&net=mc');
      check('net=mt keeps only Meshtastic, net=mc only MeshCore', mt.every(x => x.port < 1000) && mc.every(x => x.port >= 1000), { mt: mt.length, mc: mc.length });
      check('the two nets add up to all packets', mt.length + mc.length === all.length || all.length === 2000, { all: all.length, mt: mt.length, mc: mc.length });
    }
    console.log('— 3.9.4: Bluetooth radios paired in the OS — opened by the server, no browser');
    {
      const fMt = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14406', '18086', 'b1e0b1e0'], { stdio: 'ignore' });
      const fMc = spawn(process.execPath, [path.join(__dirname, 'fake-meshcore.js'), '15001'], { stdio: 'ignore' });
      await sleep(800);
      try {
        const ports = await get('/api/serial/ports');
        const bMt = Array.isArray(ports) && ports.find(p => p.path === 'BT:fa11fa11fa11'), bMc = Array.isArray(ports) && ports.find(p => p.path === 'BT:fa22fa22fa22');
        check('port list: paired Bluetooth radios with names', bMt && bMc && bMt.kind === 'bluetooth' && bMt.btName === 'Meshtastic_fa11' && bMc.btNet === 'meshcore', ports);
        const cur = (await get('/api/links')).map(l => l.id);
        r = await post('/api/links', { transport: 'serial', serialPath: 'BT:fa11fa11fa11', label: 'BT' });
        const bid = r.j && r.j.id;
        check('Bluetooth Meshtastic radio added as a serial link', r.status === 200 && bid && !cur.includes(bid), r.j);
        await post('/api/connect', { link: bid });
        check('Bluetooth Meshtastic: config downloaded, ready', await waitFor(() => get('/api/snapshot').then(s => { const l = s.links.find(x => x.id === bid); return l && l.ready && l.node && (l.node.num >>> 0) === 0xb1e0b1e0; }), 20000), (await get('/api/snapshot')).links.find(x => x.id === bid), srvLog.slice(-800));
        r = await post('/api/send', { link: bid, channel: 0, text: 'през Bluetooth' });
        check('Bluetooth Meshtastic: send works', r.status === 200, r.j);
        const p2 = await get('/api/serial/ports');
        check('port list marks the Bluetooth radio as in use', p2.find(p => p.path === 'BT:fa11fa11fa11' && p.inUse === bid), p2);
        await post('/api/disconnect', { link: bid });
        await post('/api/links/remove', { link: bid });
        r = await post('/api/links', { kind: 'meshcore', transport: 'serial', serialPath: 'BT:fa22fa22fa22', label: 'BT MC' });
        const cid = r.j && r.j.id;
        await post('/api/connect', { link: cid });
        check('Bluetooth MeshCore (Nordic UART): connects and syncs', await waitFor(() => get('/api/snapshot').then(s => { const l = s.links.find(x => x.id === cid); return l && l.ready; }), 20000), (await get('/api/snapshot')).links.find(x => x.id === cid), srvLog.slice(-800));
        await post('/api/disconnect', { link: cid });
        await post('/api/links/remove', { link: cid });
      } finally { fMt.kill(); fMc.kill(); }
    }
    console.log('— 3.9.5: Linux / Docker Bluetooth through BlueZ (D-Bus) — the real backend against a BlueZ-shaped bus');
    {
      let haveDbus = false;
      try { require.resolve('dbus-next', { paths: [dir] }); haveDbus = !!require('child_process').spawnSync('dbus-daemon', ['--version']).stdout; } catch (_) {}
      if (!haveDbus || process.platform !== 'linux') console.log('  (пропуснато — няма dbus-daemon / dbus-next)');
      else {
        const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mebz-')), sock = path.join(tmp, 'bus.sock');
        fs.writeFileSync(path.join(tmp, 'bus.conf'), `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-BUS Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd"><busconfig><type>custom</type><listen>unix:path=${sock}</listen><auth>EXTERNAL</auth><policy context="default"><allow user="*"/><allow own="*"/><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/></policy></busconfig>`);
        const env = { ...process.env, DBUS_SYSTEM_BUS_ADDRESS: 'unix:path=' + sock };
        const dd = spawn('dbus-daemon', ['--config-file=' + path.join(tmp, 'bus.conf'), '--nofork'], { stdio: 'ignore' });
        await sleep(400);
        const fN = spawn(process.execPath, [path.join(__dirname, 'fake-node.js'), dir, rec, '14407', '18087', 'b2e0b2e0'], { stdio: 'ignore' });
        const fC = spawn(process.execPath, [path.join(__dirname, 'fake-meshcore.js'), '15002'], { stdio: 'ignore' });
        const fB = spawn(process.execPath, [path.join(__dirname, 'fake-bluez.js'), '14407', '15002'], { env, stdio: 'ignore' });
        const SP2 = SP + 3, data2 = path.join(tmp, 'data'); fs.mkdirSync(data2);
        const s2 = spawn(process.execPath, [path.join(dir, 'server.js')], { env: { ...env, PORT: String(SP2), HOST: '127.0.0.1', DATA_DIR: data2, MESHEYE_BLE_LIB: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
        let s2log = ''; s2.stdout.on('data', d => s2log += d); s2.stderr.on('data', d => s2log += d);
        const b2 = 'http://127.0.0.1:' + SP2, H2 = { 'Content-Type': 'application/json', Origin: b2 };
        const g2 = (u) => fetch(b2 + u).then(r => r.json()), p2 = (u, b) => fetch(b2 + u, { method: 'POST', headers: H2, body: JSON.stringify(b || {}) }).then(async r => ({ status: r.status, j: await r.json().catch(() => ({})) }));
        try {
          await waitFor(() => g2('/api/health').then(h => !!h.version).catch(() => false), 15000);
          const rs = await fetch(b2 + '/api/serial/ports'); const ports = await rs.json();
          check('BlueZ: paired radios listed by name (Meshtastic + MeshCore), state ok', rs.headers.get('x-ble-state') === 'ok' && ports.some(p => p.path === 'BT:fa33fa33fa33' && p.btName === 'Meshtastic_fa33') && ports.some(p => p.path === 'BT:fa44fa44fa44' && p.btNet === 'meshcore'), { st: rs.headers.get('x-ble-state'), ports, log: s2log.slice(-600) });
          await p2('/api/settings', { transport: 'serial', serialPath: 'BT:fa33fa33fa33' });
          await p2('/api/connect', { link: 'A' });
          check('BlueZ: Meshtastic over GATT — config downloaded, ready', await waitFor(() => g2('/api/snapshot').then(s => { const l = s.links.find(x => x.id === 'A'); return l && l.ready && l.node && (l.node.num >>> 0) === 0xb2e0b2e0; }), 20000), s2log.slice(-800));
          const sr = await p2('/api/send', { link: 'A', channel: 0, text: 'BlueZ' });
          check('BlueZ: send works', sr.status === 200, sr.j);
          r = await p2('/api/links', { kind: 'meshcore', transport: 'serial', serialPath: 'BT:fa44fa44fa44', label: 'MC BT' });
          await p2('/api/connect', { link: r.j.id });
          check('BlueZ: MeshCore over Nordic UART — syncs', await waitFor(() => g2('/api/snapshot').then(s => { const l = s.links.find(x => x.id === r.j.id); return l && l.ready; }), 20000), s2log.slice(-800));
          await p2('/api/disconnect', { link: 'A' });
          check('BlueZ: disconnect is clean (server keeps running)', await waitFor(() => g2('/api/health').then(h => !!h.version), 3000));
        } finally { for (const c of [s2, fB, fC, fN, dd]) { try { c.kill(); } catch (_) {} } }
        // no D-Bus at all (container without the bluetooth overlay): no crash, a clear state
        const s3 = spawn(process.execPath, [path.join(dir, 'server.js')], { env: { ...process.env, DBUS_SYSTEM_BUS_ADDRESS: 'unix:path=' + path.join(tmp, 'none.sock'), PORT: String(SP2), HOST: '127.0.0.1', DATA_DIR: data2, MESHEYE_BLE_LIB: '' }, stdio: 'ignore' });
        try {
          await waitFor(() => g2('/api/health').then(h => !!h.version).catch(() => false), 15000);
          const rs = await fetch(b2 + '/api/serial/ports');
          check('no BlueZ: port list still works, state "no-bluez"', rs.status === 200 && rs.headers.get('x-ble-state') === 'no-bluez', rs.headers.get('x-ble-state'));
        } finally { try { s3.kill(); } catch (_) {} }
      }
    }
    console.log('— 3.9.0: MQTT broker as source M (read-only)');
    {
      const net = require('net'), crypto = require('crypto'), protobuf = require(path.join(dir, 'node_modules', 'protobufjs'));
      const root = new protobuf.Root(); root.resolvePath = (o, t) => t.startsWith('google') ? path.join(dir, 'node_modules', 'protobufjs', t) : path.join(dir, 'protos', t);
      root.loadSync('meshtastic/mqtt.proto');
      const Data = root.lookupType('meshtastic.Data'), Env = root.lookupType('meshtastic.ServiceEnvelope'), User = root.lookupType('meshtastic.User');
      const KEY = Buffer.from('d4f1bb3a20290759f0bcffabcf4e6901', 'hex');
      const enc = (id, from, buf) => { const nonce = Buffer.alloc(16); nonce.writeUInt32LE(id, 0); nonce.writeUInt32LE(from, 8); const c = crypto.createCipheriv('aes-128-ctr', KEY, nonce); return Buffer.concat([c.update(buf), c.final()]); };
      const FROM = 0x51525354;
      const env = (id, port, payload, chName) => Env.encode(Env.create({ packet: { from: FROM, to: 0xffffffff, id, channel: 8, hopLimit: 3, hopStart: 3, encrypted: enc(id, FROM, Buffer.from(Data.encode(Data.create({ portnum: port, payload })).finish())) }, channelId: chName, gatewayId: '!aabbccdd' })).finish();
      const strB = (t) => { const b = Buffer.from(t); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
      const pub = (topic, body) => { const p = Buffer.concat([strB(topic), Buffer.from(body)]); const rl = []; let n = p.length; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; rl.push(d); } while (n); return Buffer.concat([Buffer.from([0x30]), Buffer.from(rl), p]); };
      let gotUser = '', gotSub = ''; const ups = [];
      const chName = (await get('/api/snapshot')).channels.find(c => c.index === 0).name;
      const broker = net.createServer((so) => {
        let ib = Buffer.alloc(0); so.on('error', () => {});
        so.on('data', (d) => {
          ib = Buffer.concat([ib, d]);
          while (ib.length >= 2 && ib[0] === 0x30) {                       // uplink PUBLISH from MeshEye
            let mul = 1, len = 0, i = 1, b; do { b = ib[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128);
            if (ib.length < i + len) return;
            const body = ib.subarray(i, i + len), tl = body.readUInt16BE(0); ups.push({ topic: body.subarray(2, 2 + tl).toString(), env: Env.decode(body.subarray(2 + tl)) }); ib = ib.subarray(i + len);
          }
          if (ib.length && ib[0] !== 0x30) ib = Buffer.alloc(0);
          if (d[0] === 0x10) { gotUser = d.includes(Buffer.from('meshdev')) ? 'meshdev' : ''; so.write(Buffer.from([0x20, 2, 0, 0])); }
          else if ((d[0] & 0xf0) === 0x80) {
            gotSub = d.subarray(6, 6 + d.readUInt16BE(4)).toString(); so.write(Buffer.from([0x90, 3, d[2], d[3], 0]));
            so.write(pub('msh/EU_868/2/e/LongFast/!aabbccdd', env(7001, 4, User.encode(User.create({ id: '!51525354', longName: 'MQTT Гост', shortName: 'MQG' })).finish(), 'LongFast')));
            so.write(pub('msh/EU_868/2/e/' + chName + '/!aabbccdd', env(7002, 1, Buffer.from('здравей през MQTT'), chName)));
            so.write(pub('msh/EU_868/2/json/LongFast/!aabbccdd', Buffer.from('{}')));
          }
        });
      }).listen(18883, '127.0.0.1');
      r = await post('/api/mqtt', { enabled: true, host: '127.0.0.1', port: 18883, user: 'meshdev', pass: 'large4cats', topic: 'msh/EU_868/#' });
      check('MQTT config saved, password never returned', r.status === 200 && r.j.passSet === true && !JSON.stringify(r.j).includes('large4cats') && !JSON.stringify(await get('/api/snapshot')).includes('large4cats'), r.j);
      check('MQTT connects with user and subscribes', await waitFor(async () => (await get('/api/mqtt')).status.state === 'connected', 5000) && gotUser === 'meshdev' && gotSub === 'msh/EU_868/#', { gotUser, gotSub });
      let mn = null;
      check('MQTT node decrypted (default key): name, heard by M', await waitFor(async () => { mn = (await get('/api/snapshot')).nodes.find(x => x.num === FROM); return mn && mn.name === 'MQTT Гост' && mn.heardBy && mn.heardBy.M; }, 5000), mn);
      const mpk = await get('/api/packets?src=M&limit=10');
      check('MQTT packets stored with source M and the MQTT flag', mpk.length === 2 && mpk.every(x => x.via_mqtt === 1) && mpk.some(x => x.text === 'здравей през MQTT'), mpk.map(x => [x.src, x.port, x.text]));
      const mm = (await get('/api/snapshot')).messages.find(x => x.text === 'здравей през MQTT');
      check('MQTT text on a channel we have → in that chat', mm && mm.channel === 0 && mm.link === 'M', mm);
      // 3.9.1 uplink: what our radio hears goes to the broker — encrypted by default, decoded by choice, never our own echo
      r = await post('/api/mqtt', { uplink: true, uplinkMode: 'encrypted', uplinkRoot: 'msh/EU_868' });
      check('uplink settings saved', r.j.uplink === true && r.j.uplinkMode === 'encrypted', r.j);
      await waitFor(async () => (await get('/api/mqtt')).status.state === 'connected', 5000);
      await post('/api/disconnect', { link: 'A' }); await sleep(300); await post('/api/connect', { link: 'A' });
      check('uplink: packets heard by radio A published to msh/EU_868/2/e/<channel>/!gateway', await waitFor(async () => ups.length > 0, 8000) && ups.every(u => /^msh\/EU_868\/2\/e\/[^/]+\/![0-9a-f]{8}$/.test(u.topic)), ups.slice(0, 3).map(u => u.topic));
      check('uplink encrypted: no plain Data leaves, no admin', ups.length && ups.every(u => !u.env.packet.decoded && u.env.packet.encrypted && u.env.packet.encrypted.length), ups.slice(0, 2).map(u => Object.keys(u.env.packet.toJSON())));
      const n1 = ups.length;
      r = await post('/api/mqtt', { uplinkMode: 'decoded' });
      await waitFor(async () => (await get('/api/mqtt')).status.state === 'connected', 5000);
      await post('/api/disconnect', { link: 'A' }); await sleep(300); await post('/api/connect', { link: 'A' });
      check('uplink decoded by choice: plain packets', await waitFor(async () => ups.slice(n1).some(u => u.env.packet.decoded && u.env.packet.decoded.portnum > 0), 8000), ups.slice(n1, n1 + 2).map(u => Object.keys(u.env.packet.toJSON())));
      check('uplink never sends admin packets', ups.every(u => !(u.env.packet.decoded && u.env.packet.decoded.portnum === 6)));
      await post('/api/mqtt', { uplink: false });
      r = await post('/api/mqtt', { uplinkLinks: ['A', 'X'] });
      check('MQTT: uplink radios saved (only valid letters), save time returned', r.status === 200 && r.j.uplinkLinks.join() === 'A' && r.j.savedAt > 0, r.j);
      r = await post('/api/mqtt', { uplinkLinks: [] });
      r = await post('/api/mqtt', { enabled: false });
      check('MQTT switched off', (await get('/api/mqtt')).status.state === 'off');
      broker.close();
    }
    console.log('— 3.8.5: every POST from the UI sends JSON (the CSRF guard refuses anything else)');
    {
      const pub = path.join(dir, 'public'); const bad = [];
      for (const f of fs.readdirSync(pub).filter(x => x.endsWith('.js'))) {
        const src = fs.readFileSync(path.join(pub, f), 'utf8');
        for (const m of src.matchAll(/fetch\([^;]*?method:\s*['"]POST['"][^;]*?\)/g)) if (!/application\/json/.test(m[0])) bad.push(f + ': ' + m[0].slice(0, 80));
      }
      check('no UI POST without Content-Type: application/json', bad.length === 0, bad);
      const r0 = await fetch(base + '/api/client/status', { method: 'POST' });
      check('POST without JSON content type is refused (403)', r0.status === 403);
    }
    console.log('— optional password');
    let au = await get('/api/auth');
    check('auth off by default, API open', au.enabled === false && au.ok === true);
    r = await post('/api/auth/password', { password: 'ab' });
    check('password shorter than 4 rejected', r.status === 400);
    r = await post('/api/auth/password', { password: 'тайна123', localNoPass: false });
    check('password set', r.status === 200 && r.j.enabled === true);
    const sres = await fetch(base + '/api/snapshot');
    check('API locked without login (401)', sres.status === 401);
    check('health stays open', (await fetch(base + '/api/health')).status === 200);
    check('settings.json does not contain the hash', !fs.readFileSync(path.join(data, 'settings.json'), 'utf8').includes('hash'));
    r = await post('/api/auth/login', { password: 'грешна' });
    check('wrong password → 401', r.status === 401);
    const lr = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'тайна123' }) });
    const ck = (lr.headers.get('set-cookie') || '').split(';')[0];
    check('login sets HttpOnly cookie', lr.status === 200 && /^me_s=[a-f0-9]{48}$/.test(ck) && /HttpOnly/.test(lr.headers.get('set-cookie')));
    check('API works with the cookie', (await fetch(base + '/api/snapshot', { headers: { Cookie: ck } })).status === 200);
    const cr = await fetch(base + '/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ck }, body: JSON.stringify({ clear: true, localNoPass: true }) });
    check('password removed again', cr.status === 200 && (await get('/api/auth')).enabled === false);
    console.log('— 3.9.3: user accounts (admin / viewer) for other computers');
    {
      const H = { 'Content-Type': 'application/json' };
      let r1 = await post('/api/auth/users', { action: 'add', name: 'niko', password: 'тайна1', role: 'admin' });
      r1 = await post('/api/auth/users', { action: 'add', name: 'gost', password: 'gost12', role: 'viewer' });
      check('two accounts added, passwords never listed', r1.status === 200 && r1.j.length === 2 && !JSON.stringify(r1.j).includes('hash'), r1.j);
      await post('/api/auth/password', { localNoPass: false });
      check('API locked for everyone without login', (await fetch(base + '/api/snapshot')).status === 401);
      const login = async (user, password) => { const x = await fetch(base + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ user, password }) }); return { status: x.status, ck: (x.headers.get('set-cookie') || '').split(';')[0] }; };
      check('wrong password → 401', (await login('niko', 'x')).status === 401);
      const v = await login('gost', 'gost12');
      check('viewer logs in and reads', v.status === 200 && (await fetch(base + '/api/snapshot', { headers: { Cookie: v.ck } })).status === 200);
      check('viewer cannot change anything (403)', (await fetch(base + '/api/settings', { method: 'POST', headers: { ...H, Cookie: v.ck }, body: '{}' })).status === 403);
      check('viewer cannot download the backup', (await fetch(base + '/api/backup', { headers: { Cookie: v.ck } })).status === 403);
      check('viewer cannot manage users', (await fetch(base + '/api/auth/users', { headers: { Cookie: v.ck } })).status === 403);
      const a = await login('niko', 'тайна1');
      const me = await (await fetch(base + '/api/auth', { headers: { Cookie: a.ck } })).json();
      check('admin logs in (role admin)', a.status === 200 && me.user === 'niko' && me.role === 'admin', me);
      const rr = await fetch(base + '/api/auth/users', { method: 'POST', headers: { ...H, Cookie: a.ck }, body: JSON.stringify({ action: 'remove', name: 'niko' }) });
      check('the last admin cannot be removed', rr.status === 400);
      const ra = await fetch(base + '/api/auth/users', { method: 'POST', headers: { ...H, Cookie: a.ck }, body: JSON.stringify({ action: 'remove', name: 'gost' }) });
      check('admin removes the viewer; its session ends', ra.status === 200 && (await fetch(base + '/api/snapshot', { headers: { Cookie: v.ck } })).status === 401);
      await fetch(base + '/api/auth/users', { method: 'POST', headers: { ...H, Cookie: a.ck }, body: JSON.stringify({ action: 'add', name: 'helper', password: 'helper1', role: 'admin' }) });
      await fetch(base + '/api/auth/users', { method: 'POST', headers: { ...H, Cookie: a.ck }, body: JSON.stringify({ action: 'remove', name: 'helper' }) });
      await fetch(base + '/api/auth/password', { method: 'POST', headers: { ...H, Cookie: a.ck }, body: JSON.stringify({ localNoPass: true }) });
      // clean up: drop the last account directly so the rest of the tests run without a password
      const authPath = path.join(data, 'auth.json');
      const aj = JSON.parse(fs.readFileSync(authPath, 'utf8'));
      check('auth.json keeps only salted hashes', aj.users.every(u => u.hash && u.salt && !JSON.stringify(u).includes('тайна1')));
    }

    console.log('— 3.6: read-only API v1');
    const raw = (u, o) => fetch(base + u, o).then(async x => ({ status: x.status, j: await x.json().catch(() => null), h: x.headers }));
    r = await raw('/api/v1/health');
    check('v1 health without a key', r.status === 200 && r.j.api === 1 && r.j.token === false && r.h.get('access-control-allow-origin') === '*', r.j);
    r = await raw('/api/v1/nodes');
    check('v1 nodes: 403 while the API is off', r.status === 403, r);
    r = await post('/api/apitoken', { action: 'create' });
    const tok = r.j && r.j.token;
    check('token created once (me_ + 48 hex)', r.status === 200 && /^me_[0-9a-f]{48}$/.test(tok || ''), r.j);
    const ti = await get('/api/apitoken');
    check('token status shows prefix only', ti.set === true && ti.prefix === tok.slice(0, 8) && !JSON.stringify(ti).includes(tok.slice(8)), ti);
    const sjs = JSON.stringify(await get('/api/snapshot'));
    check('snapshot never carries the token or its hash', !sjs.includes(tok) && !/apiToken/i.test(sjs));
    const authj = fs.readFileSync(path.join(data, 'auth.json'), 'utf8');
    check('auth.json keeps only the SHA-256', !authj.includes(tok) && authj.includes(require('crypto').createHash('sha256').update(tok).digest('hex')));
    r = await raw('/api/v1/nodes', { headers: { Authorization: 'Bearer me_wrong' } });
    check('v1: wrong key → 401', r.status === 401, r.j);
    r = await raw('/api/v1/nodes', { headers: { Authorization: 'Bearer ' + tok } });
    const v1n = r.j;
    check('v1 nodes with Bearer', r.status === 200 && Array.isArray(v1n) && v1n.length > 0 && /^![0-9a-f]{8}$/.test(v1n[0].id), r.status);
    r = await raw('/api/v1/radios', { headers: { 'X-API-Key': tok } });
    check('v1 radios with X-API-Key', r.status === 200 && Array.isArray(r.j) && r.j.some(x => x.id === 'A'), r.j);
    r = await raw('/api/v1/nodes/' + v1n[0].id + '?token=' + tok);
    check('v1 nodes/!id with ?token', r.status === 200 && r.j.num === v1n[0].num, r.j);
    r = await raw('/api/v1/nodes/!00000001?token=' + tok);
    check('v1 unknown node → 404', r.status === 404);
    r = await raw('/api/v1/packets?limit=5&token=' + tok);
    const nx = r.j && r.j.next_since;
    check('v1 packets page + next_since', r.status === 200 && r.j.packets.length <= 5 && r.j.packets.length > 0 && nx === r.j.packets[r.j.packets.length - 1].rowid && r.j.packets[0].type, r.j && r.j.next_since);
    r = await raw('/api/v1/packets?limit=5&since=' + nx + '&token=' + tok);
    check('v1 packets next page starts after next_since', r.status === 200 && r.j.packets.every(p => p.rowid > nx));
    r = await raw('/api/v1/messages?token=' + tok);
    check('v1 messages', r.status === 200 && Array.isArray(r.j));
    r = await raw('/api/v1/alarms?all=1&token=' + tok);
    check('v1 alarms', r.status === 200 && Array.isArray(r.j));
    r = await raw('/api/v1/health/net?token=' + tok);
    check('v1 health/net', r.status === 200 && r.j && typeof r.j === 'object');
    r = await raw('/api/v1/nodes?token=' + tok, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    check('v1: POST → 405 (read only)', r.status === 405);
    r = await raw('/api/v1/nodes', { method: 'OPTIONS' });
    check('v1: CORS preflight 204', r.status === 204);
    check('usage counted', (await get('/api/apitoken')).count >= 8);
    r = await post('/api/apitoken', { action: 'revoke' });
    r = await raw('/api/v1/nodes?token=' + tok);
    check('revoked key → 403', r.status === 403);

    console.log('— 3.6: IP link quality');
    const { LinkQuality, parsePing } = require(path.join(dir, 'linkq.js'));
    check('ping parser: Windows lost reply + summary ignored', JSON.stringify(parsePing('Reply from 10.0.0.5: bytes=32 time=12ms TTL=64\r\nRequest timed out.\r\nReply from 10.0.0.5: bytes=32 time<1ms TTL=64\r\n    Minimum = 1ms, Maximum = 12ms, Average = 6ms')) === '[12,1]');
    check('ping parser: Linux', JSON.stringify(parsePing('64 bytes from 1.2.3.4: icmp_seq=1 ttl=63 time=0.43 ms\nrtt min/avg/max/mdev = 0.4/0.4/0.4/0 ms')) === '[0.43]');
    const evs = [];
    const lqAl = { open: (k, lv) => evs.push(['open', k, lv]), close: (k) => evs.push(['close', k]) };
    const lq = new LinkQuality({ links: new Map() }, () => ({ ipRttMs: 100 }), lqAl); clearInterval(lq.timer);
    const d = { host: 'x', series: [] };
    for (let i = 0; i < 6; i++) { d.series.push({ t: i, times: [200, 220, 210], sent: 3 }); lq.evaluate('B', d); }
    check('slow link → warn alarm after 6 series', evs.length === 1 && evs[0][0] === 'open' && evs[0][1] === 'link:B' && evs[0][2] === 'warn', evs);
    d.series = Array.from({ length: 6 }, (_, i) => ({ t: i, times: [10, 11, 10], sent: 3 }));
    lq.evaluate('B', d);
    const st6 = lq.stats(d);
    check('good link → alarm closed; stats avg/jitter/loss', evs[evs.length - 1][0] === 'close' && st6.avg > 10 && st6.avg < 11 && st6.loss === 0 && st6.jitter > 0, st6);
    d.series = Array.from({ length: 6 }, (_, i) => ({ t: i, times: [10], sent: 3 }));
    check('loss counted', lq.stats(d).loss > 60);
    r = await post('/api/settings', { ipRttMs: 250, ipJitterMs: 3, ipLossPct: 500 });
    check('IP thresholds saved and clamped', r.j.ipRttMs === 250 && r.j.ipJitterMs >= 5 && r.j.ipLossPct <= 100, r.j);
    r = await fetch(base + '/coverage.js');
    check('coverage layer served', r.status === 200 && /mapCov/.test(await r.text()));

    console.log('— backup / restore');
    const bres = await fetch(base + '/api/backup');
    const bzip = Buffer.from(await bres.arrayBuffer());
    const { readZip, makeZip } = require(path.join(dir, 'zip.js'));
    const bf = readZip(bzip);
    check('backup zip: manifest + settings + db + radio config', bres.status === 200 && /mesheye-backup_.*\.zip/.test(bres.headers.get('content-disposition')) && bf['manifest.json'] && bf['settings.json'] && bf['mesheye.db'] && bf['mesheye.db'].subarray(0, 15).toString() === 'SQLite format 3' && bf['radio-A.json'], Object.keys(bf));
    const offBefore = JSON.parse(bf['settings.json']).offlineAfterMin;
    await post('/api/settings', { offlineAfterMin: 77 });
    r = await post('/api/restore', { data: Buffer.from('not a zip').toString('base64') });
    check('restore: garbage rejected', r.status === 400);
    r = await post('/api/restore', { data: makeZip([{ name: 'manifest.json', data: '{"app":"Other"}' }]).toString('base64') });
    check('restore: foreign zip rejected', r.status === 400);
    r = await post('/api/restore', { data: bzip.toString('base64') });
    check('restore accepted → pending until restart', r.status === 200 && r.j.files.includes('mesheye.db') && fs.existsSync(path.join(data, 'restore-pending', 'mesheye.db')), r.j);

    console.log('— static / client / tiles');
    r = await fetch(base + '/');
    check('UI index served', r.status === 200 && /MeshEye|Окото/.test(await r.text()));
    r = await fetch(base + '/client/');
    check('/client/ answers (deployed or hint page)', r.status === 200 || r.status === 404);
    const ts = await get('/api/tiles/status');
    check('tiles status', typeof ts.count === 'number');
  } catch (e) { bad++; console.log('EXCEPTION', e); }
  srv.kill('SIGTERM'); fake.kill(); elevSrv.close();
  await sleep(800);
  try {
    console.log('— restore applied on restart');
    const srv2 = spawn(process.execPath, [path.join(dir, 'server.js')], { env: { ...process.env, PORT: String(SP), HOST: '127.0.0.1', DATA_DIR: data }, stdio: ['ignore', 'pipe', 'pipe'] });
    let l2 = ''; srv2.stdout.on('data', d => l2 += d);
    check('server restarts', await waitFor(() => get('/api/health').then(h => h.ok), 10000));
    const st2 = await get('/api/snapshot');
    check('settings come from the backup (offline 77 → original)', st2.settings.offlineAfterMin !== 77, st2.settings.offlineAfterMin);
    check('old files kept in _before-restore-*', fs.readdirSync(data).some(f => f.startsWith('_before-restore-')) && !fs.existsSync(path.join(data, 'restore-pending')));
    check('restore logged', /Възстановен архив/.test(l2));
    srv2.kill('SIGTERM'); await sleep(400);
  } catch (e) { bad++; console.log('EXCEPTION', e); }
  console.log(`\nРЕЗУЛТАТ: ${ok} OK, ${bad} грешки`);
  if (bad) { console.log('--- server log ---\n' + srvLog.slice(-2500)); }
  process.exit(bad ? 1 : 0);
})();
