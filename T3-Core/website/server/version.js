'use strict';

// GitHub 版本检查：参照主流 Rust / Tauri 开源项目（如资源管理器类工具）的做法，
// 不直接依赖被墙的 api.github.com / raw.githubusercontent.com，
// 而是由服务端并发探测 GitHub API、jsDelivr、ghproxy 等多个 CDN 镜像，
// 谁先返回有效版本号就用谁，并把结果短时缓存，浏览器只需访问本机 /api/version。

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const CACHE_TTL = 10 * 60 * 1000;
const ERROR_TTL = 60 * 1000;
const MIRROR_TIMEOUT = 4500;
const FORCE_GAP = 10 * 1000; // 手动强制刷新的最小间隔，避免被当作代理反复打镜像

function parseVersion(text) {
    const m = String(text || '').match(/v?(\d+)\.(\d+)\.(\d+)(?:[-+]([0-9A-Za-z.-]+))?/);
    if (!m) { return null; }
    return { raw: m[0].replace(/^v/i, ''), nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' };
}

// 语义化版本比较：主/次/修订号逐段比较，正式版高于同号预发布版
function compareVersions(a, b) {
    const va = parseVersion(a);
    const vb = parseVersion(b);
    if (!va || !vb) { return 0; }
    for (let i = 0; i < 3; i++) {
        if (va.nums[i] !== vb.nums[i]) { return va.nums[i] > vb.nums[i] ? 1 : -1; }
    }
    if (va.pre === vb.pre) { return 0; }
    if (!va.pre) { return 1; }
    if (!vb.pre) { return -1; }
    return va.pre > vb.pre ? 1 : -1;
}

function httpGet(url, timeoutMs, redirects) {
    return new Promise(function (resolve, reject) {
        let done = false;
        const timer = setTimeout(function () {
            if (done) { return; }
            done = true;
            try { req.destroy(); } catch (e) { /* 忽略 */ }
            reject(new Error('timeout'));
        }, timeoutMs);
        const lib = /^http:\/\//i.test(url) ? http : https;
        const req = lib.get(url, {
            headers: {
                'User-Agent': 'T3-CAD-VersionCheck',
                'Accept': 'application/json, text/plain, */*'
            }
        }, function (res) {
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location && (redirects || 0) < 3) {
                res.resume();
                clearTimeout(timer);
                if (done) { return; }
                done = true;
                let next;
                try { next = new URL(res.headers.location, url).toString(); } catch (e) { resolve({ status: 0, body: '' }); return; }
                httpGet(next, timeoutMs, (redirects || 0) + 1).then(resolve, reject);
                return;
            }
            let body = '';
            res.setEncoding('utf8');
            res.on('data', function (chunk) {
                if (body.length < 200000) { body += chunk; }
            });
            res.on('end', function () {
                if (done) { return; }
                done = true;
                clearTimeout(timer);
                resolve({ status: status, body: body });
            });
            res.on('error', function (err) {
                if (done) { return; }
                done = true;
                clearTimeout(timer);
                reject(err);
            });
        });
        req.on('error', function (err) {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            reject(err);
        });
    });
}

// CDN 镜像列表：GitHub API 提供 release 说明，其余镜像并发兜底（jsDelivr 多节点 + ghproxy 类加速）
const REMOTE_MANIFEST = 'T3-Core/fxmanifest.lua';

function buildMirrors(repo, branch) {
    const rawPath = '/' + REMOTE_MANIFEST;
    const raw = 'https://raw.githubusercontent.com/' + repo + '/' + branch + rawPath;
    return [
        { id: 'github-api', label: 'GitHub API', kind: 'release', repo: repo, url: 'https://api.github.com/repos/' + repo + '/releases/latest' },
        { id: 'jsdelivr', label: 'jsDelivr CDN', kind: 'manifest', repo: repo, url: 'https://fastly.jsdelivr.net/gh/' + repo + '@' + branch + rawPath },
        { id: 'jsdelivr-gcore', label: 'jsDelivr Gcore', kind: 'manifest', repo: repo, url: 'https://gcore.jsdelivr.net/gh/' + repo + '@' + branch + rawPath },
        { id: 'jsdelivr-data', label: 'jsDelivr API', kind: 'jsdelivr', repo: repo, url: 'https://data.jsdelivr.com/v1/packages/gh/' + repo },
        { id: 'github-tags', label: 'GitHub Tags', kind: 'tags', repo: repo, url: 'https://api.github.com/repos/' + repo + '/tags?per_page=30' },
        { id: 'ghproxy', label: 'ghproxy.net', kind: 'manifest', repo: repo, url: 'https://ghproxy.net/' + raw },
        { id: 'gh-proxy', label: 'gh-proxy.com', kind: 'manifest', repo: repo, url: 'https://gh-proxy.com/' + raw },
        { id: 'ghfast', label: 'ghfast.top', kind: 'manifest', repo: repo, url: 'https://ghfast.top/' + raw },
        { id: 'raw-github', label: 'GitHub Raw', kind: 'manifest', repo: repo, url: raw }
    ];
}

function probeMirror(mirror, timeoutMs) {
    return httpGet(mirror.url, timeoutMs).then(function (res) {
        if (res.status !== 200) { throw new Error('HTTP ' + res.status); }
        if (mirror.kind === 'release') {
            const json = JSON.parse(res.body);
            const v = parseVersion(json.tag_name || json.name || '');
            if (!v) { throw new Error('no version in release'); }
            return {
                version: v.raw,
                notes: String(json.body || '').trim().slice(0, 800),
                url: /^https:\/\//i.test(String(json.html_url || '')) ? json.html_url : '',
                publishedAt: json.published_at || ''
            };
        }
        if (mirror.kind === 'jsdelivr') {
            const json = JSON.parse(res.body);
            const list = Array.isArray(json.versions) ? json.versions : [];
            let best = null;
            list.forEach(function (item) {
                const v = parseVersion(item && item.version);
                if (v && (!best || compareVersions(v.raw, best.raw) > 0)) { best = v; }
            });
            if (!best) { throw new Error('no tags'); }
            return {
                version: best.raw,
                notes: '',
                url: 'https://github.com/' + mirror.repo + '/releases/tag/' + best.raw,
                publishedAt: ''
            };
        }
        if (mirror.kind === 'tags') {
            const json = JSON.parse(res.body);
            const list = Array.isArray(json) ? json : [];
            let best = null;
            let tagName = '';
            list.forEach(function (item) {
                const v = parseVersion(item && item.name);
                if (v && (!best || compareVersions(v.raw, best.raw) > 0)) { best = v; tagName = String(item.name); }
            });
            if (!best) { throw new Error('no tags'); }
            return {
                version: best.raw,
                notes: '',
                url: 'https://github.com/' + mirror.repo + '/releases/tag/' + encodeURIComponent(tagName),
                publishedAt: ''
            };
        }
        const m = res.body.match(/(?:^|\n)\s*version\s+['"]([^'"]+)['"]/);
        const v = parseVersion(m ? m[1] : '');
        if (!v) { throw new Error('no version in fxmanifest'); }
        return { version: v.raw, notes: '', url: '', publishedAt: '' };
    });
}

// 并发探测镜像，第一个成功解析出版本号的结果胜出
function raceMirrors(mirrors, timeoutMs) {
    return new Promise(function (resolve, reject) {
        let pending = mirrors.length;
        let settled = false;
        const errors = [];
        if (!pending) { reject(new Error('no mirrors')); return; }
        mirrors.forEach(function (mirror) {
            probeMirror(mirror, timeoutMs).then(function (result) {
                if (settled) { return; }
                settled = true;
                resolve({ mirror: mirror, result: result });
            }).catch(function (err) {
                const msg = String((err && err.message) || err);
                errors.push(mirror.id + ': ' + msg);
                if (settled) { return; }
                pending -= 1;
                if (pending <= 0) {
                    settled = true;
                    reject(new Error(errors.slice(0, 5).join(' | ')));
                }
            });
        });
    });
}

module.exports = function createVersionChecker(rootDir) {
    const manifestPath = path.join(rootDir, '..', 'fxmanifest.lua');

    function readLocalVersion() {
        try {
            const raw = fs.readFileSync(manifestPath, 'utf8');
            // 只匹配行首的 version 字段，避免误读 fx_version 'cerulean'
            const m = raw.match(/(?:^|\n)\s*version\s+['"]([^'"]+)['"]/);
            return m ? String(m[1]).replace(/^v/i, '') : '0.0.0';
        } catch (err) {
            return '0.0.0';
        }
    }

    const current = readLocalVersion();
    let cache = null; // { key, at, data }
    let inflight = null; // { key, promise }
    let lastForcedAt = 0;

    function runCheck(repo, branch) {
        return raceMirrors(buildMirrors(repo, branch), MIRROR_TIMEOUT).then(function (win) {
            const latest = win.result.version;
            return {
                latest: latest,
                hasUpdate: compareVersions(latest, current) > 0,
                url: win.result.url || ('https://github.com/' + repo + '/releases'),
                notes: win.result.notes || '',
                publishedAt: win.result.publishedAt || '',
                source: { id: win.mirror.id, label: win.mirror.label }
            };
        }).catch(function (err) {
            return {
                latest: null,
                hasUpdate: false,
                url: 'https://github.com/' + repo + '/releases',
                notes: '',
                publishedAt: '',
                source: null,
                error: 'Could not reach GitHub or any CDN mirror',
                detail: String((err && err.message) || err).slice(0, 240)
            };
        });
    }

    // settings: { enabled, repo, branch }；force 为管理员手动刷新
    function check(force, settings) {
        const cfg = settings || {};
        const repo = cfg.repo || 'TEARLESSVVOID/FiveM-T3-CAD';
        const branch = cfg.branch || 'main';
        const base = {
            current: current,
            enabled: cfg.enabled !== false,
            repo: repo,
            branch: branch
        };
        if (!base.enabled) {
            return Promise.resolve(Object.assign({}, base, {
                latest: null,
                hasUpdate: false,
                url: 'https://github.com/' + repo + '/releases',
                notes: '',
                publishedAt: '',
                source: null,
                error: 'Update checks are disabled',
                checkedAt: new Date().toISOString(),
                cached: false
            }));
        }
        const key = repo + '#' + branch;
        const now = Date.now();
        if (cache && cache.key === key) {
            if (!force && now - cache.at < CACHE_TTL) {
                return Promise.resolve(Object.assign({}, base, cache.data, { cached: true }));
            }
            if (force && now - lastForcedAt < FORCE_GAP) {
                return Promise.resolve(Object.assign({}, base, cache.data, { cached: true }));
            }
        }
        if (inflight && inflight.key === key) {
            return inflight.promise.then(function (data) {
                return Object.assign({}, base, data, { cached: false });
            });
        }
        if (force) { lastForcedAt = now; }
        const promise = runCheck(repo, branch).then(function (data) {
            const full = Object.assign({ checkedAt: new Date().toISOString() }, data);
            // 失败结果只做短缓存，避免离线时每次打开面板都等待全部镜像超时
            cache = { key: key, at: full.error ? Date.now() - (CACHE_TTL - ERROR_TTL) : Date.now(), data: full };
            return full;
        }).finally(function () {
            if (inflight && inflight.promise === promise) { inflight = null; }
        });
        inflight = { key: key, promise: promise };
        return promise.then(function (data) {
            return Object.assign({}, base, data, { cached: false });
        });
    }

    return { current: current, check: check };
};
