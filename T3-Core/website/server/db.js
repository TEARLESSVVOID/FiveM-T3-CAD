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
        const rows = all("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
        return rows.map(function (r) {
            const isTable = r.type === 'table';
            const count = isTable ? get('SELECT COUNT(*) AS n FROM ' + quote(r.name)) : null;
            return { name: r.name, type: r.type, rows: count ? count.n : 0, size: isTable ? tableSize(r.name) : null };
        });
    }

    function tableInfo(name) {
        if (!tableExists(name)) { return null; }
        const cols = columns(name).map(function (c) {
            return { cid: c.cid, name: c.name, type: c.type || '', notnull: !!c.notnull, pk: c.pk > 0, dflt: c.dflt_value };
        });
        const count = get('SELECT COUNT(*) AS n FROM ' + quote(name));
        return {
            name: name,
            type: 'table',
            columns: cols,
            indexes: indexInfo(name),
            rows: count ? count.n : 0,
            size: tableSize(name),
            pk: cols.filter(function (c) { return c.pk; }).map(function (c) { return c.name; }),
            sql: ddlOf(name)
        };
    }

    // 分页查询：支持排序、按列或全表模糊搜索、按列精确过滤
    function selectRows(name, query) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const q = query || {};
        const cols = columns(name).map(function (c) { return c.name; });
        const pk = primaryKeys(name);
        const where = [];
        const params = [];
        const search = String(q.search == null ? '' : q.search).trim();
        if (search) {
            const target = (q.column && cols.indexOf(q.column) >= 0) ? [q.column] : cols.filter(function (c) { return c !== 'pos'; });
            if (target.length) {
                where.push(target.map(function (c) { return quote(c) + ' LIKE ?'; }).join(' OR '));
                target.forEach(function () { params.push('%' + search + '%'); });
            }
        }
        const filters = (q.filters && typeof q.filters === 'object') ? q.filters : {};
        Object.keys(filters).forEach(function (c) {
            if (cols.indexOf(c) < 0) { return; }
            where.push(quote(c) + ' IS ?');
            params.push(coerce(filters[c]));
        });
        const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
        const total = get('SELECT COUNT(*) AS n FROM ' + quote(name) + clause, params).n;
        const sortRaw = String(q.sort || '');
        const sort = cols.indexOf(sortRaw) >= 0 ? sortRaw : (cols.indexOf('pos') >= 0 ? 'pos' : (pk[0] || cols[0]));
        const dir = String(q.dir || '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
        const pageSize = Math.max(1, Math.min(1000, Math.round(Number(q.pageSize) || 50)));
        const page = Math.max(1, Math.round(Number(q.page) || 1));
        const offset = (page - 1) * pageSize;
        const order = sort ? ' ORDER BY ' + quote(sort) + ' ' + dir : '';
        const rows = all('SELECT * FROM ' + quote(name) + clause + order + ' LIMIT ? OFFSET ?', params.concat([pageSize, offset]));
        return { table: name, columns: cols, rows: rows, total: total, page: page, pageSize: pageSize, sort: sort, dir: dir, pk: pk };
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
        const t0 = Date.now();
        try {
            if (/^(select|with|pragma|values|explain)/i.test(s)) {
                const rows = all(s);
                return { columns: rows.length ? Object.keys(rows[0]) : [], rows: rows, rowCount: rows.length, read: true, timeMs: Date.now() - t0 };
            }
            exec(s);
            return { ok: true, read: false, timeMs: Date.now() - t0 };
        } catch (err) {
            return { error: String(err && err.message ? err.message : err), timeMs: Date.now() - t0 };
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

    function csvOf(cols, rows) {
        const lines = [cols.map(csvCell).join(',')];
        rows.forEach(function (r) { lines.push(cols.map(function (c) { return csvCell(r[c]); }).join(',')); });
        return lines.join('\r\n') + '\r\n';
    }

    function sqlLiteral(v) {
        if (v === null || v === undefined) { return 'NULL'; }
        if (typeof v === 'number') { return String(v); }
        if (typeof v === 'boolean') { return v ? '1' : '0'; }
        return "'" + String(v).replace(/'/g, "''") + "'";
    }

    function insertStatements(table, rows) {
        const cols = columns(table).map(function (c) { return c.name; });
        return rows.map(function (r) {
            return 'INSERT INTO ' + quote(table) + ' (' + cols.map(quote).join(', ') + ') VALUES (' + cols.map(function (c) { return sqlLiteral(r[c]); }).join(', ') + ');';
        });
    }

    function exportCsv(name) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const cols = columns(name).map(function (c) { return c.name; });
        return { ok: true, filename: name + '.csv', mime: 'text/csv', content: csvOf(cols, all('SELECT * FROM ' + quote(name))) };
    }

    // 单表导出：SQL / CSV / JSON，可选仅结构或仅数据
    function exportTable(name, opts) {
        if (!tableExists(name)) { return { error: 'Unknown table' }; }
        const o = opts || {};
        const fmt = String(o.format || 'sql').toLowerCase();
        const rows = all('SELECT * FROM ' + quote(name));
        const cols = columns(name).map(function (c) { return c.name; });
        if (fmt === 'csv') { return { ok: true, filename: name + '.csv', mime: 'text/csv', content: csvOf(cols, rows) }; }
        if (fmt === 'json') { return { ok: true, filename: name + '.json', mime: 'application/json', content: JSON.stringify(rows, null, 2) }; }
        const out = ['-- ' + name, '-- ' + new Date().toISOString()];
        if (o.structure !== false) { out.push('DROP TABLE IF EXISTS ' + quote(name) + ';', ddlOf(name) + ';'); }
        if (o.data !== false) { out.push(insertStatements(name, rows).join('\n')); }
        return { ok: true, filename: name + '.sql', mime: 'application/sql', content: out.join('\n') + '\n' };
    }

    function exportSql() {
        const tables = all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name");
        const out = ['-- T3-Core database dump', '-- ' + new Date().toISOString(), 'PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;'];
        tables.forEach(function (t) {
            out.push('', 'DROP TABLE IF EXISTS ' + quote(t.name) + ';');
            out.push(ddlOf(t.name) + ';');
            out.push(insertStatements(t.name, all('SELECT * FROM ' + quote(t.name))).join('\n'));
        });
        out.push('', 'COMMIT;', 'PRAGMA foreign_keys=ON;');
        return { ok: true, filename: 't3cad-' + new Date().toISOString().slice(0, 10) + '.sql', mime: 'application/sql', content: out.join('\n') + '\n' };
    }

    function exportJson() {
        const tables = all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
        const obj = {};
        tables.forEach(function (t) { obj[t.name] = all('SELECT * FROM ' + quote(t.name)); });
        return { ok: true, filename: 't3cad-' + new Date().toISOString().slice(0, 10) + '.json', mime: 'application/json', content: JSON.stringify(obj, null, 2) };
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

    function importJson(table, text, mode) {
        if (!tableExists(table)) { return { error: 'Unknown table' }; }
        let arr;
        try { arr = JSON.parse(String(text || '')); } catch (err) { return { error: 'Invalid JSON' }; }
        if (!Array.isArray(arr) && arr && Array.isArray(arr.rows)) { arr = arr.rows; }
        if (!Array.isArray(arr)) { return { error: 'JSON must be an array of row objects' }; }
        const cols = columns(table).map(function (c) { return c.name; });
        if (String(mode || '') === 'replace') { exec('DELETE FROM ' + quote(table)); }
        let inserted = 0;
        arr.forEach(function (obj) {
            if (!obj || typeof obj !== 'object') { return; }
            const values = {};
            cols.forEach(function (c) {
                if (!Object.prototype.hasOwnProperty.call(obj, c)) { return; }
                const v = obj[c];
                values[c] = (v && typeof v === 'object') ? JSON.stringify(v) : v;
            });
            if (insertRow(table, values).error) { return; }
            inserted++;
        });
        return { ok: true, inserted: inserted, total: arr.length };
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

    // ---------- 结构与维护（数据库管理页扩展） ----------

    function validIdent(name) { return /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '').trim()); }

    function ddlOf(name) {
        const row = get('SELECT sql FROM sqlite_master WHERE name=?', [name]);
        return row && row.sql ? row.sql : '';
    }

    function fileSize() { try { return fs.statSync(filePath).size; } catch (err) { return 0; } }

    // 单表占用字节：优先 dbstat 虚表，不可用时返回 null（由界面显示为 n/a）
    function tableSize(name) {
        try {
            const r = get('SELECT SUM(pgsize) AS s FROM dbstat WHERE name=?', [name]);
            if (r && r.s != null) { return r.s; }
        } catch (err) { /* dbstat 不可用 */ }
        return null;
    }

    function indexInfo(name) {
        return all('PRAGMA index_list(' + quote(name) + ')').map(function (ix) {
            const fields = all('PRAGMA index_info(' + quote(ix.name) + ')');
            return {
                name: ix.name,
                unique: !!ix.unique,
                origin: ix.origin || 'c',
                partial: !!ix.partial,
                columns: fields.map(function (f) { return f.name; }),
                sql: ddlOf(ix.name)
            };
        });
    }

    // 重建表结构（改列名/类型/约束）：建临时表 -> 迁移数据 -> 替换 -> 重建自建索引
    function rebuildTable(table, defs, renames) {
        const tmp = '__tmp_' + Math.random().toString(36).slice(2, 8);
        const oldCols = columns(table).map(function (c) { return c.name; });
        const keepIdx = indexInfo(table).filter(function (ix) { return ix.origin === 'c'; });
        const parts = defs.map(function (d) {
            let s = quote(d.name);
            if (d.type && /^[A-Za-z0-9() ,']+$/.test(String(d.type))) { s += ' ' + d.type; }
            if (d.notnull) { s += ' NOT NULL'; }
            if (d.dflt !== null && d.dflt !== undefined && d.dflt !== '') { s += ' DEFAULT ' + d.dflt; }
            if (d.pk) { s += ' PRIMARY KEY'; }
            return s;
        });
        exec('CREATE TABLE ' + quote(tmp) + ' (' + parts.join(', ') + ')');
        const newNames = defs.map(function (d) { return d.name; });
        const rev = {};
        Object.keys(renames || {}).forEach(function (oldName) { rev[renames[oldName]] = oldName; });
        const pairs = defs.map(function (d) { return { target: d.name, source: rev[d.name] || d.name }; })
            .filter(function (x) { return oldCols.indexOf(x.source) >= 0; });
        if (pairs.length) {
            exec('INSERT INTO ' + quote(tmp) + ' (' + pairs.map(function (x) { return quote(x.target); }).join(', ') + ') SELECT ' + pairs.map(function (x) { return quote(x.source); }).join(', ') + ' FROM ' + quote(table));
        }
        exec('DROP TABLE ' + quote(table));
        exec('ALTER TABLE ' + quote(tmp) + ' RENAME TO ' + quote(table));
        keepIdx.forEach(function (ix) {
            const cols = ix.columns.map(function (c) { return (renames && renames[c]) || c; }).filter(function (c) { return newNames.indexOf(c) >= 0; });
            if (!cols.length) { return; }
            try {
                exec('CREATE ' + (ix.unique ? 'UNIQUE ' : '') + 'INDEX ' + quote(ix.name) + ' ON ' + quote(table) + ' (' + cols.map(quote).join(', ') + ')');
            } catch (err) { /* 索引重建失败忽略 */ }
        });
    }

    function addColumn(table, def) {
        if (!tableExists(table)) { return { error: 'Unknown table' }; }
        const d = def || {};
        const name = String(d.name || '').trim();
        if (!validIdent(name)) { return { error: 'Invalid column name' }; }
        if (columns(table).some(function (c) { return c.name === name; })) { return { error: 'Column already exists' }; }
        let sql = 'ALTER TABLE ' + quote(table) + ' ADD COLUMN ' + quote(name);
        if (d.type && /^[A-Za-z0-9() ,']+$/.test(String(d.type))) { sql += ' ' + String(d.type); }
        if (d.notnull) { sql += ' NOT NULL'; }
        if (d.dflt !== null && d.dflt !== undefined && d.dflt !== '') { sql += ' DEFAULT ' + d.dflt; }
        try { exec(sql); return { ok: true }; } catch (err) { return { error: String(err && err.message || err) }; }
    }

    function dropColumn(table, name) {
        if (!tableExists(table)) { return { error: 'Unknown table' }; }
        if (!columns(table).some(function (c) { return c.name === name; })) { return { error: 'Unknown column' }; }
        if (primaryKeys(table).indexOf(name) >= 0) { return { error: 'Cannot drop a primary key column' }; }
        try { exec('ALTER TABLE ' + quote(table) + ' DROP COLUMN ' + quote(name)); return { ok: true }; }
        catch (err) { return { error: String(err && err.message || err) }; }
    }

    function renameColumn(table, from, to) {
        if (!tableExists(table)) { return { error: 'Unknown table' }; }
        if (!columns(table).some(function (c) { return c.name === from; })) { return { error: 'Unknown column' }; }
        if (!validIdent(to)) { return { error: 'Invalid column name' }; }
        if (columns(table).some(function (c) { return c.name === to; })) { return { error: 'Column already exists' }; }
        try { exec('ALTER TABLE ' + quote(table) + ' RENAME COLUMN ' + quote(from) + ' TO ' + quote(to)); return { ok: true }; }
        catch (err) { return { error: String(err && err.message || err) }; }
    }

    // 修改列：改名/改类型/改非空或默认值（通过重建表实现）
    function alterColumn(table, name, next) {
        if (!tableExists(table)) { return { error: 'Unknown table' }; }
        const info = tableInfo(table);
        if (!info) { return { error: 'Unknown table' }; }
        const n = next || {};
        const defs = [];
        const renames = {};
        for (let i = 0; i < info.columns.length; i++) {
            const c = info.columns[i];
            if (c.name !== name) { defs.push({ name: c.name, type: c.type, notnull: c.notnull, dflt: c.dflt, pk: c.pk }); continue; }
            const nn = String(n.name || c.name).trim();
            if (!validIdent(nn)) { return { error: 'Invalid column name' }; }
            if (nn !== c.name && info.columns.some(function (x) { return x.name === nn; })) { return { error: 'Column already exists' }; }
            if (nn !== c.name) { renames[c.name] = nn; }
            defs.push({ name: nn, type: (n.type == null ? c.type : String(n.type)), notnull: (n.notnull == null ? c.notnull : !!n.notnull), dflt: (n.dflt === undefined ? c.dflt : n.dflt), pk: c.pk });
        }
        try { rebuildTable(table, defs, renames); return { ok: true }; }
        catch (err) { return { error: String(err && err.message || err) }; }
    }

    function renameTable(from, to) {
        if (!tableExists(from)) { return { error: 'Unknown table' }; }
        if (!validIdent(to)) { return { error: 'Invalid table name' }; }
        if (tableExists(to)) { return { error: 'Table already exists' }; }
        try { exec('ALTER TABLE ' + quote(from) + ' RENAME TO ' + quote(to)); return { ok: true }; }
        catch (err) { return { error: String(err && err.message || err) }; }
    }

    function copyTable(src, dst, opts) {
        if (!tableExists(src)) { return { error: 'Unknown table' }; }
        if (!validIdent(dst)) { return { error: 'Invalid table name' }; }
        if (tableExists(dst)) { return { error: 'Table already exists' }; }
        const srcSql = ddlOf(src);
        const body = srcSql.slice(srcSql.indexOf('('));
        if (!body) { return { error: 'Cannot read source structure' }; }
        const o = opts || {};
        try {
            exec('CREATE TABLE ' + quote(dst) + ' ' + body);
            if (o.data !== false) { exec('INSERT INTO ' + quote(dst) + ' SELECT * FROM ' + quote(src)); }
            return { ok: true };
        } catch (err) { return { error: String(err && err.message || err) }; }
    }

    function createIndex(table, opts) {
        if (!tableExists(table)) { return { error: 'Unknown table' }; }
        const o = opts || {};
        const name = String(o.name || '').trim();
        if (!validIdent(name)) { return { error: 'Invalid index name' }; }
        const cols = (o.columns || []).filter(validIdent);
        if (!cols.length) { return { error: 'No columns selected' }; }
        if (indexInfo(table).some(function (ix) { return ix.name === name; })) { return { error: 'Index already exists' }; }
        const sql = 'CREATE ' + (o.unique ? 'UNIQUE ' : '') + 'INDEX ' + quote(name) + ' ON ' + quote(table) + ' (' + cols.map(quote).join(', ') + ')';
        try { exec(sql); return { ok: true }; } catch (err) { return { error: String(err && err.message || err) }; }
    }

    function dropIndex(name) {
        if (!get("SELECT name FROM sqlite_master WHERE type='index' AND name=?", [name])) { return { error: 'Unknown index' }; }
        try { exec('DROP INDEX ' + quote(name)); return { ok: true }; } catch (err) { return { error: String(err && err.message || err) }; }
    }

    function vacuum() {
        try { exec('VACUUM'); return { ok: true, size: fileSize() }; } catch (err) { return { error: String(err && err.message || err) }; }
    }

    function explainQuery(sql) {
        const s = stripSql(sql);
        if (!s) { return { error: 'Empty query' }; }
        try {
            const rows = all('EXPLAIN QUERY PLAN ' + s);
            return { columns: rows.length ? Object.keys(rows[0]) : [], rows: rows, rowCount: rows.length, read: true };
        } catch (err) { return { error: String(err && err.message || err) }; }
    }

    // 全库搜索：对每张表的文本列做 LIKE 匹配，返回分组结果
    function searchDatabase(term, limitPerTable) {
        const t = String(term || '').trim();
        if (!t) { return { tables: [], total: 0 }; }
        const limit = Math.max(1, Math.min(200, Math.round(Number(limitPerTable) || 20)));
        const groups = [];
        let total = 0;
        listTables().filter(function (x) { return x.type === 'table'; }).forEach(function (tb) {
            const cols = columns(tb.name).map(function (c) { return c.name; }).filter(function (c) { return c !== 'pos'; });
            if (!cols.length) { return; }
            const where = cols.map(function (c) { return quote(c) + ' LIKE ?'; }).join(' OR ');
            const params = cols.map(function () { return '%' + t + '%'; });
            try {
                const n = (get('SELECT COUNT(*) AS n FROM ' + quote(tb.name) + ' WHERE ' + where, params) || {}).n || 0;
                if (!n) { return; }
                groups.push({ table: tb.name, matches: n, columns: cols, rows: all('SELECT * FROM ' + quote(tb.name) + ' WHERE ' + where + ' LIMIT ' + limit, params) });
                total += n;
            } catch (err) { /* 跳过无法搜索的表 */ }
        });
        return { tables: groups, total: total };
    }

    function overview() {
        let version = null, pageSize = null, pageCount = null, journal = null;
        try { version = (get('SELECT sqlite_version() AS v') || {}).v; } catch (err) { /* 忽略 */ }
        try { pageSize = (get('PRAGMA page_size') || {}).page_size; } catch (err) { /* 忽略 */ }
        try { pageCount = (get('PRAGMA page_count') || {}).page_count; } catch (err) { /* 忽略 */ }
        try { journal = (get('PRAGMA journal_mode') || {}).journal_mode; } catch (err) { /* 忽略 */ }
        const tables = listTables();
        return {
            available: !!DatabaseSync,
            engine: 'node:sqlite',
            name: path.basename(filePath),
            path: filePath,
            version: version,
            encoding: 'UTF-8',
            pageSize: pageSize,
            pageCount: pageCount,
            journal: journal,
            size: fileSize(),
            tables: tables.length,
            rows: tables.reduce(function (a, t) { return a + (t.rows || 0); }, 0)
        };
    }

    function status() {
        let tables = 0, rows = 0, version = null;
        try { const list = listTables(); tables = list.length; rows = list.reduce(function (a, t) { return a + (t.rows || 0); }, 0); } catch (err) { /* 忽略 */ }
        try { version = (get('SELECT sqlite_version() AS v') || {}).v; } catch (err) { /* 忽略 */ }
        return {
            available: !!DatabaseSync,
            engine: 'node:sqlite',
            name: path.basename(filePath),
            path: filePath,
            version: version,
            size: fileSize(),
            tables: tables,
            rows: rows,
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
        overview: overview,
        searchDatabase: searchDatabase,
        explainQuery: explainQuery,
        renameTable: renameTable,
        copyTable: copyTable,
        vacuum: vacuum,
        addColumn: addColumn,
        dropColumn: dropColumn,
        renameColumn: renameColumn,
        alterColumn: alterColumn,
        createIndex: createIndex,
        dropIndex: dropIndex,
        exportTable: exportTable,
        exportJson: exportJson,
        importJson: importJson,
        close: function () { if (api) { try { api.close(); } catch (err) { /* 忽略 */ } } api = null; }
    };
    return db;
};
