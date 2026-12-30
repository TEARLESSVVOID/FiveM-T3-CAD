// 网格标定工具：从源图定位绿(Y)线/粉(X)线并裁剪标签区域，用于读取轴标注
// 用法：node grid-calibrate.js <src.png> <outDir>
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function decodePNG(buf) {
    let off = 8;
    let w = 0, h = 0;
    const idat = [];
    while (off + 8 <= buf.length) {
        const len = buf.readUInt32BE(off);
        const type = buf.toString('ascii', off + 4, off + 8);
        if (type === 'IHDR') {
            w = buf.readUInt32BE(off + 8);
            h = buf.readUInt32BE(off + 12);
        } else if (type === 'IDAT') {
            idat.push(buf.slice(off + 8, off + 8 + len));
        } else if (type === 'IEND') {
            break;
        }
        off += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = w * 4;
    const out = Buffer.alloc(w * h * 4);
    let prev = Buffer.alloc(stride);
    let p = 0;
    for (let y = 0; y < h; y++) {
        const filter = raw[p++];
        const line = raw.slice(p, p + stride);
        p += stride;
        const rec = Buffer.alloc(stride);
        switch (filter) {
            case 0: line.copy(rec); break;
            case 1:
                for (let i = 0; i < stride; i++) { rec[i] = (line[i] + (i >= 4 ? rec[i - 4] : 0)) & 255; }
                break;
            case 2:
                for (let i = 0; i < stride; i++) { rec[i] = (line[i] + prev[i]) & 255; }
                break;
            case 3:
                for (let i = 0; i < stride; i++) { const l = i >= 4 ? rec[i - 4] : 0; rec[i] = (line[i] + ((l + prev[i]) >> 1)) & 255; }
                break;
            case 4:
                for (let i = 0; i < stride; i++) {
                    const a = i >= 4 ? rec[i - 4] : 0;
                    const b = prev[i];
                    const c = i >= 4 ? prev[i - 4] : 0;
                    const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
                    const pred = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
                    rec[i] = (line[i] + pred) & 255;
                }
                break;
            default: throw new Error('bad filter ' + filter);
        }
        rec.copy(out, y * stride);
        rec.copy(prev);
    }
    return { data: out, w: w, h: h };
}

const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let i = 0; i < 8; i++) { c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 8); }
        t[n] = c;
    }
    return t;
})();
function crc32(buf) {
    let c = 0xffffffff;
    for (const b of buf) { c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8); }
    return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, body) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), body])), 0);
    return Buffer.concat([head, body, crc]);
}
function encodePNG(rgba, w, h) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const stride = w * 4;
    const raw = Buffer.alloc((stride + 1) * h);
    for (let y = 0; y < h; y++) {
        raw[y * (stride + 1)] = 0;
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
        pngChunk('IEND', Buffer.alloc(0))
    ]);
}

const [src, outDir] = process.argv.slice(2);
const img = decodePNG(fs.readFileSync(src));
fs.mkdirSync(outDir, { recursive: true });

function crop(x0, y0, w, h, name, scale) {
    scale = scale || 1;
    const ow = Math.round(w * scale), oh = Math.round(h * scale);
    const out = Buffer.alloc(ow * oh * 4);
    for (let y = 0; y < oh; y++) {
        for (let x = 0; x < ow; x++) {
            const sx = Math.min(img.w - 1, x0 + Math.floor(x / scale));
            const sy = Math.min(img.h - 1, y0 + Math.floor(y / scale));
            const si = (sy * img.w + sx) * 4;
            const di = (y * ow + x) * 4;
            out[di] = img.data[si]; out[di + 1] = img.data[si + 1]; out[di + 2] = img.data[si + 2]; out[di + 3] = 255;
        }
    }
    fs.writeFileSync(path.join(outDir, name), encodePNG(out, ow, oh));
    console.log('saved', name, 'rect', [x0, y0, w, h].join(','));
}

// 1) 扫描绿色横线（Y 网格）与粉色竖线（X 网格）
function isGreen(r, g, b) { return g > 120 && r < 110 && b < 110 && g - r > 40 && g - b > 40; }
function isPink(r, g, b) { return r > 150 && b > 110 && r - g > 60 && Math.abs(r - b) < 90; }

const greenRows = [];
for (let y = 0; y < img.h; y++) {
    let cnt = 0;
    for (let x = 0; x < img.w; x += 8) {
        const o = (y * img.w + x) * 4;
        if (isGreen(img.data[o], img.data[o + 1], img.data[o + 2])) { cnt++; }
    }
    if (cnt > img.w / 8 * 0.25) { greenRows.push(y); }
}
const pinkCols = [];
for (let x = 0; x < img.w; x++) {
    let cnt = 0;
    for (let y = 0; y < img.h; y += 8) {
        const o = (y * img.w + x) * 4;
        if (isPink(img.data[o], img.data[o + 1], img.data[o + 2])) { cnt++; }
    }
    if (cnt > img.h / 8 * 0.15) { pinkCols.push(x); }
}
console.log('green rows:', JSON.stringify(greenRows));
console.log('pink cols:', JSON.stringify(pinkCols));

// 2) 裁剪每条线附近的右边缘/下边缘区域找标签
greenRows.forEach(function (y, i) {
    const y0 = Math.max(0, y - 45);
    crop(Math.max(0, img.w - 420), y0, 420, 90, 'Y' + i + '_row' + y + '.png', 1.6);
});
pinkCols.forEach(function (x, i) {
    const x0 = Math.max(0, x - 45);
    crop(x0, Math.max(0, img.h - 140), 90, 140, 'X' + i + '_col' + x + '.png', 1.6);
});
