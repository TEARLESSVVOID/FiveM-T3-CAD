'use strict';

// SQLite 数据层：单文件数据库，承载 CAD 重要数据（账户、审计日志、记录、市民档案与提交等）。
// 基于 Node 内置 node:sqlite，零第三方依赖；运行环境不支持时优雅降级（available=false，站点照常启动）。
// 提供两类能力：
//   1) 文档映射：把 admin/civilian 的内存文档与结构化数据表来回转换（首启动可从 JSON 迁移）
//   2) 通用表操作：列表、结构、分页查询、增删改、原始 SQL、导入导出（供数据库管理页使用）
const fs = require('fs');
const path = require('path');

let DatabaseSync = null;
let engineError = null;
try {
    DatabaseSync = require('node:sqlite').DatabaseSync;
} catch (err) {
    engineError = err;
}

// ---------- 文档映射注册表 ----------
// 数组集合 -> 独立表；json 字段以 JSON 文本存表（其余字段按原始类型存，SQLite 动态类型）
// admin 文档：数组集合、字符串数组、对象设置、标量，以及记录库（按类型分组的对象）
const ADMIN_ARRAYS = {
    accounts:           { pk: 'id', json: ['permissions', 'disabled'] },
    keys:               { pk: 'id', json: ['permissions'] },
    logs:               { pk: 'id', json: [] },
    unitIdentifiers:    { pk: 'id', json: ['required'] },
    unitAssignments:    { pk: 'id', json: [] },
    agencies:           { pk: 'id', json: [] },
    unitGroups:         { pk: 'id', json: ['members', 'persistent'] },
    unitStatuses:       { pk: 'id', json: ['default'] },
    callTypes:          { pk: 'id', json: [] },
    quickLinks:         { pk: 'id', json: [] },
    automations:        { pk: 'id', json: ['enabled'] },
    soundboard:         { pk: 'id', json: [] },
    quickIntel:         { pk: 'id', json: [] },
    tenCodes:           { pk: 'id', json: [] },
    penalCodes:         { pk: 'id', json: [] },
    addresses:          { pk: 'id', json: [] },
    searchTypes:        { pk: 'id', json: ['fields'] },
    recordTemplates:    { pk: 'id', json: ['fields'] },
    servers:            { pk: 'id', json: ['enabled'] },
    recordAutomations:  { pk: 'id', json: ['enabled', 'conditions', 'updates'] },
    callLayouts:        { pk: 'id', json: ['default', 'sections'] }
};
const ADMIN_STRINGS = ['chargeTypes', 'bondTypes'];   // 字符串数组
const ADMIN_OBJECTS = ['limits', 'sounds', 'discord', 'fivemSettings', 'datasyncSettings', 'discordRich', 'inferno', 'ai', 'rapidIq', 'discordRoleSync'];
const ADMIN_SCALARS = ['ownerId', 'version'];

// civilian 文档：市民档案（citizens）与门户提交（submissions）
const CIVILIAN_ARRAYS = {
    citizens:    { pk: 'id', json: [] },
    submissions: { pk: 'id', json: ['fields', 'details'] }
};
const CIVILIAN_SCALARS = ['version'];

function quote(name) {
    return '"' + String(name).replace(/"/g, '""') + '"';
}

// 兼容旧格式：去除首尾空白与结尾分号，便于 prepare
function stripSql(sql) {
    return String(sql || '').trim().replace(/;+\s*$/, '');
}

module.exports = function createDatabase(filePath, opts) {
    const o = opts || {};
    const adminLegacy = o.adminLegacy || null;       // 旧 admin.json 路径，用于首启动迁移
    const civilianLegacy = o.civilianLegacy || null; // 旧 civilian.json 路径

    let api = null;
    let openError = engineError;

    function ensureOpen() {
        if (!DatabaseSync) {
            throw new Error('SQLite engine unavailable: ' + (openError ? openError.message : 'node:sqlite not found'));
        }
        if (api) { return api; }
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        api = new DatabaseSync(filePath);
        api.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
        return api;
    }

    // ---------- 低层封装 ----------
    function all(sql, params) {
        const st = ensureOpen().prepare(sql);
        return params && params.length ? st.all.apply(st, params) : st.all();
    }
    function get(sql, params) {
        const st = ensureOpen().prepare(sql);
        return params && params.length ? st.get.apply(st, params) : st.get();
    }
    function run(sql, params) {
        const st = ensureOpen().prepare(sql);
        return params && params.length ? st.run.apply(st, params) : st.run();
    }
    function exec(sql) { return ensureOpen().exec(sql); }

    function tableExists(name) {
        return !!get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [name]);
    }
    function columns(name) {
        if (!tableExists(name)) { return []; }
        return all('PRAGMA table_info(' + quote(name) + ')');
    }
    function primaryKeys(name) {
        return columns(name).filter(function (c) { return c.pk > 0; }).map(function (c) { return c.name; });
    }

    // ---------- 通用表操作（数据库管理页） ----------

    function listTables() {
        const rows = all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
        return rows.map(function (r) {
            const count = get('SELECT COUNT(*) AS n FROM ' + quote(r.name));
            return { name: r.name, rows: count ? count.n : 0 };
        });
    }

    function tableInfo(name) {
        if (!tableExists(name)) { return null; }
        const cols = columns(name).map(function (c) {
            return { name: c.name, type: c.type || '', notnull: !!c.notnull, pk: c.pk > 0, dflt: c.dflt_value };
        });
        const indexes = all('PRAGMA index_list(' + quote(name) + ')').map(function (ix) {
            const fieldRows = all('PRAGMA index_info(' + quote(ix.name) + ')');
            return { name: ix.name, unique: !!ix.unique, columns: fieldRows.map(function (f) { return f.name; }) };
        });
        const count = get('SELECT COUNT(*) AS n FROM ' + quote(name));
        return { name: name, columns: cols, indexes: indexes, rows: count ? count.n : 0, sql: (get("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", [name]) || {}).sql || '' };
    }

    // 分页查询：支持排序、全局模糊搜索
    function selectRows(name, query) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const q = query || {};
        const cols = columns(name).map(function (c) { return c.name; });
        const where = [];
        const params = [];
        const search = String(q.search == null ? '' : q.search).trim();
        if (search) {
            const likeCols = cols.filter(function (c) { return c !== 'pos'; });
            if (likeCols.length) {
                where.push(likeCols.map(function (c) { return quote(c) + ' LIKE ?'; }).join(' OR '));
                likeCols.forEach(function () { params.push('%' + search + '%'); });
            }
        }
        const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
        const total = get('SELECT COUNT(*) AS n FROM ' + quote(name) + clause, params).n;
        const sortRaw = String(q.sort || '');
        const sort = cols.indexOf(sortRaw) >= 0 ? sortRaw : (cols.indexOf('pos') >= 0 ? 'pos' : (primaryKeys(name)[0] || cols[0]));
        const dir = String(q.dir || '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
        const pageSize = Math.max(1, Math.min(500, Math.round(Number(q.pageSize) || 50)));
        const page = Math.max(1, Math.round(Number(q.page) || 1));
        const offset = (page - 1) * pageSize;
        const order = sort ? ' ORDER BY ' + quote(sort) + ' ' + dir : '';
        const rows = all('SELECT * FROM ' + quote(name) + clause + order + ' LIMIT ? OFFSET ?', params.concat([pageSize, offset]));
        return { columns: cols, rows: rows, total: total, page: page, pageSize: pageSize, sort: sort, dir: dir };
    }

    function coerce(value) {
        // 表单值统一按字符串传入；空字符串视为 NULL，其余保持原样（SQLite 动态类型）
        if (value === undefined || value === null) { return null; }
        if (typeof value === 'string' && value === '') { return null; }
        return value;
    }

    function insertRow(name, values) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        let vals = values || {};
        const cols = columns(name).map(function (c) { return c.name; });
        // 排序列 pos（非主键）缺省时追加到末尾，避免 NULL 排序打乱既有顺序
        if (cols.indexOf('pos') >= 0 && primaryKeys(name).indexOf('pos') < 0
            && (vals.pos === undefined || vals.pos === null || vals.pos === '')) {
            const mx = get('SELECT MAX(' + quote('pos') + ') AS m FROM ' + quote(name));
            vals = Object.assign({}, vals, { pos: (mx && mx.m != null ? mx.m : -1) + 1 });
        }
        const use = cols.filter(function (c) { return Object.prototype.hasOwnProperty.call(vals, c); });
        if (!use.length) { return { error: 'No values provided' }; }
        const sql = 'INSERT INTO ' + quote(name) + ' (' + use.map(quote).join(', ') + ') VALUES (' + use.map(function () { return '?'; }).join(', ') + ')';
        const res = run(sql, use.map(function (c) { return coerce(vals[c]); }));
        return { ok: true, changes: res.changes, lastInsertRowid: Number(res.lastInsertRowid) };
    }

    // 更新：key 为定位条件（主键字段），values 为要写入的新值
    function updateRow(name, key, values) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const k = key || {};
        const kCols = Object.keys(k);
        if (!kCols.length) { return { error: 'Missing row key' }; }
        const setCols = Object.keys(values || {});
        if (!setCols.length) { return { error: 'No values provided' }; }
        const sql = 'UPDATE ' + quote(name) + ' SET ' + setCols.map(function (c) { return quote(c) + ' = ?'; }).join(', ')
            + ' WHERE ' + kCols.map(function (c) { return quote(c) + ' IS ?'; }).join(' AND ');
        const params = setCols.map(function (c) { return coerce(values[c]); }).concat(kCols.map(function (c) { return coerce(k[c]); }));
        const res = run(sql, params);
        return { ok: true, changes: res.changes };
    }

    function deleteRows(name, keys) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const list = Array.isArray(keys) ? keys : [];
        let changes = 0;
        list.forEach(function (k) {
            if (!k || !Object.keys(k).length) { return; }
            const kCols = Object.keys(k);
            const sql = 'DELETE FROM ' + quote(name) + ' WHERE ' + kCols.map(function (c) { return quote(c) + ' IS ?'; }).join(' AND ');
            changes += run(sql, kCols.map(function (c) { return coerce(k[c]); })).changes;
        });
        return { ok: true, changes: changes };
    }

    // 原始 SQL：读取类返回结果集，其余执行并返回影响行数；语法错误等以 {error} 返回，不抛出
    function runQuery(sql) {
        const s = stripSql(sql);
        if (!s) { return { error: 'Empty query' }; }
        try {
            if (/^(select|with|pragma|values|explain)/i.test(s)) {
                const rows = all(s);
                return { columns: rows.length ? Object.keys(rows[0]) : [], rows: rows, rowCount: rows.length, read: true };
            }
            exec(s);
            return { ok: true, read: false };
        } catch (err) {
            return { error: String(err && err.message ? err.message : err) };
        }
    }

    function execScript(sql) {
        const s = String(sql || '').trim();
        if (!s) { return { error: 'Empty script' }; }
        try {
            exec(s);
            return { ok: true };
        } catch (err) {
            return { error: String(err && err.message ? err.message : err) };
        }
    }

    function createTable(name, sql) {
        const n = String(name || '').trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) { return { error: 'Invalid table name' }; }
        if (tableExists(n)) { return { error: 'Table already exists' }; }
        const body = String(sql || '').trim();
        // 仅允许通过“列定义”建表：不接受内嵌的分号，避免注入多条语句
        if (!body || body.indexOf(';') >= 0) { return { error: 'Provide column definitions (no semicolons)' }; }
        exec('CREATE TABLE ' + quote(n) + ' (' + body + ')');
        return { ok: true };
    }

    function dropTable(name) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        exec('DROP TABLE ' + quote(name));
        return { ok: true };
    }

    function truncateTable(name) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const res = exec('DELETE FROM ' + quote(name));
        return { ok: true };
    }

    // ---------- 导入导出 ----------
    function csvCell(value) {
        if (value === null || value === undefined) { return ''; }
        const s = String(value);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    function exportCsv(name) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const cols = columns(name).map(function (c) { return c.name; });
        const rows = all('SELECT * FROM ' + quote(name));
        const lines = [cols.map(csvCell).join(',')];
        rows.forEach(function (r) { lines.push(cols.map(function (c) { return csvCell(r[c]); }).join(',')); });
        return { ok: true, filename: name + '.csv', content: lines.join('\r\n') + '\r\n' };
    }

    function exportSql() {
        const tables = all("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name");
        const out = ['-- T3-Core database dump', '-- ' + new Date().toISOString(), 'PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;'];
        tables.forEach(function (t) {
            out.push('', 'DROP TABLE IF EXISTS ' + quote(t.name) + ';');
            out.push(t.sql + ';');
            const rows = all('SELECT * FROM ' + quote(t.name));
            const cols = columns(t.name).map(function (c) { return c.name; });
            rows.forEach(function (r) {
                const vals = cols.map(function (c) {
                    const v = r[c];
                    if (v === null || v === undefined) { return 'NULL'; }
                    if (typeof v === 'number') { return String(v); }
                    return "'" + String(v).replace(/'/g, "''") + "'";
                });
                out.push('INSERT INTO ' + quote(t.name) + ' (' + cols.map(quote).join(', ') + ') VALUES (' + vals.join(', ') + ');');
            });
        });
        out.push('', 'COMMIT;');
        return { ok: true, filename: 't3cad-' + new Date().toISOString().slice(0, 10) + '.sql', content: out.join('\n') + '\n' };
    }

    // 极简 CSV 解析（支持引号与转义引号）
    function parseCsv(text) {
        const src = String(text || '').replace(/^\uFEFF/, '');
        const rows = [];
        let row = [];
        let cell = '';
        let quoted = false;
        for (let i = 0; i < src.length; i++) {
            const ch = src[i];
            if (quoted) {
                if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; } }
                else { cell += ch; }
            } else if (ch === '"') { quoted = true; }
            else if (ch === ',') { row.push(cell); cell = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && src[i + 1] === '\n') { i++; }
                row.push(cell); cell = '';
                if (row.some(function (c) { return String(c).trim() !== ''; })) { rows.push(row); }
                row = [];
            } else { cell += ch; }
        }
        row.push(cell);
        if (row.some(function (c) { return String(c).trim() !== ''; })) { rows.push(row); }
        return rows;
    }

    function importCsv(name, text, mode) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const grid = parseCsv(text);
        if (!grid.length) { return { error: 'Empty CSV' }; }
        const header = grid[0].map(function (h) { return String(h).trim(); });
        const cols = columns(name).map(function (c) { return c.name; });
        const use = header.filter(function (h) { return cols.indexOf(h) >= 0; });
        if (!use.length) { return { error: 'No matching columns in CSV header' }; }
        const idx = use.map(function (c) { return header.indexOf(c); });
        if (String(mode || '') === 'replace') { exec('DELETE FROM ' + quote(name)); }
        let inserted = 0;
        for (let r = 1; r < grid.length; r++) {
            const line = grid[r];
            const values = {};
            use.forEach(function (c, i) { values[c] = coerce(line[idx[i]]); });
            const res = insertRow(name, values);
            if (!res.error) { inserted++; }
        }
        return { ok: true, inserted: inserted, total: grid.length - 1 };
    }

    // ---------- 文档读取/写入 ----------

    function ensureTable(name, defs, pk) {
        if (!tableExists(name)) {
            const parts = defs.map(function (d) { return quote(d.name) + (d.type ? ' ' + d.type : '') + (d.pk ? ' PRIMARY KEY' : ''); });
            exec('CREATE TABLE ' + quote(name) + ' (' + parts.join(', ') + ')');
            return;
        }
        // 表已存在：补齐缺失列（结构演进）
        const have = columns(name).map(function (c) { return c.name; });
        defs.forEach(function (d) {
            if (have.indexOf(d.name) < 0) { exec('ALTER TABLE ' + quote(name) + ' ADD COLUMN ' + quote(d.name)); }
        });
    }

    function arrayDefs(spec, items) {
        const prim = [];
        const json = spec.json || [];
        (items || []).forEach(function (it) {
            if (!it || typeof it !== 'object') { return; }
            Object.keys(it).forEach(function (k) {
                if (k === 'pos' || json.indexOf(k) >= 0 || prim.indexOf(k) >= 0) { return; }
                prim.push(k);
            });
        });
        const defs = [];
        if (spec.pk === 'id') {
            defs.push({ name: 'pos', type: 'INTEGER' });
            defs.push({ name: 'id', type: 'TEXT', pk: true });
        } else {
            defs.push({ name: 'pos', type: 'INTEGER', pk: true });
        }
        prim.forEach(function (k) { if (k !== spec.pk) { defs.push({ name: k }); } });
        json.forEach(function (k) { defs.push({ name: k }); });
        return defs;
    }

    function writeArrayTable(name, spec, items) {
        const list = Array.isArray(items) ? items : [];
        ensureTable(name, arrayDefs(spec, list), spec.pk);
        exec('DELETE FROM ' + quote(name));
        const cols = columns(name).map(function (c) { return c.name; });
        list.forEach(function (it, index) {
            if (!it || typeof it !== 'object') { return; }
            const row = {};
            if (cols.indexOf('pos') >= 0) { row.pos = index; }
            cols.forEach(function (c) {
                if (c === 'pos') { return; }
                if (!Object.prototype.hasOwnProperty.call(it, c)) { return; }
                const v = it[c];
                if (spec.json.indexOf(c) >= 0) { row[c] = v === undefined ? null : JSON.stringify(v); }
                else { row[c] = v === undefined ? null : v; }
            });
            insertRow(name, row);
        });
    }

    function readArrayTable(name, spec) {
        if (!tableExists(name)) { return []; }
        const cols = columns(name).map(function (c) { return c.name; });
        const order = cols.indexOf('pos') >= 0 ? ' ORDER BY ' + quote('pos') : '';
        const rows = all('SELECT * FROM ' + quote(name) + order);
        return rows.map(function (row) {
            const item = {};
            cols.forEach(function (c) {
                if (c === 'pos') { return; }
                let v = row[c];
                if (v !== null && spec.json.indexOf(c) >= 0) {
                    try { v = JSON.parse(v); } catch (err) { /* 保留原文 */ }
                }
                item[c] = v;
            });
            return item;
        });
    }

    function writeStringTable(name, list) {
        ensureTable(name, [{ name: 'pos', type: 'INTEGER', pk: true }, { name: 'value' }], 'pos');
        exec('DELETE FROM ' + quote(name));
        (Array.isArray(list) ? list : []).forEach(function (v, i) { insertRow(name, { pos: i, value: String(v == null ? '' : v) }); });
    }

    function readStringTable(name) {
        if (!tableExists(name)) { return []; }
        return all('SELECT value FROM ' + quote(name) + ' ORDER BY pos').map(function (r) { return r.value; });
    }

    function ensureSettings() {
        ensureTable('settings', [{ name: 'scope', type: 'TEXT' }, { name: 'key', type: 'TEXT' }, { name: 'value', type: 'TEXT' }], null);
        if (columns('settings').every(function (c) { return c.pk === 0; })) {
            exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_settings ON ' + quote('settings') + ' (scope, key)');
        }
    }

    function ensureRecords() {
        ensureTable('records', [{ name: 'kind' }, { name: 'pos', type: 'INTEGER' }, { name: 'id' }, { name: 'data' }], null);
        exec('CREATE INDEX IF NOT EXISTS idx_records_kind ON records (kind)');
    }

    function setSetting(scope, key, value) {
        run('INSERT OR REPLACE INTO settings (scope, key, value) VALUES (?, ?, ?)', [scope, key, value]);
    }

    function writeAdmin(data) {
        const d = data || {};
        ensureSettings();
        exec("DELETE FROM settings WHERE scope='admin'");
        ADMIN_SCALARS.forEach(function (k) { if (d[k] !== undefined) { setSetting('admin', k, JSON.stringify(d[k])); } });
        ADMIN_OBJECTS.forEach(function (k) { if (d[k] !== undefined) { setSetting('admin', k, JSON.stringify(d[k])); } });
        Object.keys(ADMIN_ARRAYS).forEach(function (name) { writeArrayTable(name, ADMIN_ARRAYS[name], d[name]); });
        ADMIN_STRINGS.forEach(function (name) { writeStringTable(name, d[name]); });
        ensureRecords();
        exec('DELETE FROM records');
        const records = d.records && typeof d.records === 'object' ? d.records : {};
        Object.keys(records).forEach(function (kind) {
            const arr = Array.isArray(records[kind]) ? records[kind] : [];
            arr.forEach(function (item, pos) {
                const id = item && item.id ? String(item.id) : '';
                run('INSERT INTO records (kind, pos, id, data) VALUES (?, ?, ?, ?)', [kind, pos, id, JSON.stringify(item || {})]);
            });
        });
    }

    function readAdmin() {
        if (!DatabaseSync) { return null; }
        ensureOpen();
        if (!tableExists('settings')) { return migrateAdmin(); }
        const map = {};
        all("SELECT key, value FROM settings WHERE scope='admin'").forEach(function (r) {
            try { map[r.key] = JSON.parse(r.value); } catch (err) { map[r.key] = r.value; }
        });
        let anyRows = false;
        const doc = {};
        Object.keys(ADMIN_ARRAYS).forEach(function (name) {
            doc[name] = readArrayTable(name, ADMIN_ARRAYS[name]);
            if (doc[name].length) { anyRows = true; }
        });
        ADMIN_STRINGS.forEach(function (name) {
            doc[name] = readStringTable(name);
            if (doc[name].length) { anyRows = true; }
        });
        ADMIN_OBJECTS.forEach(function (name) { if (map[name] !== undefined) { doc[name] = map[name]; } });
        ADMIN_SCALARS.forEach(function (name) { if (map[name] !== undefined) { doc[name] = map[name]; } });
        if (tableExists('records')) {
            const rec = {};
            all('SELECT kind, data FROM records ORDER BY kind, pos').forEach(function (r) {
                if (!rec[r.kind]) { rec[r.kind] = []; }
                try { rec[r.kind].push(JSON.parse(r.data)); } catch (err) { /* 跳过损坏行 */ }
            });
            doc.records = rec;
        }
        if (map.version === undefined && !anyRows) { return null; }
        return doc;
    }

    // 首启动迁移：把旧 admin.json 导入表结构；无文件则返回 null（由调用方决定用默认种子）
    function migrateAdmin() {
        if (!adminLegacy) { return null; }
        let raw;
        try { raw = fs.readFileSync(adminLegacy, 'utf8'); } catch (err) { return null; }
        let parsed;
        try { parsed = JSON.parse(raw); } catch (err) { return null; }
        if (!parsed || typeof parsed !== 'object') { return null; }
        writeAdmin(parsed);
        return parsed;
    }

    function writeCivilian(data) {
        const d = data || {};
        ensureSettings();
        exec("DELETE FROM settings WHERE scope='civilian'");
        CIVILIAN_SCALARS.forEach(function (k) { if (d[k] !== undefined) { setSetting('civilian', k, JSON.stringify(d[k])); } });
        Object.keys(CIVILIAN_ARRAYS).forEach(function (name) { writeArrayTable(name, CIVILIAN_ARRAYS[name], d[name]); });
    }

    function readCivilian() {
        if (!DatabaseSync) { return null; }
        ensureOpen();
        if (!tableExists('settings')) { return migrateCivilian(); }
        const map = {};
        all("SELECT key, value FROM settings WHERE scope='civilian'").forEach(function (r) {
            try { map[r.key] = JSON.parse(r.value); } catch (err) { map[r.key] = r.value; }
        });
        let anyRows = false;
        const doc = {};
        Object.keys(CIVILIAN_ARRAYS).forEach(function (name) {
            doc[name] = readArrayTable(name, CIVILIAN_ARRAYS[name]);
            if (doc[name].length) { anyRows = true; }
        });
        CIVILIAN_SCALARS.forEach(function (name) { if (map[name] !== undefined) { doc[name] = map[name]; } });
        if (map.version === undefined && !anyRows) { return null; }
        return doc;
    }

    function migrateCivilian() {
        if (!civilianLegacy) { return null; }
        let raw;
        try { raw = fs.readFileSync(civilianLegacy, 'utf8'); } catch (err) { return null; }
        let parsed;
        try { parsed = JSON.parse(raw); } catch (err) { return null; }
        if (!parsed || typeof parsed !== 'object') { return null; }
        writeCivilian(parsed);
        return parsed;
    }

    function status() {
        let size = 0;
        try { size = fs.statSync(filePath).size; } catch (err) { size = 0; }
        let tables = 0;
        try { tables = listTables().length; } catch (err) { tables = 0; }
        return {
            available: !!DatabaseSync,
            engine: 'node:sqlite',
            path: filePath,
            size: size,
            tables: tables,
            error: DatabaseSync ? null : (openError ? String(openError.message || openError) : 'SQLite engine unavailable')
        };
    }

    const db = {
        filePath: filePath,
        get available() { return !!DatabaseSync; },
        engine: 'node:sqlite',
        ensureOpen: ensureOpen,
        all: all,
        get: get,
        run: run,
        exec: exec,
        listTables: listTables,
        tableInfo: tableInfo,
        selectRows: selectRows,
        insertRow: insertRow,
        updateRow: updateRow,
        deleteRows: deleteRows,
        runQuery: runQuery,
        execScript: execScript,
        createTable: createTable,
        dropTable: dropTable,
        truncateTable: truncateTable,
        exportCsv: exportCsv,
        exportSql: exportSql,
        importCsv: importCsv,
        readAdmin: readAdmin,
        writeAdmin: writeAdmin,
        readCivilian: readCivilian,
        writeCivilian: writeCivilian,
        status: status,
        close: function () { if (api) { try { api.close(); } catch (err) { /* 忽略 */ } } api = null; }
    };
    return db;
};
