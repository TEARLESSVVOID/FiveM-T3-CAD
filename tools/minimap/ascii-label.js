// 标签 ASCII 点阵读取器：把网格线附近的标签区域转成终端可读的 ASCII 点阵
// 用法：
//   node ascii-label.js <src.png> y        横向网格线 + 左边缘标签
//   node ascii-label.js <src.png> x        纵向网格线 + 底部标签
//   node ascii-label.js <src.png> region x0 y0 w h [step]  任意区域点阵
'use strict';
const fs = require('fs');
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

function isGreen(r, g, b) { return g > 120 && r < 110 && b < 110 && g - r > 40 && g - b > 40; }
function isPink(r, g, b) { return r > 150 && b > 110 && r - g > 60 && Math.abs(r - b) < 90; }

function mergeLines(vals) {
    const lines = [];
    for (const v of vals) {
        if (lines.length && v - lines[lines.length - 1].end <= 3) { lines[lines.length - 1].end = v; }
        else { lines.push({ start: v, end: v }); }
    }
    return lines.map(function (l) { return Math.round((l.start + l.end) / 2); });
}

const [file, mode] = process.argv.slice(2);
const img = decodePNG(fs.readFileSync(file));

if (mode === 'y') {
    const rows = [];
    for (let y = 0; y < img.h; y++) {
        let cnt = 0;
        for (let x = 0; x < img.w; x += 8) {
            const o = (y * img.w + x) * 4;
            if (isGreen(img.data[o], img.data[o + 1], img.data[o + 2])) { cnt++; }
        }
        if (cnt > img.w / 8 * 0.25) { rows.push(y); }
    }
    const centers = mergeLines(rows).filter(function (c, i, a) {
        // 过滤掉明显的植被长条（相邻中心间距 < 300 的保留先出现的）
        return i === 0 || c - a[i - 1] > 300;
    });
    console.log('grid line centers:', JSON.stringify(centers));
    centers.forEach(function (y, i) {
        const y0 = Math.max(0, y - 55);
        console.log('\n=== Y' + i + ' line@row' + y + ' 左边缘点阵 ===');
        printAscii(0, y0, 500, 110, 3);
    });
} else if (mode === 'x') {
    const cols = [];
    for (let x = 0; x < img.w; x++) {
        let cnt = 0;
        for (let y = 0; y < img.h; y += 8) {
            const o = (y * img.w + x) * 4;
            if (isPink(img.data[o], img.data[o + 1], img.data[o + 2])) { cnt++; }
        }
        if (cnt > img.h / 8 * 0.15) { cols.push(x); }
    }
    const centers = mergeLines(cols);
    console.log('grid col centers:', JSON.stringify(centers));
    centers.forEach(function (x, i) {
        const x0 = Math.max(0, x - 60);
        console.log('\n=== X' + i + ' line@col' + x + ' 底部点阵 ===');
        printAscii(x0, img.h - 150, 120, 150, 3);
    });
} else if (mode === 'region') {
    const nums = process.argv.slice(3).map(Number);
    printAscii(nums[0], nums[1], nums[2], nums[3], nums[4] || 3);
}

// 点阵打印：step 为降采样步长；文字像素 = 亮色（白/黄），排除绿/粉网格线颜色
function printAscii(x0, y0, w, h, step) {
    const lines = [];
    for (let y = y0; y < Math.min(img.h, y0 + h); y += step) {
        let s = '';
        for (let x = x0; x < Math.min(img.w, x0 + w); x += step) {
            let best = 0;
            for (let dy = 0; dy < step; dy++) {
                for (let dx = 0; dx < step; dx++) {
                    const px = Math.min(img.w - 1, x + dx), py = Math.min(img.h - 1, y + dy);
                    const o = (py * img.w + px) * 4;
                    const r = img.data[o], g = img.data[o + 1], b = img.data[o + 2];
                    const v = Math.max(r, g, b);
                    if (isGreen(r, g, b) || isPink(r, g, b)) { continue; }
                    if (v > best) { best = v; }
                }
            }
            s += best > 200 ? '#' : (best > 150 ? '+' : (best > 110 ? '.' : ' '));
        }
        lines.push(s.replace(/\s+$/, ''));
    }
    while (lines.length && !lines[lines.length - 1]) { lines.pop(); }
    lines.forEach(function (l) { console.log(l); });
}
