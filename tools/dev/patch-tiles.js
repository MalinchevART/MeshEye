// Fix: multi-provider tiles + valid-PNG caching + purge blocked tiles (Okoto server)
const fs = require('fs');
const path = require('path');
const R = __dirname;
function patch(file, pairs) {
  const p = path.join(R, file);
  let s = fs.readFileSync(p, 'utf8');
  for (const [from, to] of pairs) {
    if (!s.includes(from)) { console.error('MISS in ' + file + ': ' + String(from).slice(0, 70)); process.exitCode = 1; continue; }
    s = s.split(from).join(to);
  }
  fs.writeFileSync(p, s);
  console.log('patched', file);
}

const NEW_FETCH = `// картови доставчици: основен Carto (по-толерантен към кеш), резервен OSM
const PROVIDERS = [
  (z, x, y) => \`https://basemaps.cartocdn.com/rastertiles/voyager/\${z}/\${x}/\${y}.png\`,
  (z, x, y) => \`https://tile.openstreetmap.org/\${z}/\${x}/\${y}.png\`
];
function isPng(buf) { return buf && buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47; }
function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'OkotoNaMesha/1.0 (personal Meshtastic monitor)', Accept: 'image/png,*/*' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      const ch = []; res.on('data', c => ch.push(c)); res.on('end', () => resolve(Buffer.concat(ch)));
    });
    req.on('error', reject); req.setTimeout(15000, () => req.destroy(new Error('timeout')));
  });
}
async function fetchTile(z, x, y) {
  for (const p of PROVIDERS) {
    try {
      const buf = await httpGet(p(z, x, y));
      if (isPng(buf)) return buf;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('no tile provider succeeded');
}
function walkPngFiles(dir, cb) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop(); let es;
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of es) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.name.endsWith('.png')) cb(full);
    }
  }
}
function purgeInvalidTiles() {
  let n = 0;
  walkPngFiles(TILES, p => {
    try { const b = fs.readFileSync(p); if (!isPng(b)) { fs.rmSync(p); n++; } } catch (_) {}
  });
  if (n) console.log('purged invalid tiles:', n);
  return n;
}`;

patch(path.join('server', 'server.js'), [
  [`function fetchTile(z, x, y) {
  return new Promise((resolve, reject) => {
    const req = https.get(\`https://tile.openstreetmap.org/\${z}/\${x}/\${y}.png\`,
      { headers: { 'User-Agent': 'OkotoNaMesha/1.0 (personal Meshtastic monitor)' } }, (res) => {
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
        const ch = []; res.on('data', c => ch.push(c)); res.on('end', () => resolve(Buffer.concat(ch)));
      });
    req.on('error', reject); req.setTimeout(15000, () => req.destroy(new Error('timeout')));
  });
}`, NEW_FETCH],
  [`  const region = REGIONS[preset]; if (!region) return 'unknown';
  fs.mkdirSync(TILES, { recursive: true });`,
   `  const region = REGIONS[preset]; if (!region) return 'unknown';
  fs.mkdirSync(TILES, { recursive: true });
  purgeInvalidTiles();`],
  ['await Promise.all(Array.from({ length: 3 }, async () => {',
   'await Promise.all(Array.from({ length: 2 }, async () => {']
]);

patch(path.join('server', 'public', 'app.js'), [
  ["L.tileLayer('/api/tile/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' })",
   "L.tileLayer('/api/tile/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors © CARTO' })"]
]);

console.log('OKOTO PATCH DONE');
