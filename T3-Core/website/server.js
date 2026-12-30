'use strict';

// 网站入口：静态资源 + SSE + 自动扫描 api/ 下的接口路由
// 由 fxmanifest 的 server_script 通过 node_version '22' 在 FiveM 内启动；
// 也可以单独用 node website/server.js 本地调试。
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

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
    backgroundShade: 0.45,
    customDomain: ''
};

// 社区信息默认值
const COMMUNITY_DEFAULTS = {
    id: 't3-community',
    name: 'San Diego',
    subname: '',
    logo: '/media/images/server-logo.webp',
    website: '',
    showWebsite: false,
    discord: '',
    showDiscord: false,
    voiceKeyword: 'cad'
};

// 门户默认部门：管理员可在 Admin 页面增删改，游戏侧 /dept 同步校验
const DEPARTMENT_DEFAULTS = [
    { id: 'civilian', label: 'Civilian', role: 'General public',           color: '#8f9463', visible: true, link: '/civ' },
    { id: 'police',   label: 'Police',   role: 'Patrol and investigations', color: '#5f7ea8', visible: true, link: '/police' },
    { id: 'fire',     label: 'Fire',     role: 'Suppression and rescue',    color: '#b0603f', visible: true, link: '/fire' },
    { id: 'ems',      label: 'EMS',      role: 'Medical response',          color: '#5f9c82', visible: true, link: '/ems' },
    { id: 'dispatch', label: 'Dispatch', role: 'Radio coordination',        color: '#9188b8', visible: true, link: '/dispatch/prep' },
    { id: 'dmv',      label: 'DMV',      role: 'Records and licensing',     color: '#a89a5f', visible: true, link: '/dept/dmv' },
    { id: 'law',      label: 'Law',      role: 'Legal counsel',             color: '#a878a0', visible: true, link: '/dept/law' },
    { id: 'admin',    label: 'Admin',    role: 'Server operations',         color: '#8b929c', visible: true, link: '/admin' }
];

const THEME_DEFAULTS = {
    preset: 'ember',
    effect: 'standard',
    accent: '#e2a33d',
    displayFont: 'Barlow Condensed'
};

// 主题预设与特效白名单：与 scripts/themes.js、styles/themes.css 中的 id 一一对应
const THEME_PRESETS = ['ember'];
const THEME_EFFECTS = ['standard'];
// 各主题预设的默认强调色：未显式设置 accent 时按预设回退
const THEME_ACCENTS = {
    ember: '#e2a33d'
};
const DISPLAY_FONTS = ['Barlow Condensed', 'IBM Plex Sans'];

// GitHub 版本检查默认设置：repo 为 owner/name，branch 为读取 fxmanifest.lua 版本号的分支
const UPDATE_DEFAULTS = {
    enabled: true,
    repo: 'TEARLESSVVOID/FiveM-T3-CAD',
    branch: 'main'
};

function normalizeUpdates(u) {
    const s = u && typeof u === 'object' ? u : {};
    const repo = String(s.repo || '').trim()
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/^\/+|\/+$/g, '');
    const validRepo = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo) ? repo : UPDATE_DEFAULTS.repo;
    const rawBranch = String(s.branch || '').trim();
    const validBranch = /^[A-Za-z0-9._\/-]{1,80}$/.test(rawBranch) ? rawBranch : UPDATE_DEFAULTS.branch;
    return {
        enabled: s.enabled === undefined ? UPDATE_DEFAULTS.enabled : !!s.enabled,
        repo: validRepo,
        branch: validBranch
    };
}

// 地理与术语设置：时区、呼叫编号格式、紧急号码以及法律/财务术语名称
const GEO_DEFAULTS = {
    timezone: 'UTC',
    callIdFormat: '{YEAR2}{MONTH}{DAY}{ID}',
    emergencyNumber: '911',
    tenCodeName: '10-Code',
    boloName: 'BOLO',
    menuStyle: 'gta',
    menuLabels: {
        civilian: 'Civilian',
        dmv: 'DMV',
        law: 'Law',
        police: 'Police',
        fire: 'Fire',
        ems: 'EMS',
        dispatch: 'Dispatch',
        admin: 'Admin'
    },
    terms: {
        penalName: 'Penal Codes',
        chargeName: 'Charges',
        bailTypeName: 'Bail Type',
        bailAmountName: 'Bail Amount',
        jailTimeName: 'Jail Time',
        currency: '$'
    }
};

const TIMEZONES = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Shanghai', 'Australia/Sydney'];
const MENU_LABEL_KEYS = Object.keys(GEO_DEFAULTS.menuLabels);

function normalizeGeo(geo) {
    const g = geo && typeof geo === 'object' ? geo : {};
    function short(value, fallback, max) {
        const s = String(value === undefined || value === null ? '' : value).trim().slice(0, max || 40);
        return s || fallback;
    }
    const t = g.terms && typeof g.terms === 'object' ? g.terms : {};
    const def = GEO_DEFAULTS.terms;
    const ml = g.menuLabels && typeof g.menuLabels === 'object' ? g.menuLabels : {};
    const menuLabels = {};
    MENU_LABEL_KEYS.forEach(function (key) {
        menuLabels[key] = short(ml[key], GEO_DEFAULTS.menuLabels[key], 30);
    });
    return {
        timezone: TIMEZONES.indexOf(g.timezone) >= 0 ? g.timezone : GEO_DEFAULTS.timezone,
        callIdFormat: short(g.callIdFormat, GEO_DEFAULTS.callIdFormat, 60),
        emergencyNumber: short(g.emergencyNumber, GEO_DEFAULTS.emergencyNumber, 10),
        tenCodeName: short(g.tenCodeName, GEO_DEFAULTS.tenCodeName, 40),
        boloName: short(g.boloName, GEO_DEFAULTS.boloName, 40),
        menuStyle: g.menuStyle === 'classic' ? 'classic' : 'gta',
        menuLabels: menuLabels,
        terms: {
            penalName: short(t.penalName, def.penalName, 40),
            chargeName: short(t.chargeName, def.chargeName, 40),
            bailTypeName: short(t.bailTypeName, def.bailTypeName, 40),
            bailAmountName: short(t.bailAmountName, def.bailAmountName, 40),
            jailTimeName: short(t.jailTimeName, def.jailTimeName, 40),
            currency: short(t.currency, def.currency, 8)
        }
    };
}

// 社区信息规范化：合并默认值并校验字段长度，供公开配置与保存共用
function normalizeCommunity(c) {
    const src = c && typeof c === 'object' ? c : {};
    function short(value, fallback, max) {
        const s = String(value === undefined || value === null ? '' : value).trim().slice(0, max || 40);
        return s === '' && fallback !== undefined ? fallback : s;
    }
    function link(value) {
        const s = String(value === undefined || value === null ? '' : value).trim().slice(0, 300);
        return /^https?:\/\//i.test(s) ? s : '';
    }
    return {
        id: short(src.id, COMMUNITY_DEFAULTS.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '') || COMMUNITY_DEFAULTS.id,
        name: short(src.name, COMMUNITY_DEFAULTS.name, 40),
        subname: String(src.subname === undefined || src.subname === null ? '' : src.subname).trim().slice(0, 60),
        logo: String(src.logo === undefined || src.logo === null ? '' : src.logo).trim().slice(0, 300),
        website: link(src.website),
        showWebsite: !!src.showWebsite,
        discord: link(src.discord),
        showDiscord: !!src.showDiscord,
        voiceKeyword: short(src.voiceKeyword, COMMUNITY_DEFAULTS.voiceKeyword, 30)
    };
}

// 自定义域名：去掉协议与路径，仅接受主机名格式
function normalizeDomain(value) {
    let s = String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!s) { return ''; }
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(s) && s.length <= 120 ? s : '';
}

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

// 部门卡片点击跳转地址：站内路径或 http(s) 外链，留空由前端回退到 /dept/<id>
function normalizeLink(value) {
    const s = String(value || '').trim().slice(0, 300);
    if (!s) { return ''; }
    if (/^https?:\/\//i.test(s)) { return s; }
    if (s.charAt(0) === '/' && s.charAt(1) !== '/') { return s; }
    return '';
}

function normalizeDepartments(list) {
    if (!Array.isArray(list)) { return clone(DEPARTMENT_DEFAULTS); }
    const seen = {};
    const out = [];
    list.slice(0, 32).forEach(function (item) {
        if (!item || typeof item !== 'object') { return; }
        const id = String(item.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20);
        const label = String(item.label || '').trim().slice(0, 30);
        if (!id || !label || seen[id]) { return; }
        seen[id] = true;
        const color = /^#[0-9a-fA-F]{6}$/.test(String(item.color || '')) ? String(item.color).toLowerCase() : '#8b929c';
        out.push({
            id: id,
            label: label,
            role: String(item.role || '').trim().slice(0, 60),
            color: color,
            visible: item.visible !== false,
            link: normalizeLink(item.link),
            agencyId: String(item.agencyId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20)
        });
    });
    return out.length ? out : clone(DEPARTMENT_DEFAULTS);
}

function normalizeTheme(theme) {
    const t = theme && typeof theme === 'object' ? theme : {};
    const preset = THEME_PRESETS.indexOf(t.preset) >= 0 ? t.preset : THEME_DEFAULTS.preset;
    return {
        preset: preset,
        effect: THEME_EFFECTS.indexOf(t.effect) >= 0 ? t.effect : THEME_DEFAULTS.effect,
        accent: /^#[0-9a-fA-F]{6}$/.test(String(t.accent || '')) ? String(t.accent).toLowerCase() : (THEME_ACCENTS[preset] || THEME_DEFAULTS.accent),
        displayFont: DISPLAY_FONTS.indexOf(t.displayFont) >= 0 ? t.displayFont : THEME_DEFAULTS.displayFont
    };
}

function pick(obj, keys) {
    const out = {};
    keys.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(obj, k)) { out[k] = obj[k]; }
    });
    return out;
}

const sse = require(path.join(BASE_DIR, 'server', 'sse.js'));
const store = require(path.join(BASE_DIR, 'server', 'state.js'));

// SQLite 数据层：CAD 重要数据（账户、审计日志、记录、市民档案与提交）的唯一数据源
// 首次启动若库为空，会自动从旧的 config/admin.json、config/civilian.json 迁移
const db = require(path.join(BASE_DIR, 'server', 'db.js'))(
    path.join(BASE_DIR, '..', 'config', 't3cad.db'),
    {
        adminLegacy: path.join(BASE_DIR, '..', 'config', 'admin.json'),
        civilianLegacy: path.join(BASE_DIR, '..', 'config', 'civilian.json')
    }
);

const admin = require(path.join(BASE_DIR, 'server', 'admin.js'))(
    path.join(BASE_DIR, '..', 'config', 'admin.json'),
    // 外部直接编辑或数据库管理页改动后，通知所有管理页面同步刷新
    function () {
        if (typeof ctx !== 'undefined' && ctx && ctx.broadcastAdminChange) { ctx.broadcastAdminChange(); }
    },
    db
);

// 版本检查器：并发探测 GitHub API 与国内可达 CDN 镜像，结果短时缓存
const version = require(path.join(BASE_DIR, 'server', 'version.js'))(BASE_DIR);

// 民事门户数据：市民角色与提交记录，与后台数据同库（SQLite）
const civilians = require(path.join(BASE_DIR, 'server', 'civilian.js'))(
    path.join(BASE_DIR, '..', 'config', 'civilian.json'),
    db
);
// 启动即初始化市民相关数据表，保证数据库管理页展示完整结构
try { civilians.listCharacters(); } catch (err) { /* 首次建表失败可忽略 */ }

// 管理员会话：内存保存，12 小时过期，通过 HttpOnly Cookie 携带
const sessions = new Map();
const SESSION_TTL = 12 * 60 * 60 * 1000;

const API_DIR = path.join(BASE_DIR, 'api');
const routes = [];
fs.readdirSync(API_DIR).forEach(function (file) {
    if (!file.endsWith('.js')) { return; }
    require(path.join(API_DIR, file)).forEach(function (r) { routes.push(r); });
});

function matchRoute(method, pathname) {
    let prefixHandler = null;
    for (let i = 0; i < routes.length; i++) {
        const r = routes[i];
        if (r.prefix && pathname.startsWith(r.prefix)) { prefixHandler = r.handler; continue; }
        if (r.method === method && r.path === pathname) {
            return function (req, res, ctx) { return r.handler(req, res, ctx, pathname); };
        }
    }
    return prefixHandler ? function (req, res, ctx) { return prefixHandler(req, res, ctx, pathname); } : null;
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
    '.wasm': 'application/wasm',
    '.data': 'application/octet-stream',
    '.svg':  'image/svg+xml',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif':  'image/gif',
    '.ico':  'image/x-icon',
    '.mp4':  'video/mp4',
    '.webm': 'video/webm',
    '.mp3':  'audio/mpeg',
    '.wav':  'audio/wav',
    '.ogg':  'audio/ogg',
    '.m4a':  'audio/mp4',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf':  'font/ttf',
    '.otf':  'font/otf'
};

function resolveFile(pathname) {
    if (pathname === '/') {
        return path.join(BASE_DIR, 'pages', 'index.html');
    }
    if (pathname === '/admin' || pathname === '/admin/') {
        return path.join(BASE_DIR, 'pages', 'admin.html');
    }
    if (pathname === '/dept' || pathname.startsWith('/dept/')) {
        return path.join(BASE_DIR, 'pages', 'department.html');
    }
    if (pathname === '/civ' || pathname === '/civ/' || pathname === '/civilian' || pathname === '/civilian/') {
        return path.join(BASE_DIR, 'pages', 'civ.html');
    }
    // 部门终端：Police MDT 与 Fire/EMS MDT
    if (pathname === '/police' || pathname === '/police/') {
        return path.join(BASE_DIR, 'pages', 'police.html');
    }
    if (pathname === '/fire' || pathname === '/fire/' || pathname === '/ems' || pathname === '/ems/') {
        return path.join(BASE_DIR, 'pages', 'fire-ems.html');
    }
    // 调度台：进入流程（班前准备）与控制台分为两个独立页面
    if (pathname === '/dispatch' || pathname === '/dispatch/') {
        return path.join(BASE_DIR, 'pages', 'dispatch.html');
    }
    if (pathname === '/dispatch/prep' || pathname === '/dispatch/prep/') {
        return path.join(BASE_DIR, 'pages', 'prep.html');
    }
    for (const prefix in STATIC_DIRS) {
        if (!pathname.startsWith(prefix)) { continue; }
        const root = STATIC_DIRS[prefix];
        const target = path.normalize(path.join(root, pathname.slice(prefix.length)));
        return target.startsWith(root) ? target : null;
    }
    return null;
}

// 文本类资源 gzip：压缩结果按 mtime 缓存，避免每个请求重复压缩
const GZIP_TYPES = { '.html': true, '.css': true, '.js': true, '.svg': true, '.json': true };
const GZIP_MIN_SIZE = 1024;
const gzipCache = new Map(); // filePath -> { etag, gz }
const GZIP_CACHE_MAX = 300;

function getGzipped(filePath, etag, buf) {
    let entry = gzipCache.get(filePath);
    if (!entry || entry.etag !== etag) {
        entry = { etag: etag, gz: zlib.gzipSync(buf, { level: 6 }) };
        if (gzipCache.size >= GZIP_CACHE_MAX) {
            // 简单淘汰：删掉最早的键
            gzipCache.delete(gzipCache.keys().next().value);
        }
        gzipCache.set(filePath, entry);
    }
    return entry.gz;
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
            'ETag': etag,
            'Last-Modified': stat.mtime.toUTCString(),
            'Vary': 'Accept-Encoding'
        };
        // 媒体文件内容稳定，浏览器长缓存省掉协商请求；代码类保持 no-cache 保证改完即生效
        headers['Cache-Control'] = pathname.indexOf('/media/') === 0 ? 'public, max-age=86400' : 'no-cache';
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
            const ext = path.extname(filePath).toLowerCase();
            headers['Content-Type'] = MIME[ext] || 'application/octet-stream';
            // 文本资源且客户端支持时 gzip 传输：CSS/JS 体积缩减约 70%
            if (GZIP_TYPES[ext] && buf.length >= GZIP_MIN_SIZE && /gzip/.test(String(req.headers['accept-encoding'] || ''))) {
                headers['Content-Encoding'] = 'gzip';
                res.writeHead(200, headers);
                res.end(getGzipped(filePath, etag, buf));
                return;
            }
            res.writeHead(200, headers);
            res.end(buf);
        });
    });
}

// 公开配置缓存：config 任一字段被改写后置空，下次读取重算
let pubConfigCache = null;
function invalidatePublicConfig() { pubConfigCache = null; }

const ctx = {
    config,
    store,
    sse,
    admin,
    civilians,
    db,
    // 公开配置：社区信息 + 主题 + 部门 + 底栏/循环指示可编辑项
    // 结果缓存：normalize 是纯函数，config 不变时重复计算纯属浪费（SSE 每次连接/广播都会调）
    publicConfig() {
        if (!pubConfigCache) {
            pubConfigCache = {
                community: normalizeCommunity(config.community),
                discordUrl: config.discordUrl || '#',
                connectUrl: config.connectUrl || '',
                theme: normalizeTheme(config.theme),
                departments: normalizeDepartments(config.departments),
                portal: Object.assign({}, PORTAL_DEFAULTS, config.portal || {}),
                geo: normalizeGeo(config.geo),
                updates: normalizeUpdates(config.updates)
            };
        }
        return pubConfigCache;
    },
    // 管理员后台读取的完整可编辑配置（省略同步密钥）
    editableConfig() {
        const pub = ctx.publicConfig();
        return {
            community: pub.community,
            discordUrl: pub.discordUrl,
            connectUrl: pub.connectUrl,
            theme: pub.theme,
            departments: pub.departments,
            portal: pub.portal,
            geo: pub.geo,
            updates: pub.updates
        };
    },
    // 版本检查：force 为管理员手动刷新，其余读取 10 分钟缓存
    versionCheck(force) {
        return version.check(force, normalizeUpdates(config.updates));
    },
    localVersion: version.current,
    sessions: {
        create(accountId) {
            const token = crypto.randomBytes(24).toString('hex');
            sessions.set(token, { accountId: accountId, expires: Date.now() + SESSION_TTL });
            return token;
        },
        get(token) {
            const s = sessions.get(token);
            if (!s) { return null; }
            if (s.expires < Date.now()) { sessions.delete(token); return null; }
            return s;
        },
        destroy(token) { sessions.delete(token); },
        clear() { sessions.clear(); }
    },
    // 删除社区：容器地址/端口/同步密钥保留，其余恢复默认
    resetConfig() {
        const fresh = {
            host: config.host,
            port: config.port,
            syncToken: config.syncToken,
            apiKey: 't3k_' + crypto.randomBytes(18).toString('hex'),
            community: clone(COMMUNITY_DEFAULTS),
            discordUrl: '#',
            connectUrl: '',
            theme: clone(THEME_DEFAULTS),
            departments: clone(DEPARTMENT_DEFAULTS),
            portal: clone(PORTAL_DEFAULTS),
            geo: clone(GEO_DEFAULTS),
            updates: clone(UPDATE_DEFAULTS)
        };
        Object.keys(config).forEach(function (k) { delete config[k]; });
        Object.assign(config, fresh);
        lastRawConfig = JSON.stringify(config, null, 4) + '\n';
        fs.writeFileSync(configPath, lastRawConfig);
        invalidatePublicConfig();
        return ctx.publicConfig();
    },
    // 合并管理员提交的局部修改：只接受白名单字段，写回 website.json 立即生效
    saveConfig(patch) {
        if (patch.community && typeof patch.community === 'object') {
            const merged = Object.assign({}, normalizeCommunity(config.community), pick(patch.community, ['id', 'name', 'subname', 'logo', 'website', 'showWebsite', 'discord', 'showDiscord', 'voiceKeyword']));
            config.community = normalizeCommunity(merged);
        }
        if (typeof patch.discordUrl === 'string') {
            config.discordUrl = patch.discordUrl.trim().slice(0, 300);
        }
        if (patch.theme && typeof patch.theme === 'object') {
            config.theme = normalizeTheme(Object.assign({}, normalizeTheme(config.theme), patch.theme));
        }
        if (Array.isArray(patch.departments)) {
            config.departments = normalizeDepartments(patch.departments);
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
                } else if (key === 'customDomain') {
                    next[key] = normalizeDomain(next[key]);
                }
            });
            config.portal = next;
        }
        if (patch.geo && typeof patch.geo === 'object') {
            const cur = normalizeGeo(config.geo);
            config.geo = normalizeGeo(Object.assign({}, cur, patch.geo, {
                terms: Object.assign({}, cur.terms, patch.geo.terms || {}),
                menuLabels: Object.assign({}, cur.menuLabels, patch.geo.menuLabels || {})
            }));
        }
        if (patch.updates && typeof patch.updates === 'object') {
            config.updates = normalizeUpdates(Object.assign({}, normalizeUpdates(config.updates), pick(patch.updates, ['enabled', 'repo', 'branch'])));
        }
        lastRawConfig = JSON.stringify(config, null, 4) + '\n';
        fs.writeFileSync(configPath, lastRawConfig);
        invalidatePublicConfig();
        return ctx.publicConfig();
    },
    // 重新生成 FiveM 资源推送状态用的同步密钥，写回 website.json 后资源下次推送自动读取新值
    regenerateSyncToken() {
        const token = 't3s_' + crypto.randomBytes(18).toString('hex');
        config.syncToken = token;
        lastRawConfig = JSON.stringify(config, null, 4) + '\n';
        fs.writeFileSync(configPath, lastRawConfig);
        invalidatePublicConfig();
        return token;
    },
    // Web API 密钥：首次读取时生成并写入 website.json
    ensureApiKey() {
        if (!/^t3k_[a-f0-9]{16,}$/i.test(String(config.apiKey || ''))) {
            config.apiKey = 't3k_' + crypto.randomBytes(18).toString('hex');
            lastRawConfig = JSON.stringify(config, null, 4) + '\n';
            fs.writeFileSync(configPath, lastRawConfig);
            invalidatePublicConfig();
        }
        return config.apiKey;
    },
    regenerateApiKey() {
        config.apiKey = 't3k_' + crypto.randomBytes(18).toString('hex');
        lastRawConfig = JSON.stringify(config, null, 4) + '\n';
        fs.writeFileSync(configPath, lastRawConfig);
        invalidatePublicConfig();
        return config.apiKey;
    },
    sendJson(res, code, obj) {
        const body = JSON.stringify(obj);
        const headers = { 'Content-Type': 'application/json' };
        // 大响应 gzip：管理页全量数据可达几十 KB，压缩后传输体积降约 80%
        if (res._gzip && body.length > 1024) {
            headers['Content-Encoding'] = 'gzip';
            res.writeHead(code, headers);
            res.end(zlib.gzipSync(Buffer.from(body), { level: 6 }));
            return;
        }
        res.writeHead(code, headers);
        res.end(body);
    },
    // 管理后台数据（机构、状态码、刑法、账户等）变更信号：只发轻量通知，
    // 各管理页面收到后自行按权限拉取最新数据，实现多标签页实时同步
    broadcastAdminChange() {
        sse.broadcastEvent('admin-data', { ok: true });
    },
    readBody(req) {
        return new Promise(function (resolve, reject) {
            let size = 0;
            const chunks = [];
            req.on('data', function (c) {
                size += c.length;
                if (size > 8388608) { req.destroy(); reject(new Error('payload too large')); return; }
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
    // 每请求记录客户端是否支持 gzip，JSON 出口据此决定压缩
    res._gzip = /gzip/.test(String(req.headers['accept-encoding'] || ''));

    // 请求处理异常统一兜底：写回 500，避免未捕获异常导致整个进程退出
    function failRequest(err) {
        console.error('[T3-Core] request failed:', err && err.message ? err.message : err);
        if (res.headersSent) { try { res.end(); } catch (e) { /* 忽略 */ } return; }
        res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Internal error' }));
    }

    if (pathname === '/api/events') {
        return sse.handle(req, res, store.get, ctx.publicConfig);
    }

    const handler = matchRoute(req.method, pathname);
    if (handler) {
        try {
            const out = handler(req, res, ctx, pathname);
            if (out && typeof out.then === 'function') { return out.catch(failRequest); }
            return out;
        } catch (err) {
            return failRequest(err);
        }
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
    invalidatePublicConfig();
    sse.broadcastConfig(ctx.publicConfig());
    console.log('[T3-Core] 配置已热更新');
}

fs.watchFile(configPath, { interval: 300 }, syncConfigFromDisk);

// 在 FiveM 中停止资源时关闭网站
if (typeof on === 'function' && typeof GetCurrentResourceName === 'function') {
    on('onResourceStop', function (resourceName) {
        if (resourceName !== GetCurrentResourceName()) { return; }
        fs.unwatchFile(configPath, syncConfigFromDisk);
        admin.destroy();
        db.close();
        sse.closeAll();
        server.close();
        console.log('[T3-Core] 网站已停止');
    });
}
