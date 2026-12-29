// 数据库管理面板：参考 phpMyAdmin 的两栏结构（左侧表清单 + 右侧浏览/结构/SQL 控制台）
// 数据来自 /api/db/* 接口（管理员会话 + system 权限），支持增删改、原始 SQL 与导入导出
import { el, btn, input, textarea, select, confirmDialog } from './controls.js';
import { iconSvg } from './icons.js';

const PAGE_SIZES = [25, 50, 100, 200];

function cellText(value, max) {
    if (value === null || value === undefined) { return 'NULL'; }
    const s = String(value);
    const limit = max || 160;
    return s.length > limit ? s.slice(0, limit) + '…' : s;
}

function download(name, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = el('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
}

// 多字段弹窗（新增表 / 导入等），返回字段值对象或 null
function dbDialog(ctx, opts) {
    const o = opts || {};
    return new Promise(function (resolve) {
        const prevFocus = document.activeElement;
        const overlay = el('div', 'db-overlay');
        const card = el('div', 'db-dialog');
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'true');
        card.appendChild(el('h2', 'db-dialog-title', o.title || ''));
        if (o.desc) { card.appendChild(el('p', 'db-dialog-desc', o.desc)); }
        const controls = {};
        const fieldsBox = el('div', 'db-dialog-fields');
        (o.fields || []).forEach(function (f) {
            const wrap = el('label', 'db-field');
            wrap.appendChild(el('span', 'db-field-label', f.label));
            let control;
            if (f.type === 'textarea') { control = textarea(f.key, f.value || '', { rows: 5, placeholder: f.placeholder }); }
            else if (f.type === 'select') { control = select(f.key, f.value, f.options || []); }
            else { control = input({ name: f.key, value: f.value || '', placeholder: f.placeholder }); }
            if (f.mono) { control.classList.add('mono'); }
            controls[f.key] = control;
            wrap.appendChild(control);
            if (f.hint) { wrap.appendChild(el('span', 'db-field-hint', f.hint)); }
            fieldsBox.appendChild(wrap);
        });
        card.appendChild(fieldsBox);
        const actions = el('div', 'db-dialog-actions');
        const cancel = btn('Cancel', 'btn-ghost');
        const okBtn = btn(o.confirmLabel || 'Confirm', o.danger ? 'btn-danger' : 'btn-primary');
        actions.appendChild(cancel);
        actions.appendChild(okBtn);
        card.appendChild(actions);
        overlay.appendChild(card);
        document.body.appendChild(overlay);

        function close(value) {
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            if (prevFocus && prevFocus.focus) { prevFocus.focus(); }
            resolve(value);
        }
        function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(null); } }
        function collect() {
            const out = {};
            Object.keys(controls).forEach(function (k) {
                const c = controls[k];
                out[k] = c.value;
            });
            return out;
        }
        cancel.addEventListener('click', function () { close(null); });
        okBtn.addEventListener('click', function () { close(collect()); });
        overlay.addEventListener('click', function (e) { if (e.target === overlay) { close(null); } });
        document.addEventListener('keydown', onKey, true);
        setTimeout(function () { const first = Object.keys(controls)[0]; if (first && controls[first].focus) { controls[first].focus(); } }, 30);
    });
}

export function renderDbPanel(ctx) {
    const st = {
        table: null,
        view: 'browse',
        page: 1,
        pageSize: 50,
        sort: '',
        dir: 'asc',
        search: '',
        tables: [],
        status: null,
        info: null,
        editor: null          // { mode:'insert'|'edit', row: {...} }
    };

    const root = el('div', 'panel db-panel');

    // 返回按钮（与其它面板一致）
    const back = el('button', 'panel-back');
    back.type = 'button';
    back.innerHTML = iconSvg('arrow-left', 14) + '<span>System</span>';
    back.addEventListener('click', ctx.goList);
    root.appendChild(back);

    const head = el('header', 'panel-head');
    const titles = el('div', 'panel-titles');
    const hrow = el('div', 'panel-title-row');
    const iconBox = el('span', 'panel-icon');
    iconBox.innerHTML = iconSvg('layers', 20);
    hrow.appendChild(iconBox);
    hrow.appendChild(el('h1', 'panel-title', 'Database'));
    titles.appendChild(hrow);
    titles.appendChild(el('p', 'panel-desc', 'Browse and manage the SQLite database that stores community records, accounts and citizens.'));
    head.appendChild(titles);
    const actions = el('div', 'panel-actions');
    const engineBadge = el('span', 'db-engine', '');
    actions.appendChild(engineBadge);
    const refreshBtn = btn('Refresh', 'btn-ghost', 'refresh');
    refreshBtn.addEventListener('click', function () { refresh(true); });
    actions.appendChild(refreshBtn);
    const exportBtn = btn('Export SQL', 'btn-ghost', 'download');
    exportBtn.addEventListener('click', exportSql);
    actions.appendChild(exportBtn);
    const importBtn = btn('Import', 'btn-ghost', 'upload');
    importBtn.addEventListener('click', importData);
    actions.appendChild(importBtn);
    const newBtn = btn('New table', 'btn-ghost', 'plus');
    newBtn.addEventListener('click', newTable);
    actions.appendChild(newBtn);
    head.appendChild(actions);
    root.appendChild(head);

    const body = el('div', 'db-body');
    const side = el('aside', 'db-side');
    const sideHead = el('div', 'db-side-head');
    sideHead.appendChild(el('span', null, 'Tables'));
    const sideCount = el('span', 'db-count', '');
    sideHead.appendChild(sideCount);
    side.appendChild(sideHead);
    const listBox = el('ul', 'db-list');
    side.appendChild(listBox);
    const sideFoot = el('div', 'db-side-foot');
    const sqlEntry = el('button', 'db-side-action');
    sqlEntry.type = 'button';
    sqlEntry.innerHTML = iconSvg('settings', 15) + '<span>SQL console</span>';
    sqlEntry.addEventListener('click', function () { st.view = 'sql'; st.table = st.table; renderView(); renderSide(); });
    sideFoot.appendChild(sqlEntry);
    side.appendChild(sideFoot);
    body.appendChild(side);

    const main = el('section', 'db-main');
    body.appendChild(main);
    root.appendChild(body);

    // ---- 接口调用 ----
    async function call(action, opts) {
        const o = opts || {};
        let url = '/api/db/' + action;
        if (o.query) {
            const qs = new URLSearchParams(o.query).toString();
            if (qs) { url += '?' + qs; }
        }
        const init = { method: o.body ? 'POST' : 'GET', credentials: 'same-origin', headers: {} };
        if (o.body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(o.body); }
        const res = await fetch(url, init);
        let data = null;
        try { data = await res.json(); } catch (err) { data = null; }
        if (!res.ok) { throw new Error((data && data.error) || ('Request failed (' + res.status + ')')); }
        return data;
    }

    function loadTables() {
        return call('tables').then(function (res) {
            st.tables = res.tables || [];
            st.status = res.status || null;
        });
    }

    function loadRows() {
        return call('rows', { query: { table: st.table, page: st.page, pageSize: st.pageSize, sort: st.sort, dir: st.dir, search: st.search } }).then(function (res) {
            if (res.error) { throw new Error(res.error); }
            return res;
        });
    }

    function loadStructure() {
        return call('structure', { query: { table: st.table } }).then(function (res) {
            if (res.error) { throw new Error(res.error); }
            return res;
        });
    }

    async function refresh(showToast) {
        try {
            await loadTables();
            updateEngine();
            renderSide();
            if (st.view === 'sql') { renderView(); return; }
            if (st.table) { await renderView(); } else { renderEmpty(showToast); }
        } catch (err) {
            ctx.toast(err.message || 'Failed to load database', 'error');
        }
    }

    function updateEngine() {
        const s = st.status || {};
        if (!s.available) {
            engineBadge.textContent = 'engine unavailable';
            engineBadge.classList.add('is-error');
            return;
        }
        const kb = (Number(s.size || 0) / 1024).toFixed(1);
        engineBadge.classList.remove('is-error');
        engineBadge.innerHTML = '<b>' + (s.engine || 'sqlite') + '</b><span>' + kb + ' KB · ' + (s.tables || 0) + ' tables</span>';
    }

    // ---- 左侧表清单 ----
    function renderSide() {
        sideCount.textContent = String((st.tables || []).length);
        listBox.innerHTML = '';
        if (!st.tables.length) {
            listBox.appendChild(el('li', 'db-list-empty', 'No tables yet.'));
            return;
        }
        st.tables.forEach(function (t) {
            const li = el('li');
            const b = el('button', 'db-list-item' + (st.table === t.name && st.view !== 'sql' ? ' is-active' : ''));
            b.type = 'button';
            const label = el('span', 'db-list-name', t.name);
            label.innerHTML = iconSvg('list', 13) + '<span>' + t.name + '</span>';
            const count = el('span', 'db-list-count', String(t.rows));
            b.appendChild(label);
            b.appendChild(count);
            b.addEventListener('click', function () {
                st.table = t.name;
                st.view = 'browse';
                st.page = 1; st.sort = ''; st.dir = 'asc'; st.search = '';
                st.editor = null;
                renderSide();
                renderView();
            });
            li.appendChild(b);
            listBox.appendChild(li);
        });
    }

    function renderEmpty(showToast) {
        main.innerHTML = '';
        const empty = el('div', 'db-empty');
        empty.appendChild(el('h2', 'db-empty-title', 'Choose a table'));
        empty.appendChild(el('p', 'db-empty-text', 'Pick a table on the left to browse its rows, view its structure, or run SQL from the console.'));
        main.appendChild(empty);
        if (showToast) { ctx.toast('Database refreshed'); }
    }

    // ---- 视图分发 ----
    async function renderView() {
        try {
            if (st.view === 'sql') { return renderSql(); }
            if (!st.table) { return renderEmpty(false); }
            if (st.view === 'structure') {
                st.info = await loadStructure();
                return renderStructure();
            }
            const res = await loadRows();
            return renderBrowse(res);
        } catch (err) {
            ctx.toast(err.message || 'Failed to load', 'error');
        }
    }

    // ---- 浏览视图 ----
    function renderBrowse(res) {
        main.innerHTML = '';
        main.appendChild(viewTabs('browse'));

        const bar = el('div', 'db-bar');
        const search = input({ placeholder: 'Search this table…', value: st.search });
        search.style.flex = '1';
        search.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { st.search = search.value.trim(); st.page = 1; renderView(); }
        });
        const searchBtn = btn('Search', 'btn-ghost', 'search');
        searchBtn.addEventListener('click', function () { st.search = search.value.trim(); st.page = 1; renderView(); });
        if (st.search) {
            const clear = btn('Clear', 'btn-ghost', 'x');
            clear.addEventListener('click', function () { st.search = ''; st.page = 1; renderView(); });
            bar.appendChild(search);
            bar.appendChild(searchBtn);
            bar.appendChild(clear);
        } else {
            bar.appendChild(search);
            bar.appendChild(searchBtn);
        }
        const sizeSel = select('db_pagesize', st.pageSize, PAGE_SIZES.map(function (n) { return { value: String(n), label: n + ' / page' }; }));
        sizeSel.addEventListener('change', function () { st.pageSize = Number(sizeSel.value); st.page = 1; renderView(); });
        bar.appendChild(sizeSel);
        const addRow = btn('Insert row', 'btn-primary', 'plus');
        addRow.addEventListener('click', function () { st.editor = { mode: 'insert', row: {} }; renderView(); });
        bar.appendChild(addRow);
        main.appendChild(bar);

        if (st.editor) { main.appendChild(buildEditor(res.columns)); }

        const wrap = el('div', 'db-grid-wrap');
        const table = el('table', 'db-grid');
        const thead = el('thead');
        const hrowEl = el('tr');
        hrowEl.appendChild(el('th', 'db-th db-th-actions', ''));
        res.columns.forEach(function (c) {
            const th = el('th', 'db-th');
            const active = st.sort === c;
            th.classList.toggle('is-sorted', active);
            const inner = el('button', 'db-sort');
            inner.type = 'button';
            inner.innerHTML = '<span>' + c + '</span>' + (active ? iconSvg(st.dir === 'desc' ? 'arrow-down' : 'arrow-up', 12) : '');
            inner.addEventListener('click', function () {
                if (st.sort === c) { st.dir = st.dir === 'asc' ? 'desc' : 'asc'; }
                else { st.sort = c; st.dir = 'asc'; }
                renderView();
            });
            th.appendChild(inner);
            hrowEl.appendChild(th);
        });
        thead.appendChild(hrowEl);
        table.appendChild(thead);

        const tbody = el('tbody');
        if (!res.rows.length) {
            const r = el('tr');
            const td = el('td', 'db-empty-cell', st.search ? 'No rows match the search.' : 'This table has no rows.');
            td.colSpan = res.columns.length + 1;
            r.appendChild(td);
            tbody.appendChild(r);
        }
        res.rows.forEach(function (row) {
            const r = el('tr');
            const act = el('td', 'db-td db-td-actions');
            const edit = el('button', 'db-icon-btn');
            edit.type = 'button'; edit.title = 'Edit row'; edit.innerHTML = iconSvg('edit', 14);
            edit.addEventListener('click', function () { st.editor = { mode: 'edit', row: row }; renderView(); });
            const del = el('button', 'db-icon-btn is-danger');
            del.type = 'button'; del.title = 'Delete row'; del.innerHTML = iconSvg('trash', 14);
            del.addEventListener('click', function () { deleteRow(row); });
            act.appendChild(edit);
            act.appendChild(del);
            r.appendChild(act);
            res.columns.forEach(function (c) {
                const v = row[c];
                const td = el('td', 'db-td');
                if (v === null || v === undefined) { td.classList.add('is-null'); td.textContent = 'NULL'; }
                else { td.textContent = cellText(v); td.title = String(v); }
                r.appendChild(td);
            });
            tbody.appendChild(r);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        main.appendChild(wrap);

        // 分页
        const totalPages = Math.max(1, Math.ceil(res.total / res.pageSize));
        const pager = el('div', 'db-pager');
        const prev = btn('Prev', 'btn-ghost');
        prev.disabled = res.page <= 1;
        prev.addEventListener('click', function () { st.page = Math.max(1, res.page - 1); renderView(); });
        const next = btn('Next', 'btn-ghost');
        next.disabled = res.page >= totalPages;
        next.addEventListener('click', function () { st.page = Math.min(totalPages, res.page + 1); renderView(); });
        const label = el('span', 'db-page-label', 'Page ' + res.page + ' of ' + totalPages + ' · ' + res.total + ' rows');
        pager.appendChild(prev);
        pager.appendChild(label);
        pager.appendChild(next);
        main.appendChild(pager);
    }

    function buildEditor(columns) {
        const ed = st.editor;
        const box = el('div', 'db-editor');
        box.appendChild(el('h3', 'db-editor-title', ed.mode === 'insert' ? 'Insert row' : 'Edit row'));
        const grid = el('div', 'db-editor-grid');
        const fields = {};
        columns.forEach(function (c) {
            if (c === 'pos') { return; }
            const f = el('label', 'db-field');
            f.appendChild(el('span', 'db-field-label', c));
            const val = ed.mode === 'edit' ? ed.row[c] : '';
            const control = input({ name: c, value: val === null || val === undefined ? '' : String(val) });
            control.classList.add('mono');
            fields[c] = control;
            f.appendChild(control);
            grid.appendChild(f);
        });
        box.appendChild(grid);
        const actionsBar = el('div', 'db-editor-actions');
        const cancel = btn('Cancel', 'btn-ghost');
        cancel.addEventListener('click', function () { st.editor = null; renderView(); });
        const save = btn(ed.mode === 'insert' ? 'Insert' : 'Save', 'btn-primary', 'check');
        save.addEventListener('click', async function () {
            const values = {};
            Object.keys(fields).forEach(function (k) {
                let v = fields[k].value;
                const orig = ed.mode === 'edit' ? ed.row[k] : undefined;
                // 保留数字字段的类型：原值为数字且新值仍为数字时按数值写入
                if (typeof orig === 'number' && v !== '' && Number.isFinite(Number(v))) { v = Number(v); }
                values[k] = v;
            });
            try {
                if (ed.mode === 'insert') { await call('insert', { body: { table: st.table, values: values } }); }
                else { await call('update', { body: { table: st.table, key: ed.row, values: values } }); }
                st.editor = null;
                ctx.toast(ed.mode === 'insert' ? 'Row inserted' : 'Row updated');
                await refresh(false);
            } catch (err) { ctx.toast(err.message || 'Save failed', 'error'); }
        });
        actionsBar.appendChild(cancel);
        actionsBar.appendChild(save);
        box.appendChild(actionsBar);
        return box;
    }

    async function deleteRow(row) {
        const ok = await confirmDialog({
            title: 'Delete row?',
            desc: 'This row will be permanently removed from "' + st.table + '".',
            confirmLabel: 'Delete row',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('delete', { body: { table: st.table, keys: [row] } });
            ctx.toast('Row deleted');
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Delete failed', 'error'); }
    }

    // ---- 结构视图 ----
    function viewTabs(current) {
        const tabs = el('div', 'db-tabs');
        [['browse', 'Browse'], ['structure', 'Structure']].forEach(function (pair) {
            const t = el('button', 'db-tab' + (current === pair[0] ? ' is-active' : ''));
            t.type = 'button';
            t.textContent = pair[1];
            t.addEventListener('click', function () {
                if (st.view === pair[0]) { return; }
                st.view = pair[0]; st.editor = null; renderView();
            });
            tabs.appendChild(t);
        });
        const crumb = el('span', 'db-crumb');
        crumb.textContent = st.table;
        tabs.insertBefore(crumb, tabs.firstChild);
        return tabs;
    }

    function renderStructure() {
        main.innerHTML = '';
        main.appendChild(viewTabs('structure'));
        const info = st.info || { columns: [], indexes: [], rows: 0, sql: '' };

        const meta = el('div', 'db-bar');
        meta.appendChild(el('span', 'db-meta', info.rows + ' rows · ' + info.columns.length + ' columns'));
        const dropBtn = btn('Drop table', 'btn-danger', 'trash');
        dropBtn.addEventListener('click', function () { dropTable(); });
        meta.appendChild(dropBtn);
        const truncBtn = btn('Empty table', 'btn-ghost', 'x');
        truncBtn.addEventListener('click', function () { truncate(); });
        meta.appendChild(truncBtn);
        main.appendChild(meta);

        const wrap = el('div', 'db-grid-wrap');
        const table = el('table', 'db-grid db-structure');
        const thead = el('thead');
        const hr = el('tr');
        ['#', 'Column', 'Type', 'Null', 'Key', 'Default'].forEach(function (h) { hr.appendChild(el('th', 'db-th', h)); });
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        info.columns.forEach(function (c, i) {
            const r = el('tr');
            r.appendChild(el('td', 'db-td db-td-num', String(i + 1)));
            const nameCell = el('td', 'db-td');
            nameCell.innerHTML = '<b class="mono">' + c.name + '</b>';
            r.appendChild(nameCell);
            r.appendChild(el('td', 'db-td mono', c.type || '—'));
            r.appendChild(el('td', 'db-td', c.notnull ? 'NO' : 'YES'));
            r.appendChild(el('td', 'db-td', c.pk ? 'PRI' : ''));
            r.appendChild(el('td', 'db-td mono', c.dflt === null || c.dflt === undefined ? '—' : String(c.dflt)));
            tbody.appendChild(r);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        main.appendChild(wrap);

        if (info.indexes && info.indexes.length) {
            main.appendChild(el('h3', 'db-subtitle', 'Indexes'));
            const iw = el('div', 'db-grid-wrap');
            const it = el('table', 'db-grid');
            const ith = el('thead');
            const ihr = el('tr');
            ['Name', 'Unique', 'Columns'].forEach(function (h) { ihr.appendChild(el('th', 'db-th', h)); });
            ith.appendChild(ihr); it.appendChild(ith);
            const itb = el('tbody');
            info.indexes.forEach(function (ix) {
                const r = el('tr');
                r.appendChild(el('td', 'db-td mono', ix.name));
                r.appendChild(el('td', 'db-td', ix.unique ? 'YES' : 'NO'));
                r.appendChild(el('td', 'db-td mono', ix.columns.join(', ')));
                itb.appendChild(r);
            });
            it.appendChild(itb); iw.appendChild(it); main.appendChild(iw);
        }

        if (info.sql) {
            main.appendChild(el('h3', 'db-subtitle', 'Statement'));
            const code = el('pre', 'db-sql-view', info.sql);
            main.appendChild(code);
        }
    }

    // ---- SQL 控制台 ----
    function renderSql() {
        main.innerHTML = '';
        const tabs = el('div', 'db-tabs');
        const crumb = el('span', 'db-crumb', 'SQL console');
        tabs.appendChild(crumb);
        main.appendChild(tabs);

        const box = el('div', 'db-sql-box');
        const ta = textarea('db_sql', st.sqlText || (st.table ? 'SELECT * FROM "' + st.table + '" LIMIT 50;' : "SELECT name FROM sqlite_master WHERE type='table';"), { rows: 6, placeholder: 'SELECT * FROM tenCodes LIMIT 20;' });
        ta.classList.add('mono');
        box.appendChild(ta);
        const bar = el('div', 'db-sql-bar');
        const run = btn('Run query', 'btn-primary', 'play');
        const clear = btn('Clear', 'btn-ghost', 'x');
        bar.appendChild(run); bar.appendChild(clear);
        bar.appendChild(el('span', 'db-field-hint', 'Statements ending in results show a grid; DDL/DML runs directly.'));
        box.appendChild(bar);
        main.appendChild(box);

        const resultBox = el('div', 'db-sql-result');
        main.appendChild(resultBox);

        clear.addEventListener('click', function () { ta.value = ''; resultBox.innerHTML = ''; ta.focus(); });
        run.addEventListener('click', async function () {
            st.sqlText = ta.value;
            run.disabled = true;
            const label = run.querySelector('span');
            const old = label ? label.textContent : '';
            if (label) { label.textContent = 'Running…'; }
            try {
                const res = await call('query', { body: { sql: ta.value } });
                resultBox.innerHTML = '';
                if (res.error) { resultBox.appendChild(el('div', 'db-sql-error', res.error)); }
                else if (res.read) {
                    resultBox.appendChild(el('div', 'db-meta', res.rowCount + ' row' + (res.rowCount === 1 ? '' : 's')));
                    resultBox.appendChild(buildResultGrid(res.columns, res.rows));
                } else {
                    resultBox.appendChild(el('div', 'db-sql-ok', 'Statement executed.'));
                }
                await loadTables(); renderSide(); updateEngine();
            } catch (err) {
                resultBox.innerHTML = '';
                resultBox.appendChild(el('div', 'db-sql-error', err.message || 'Query failed'));
            } finally {
                run.disabled = false;
                if (label) { label.textContent = old || 'Run query'; }
            }
        });
    }

    function buildResultGrid(columns, rows) {
        const wrap = el('div', 'db-grid-wrap');
        const table = el('table', 'db-grid');
        const thead = el('thead');
        const hr = el('tr');
        (columns || []).forEach(function (c) { hr.appendChild(el('th', 'db-th', c)); });
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        (rows || []).forEach(function (row) {
            const r = el('tr');
            (columns || []).forEach(function (c) {
                const v = row[c];
                const td = el('td', 'db-td');
                if (v === null || v === undefined) { td.classList.add('is-null'); td.textContent = 'NULL'; }
                else { td.textContent = cellText(v); td.title = String(v); }
                r.appendChild(td);
            });
            tbody.appendChild(r);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        return wrap;
    }

    // ---- 工具栏动作 ----
    async function exportSql() {
        try {
            const res = await call('export', { query: { sql: '1' } });
            download(res.filename, res.content, 'application/sql');
            ctx.toast('SQL dump exported');
        } catch (err) { ctx.toast(err.message || 'Export failed', 'error'); }
    }

    async function importData() {
        const options = st.tables.map(function (t) { return { value: t.name, label: t.name }; });
        const res = await dbDialog(ctx, {
            title: 'Import data',
            desc: 'Run a SQL script, or load CSV rows into a table.',
            fields: [
                { key: 'mode', label: 'Mode', type: 'select', value: 'csv', options: [{ value: 'csv', label: 'CSV into table' }, { value: 'sql', label: 'SQL script' }] },
                { key: 'table', label: 'Target table (CSV)', type: 'select', value: st.table || (options[0] && options[0].value) || '', options: options },
                { key: 'replace', label: 'CSV mode', type: 'select', value: 'append', options: [{ value: 'append', label: 'Append rows' }, { value: 'replace', label: 'Replace existing rows' }] },
                { key: 'content', label: 'Content', type: 'textarea', placeholder: 'Paste CSV (with header row) or a SQL script…', mono: true }
            ],
            confirmLabel: 'Import'
        });
        if (!res) { return; }
        try {
            if (res.mode === 'sql') {
                await call('import/sql', { body: { sql: res.content } });
                ctx.toast('SQL script executed');
            } else {
                const r = await call('import/csv', { body: { table: res.table, mode: res.replace, content: res.content } });
                ctx.toast('Imported ' + r.inserted + ' row(s)');
            }
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Import failed', 'error'); }
    }

    async function newTable() {
        const res = await dbDialog(ctx, {
            title: 'Create table',
            desc: 'Define columns using SQLite syntax, one definition list without semicolons.',
            fields: [
                { key: 'name', label: 'Table name', placeholder: 'e.g. notes' },
                { key: 'columns', label: 'Columns', type: 'textarea', placeholder: 'id TEXT PRIMARY KEY, title TEXT, body TEXT, createdAt INTEGER', mono: true }
            ],
            confirmLabel: 'Create table'
        });
        if (!res) { return; }
        try {
            await call('tables/create', { body: { name: res.name, columns: res.columns } });
            ctx.toast('Table created');
            st.table = res.name;
            st.view = 'browse';
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Create failed', 'error'); }
    }

    async function dropTable() {
        const ok = await confirmDialog({
            title: 'Drop table "' + st.table + '"?',
            desc: 'The table and all of its rows will be permanently deleted. Community settings that live in this table may be recreated with defaults.',
            confirmLabel: 'Drop table',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('tables/drop', { body: { name: st.table } });
            ctx.toast('Table dropped');
            st.table = null; st.view = 'browse';
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Drop failed', 'error'); }
    }

    async function truncate() {
        const ok = await confirmDialog({
            title: 'Empty table "' + st.table + '"?',
            desc: 'All rows will be removed. The table structure stays intact.',
            confirmLabel: 'Empty table',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('tables/truncate', { body: { name: st.table } });
            ctx.toast('Table emptied');
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Failed', 'error'); }
    }

    // 初次加载
    (async function () {
        try {
            await loadTables();
            updateEngine();
            renderSide();
            if (st.table) { await renderView(); } else { renderEmpty(false); }
        } catch (err) {
            ctx.toast(err.message || 'Failed to load database', 'error');
            renderEmpty(false);
        }
    })();

    return root;
}
