// Generates logo.png (256x256) — an eye whose iris is a mesh network. Pure Node.
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const W = 256, H = 256;
const px = new Uint8Array(W * H * 4);

function blend(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  const sa = a / 255;
  px[i] = Math.round(r * sa + px[i] * (1 - sa));
  px[i + 1] = Math.round(g * sa + px[i + 1] * (1 - sa));
  px[i + 2] = Math.round(b * sa + px[i + 2] * (1 - sa));
  px[i + 3] = Math.max(px[i + 3], a);
}

function fillRoundRect(x0, y0, w, h, rad, r, g, b, a) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const dx = Math.max(x0 + rad - x, x - (x0 + w - 1 - rad), 0);
    const dy = Math.max(y0 + rad - y, y - (y0 + h - 1 - rad), 0);
    const d = Math.hypot(dx, dy);
    if (d <= rad) blend(x, y, r, g, b, a);
    else if (d <= rad + 1) blend(x, y, r, g, b, Math.round(a * (rad + 1 - d)));
  }
}

function disc(cx, cy, rad, r, g, b, a = 255) {
  for (let y = Math.floor(cy - rad - 2); y <= cy + rad + 2; y++)
    for (let x = Math.floor(cx - rad - 2); x <= cx + rad + 2; x++) {
      const d = Math.hypot(x + .5 - cx, y + .5 - cy);
      if (d <= rad) blend(x, y, r, g, b, a);
      else if (d <= rad + 1.2) blend(x, y, r, g, b, Math.round(a * (rad + 1.2 - d) / 1.2));
    }
}

function thickLine(x1, y1, x2, y2, w, r, g, b, a = 255) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(2, Math.ceil(len * 2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = x1 + (x2 - x1) * t, cy = y1 + (y2 - y1) * t;
    for (let y = Math.floor(cy - w - 1); y <= cy + w + 1; y++)
      for (let x = Math.floor(cx - w - 1); x <= cx + w + 1; x++) {
        const d = Math.hypot(x + .5 - cx, y + .5 - cy);
        if (d <= w) blend(x, y, r, g, b, a);
      }
  }
}

// quadratic bezier sampler
function bezier(x0, y0, cx, cy, x1, y1, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]);
  }
  return pts;
}

// background — deep violet
fillRoundRect(0, 0, W, H, 56, 18, 11, 38, 255);

const GOLD = [212, 175, 55];
const TEAL = [45, 212, 191];
const CY = 128;

// eye outline (two quadratic lids), stroke 5
const up = bezier(22, CY, 128, 30, 234, CY, 90);
const dn = bezier(22, CY, 128, 226, 234, CY, 90);
for (let i = 0; i < up.length - 1; i++) {
  thickLine(up[i][0], up[i][1], up[i + 1][0], up[i + 1][1], 3, ...GOLD);
  thickLine(dn[i][0], dn[i][1], dn[i + 1][0], dn[i + 1][1], 3, ...GOLD);
}

// iris
disc(128, CY, 52, 30, 20, 52);
disc(128, CY, 52, 30, 20, 52);

// mesh inside the iris: center + 6 satellites
const cx = 128, cy = CY, R = 36;
const sats = [];
for (let k = 0; k < 6; k++) {
  const a = Math.PI / 6 + k * Math.PI / 3;
  sats.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]);
}
for (let k = 0; k < 6; k++) {
  const [x1, y1] = sats[k], [x2, y2] = sats[(k + 1) % 6];
  thickLine(x1, y1, x2, y2, 1.6, ...TEAL, 230);
  thickLine(cx, cy, x1, y1, 1.6, ...TEAL, 230);
}
for (const [x, y] of sats) disc(x, y, 7, ...TEAL);

// pupil
disc(cx, cy, 15, ...GOLD);
disc(cx, cy, 7, 18, 11, 38);

// small lash accents at the corners
thickLine(22, CY, 10, CY - 8, 2.5, ...GOLD);
thickLine(234, CY, 246, CY - 8, 2.5, ...GOLD);

// PNG encode
function crc32(buf) {
  let c, table = [];
  for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0;
  Buffer.from(px.buffer, y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);
const out = path.join(__dirname, 'public');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'logo.png'), png);
console.log('logo written:', png.length, 'bytes');
