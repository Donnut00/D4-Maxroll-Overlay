'use strict';
// Genera assets/icon.png (256x256) e assets/icon.ico senza dipendenze.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const dir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(dir, { recursive: true });
const S = 256;
const px = Buffer.alloc(S * S * 4);
const c = (S - 1) / 2;
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const i = (y * S + x) * 4;
  const dx = x - c, dy = y - c, d = Math.hypot(dx, dy);
  let col = [0, 0, 0, 0];
  const rr = Math.abs(dx) > 100 || Math.abs(dy) > 100;
  if (Math.abs(dx) <= 120 && Math.abs(dy) <= 120) {
    col = [15, 15, 16, 255];
    if (Math.abs(dx) > 108 || Math.abs(dy) > 108) col = [255, 122, 26, 255];
    // rombo arancio con rombo scuro interno
    const m = Math.abs(dx) + Math.abs(dy);
    if (m < 85) col = [255, 122, 26, 255];
    if (m < 55) col = [15, 15, 16, 255];
    if (m < 25) col = [255, 122, 26, 255];
  }
  px.set(col, i);
}
function crc32(buf) { let t = crc32.t; if (!t) { t = crc32.t = new Int32Array(256).map((_, n) => { let k = n; for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; return k; }); } let c = -1; for (const b of buf) c = t[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, cr]); }
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) { raw[y * (S * 4 + 1)] = 0; px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
fs.writeFileSync(path.join(dir, 'icon.png'), png);
// ICO con PNG incorporato (256x256)
const hdr = Buffer.alloc(6); hdr.writeUInt16LE(1, 2); hdr.writeUInt16LE(1, 4);
const ent = Buffer.alloc(16); ent[0] = 0; ent[1] = 0; ent.writeUInt16LE(1, 4); ent.writeUInt16LE(32, 6); ent.writeUInt32LE(png.length, 8); ent.writeUInt32LE(22, 12);
fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([hdr, ent, png]));
console.log('icone generate');
