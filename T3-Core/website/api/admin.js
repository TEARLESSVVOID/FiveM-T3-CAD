'use strict';

// 管理后台接口：/api/admin/* 统一入口，除 login/session 外都需要有效会话
const PREFIX = '/api/admin/';
const COOKIE = 't3_admin';
const COOKIE_MAX_AGE = 12 * 60 * 60;

function parseCookies(header) {
    const out = {};
    String(header || '').split(';').forEach(function (part) {
        const idx = part.indexOf('=');
        if (idx < 0) { return; }
        out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    });
    return out;
}

function sessionToken(req) {
    return parseCookies(req.headers.cookie)[COOKIE] || '';
}

const zlib = require('zlib');

function json(res, code, obj) {
    const body = JSON.stringify(obj);
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    // 大响应 gzip（res._gzip 由 server.js 按客户端 Accept-Encoding 标记）
    if (res._gzip && body.length > 1024) {
        headers['Content-Encoding'] = 'gzip';
        res.writeHead(code, headers);
        res.end(zlib.gzipSync(Buffer.from(body), { level: 6 }));
        return;
    }
    res.writeHead(code, headers);
    res.end(body);
}

async function readJson(req) {
    let raw = '';
    try {
        raw = await new Promise(function (resolve, reject) {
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
    } catch (err) {
        return null;
    }
    if (!raw) { return {}; }
    try {
        return JSON.parse(raw);
    } catch (err) {
        return null;
    }
}

module.exports = [{
    prefix: PREFIX,
    handler(req, res, ctx, pathname) {
        const action = pathname.slice(PREFIX.length).replace(/\/+$/, '');
        const method = req.method;
        const admin = ctx.admin;

        function currentSession() {
            const token = sessionToken(req);
            const s = ctx.sessions.get(token);
            if (!s) { return null; }
            const data = admin.publicData();
            const account = data.accounts.find(function (a) { return a.id === s.accountId; });
            if (!account || account.disabled || (account.status && account.status !== 'active')) { return null; }
            // ref 指向会话存储原对象：滚动续期时直接改 expires
            return { token: token, account: account, expires: s.expires, ref: s };
        }

        // ---- 公开动作：登录、会话检查 ----
        if (action === 'login' && method === 'POST') {
            return readJson(req).then(function (body) {
                if (!body) { return json(res, 400, { error: 'Bad request' }); }
                const result = admin.auth(body.username, body.password);
                if (result.error) {
                    const status = result.error === 'Invalid username or password' ? 401 : 403;
                    return json(res, status, { error: result.error });
                }
                const account = result.account;
                const token = ctx.sessions.create(account.id);
                res.setHeader('Set-Cookie', COOKIE + '=' + token + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' + COOKIE_MAX_AGE);
                json(res, 200, { account: account });
            });
        }

        if (action === 'session' && method === 'GET') {
            const s = currentSession();
            return json(res, 200, s ? { authenticated: true, account: s.account } : { authenticated: false, account: null });
        }

        if (action === 'logout' && method === 'POST') {
            const token = sessionToken(req);
            if (token) { ctx.sessions.destroy(token); }
            res.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
            return json(res, 200, { ok: true });
        }

        // ---- 以下动作全部需要登录 ----
        const session = currentSession();
        if (!session) { return json(res, 401, { error: 'Not signed in' }); }
        // 会话滚动续期：剩余寿命不足一半时顺延到完整 TTL 并重新下发 Cookie，
        // 活跃用户不会被 12 小时后强制踢下线
        const remaining = session.expires - Date.now();
        if (remaining < COOKIE_MAX_AGE * 500) {
            session.ref.expires = Date.now() + COOKIE_MAX_AGE * 1000;
            res.setHeader('Set-Cookie', COOKIE + '=' + session.token + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' + COOKIE_MAX_AGE);
        }
        const actor = session.account.username;
        const isOwner = session.account.role === 'owner';

        // 分区权限：owner 不受限，其余账户只能操作 permissions 里允许的分区
        function allow(section) {
            return isOwner || (session.account.permissions || []).indexOf(section) >= 0;
        }
        function denied(section) {
            json(res, 403, { error: 'Your account does not have access to ' + section + ' settings' });
            return true;
        }
        const COLLECTION_SECTIONS = {
            unitIdentifiers: 'access', unitAssignments: 'access', agencies: 'access', unitGroups: 'access', limits: 'access',
            discordRoleSync: ['access', 'integrations'],
            unitStatuses: 'customization', callTypes: 'customization', callLayouts: 'customization', quickLinks: 'customization',
            automations: 'customization', recordAutomations: 'customization', sounds: 'customization', soundboard: 'customization', quickIntel: 'customization', rapidIq: 'customization',
            tenCodes: 'records', penalCodes: 'records', chargeTypes: 'records', bondTypes: 'records', addresses: 'records', searchTypes: 'records', recordTemplates: 'records', records: 'records',
            discord: 'integrations', servers: 'integrations', fivemSettings: 'integrations', datasyncSettings: 'integrations', discordRich: 'integrations', inferno: 'integrations',
            ai: 'system'
        };
        // 集合权限：支持多个分区任一放行（例如 Discord 角色同步同时属于访问与集成）
        function canCollection(name) {
            const section = COLLECTION_SECTIONS[name];
            if (!section) { return true; }
            if (Array.isArray(section)) { return section.some(function (s) { return allow(s); }); }
            return allow(section);
        }
        function collectionDenied(name) {
            const section = COLLECTION_SECTIONS[name];
            const first = Array.isArray(section) ? section[0] : section;
            return denied(first || 'records');
        }

        if (action === 'version/check' && method === 'POST') {
            if (!allow('system')) { return denied('system'); }
            return ctx.versionCheck(true).then(function (info) {
                return json(res, 200, Object.assign({ ok: !info.error }, info));
            }).catch(function (err) {
                return json(res, 200, {
                    ok: false,
                    current: ctx.localVersion,
                    latest: null,
                    hasUpdate: false,
                    error: String((err && err.message) || 'Version check failed'),
                    checkedAt: new Date().toISOString()
                });
            });
        }

        if (action === 'integration/info' && method === 'GET') {
            if (!allow('integrations')) { return denied('integrations'); }
            return json(res, 200, {
                endpoint: 'http://' + (req.headers.host || 'localhost:' + (ctx.config.port || 3000)),
                syncToken: ctx.config.syncToken || '',
                apiKey: ctx.ensureApiKey(),
                communityId: (ctx.config.community && ctx.config.community.id) || '',
                communityUrl: 'http://' + (req.headers.host || 'localhost:' + (ctx.config.port || 3000)),
                resourceName: 'T3-Core',
                rosterFile: 'integrations/roster.lua',
                routes: [
                    { method: 'GET', path: '/api/config', desc: 'Public community configuration' },
                    { method: 'GET', path: '/api/events', desc: 'Server-sent live updates' },
                    { method: 'POST', path: '/api/state', desc: 'Push unit roster and duty state (requires token)' }
                ]
            });
        }

        if (action === 'integration/regenerate' && method === 'POST') {
            if (!allow('integrations')) { return denied('integrations'); }
            const token = ctx.regenerateSyncToken();
            admin.log(actor, 'integration.regenerate', 'Regenerated FiveM sync token');
            return json(res, 200, { ok: true, syncToken: token });
        }

        if (action === 'integration/regenerate-api-key' && method === 'POST') {
            if (!allow('integrations')) { return denied('integrations'); }
            const apiKey = ctx.regenerateApiKey();
            admin.log(actor, 'integration.api_key', 'Regenerated community API key');
            return json(res, 200, { ok: true, apiKey: apiKey });
        }

        if (action === 'records/reindex' && method === 'POST') {
            if (!allow('records')) { return denied('records'); }
            return json(res, 200, admin.reindex(actor));
        }

        if (action === 'discord/test' && method === 'POST') {
            if (!allow('integrations')) { return denied('integrations'); }
            return readJson(req).then(function (body) {
                const url = String((body && body.webhookUrl) || '').trim();
                if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//i.test(url)) {
                    return json(res, 400, { error: 'Enter a valid Discord webhook URL first' });
                }
                if (typeof fetch !== 'function') { return json(res, 500, { error: 'This Node runtime does not support outbound webhooks' }); }
                return fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content: 'T3 CAD test notification — ' + (ctx.config.community && ctx.config.community.name || 'community') }),
                    signal: AbortSignal.timeout(8000)
                }).then(function (r) {
                    if (!r.ok) { return json(res, 502, { error: 'Discord returned HTTP ' + r.status }); }
                    admin.log(actor, 'discord.test', 'Sent Discord test notification');
                    return json(res, 200, { ok: true });
                }).catch(function (err) {
                    return json(res, 502, { error: 'Webhook request failed: ' + (err && err.message ? err.message : 'network error') });
                });
            });
        }

        if (action === 'data' && method === 'GET') {
            // 非 owner 只下发其可见分区对应的数据，避免越权读取密钥、账号或日志
            const full = admin.publicData();
            let visible = full;
            if (!isOwner) {
                visible = {
                    ownerId: full.ownerId,
                    accounts: allow('access') ? full.accounts : [],
                    keys: (allow('access') || allow('integrations')) ? full.keys : [],
                    ai: allow('system') ? full.ai : { enabled: false, requests: 0, tokens: 0 },
                    logs: allow('system') ? full.logs : []
                };
                Object.keys(COLLECTION_SECTIONS).forEach(function (name) {
                    if (canCollection(name) && full[name] !== undefined) { visible[name] = full[name]; }
                });
            }
            return json(res, 200, {
                config: ctx.editableConfig(),
                admin: visible
            });
        }

        if (action === 'config' && method === 'POST') {
            return readJson(req).then(function (body) {
                if (!body || typeof body !== 'object') { return json(res, 400, { error: 'Bad request' }); }
                const needs = [];
                if (body.departments !== undefined) { needs.push('access'); }
                ['community', 'theme', 'portal', 'discordUrl', 'connectUrl', 'geo'].forEach(function (key) {
                    if (body[key] !== undefined) { needs.push('customization'); }
                });
                if (!needs.length) { needs.push('customization'); }
                for (let i = 0; i < needs.length; i++) {
                    if (!allow(needs[i])) { return denied(needs[i]); }
                }
                if (Array.isArray(body.departments)) {
                    if (body.departments.length > admin.limits().maxDepartments) {
                        return json(res, 400, { error: 'Department limit is ' + admin.limits().maxDepartments });
                    }
                    if (!body.departments.length) {
                        return json(res, 400, { error: 'At least one department is required' });
                    }
                }
                const saved = ctx.saveConfig(body);
                ctx.sse.broadcastConfig(saved);
                admin.log(actor, 'config.update', 'Updated ' + Object.keys(body).join(', '));
                json(res, 200, { config: ctx.editableConfig() });
            });
        }

        if (action === 'account/save' && method === 'POST') {
            if (!allow('access')) { return denied('access'); }
            return readJson(req).then(function (body) {
                if (!body) { return json(res, 400, { error: 'Bad request' }); }
                if (body.id && body.id === session.account.id && (body.disabled || (body.status && body.status !== 'active'))) {
                    return json(res, 400, { error: 'You cannot disable your own account' });
                }
                if (!isOwner) {
                    const accounts = admin.publicData().accounts || [];
                    const target = body.id ? accounts.find(function (a) { return a.id === body.id; }) : null;
                    if (target && target.role !== 'dispatcher' && target.role !== 'moderator') {
                        return json(res, 403, { error: 'Only the community owner can modify administrator accounts' });
                    }
                    if (String(body.role || '') === 'admin') {
                        return json(res, 403, { error: 'Only the community owner can grant the admin role' });
                    }
                }
                const result = admin.saveAccount(body, actor);
                if (result.error) { return json(res, 400, result); }
                ctx.broadcastAdminChange();
                json(res, 200, result);
            });
        }

        if (action === 'account/delete' && method === 'POST') {
            if (!allow('access')) { return denied('access'); }
            return readJson(req).then(function (body) {
                if (!body || !body.id) { return json(res, 400, { error: 'Bad request' }); }
                if (body.id === session.account.id) { return json(res, 400, { error: 'You cannot delete the account you are signed in with' }); }
                if (!isOwner) {
                    const accounts = admin.publicData().accounts || [];
                    const target = accounts.find(function (a) { return a.id === body.id; });
                    if (target && target.role !== 'dispatcher' && target.role !== 'moderator') {
                        return json(res, 403, { error: 'Only the community owner can delete administrator accounts' });
                    }
                }
                const result = admin.deleteAccount(body.id, actor);
                if (result.error) { return json(res, 400, result); }
                ctx.broadcastAdminChange();
                json(res, 200, result);
            });
        }

        if (action === 'key/create' && method === 'POST') {
            if (!allow('access') && !allow('integrations')) { return denied('access'); }
            return readJson(req).then(function (body) {
                const result = admin.createKey(body || {}, actor);
                if (result.error) { return json(res, 400, result); }
                ctx.broadcastAdminChange();
                json(res, 200, result);
            });
        }

        if (action === 'key/delete' && method === 'POST') {
            if (!allow('access') && !allow('integrations')) { return denied('access'); }
            return readJson(req).then(function (body) {
                if (!body || !body.id) { return json(res, 400, { error: 'Bad request' }); }
                const result = admin.deleteKey(body.id, actor);
                if (result.error) { return json(res, 400, result); }
                ctx.broadcastAdminChange();
                json(res, 200, result);
            });
        }

        if (action === 'collection' && method === 'POST') {
            return readJson(req).then(function (body) {
                if (!body || !body.name) { return json(res, 400, { error: 'Bad request' }); }
                if (!canCollection(body.name)) { return collectionDenied(body.name); }
                const value = body.value !== undefined ? body.value : body.items;
                const result = admin.saveCollection(body.name, value, actor);
                if (result.error) { return json(res, 400, result); }
                // 集合落盘后广播轻量信号：其他已打开的管理页面实时拉取最新数据
                ctx.broadcastAdminChange();
                json(res, 200, result);
            });
        }

        if (action === 'log/clear' && method === 'POST') {
            if (!allow('system')) { return denied('system'); }
            admin.clearLogs(actor);
            ctx.broadcastAdminChange();
            return json(res, 200, { ok: true });
        }

        if (action === 'danger/wipe' && method === 'POST') {
            if (!allow('system')) { return denied('system'); }
            return readJson(req).then(function (body) {
                if (!body || !Array.isArray(body.targets)) { return json(res, 400, { error: 'Bad request' }); }
                const result = admin.wipe(body.targets, actor);
                if (result.error) { return json(res, 400, result); }
                ctx.broadcastAdminChange();
                json(res, 200, result);
            });
        }

        if (action === 'danger/transfer' && method === 'POST') {
            if (!isOwner) { return json(res, 403, { error: 'Only the community owner can transfer ownership' }); }
            return readJson(req).then(function (body) {
                if (!body || !body.accountId) { return json(res, 400, { error: 'Bad request' }); }
                const result = admin.transfer(body.accountId, actor);
                if (result.error) { return json(res, 400, result); }
                ctx.broadcastAdminChange();
                json(res, 200, result);
            });
        }

        if (action === 'danger/delete' && method === 'POST') {
            if (!isOwner) { return json(res, 403, { error: 'Only the community owner can reset the community' }); }
            return readJson(req).then(function (body) {
                const name = String((ctx.config.community && ctx.config.community.name) || '').trim();
                if (!body || String(body.confirm || '').trim() !== name) {
                    return json(res, 400, { error: 'Confirmation text does not match' });
                }
                ctx.sessions.clear();
                admin.reset();
                const saved = ctx.resetConfig();
                ctx.sse.broadcastConfig(saved);
                res.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
                json(res, 200, { ok: true });
            });
        }

        json(res, 404, { error: 'Unknown admin action' });
    }
}];
