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

const config = JSON.parse(fs.readFileSync(path.join(BASE_DIR, '..', 'config', 'website.json'), 'utf8'));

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

// 静态资源：/ → 页面目录，/styles、/scripts、/media 各自映射到同名文件夹
const STATIC_DIRS = {
    '/pages/':   path.join(BASE_DIR, 'pages'),
    '/styles/':  path.join(BASE_DIR, 'styles'),
    '/scripts/': path.join(BASE_DIR, 'scripts'),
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

function serveStatic(pathname, res) {
    const filePath = resolveFile(pathname);
    if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
    }
    fs.readFile(filePath, function (err, buf) {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
        }
        res.writeHead(200, {
            'Content-Type':  MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-cache'
        });
        res.end(buf);
    });
}

const ctx = {
    config,
    store,
    sse,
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
        return sse.handle(req, res, store.get);
    }

    const handler = matchRoute(req.method, pathname);
    if (handler) {
        return handler(req, res, ctx);
    }

    serveStatic(pathname, res);
});

sse.startHeartbeat();
server.listen(config.port, config.host, function () {
    console.log('[T3-Core] 网站已启动 http://' + config.host + ':' + config.port);
});

// 在 FiveM 中停止资源时关闭网站
if (typeof on === 'function' && typeof GetCurrentResourceName === 'function') {
    on('onResourceStop', function (resourceName) {
        if (resourceName !== GetCurrentResourceName()) { return; }
        sse.closeAll();
        server.close();
        console.log('[T3-Core] 网站已停止');
    });
}
