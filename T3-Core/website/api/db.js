'use strict';

// 数据库管理接口：/api/db/* 统一入口，除 status 外都需要有效管理员会话与 system 权限
// 提供表列表、结构、分页浏览、增删改、原始 SQL、建删表、导入导出等能力
const PREFIX = '/api/db/';
const COOKIE = 't3_admin';
const zlib = require('zlib');

function parseCookies(header) {
    const out = {};
    String(header || '').split(';').forEach(function (part) {
        const idx = part.indexOf('=');
        if (idx < 0) { return; }
        out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    });
    return out;
}

function json(res, code, obj) {
    const body = JSON.stringify(obj);
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    if (res._gzip && body.length > 1024) {
        headers['Content-Encoding'] = 'gzip';
        res.writeHead(code, headers);
        res.end(zlib.gzipSync(Buffer.from(body), { level: 6 }));
        return;
    }
    res.writeHead(code, headers);
    res.end(body);
}

function readJson(req) {
    return new Promise(function (resolve) {
        let size = 0;
        const chunks = [];
        req.on('data', function (c) {
            size += c.length;
            if (size > 16777216) { req.destroy(); resolve(null); return; }
            chunks.push(c);
        });
        req.on('end', function () {
            const raw = Buffer.concat(chunks).toString('utf8');
            if (!raw) { return resolve({}); }
            try { resolve(JSON.parse(raw)); } catch (err) { resolve(null); }
        });
        req.on('error', function () { resolve(null); });
    });
}

module.exports = [{
    prefix: PREFIX,
    // 兜底：任何同步异常或异步拒绝都转成 400，避免请求抛错拖垮进程
    handler(req, res, ctx, pathname) {
        const fail = function (err) { json(res, 400, { error: String(err && err.message ? err.message : err) }); };
        try {
            const out = run(req, res, ctx, pathname);
            return out && typeof out.then === 'function' ? out.catch(fail) : out;
        } catch (err) {
            return fail(err);
        }
    }
}];

function run(req, res, ctx, pathname) {
        const action = pathname.slice(PREFIX.length).replace(/\/+$/, '');
        const method = req.method;
        const db = ctx.db;

        const result = function (code, obj) { json(res, code, obj); return undefined; };

        if (!db || !db.available) {
            return json(res, 503, { error: 'SQLite engine is not available in this runtime', status: db ? db.status() : null });
        }

        // ---- 会话校验 ----
        const token = parseCookies(req.headers.cookie)[COOKIE] || '';
        const s = ctx.sessions.get(token);
        const account = s ? ctx.admin.publicData().accounts.find(function (a) { return a.id === s.accountId; }) : null;
        if (!account || account.disabled || (account.status && account.status !== 'active')) {
            return json(res, 401, { error: 'Not signed in' });
        }
        const isOwner = account.role === 'owner';
        if (!isOwner && (account.permissions || []).indexOf('system') < 0) {
            return json(res, 403, { error: 'Your account does not have access to system settings' });
        }
        const actor = account.username;

        // 改动底层表后同步内存文档，保证应用与其他管理页看到最新数据；异常仅记录，不影响响应
        function afterWrite() {
            try {
                ctx.admin.reload();
                ctx.civilians.reload();
                ctx.admin.log(actor, 'database.write', 'Modified the database directly');
                ctx.broadcastAdminChange();
            } catch (err) {
                console.error('[T3-Core] database sync failed:', err && err.message ? err.message : err);
            }
        }

        const queryOf = function () {
            const url = new URL(req.url, 'http://localhost');
            return url.searchParams;
        };

        // ---- 只读 ----
        if (action === 'status' && method === 'GET') {
            return result(200, db.status());
        }
        if (action === 'overview' && method === 'GET') {
            return result(200, { overview: db.overview(), tables: db.listTables() });
        }
        if (action === 'tables' && method === 'GET') {
            return result(200, { tables: db.listTables(), status: db.status() });
        }
        if (action === 'rows' && method === 'GET') {
            const q = queryOf();
            const filters = {};
            q.forEach(function (value, key) {
                if (key.indexOf('filter.') === 0) { filters[key.slice(7)] = value; }
            });
            const info = db.selectRows(q.get('table'), {
                page: q.get('page'), pageSize: q.get('pageSize'),
                sort: q.get('sort'), dir: q.get('dir'),
                search: q.get('search'), column: q.get('column'), filters: filters
            });
            return result(info.error ? 400 : 200, info);
        }
        if (action === 'structure' && method === 'GET') {
            const info = db.tableInfo(queryOf().get('table'));
            return result(info ? 200 : 404, info || { error: 'Unknown table' });
        }
        if (action === 'search' && method === 'GET') {
            const q = queryOf();
            return result(200, db.searchDatabase(q.get('term'), q.get('limit')));
        }
        if (action === 'export' && method === 'GET') {
            const q = queryOf();
            if (q.get('sql')) { return result(200, db.exportSql()); }
            if (q.get('json')) { return result(200, db.exportJson()); }
            const r = db.exportTable(q.get('table'), {
                format: q.get('format') || 'csv',
                structure: q.get('structure') !== '0',
                data: q.get('data') !== '0'
            });
            return result(r.error ? 400 : 200, r);
        }

        // ---- 写操作（需要请求体） ----
        return readJson(req).then(function (body) {
            if (!body) { return json(res, 400, { error: 'Bad request' }); }
            const table = body.table;

            if (action === 'insert' && method === 'POST') {
                const r = db.insertRow(table, body.values || {});
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'update' && method === 'POST') {
                const r = db.updateRow(table, body.key || {}, body.values || {});
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'delete' && method === 'POST') {
                const r = db.deleteRows(table, body.keys || []);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'query' && method === 'POST') {
                if (body.explain) {
                    const e = db.explainQuery(body.sql || '');
                    return json(res, e.error ? 400 : 200, e);
                }
                const r = db.runQuery(body.sql || '');
                if (!r.error && !r.read) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'exec' && method === 'POST') {
                const r = db.execScript(body.sql || '');
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'tables/create' && method === 'POST') {
                const r = db.createTable(body.name, body.columns);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'tables/drop' && method === 'POST') {
                const r = db.dropTable(body.name);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'tables/truncate' && method === 'POST') {
                const r = db.truncateTable(body.name);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'import/csv' && method === 'POST') {
                const r = db.importCsv(body.table, body.content || '', body.mode);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'import/sql' && method === 'POST') {
                const r = db.execScript(body.sql || '');
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'import/json' && method === 'POST') {
                const r = db.importJson(body.table, body.content || '', body.mode);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'tables/rename' && method === 'POST') {
                const r = db.renameTable(body.name, body.newName);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'tables/copy' && method === 'POST') {
                const r = db.copyTable(body.name, body.newName, { data: body.data !== false });
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'tables/optimize' && method === 'POST') {
                const r = db.vacuum();
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'columns/add' && method === 'POST') {
                const r = db.addColumn(body.table, body.column || {});
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'columns/alter' && method === 'POST') {
                const r = db.alterColumn(body.table, body.column, body.values || {});
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'columns/rename' && method === 'POST') {
                const r = db.renameColumn(body.table, body.column, body.newName);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'columns/drop' && method === 'POST') {
                const r = db.dropColumn(body.table, body.column);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'index/create' && method === 'POST') {
                const r = db.createIndex(body.table, body);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }
            if (action === 'index/drop' && method === 'POST') {
                const r = db.dropIndex(body.name);
                if (!r.error) { afterWrite(); }
                return json(res, r.error ? 400 : 200, r);
            }

            json(res, 404, { error: 'Unknown database action' });
        });
}
