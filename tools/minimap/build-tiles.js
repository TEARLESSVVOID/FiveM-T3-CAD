// 本地 GTA V 卫星瓦片金字塔生成器（零第三方依赖，纯 Node 内置模块）
//
// 输入：src/minimap_{row}_{col}.png（3 行 × 2 列，每张 4096×4096 RGBA）
// 输出：../../T3-Core/website/media/tiles/minimap/{z}/{x}/{y}.png
//
// 布局：6 张原图拼成 8192×12288 的完整地图，水平居中放入 12288×12288 的
// 正方形画布（左右各补 2048px 纯黑），该正方形即整个 Web Mercator 世界。
// 因此地图占据世界横向的 1/6 ~ 5/6（lng -120°..+120°），纵向全幅。
//
// 运行：node build-tiles.js          （约 2-4 分钟，输出进度）
//
// 地理换算（dispatch.js 中 mapPoint 与此对应）：
//   世界横向分数 wx = 1/6 + fx * 2/3   （fx = 地图内横向分数 0..1）
//   世界纵向分数 wy = fy               （地图填满整个 Mercator 纵向）
//   lng = wx * 360 - 180
//   lat = atan(sinh(PI * (1 - 2 * wy))) * 180 / PI

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SRC_DIR = path.join(__dirname, 'src');
const OUT_DIR = path.join(__dirname, '..', '..', 'T3-Core', 'website', 'media', 'tiles', 'minimap');

const TILE = 256;          // 标准瓦片尺寸
const SRC = 4096;          // 单张原图边长
const COLS = 2;            // 原图列数
const ROWS = 3;            // 原图行数
const MAP_W = SRC * COLS;  // 8192 拼合地图宽
const MAP_H = SRC * ROWS;  // 12288 拼合地图高
const WORLD = MAP_H;       // 12288 正方形世界（补边后）
const PAD_X = (WORLD - MAP_W) / 2; // 2048 左右补边
const MAX_Z = 6;           // 生成的最大原生层级
const PAD = [0, 0, 0, 255]; // 补边颜色：纯黑，与卫星图海面一致

/* ---------------- PNG 解码 ---------------- */

function decodePNG(buf) {
    if (buf.readUInt32BE(0) !== 0x89504e47) { throw new Error('not a PNG'); }
    let off = 8;
    let w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
    const idat = [];
    while (off + 8 <= buf.length) {
        const len = buf.readUInt32BE(off);
        const type = buf.toString('ascii', off + 4, off + 8);
        if (type === 'IHDR') {
            w = buf.readUInt32BE(off + 8);
            h = buf.readUInt32BE(off + 12);
            bitDepth = buf[off + 16];
            colorType = buf[off + 17] & 15;
            interlace = buf[off + 20];
        } else if (type === 'IDAT') {
            idat.push(buf.slice(off + 8, off + 8 + len));
        } else if (type === 'IEND') {
            break;
        }
        off += 12 + len;
    }
    if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) {
        throw new Error('unsupported PNG: bitDepth=' + bitDepth + ' colorType=' + colorType + ' interlace=' + interlace);
    }
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = w * 4;
    const out = Buffer.alloc(w * h * 4);
    let prev = Buffer.alloc(stride); // 第一行上方视为全 0
    let p = 0;
    for (let y = 0; y < h; y++) {
        const filter = raw[p++];
        const line = raw.slice(p, p + stride);
        p += stride;
        const rec = Buffer.alloc(stride);
        switch (filter) {
            case 0: // None
                line.copy(rec);
                break;
            case 1: // Sub
                for (let i = 0; i < stride; i++) {
                    rec[i] = (line[i] + (i >= 4 ? rec[i - 4] : 0)) & 255;
                }
                break;
            case 2: // Up
                for (let i = 0; i < stride; i++) {
                    rec[i] = (line[i] + prev[i]) & 255;
                }
                break;
            case 3: // Average
                for (let i = 0; i < stride; i++) {
                    const left = i >= 4 ? rec[i - 4] : 0;
                    rec[i] = (line[i] + ((left + prev[i]) >> 1)) & 255;
                }
                break;
            case 4: // Paeth
                for (let i = 0; i < stride; i++) {
                    const a = i >= 4 ? rec[i - 4] : 0;
                    const b = prev[i];
                    const c = i >= 4 ? prev[i - 4] : 0;
                    const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
                    const pred = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
                    rec[i] = (line[i] + pred) & 255;
                }
                break;
            default:
                throw new Error('bad filter ' + filter);
        }
        rec.copy(out, y * stride);
        rec.copy(prev); // 下一行的 Up/Average/Paeth 需要本行还原后的数据
    }
    return { data: out, w: w, h: h };
}

/* ---------------- PNG 编码（RGBA，filter 0） ---------------- */

const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) { c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); }
        t[n] = c;
    }
    return t;
})();

function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
    }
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
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 6;  // color type RGBA
    const stride = w * 4;
    const raw = Buffer.alloc((stride + 1) * h);
    const prev = Buffer.alloc(stride);
    for (let y = 0; y < h; y++) {
        const off = y * (stride + 1);
        raw[off] = 4; // filter Paeth：照片类内容压缩率最高
        const cur = rgba.slice(y * stride, (y + 1) * stride);
        const dst = raw.slice(off + 1, off + 1 + stride);
        for (let i = 0; i < stride; i++) {
            const a = i >= 4 ? cur[i - 4] : 0;
            const b = prev[i];
            const c = i >= 4 ? prev[i - 4] : 0;
            const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
            const pred = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
            dst[i] = (cur[i] - pred) & 255;
        }
        cur.copy(prev);
    }
    const idat = zlib.deflateSync(raw, { level: 6 });
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', idat),
        pngChunk('IEND', Buffer.alloc(0))
    ]);
}

/* ---------------- 采样：世界坐标 → 原图像素 ---------------- */

// sources[row][col] = { data, w, h }；全图加载一次
let sources = null;

// 采样拼合画布矩形 [x0,y0)-(x1,y1)（世界坐标，乘 k 后为画布坐标），
// 返回加权平均 RGBA。画布外（世界纵向溢出不存在，这里只处理横向补边）按 PAD 计权。
function sampleRect(x0, y0, x1, y1, out) {
    let r = 0, g = 0, b = 0, a = 0, total = 0;
    // 横向补边部分
    const padW = Math.max(0, Math.min(x1, PAD_X) - x0) * Math.max(0, y1 - y0);
    if (padW > 0) { r += PAD[0] * padW; g += PAD[1] * padW; b += PAD[2] * padW; a += PAD[3] * padW; total += padW; }
    const padE = Math.max(0, x1 - Math.max(x0, PAD_X + MAP_W)) * Math.max(0, y1 - y0);
    if (padE > 0) { r += PAD[0] * padE; g += PAD[1] * padE; b += PAD[2] * padE; a += PAD[3] * padE; total += padE; }
    // 地图部分
    const mx0 = Math.max(x0, PAD_X), mx1 = Math.min(x1, PAD_X + MAP_W);
    const my0 = Math.max(0, y0), my1 = Math.min(MAP_H, y1);
    if (mx1 > mx0 && my1 > my0) {
        // 逐行逐列累加各原图的交集权重
        const rowStart = Math.max(0, Math.floor(my0 / SRC));
        const rowEnd = Math.min(ROWS - 1, Math.floor((my1 - 1) / SRC));
        const colStart = Math.max(0, Math.floor((mx0 - PAD_X) / SRC));
        const colEnd = Math.min(COLS - 1, Math.floor((mx1 - PAD_X - 1) / SRC));
        for (let row = rowStart; row <= rowEnd; row++) {
            const sy0 = Math.max(my0, row * SRC), sy1 = Math.min(my1, (row + 1) * SRC);
            if (sy1 <= sy0) { continue; }
            for (let col = colStart; col <= colEnd; col++) {
                const sx0 = Math.max(mx0, PAD_X + col * SRC), sx1 = Math.min(mx1, PAD_X + (col + 1) * SRC);
                if (sx1 <= sx0) { continue; }
                const src = sources[row][col];
                const px0 = Math.max(0, Math.floor(sx0 - PAD_X - col * SRC));
                const px1 = Math.min(SRC, Math.ceil(sx1 - PAD_X - col * SRC));
                const py0 = Math.max(0, Math.floor(sy0 - row * SRC));
                const py1 = Math.min(SRC, Math.ceil(sy1 - row * SRC));
                const data = src.data;
                for (let py = py0; py < py1; py++) {
                    const rowOff = py * SRC * 4;
                    // 列方向逐像素加权（x 权重只在首尾像素是分数）
                    for (let px = px0; px < px1; px++) {
                        const wx0 = Math.max(sx0, PAD_X + col * SRC + px);
                        const wx1 = Math.min(sx1, PAD_X + col * SRC + px + 1);
                        const wy0 = Math.max(sy0, row * SRC + py);
                        const wy1 = Math.min(sy1, row * SRC + py + 1);
                        const wgt = (wx1 - wx0) * (wy1 - wy0);
                        if (wgt <= 0) { continue; }
                        const o = rowOff + px * 4;
                        r += data[o] * wgt; g += data[o + 1] * wgt; b += data[o + 2] * wgt; a += data[o + 3] * wgt;
                        total += wgt;
                    }
                }
            }
        }
    }
    if (total <= 0) { out[0] = PAD[0]; out[1] = PAD[1]; out[2] = PAD[2]; out[3] = PAD[3]; return; }
    out[0] = r / total; out[1] = g / total; out[2] = b / total; out[3] = a / total;
}

// 瓦片完全处于补边区则跳过（海面背景由 CSS 提供，保持目录干净）
function tileIsPadding(z, tx, ty) {
    const n = Math.pow(2, z);
    const k = WORLD / (TILE * n); // 画布像素 / 世界像素
    const x0 = tx * TILE * k, x1 = (tx + 1) * TILE * k;
    return x1 <= PAD_X || x0 >= PAD_X + MAP_W;
}

function build() {
    const t0 = Date.now();
    console.log('[1/3] 解码源图（3 行 × 2 列，4096² RGBA）...');
    sources = [];
    for (let row = 0; row < ROWS; row++) {
        const line = [];
        for (let col = 0; col < COLS; col++) {
            const file = path.join(SRC_DIR, 'minimap_' + row + '_' + col + '.png');
            const img = decodePNG(fs.readFileSync(file));
            if (img.w !== SRC || img.h !== SRC) { throw new Error(file + ' 尺寸不是 ' + SRC); }
            line.push(img);
            process.stdout.write('  minimap_' + row + '_' + col + '.png OK\n');
        }
        sources.push(line);
    }

    console.log('[2/3] 切片生成瓦片金字塔 z0-' + MAX_Z + ' ...');
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const px = [0, 0, 0, 0];
    let count = 0, bytes = 0;
    for (let z = 0; z <= MAX_Z; z++) {
        const n = Math.pow(2, z);
        const k = WORLD / (TILE * n);
        const zDir = path.join(OUT_DIR, String(z));
        fs.mkdirSync(zDir, { recursive: true });
        let done = 0;
        const zT0 = Date.now();
        for (let tx = 0; tx < n; tx++) {
            for (let ty = 0; ty < n; ty++) {
                if (tileIsPadding(z, tx, ty)) { continue; }
                const tile = Buffer.alloc(TILE * TILE * 4);
                for (let j = 0; j < TILE; j++) {
                    const cy0 = (ty * TILE + j) * k, cy1 = cy0 + k;
                    for (let i = 0; i < TILE; i++) {
                        const cx0 = (tx * TILE + i) * k, cx1 = cx0 + k;
                        if (k <= 1) {
                            // 放大层级（仅 z6）：最近邻取点
                            const sx = Math.min(WORLD - 1, Math.floor(cx0));
                            const sy = Math.min(WORLD - 1, Math.floor(cy0));
                            if (sx < PAD_X || sx >= PAD_X + MAP_W) {
                                px[0] = PAD[0]; px[1] = PAD[1]; px[2] = PAD[2]; px[3] = PAD[3];
                            } else {
                                const col = Math.min(COLS - 1, Math.floor((sx - PAD_X) / SRC));
                                const row = Math.min(ROWS - 1, Math.floor(sy / SRC));
                                const o = ((sy - row * SRC) * SRC + (sx - PAD_X - col * SRC)) * 4;
                                const d = sources[row][col].data;
                                px[0] = d[o]; px[1] = d[o + 1]; px[2] = d[o + 2]; px[3] = d[o + 3];
                            }
                        } else {
                            sampleRect(cx0, cy0, cx1, cy1, px);
                        }
                        const o = (j * TILE + i) * 4;
                        tile[o] = Math.round(px[0]);
                        tile[o + 1] = Math.round(px[1]);
                        tile[o + 2] = Math.round(px[2]);
                        tile[o + 3] = Math.round(px[3]);
                    }
                }
                const xDir = path.join(zDir, String(tx));
                fs.mkdirSync(xDir, { recursive: true });
                const png = encodePNG(tile, TILE, TILE);
                fs.writeFileSync(path.join(xDir, ty + '.png'), png);
                count++; bytes += png.length;
            }
            done++;
            process.stdout.write('  z' + z + ' 列 ' + done + '/' + n + ' (' + Math.round((Date.now() - zT0) / 1000) + 's)\r');
        }
        process.stdout.write('  z' + z + ' 完成 ' + Math.round((Date.now() - zT0) / 1000) + 's\n');
    }

    console.log('[3/3] 完成：' + count + ' 张瓦片，' + (bytes / 1048576).toFixed(1) + ' MB，用时 ' + Math.round((Date.now() - t0) / 1000) + 's');
    console.log('输出目录：' + OUT_DIR);
}

if (process.argv.includes('--dry')) {
    console.log('dry run: skipped');
} else {
    build();
}
