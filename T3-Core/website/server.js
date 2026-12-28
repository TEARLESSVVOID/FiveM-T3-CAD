'use strict';

// 网站入口：静态资源 + SSE + 自动扫描 api/ 下的接口路由
// 由 fxmanifest 的 server_script 通过 node_version '22' 在 FiveM 内启动；
// 也可以单独用 node website/server.js 本地调试。
const http = require('http');
const fs = require('fs');
const path = require('path');

// 在 FiveM 里运行时用资源路径定位，本地 node 直接运行时用脚本所在目录
const BASE_DIR = (typeof GetResourcePath === 'function' && typeof GetCurrentResourceName === 'function')
    ? path.join(GetResourcePath(GetCurrentResourceName()), 'website')
    : __dirname;

const configPath = path.join(BASE_DIR, '..', 'config', 'website.json');
const rawConfig = fs.readFileSync(configPath, 'utf8');
const config = JSON.parse(rawConfig);
let lastRawConfig = rawConfig;

// 门户可编辑配置的默认值，管理员页面可通过 GET/POST /api/config 读写
const PORTAL_DEFAULTS = {
    joinLabel: 'Join Discord',
    waitingText: 'Waiting for sync',
    offlineText: 'Server offline',
    onlineText: '{count} {players} connected — {server}',
    showLoopCount: true,
    showLoopDots: true,
    showRoster: true,
    background: '/media/images/portal-bg.webp',
    backgroundTint: '#101114',
    backgroundShade: 0.45
};

function pick(obj, keys) {
    const out = {};
    keys.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(obj, k)) { out[k] = obj[k]; }
    });
    return out;
}

const sse = require(path.join(BASE_DIR, 'server', 'sse.js'));
const store = require(path.join(BASE_DIR, 'server', 'state.js'));

const API_DIR = path.join(BASE_DIR, 'api');
const routes = [];
fs.readdirSync(API_DIR).forEach(function (file) {
    if (!file.endsWith('.js')) { return; }
    require(path.join(API_DIR, file)).forEach(function (r) { routes.push(r); });
});

function matchRoute(method, pathname) {
    for (let i = 0; i < routes.length; i++) {
        if (routes[i].method === method && routes[i].path === pathname) {
            return routes[i].handler;
        }
    }
    return null;
}

// 静态资源：/ → 页面目录，/styles、/scripts、/loader、/media 各自映射到同名文件夹
const STATIC_DIRS = {
    '/pages/':   path.join(BASE_DIR, 'pages'),
    '/styles/':  path.join(BASE_DIR, 'styles'),
    '/scripts/': path.join(BASE_DIR, 'scripts'),
    '/loader/':  path.join(BASE_DIR, 'loader'),
    '/media/':   path.join(BASE_DIR, 'media')
};

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.js':   'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.svg':  'image/svg+xml',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif':  'image/gif',
    '.ico':  'image/x-icon',
    '.mp4':  'video/mp4',
    '.webm': 'video/webm',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf':  'font/ttf',
    '.otf':  'font/otf'
};

function resolveFile(pathname) {
    if (pathname === '/') {
        return path.join(BASE_DIR, 'pages', 'index.html');
    }
    for (const prefix in STATIC_DIRS) {
        if (!pathname.startsWith(prefix)) { continue; }
        const root = STATIC_DIRS[prefix];
        const target = path.normalize(path.join(root, pathname.slice(prefix.length)));
        return target.startsWith(root) ? target : null;
    }
    return null;
}

function serveStatic(pathname, req, res) {
    const filePath = resolveFile(pathname);
    if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
    }
    fs.stat(filePath, function (err, stat) {
        if (err || !stat.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
        }
        // ETag 协商缓存：刷新时浏览器带 If-None-Match 回来，未变更直接 304 复用本地资源，
        // 避免每次刷新都重新下载字体图片导致 UI 闪动
        const etag = '"' + stat.size + '-' + stat.mtimeMs + '"';
        const headers = {
            'Cache-Control': 'no-cache',
            'ETag': etag,
            'Last-Modified': stat.mtime.toUTCString()
        };
        if (req.headers['if-none-match'] === etag) {
            res.writeHead(304, headers);
            res.end();
            return;
        }
        fs.readFile(filePath, function (err2, buf) {
            if (err2) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Not Found');
                return;
            }
            headers['Content-Type'] = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
            res.writeHead(200, headers);
            res.end(buf);
        });
    });
}

const ctx = {
    config,
    store,
    sse,
    // 公开配置：社区信息 + 底栏/循环指示可编辑项
    publicConfig() {
        return {
            community: config.community || {},
            discordUrl: config.discordUrl || '#',
            connectUrl: config.connectUrl || '',
            portal: Object.assign({}, PORTAL_DEFAULTS, config.portal || {})
        };
    },
    // 合并管理员提交的局部修改：只接受白名单字段，写回 website.json 立即生效
    saveConfig(patch) {
        if (patch.community && typeof patch.community === 'object') {
            config.community = Object.assign({}, config.community, pick(patch.community, ['name', 'logo']));
        }
        if (typeof patch.discordUrl === 'string') {
            config.discordUrl = patch.discordUrl;
        }
        if (patch.portal && typeof patch.portal === 'object') {
            const next = Object.assign({}, PORTAL_DEFAULTS, config.portal || {}, pick(patch.portal, Object.keys(PORTAL_DEFAULTS)));
            Object.keys(PORTAL_DEFAULTS).forEach(function (key) {
                const def = PORTAL_DEFAULTS[key];
                if (typeof def === 'boolean') {
                    next[key] = !!next[key];
                } else if (typeof def === 'number') {
                    const n = Number(next[key]);
                    next[key] = isFinite(n) ? Math.max(0, Math.min(1, n)) : def;
                } else if (typeof next[key] !== 'string') {
                    next[key] = def;
                } else if (key === 'backgroundTint') {
                    next[key] = /^#[0-9a-fA-F]{6}$/.test(next[key].trim()) ? next[key].trim() : def;
                }
            });
            config.portal = next;
        }
        lastRawConfig = JSON.stringify(config, null, 4) + '\n';
        fs.writeFileSync(configPath, lastRawConfig);
        return ctx.publicConfig();
    },
    sendJson(res, code, obj) {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
    },
    readBody(req) {
        return new Promise(function (resolve, reject) {
            let size = 0;
            const chunks = [];
            req.on('data', function (c) {
                size += c.length;
                if (size > 1048576) { req.destroy(); reject(new Error('payload too large')); return; }
                chunks.push(c);
            });
            req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
            req.on('error', reject);
        });
    }
};

const server = http.createServer(function (req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === '/api/events') {
        return sse.handle(req, res, store.get, ctx.publicConfig);
    }

    const handler = matchRoute(req.method, pathname);
    if (handler) {
        return handler(req, res, ctx);
    }

    serveStatic(pathname, req, res);
});

sse.startHeartbeat();
server.listen(config.port, config.host, function () {
    console.log('[T3-Core] 网站已启动 http://' + config.host + ':' + config.port);
});

// 监听 website.json：直接编辑配置文件或管理员保存后，实时重载并推送到所有已打开页面
function syncConfigFromDisk() {
    let raw;
    try {
        raw = fs.readFileSync(configPath, 'utf8');
    } catch (err) { return; }
    if (raw === lastRawConfig) { return; }
    let next;
    try {
        next = JSON.parse(raw);
    } catch (err) { return; /* 编辑器写入中间态，等下一次轮询 */ }
    if (!next || typeof next !== 'object') { return; }
    lastRawConfig = raw;
    Object.keys(next).forEach(function (key) {
        if (key === 'host' || key === 'port') { return; /* 监听地址与端口修改需重启 */ }
        config[key] = next[key];
    });
    sse.broadcastConfig(ctx.publicConfig());
    console.log('[T3-Core] 配置已热更新');
}

fs.watchFile(configPath, { interval: 800 }, syncConfigFromDisk);

// 在 FiveM 中停止资源时关闭网站
if (typeof on === 'function' && typeof GetCurrentResourceName === 'function') {
    on('onResourceStop', function (resourceName) {
        if (resourceName !== GetCurrentResourceName()) { return; }
        fs.unwatchFile(configPath, syncConfigFromDisk);
        sse.closeAll();
        server.close();
        console.log('[T3-Core] 网站已停止');
    });
}
