// Writes public/icon-192.png and public/icon-512.png: the same design as
// public/icon.svg (the Pile glyph of the header logo on the accent color),
// drawn as round-capped strokes with 4x4 supersampling.
// Run once with `node scripts/make-icons.mjs`; the PNGs are committed.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0xa3, 0x48, 0x28];
const FG = [0xff, 0xfd, 0xf7];
// The Pile path of src/appearance.ts, in its 24 grid: polylines (the first is closed).
const LINES = [
  [[3, 6], [12, 2], [21, 6], [12, 10], [3, 6]],
  [[3, 11], [12, 15], [21, 11]],
  [[3, 16], [12, 20], [21, 16]],
];
// As icon.svg: translate(64 80) scale(16), stroke-width 1.8.
const SEGMENTS = LINES.flatMap((pts) =>
  pts.slice(1).map((p, i) => [16 * pts[i][0] + 64, 16 * pts[i][1] + 80, 16 * p[0] + 64, 16 * p[1] + 80]),
);
const HALF = (1.8 * 16) / 2;

function inRounded(x, y, x0, y0, w, h, r) {
  if (x < x0 || y < y0 || x >= x0 + w || y >= y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function onStroke(x, y) {
  for (const [x1, y1, x2, y2] of SEGMENTS) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    if ((x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2 <= HALF * HALF) return true;
  }
  return false;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

const N = 4;
function png(size, maskable) {
  const s = size / 512;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let bg = 0;
      let fg = 0;
      for (let sy = 0; sy < N; sy++)
        for (let sx = 0; sx < N; sx++) {
          const px = (x + (sx + 0.5) / N) / s;
          const py = (y + (sy + 0.5) / N) / s;
          // Maskable icons fill the whole square; the others have rounded corners.
          if (!maskable && !inRounded(px, py, 0, 0, 512, 512, 96)) continue;
          if (onStroke(px, py)) fg++;
          else bg++;
        }
      const total = bg + fg;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      if (total === 0) continue;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round((BG[c] * bg + FG[c] * fg) / total);
      raw[o + 3] = Math.round((255 * total) / (N * N));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const dir = new URL('../public/', import.meta.url);
writeFileSync(new URL('icon-192.png', dir), png(192, false));
writeFileSync(new URL('icon-512.png', dir), png(512, true));
console.log('icons written');
