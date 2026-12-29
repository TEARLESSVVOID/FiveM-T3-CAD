// 数据库管理面板：MySQL 工具（phpMyAdmin）风格的 SQLite 管理器
// 顶部服务器信息条 + 左侧表清单 + 多标签视图（浏览 / 结构 / SQL / 搜索 / 插入 / 导出 / 导入 / 操作）
// 数据来自 /api/db/* 接口（需管理员会话 + system 权限）
import { el, btn, input, textarea, select, confirmDialog } from './controls.js';
import { iconSvg } from './icons.js';

const PAGE_SIZES = [25, 50, 100, 250, 500];

function fmtBytes(n) {
    if (n === null || n === undefined) { return 'n/a'; }
    const v = Number(n);
    if (!isFinite(v) || v <= 0) { return '0 B'; }
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let x = v;
    while (x >= 1024 && i < units.length - 1) { x /= 1024; i += 1; }
    return (i === 0 ? Math.round(x) : (x >= 10 ? Math.round(x) : x.toFixed(1))) + ' ' + units[i];
}

function cellText(value, max) {
    if (value === null || value === undefined) { return 'NULL'; }
    const s = String(value);
    const limit = max || 200;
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

function rowKeyOf(row, pk) {
    if (pk && pk.length) { return JSON.stringify(pk.map(function (c) { return row[c]; })); }
    return JSON.stringify(row);
}

function keyOf(row, pk) {
    if (pk && pk.length) {
        const k = {};
        pk.forEach(function (c) { k[c] = row[c]; });
        return k;
    }
    return row;
}

function csvEscape(v) {
    if (v === null || v === undefined) { return ''; }
    const s = String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// 多字段弹窗（建表 / 改名 / 改列 / 复制等），返回字段值对象或 null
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
            if (f.type === 'textarea') { control = textarea(f.key, f.value || '', { rows: f.rows || 4, placeholder: f.placeholder }); }
            else if (f.type === 'select') { control = select(f.key, f.value, f.options || []); }
            else if (f.type === 'checkbox') {
                control = document.createElement('input');
                control.type = 'checkbox';
                control.className = 'dbx-checkbox';
                control.checked = !!f.value;
            } else {
                control = input({ name: f.key, value: f.value || '', placeholder: f.placeholder });
            }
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
                out[k] = (c.type === 'checkbox') ? c.checked : c.value;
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
        view: 'tables',
        page: 1, pageSize: 50, sort: '', dir: 'asc', search: '', column: '',
        tables: [], overview: null,
        info: null, infoTable: null,
        rowsData: null,
        selected: Object.create(null),
        inline: null, inlineInputs: null, prefill: null,
        tableFilter: '',
        sqlText: '', sqlHistory: [],
        searchTerm: '', searchScope: 'db'
    };

    const root = el('div', 'panel db-panel');

    // 返回按钮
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
    titles.appendChild(el('p', 'panel-desc', 'Browse, query, structure and maintain the SQLite database that stores community records, accounts and citizens.'));
    head.appendChild(titles);
    const actions = el('div', 'panel-actions');
    const refreshBtn = btn('Refresh', 'btn-ghost', 'refresh');
    refreshBtn.addEventListener('click', function () { refresh(true); });
    actions.appendChild(refreshBtn);
    const optimizeBtn = btn('Optimize', 'btn-ghost', 'zap');
    optimizeBtn.addEventListener('click', optimizeDb);
    actions.appendChild(optimizeBtn);
    const newBtn = btn('New table', 'btn-ghost', 'plus');
    newBtn.addEventListener('click', newTable);
    actions.appendChild(newBtn);
    head.appendChild(actions);
    root.appendChild(head);

    // 服务器信息条
    const topbar = el('div', 'dbx-topbar');
    root.appendChild(topbar);

    const body = el('div', 'db-body');
    const side = el('aside', 'db-side');
    const sideHead = el('div', 'db-side-head');
    sideHead.appendChild(el('span', null, 'Tables'));
    const sideCount = el('span', 'db-count', '');
    sideHead.appendChild(sideCount);
    side.appendChild(sideHead);
    const sideSearch = el('div', 'dbx-side-search');
    const filterInput = input({ placeholder: 'Filter tables…', value: st.tableFilter });
    filterInput.addEventListener('input', function () { st.tableFilter = filterInput.value.trim(); renderSide(); });
    sideSearch.appendChild(filterInput);
    side.appendChild(sideSearch);
    const listBox = el('ul', 'db-list');
    side.appendChild(listBox);
    const sideFoot = el('div', 'db-side-foot');
    const sqlEntry = el('button', 'db-side-action');
    sqlEntry.type = 'button';
    sqlEntry.innerHTML = iconSvg('settings', 15) + '<span>SQL console</span>';
    sqlEntry.addEventListener('click', function () { st.view = 'sql'; renderMain(); });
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

    function loadOverview() {
        return call('overview').then(function (res) {
            st.overview = res.overview || null;
            st.tables = res.tables || [];
        });
    }
    function loadRows() {
        return call('rows', {
            query: { table: st.table, page: st.page, pageSize: st.pageSize, sort: st.sort, dir: st.dir, search: st.search, column: st.column }
        }).then(function (res) { if (res.error) { throw new Error(res.error); } return res; });
    }
    function loadStructure() {
        return call('structure', { query: { table: st.table } }).then(function (res) { if (res.error) { throw new Error(res.error); } return res; });
    }
    async function ensureStructure() {
        if (st.info && st.infoTable === st.table) { return st.info; }
        st.info = await loadStructure();
        st.infoTable = st.table;
        return st.info;
    }
    async function refresh(showToast) {
        try {
            await loadOverview();
            updateTop();
            renderSide();
            await renderMain();
            if (showToast) { ctx.toast('Database refreshed'); }
        } catch (err) {
            ctx.toast(err.message || 'Failed to load database', 'error');
        }
    }

    // ---- 顶部信息条 ----
    function updateTop() {
        const o = st.overview || {};
        topbar.innerHTML = '';
        if (!o.available) { topbar.appendChild(el('span', 'dbx-topitem is-error', 'SQLite engine unavailable')); return; }
        function item(label, value, mono) {
            const it = el('div', 'dbx-topitem');
            it.appendChild(el('span', 'dbx-toplabel', label));
            it.appendChild(el('span', 'dbx-topvalue' + (mono ? ' mono' : ''), value));
            return it;
        }
        topbar.appendChild(item('Database', o.name || '(database)'));
        topbar.appendChild(item('Server', 'SQLite ' + (o.version || '?')));
        topbar.appendChild(item('Engine', o.engine || 'node:sqlite'));
        topbar.appendChild(item('Size', fmtBytes(o.size)));
        topbar.appendChild(item('Tables', String(o.tables || 0)));
        topbar.appendChild(item('Rows', String(o.rows || 0)));
        if (o.journal) { topbar.appendChild(item('Journal', String(o.journal))); }
    }

    // ---- 左侧表清单 ----
    function renderSide() {
        sideCount.textContent = String(st.tables.length);
        listBox.innerHTML = '';
        const f = st.tableFilter.toLowerCase();
        const items = st.tables.filter(function (t) { return !f || t.name.toLowerCase().indexOf(f) >= 0; });
        if (!items.length) {
            listBox.appendChild(el('li', 'db-list-empty', st.tables.length ? 'No matching tables.' : 'No tables yet.'));
            return;
        }
        items.forEach(function (t) {
            const li = el('li');
            const b = el('button', 'db-list-item' + (st.table === t.name ? ' is-active' : ''));
            b.type = 'button';
            const label = el('span', 'db-list-name');
            label.innerHTML = iconSvg(t.type === 'view' ? 'layers' : 'list', 13) + '<span>' + t.name + '</span>';
            b.appendChild(label);
            b.appendChild(el('span', 'db-list-count', String(t.rows)));
            b.addEventListener('click', function () { openTable(t.name); });
            li.appendChild(b);
            listBox.appendChild(li);
        });
    }

    function openTable(name) {
        st.table = name;
        st.view = 'browse';
        st.page = 1; st.sort = ''; st.dir = 'asc'; st.search = ''; st.column = '';
        st.selected = Object.create(null);
        st.inline = null;
        st.info = null; st.infoTable = null;
        renderSide();
        renderMain();
    }

    function clearTable() {
        st.table = null; st.view = 'tables';
        st.selected = Object.create(null); st.inline = null;
        renderSide();
        renderMain();
    }

    // ---- 标签栏 ----
    function renderTabs() {
        const tabs = el('div', 'db-tabs');
        const crumb = el('span', 'db-crumb');
        crumb.appendChild(el('span', null, st.table ? st.table : 'Database'));
        if (st.table) {
            const x = el('button', 'dbx-crumb-x');
            x.type = 'button';
            x.title = 'Close table';
            x.innerHTML = iconSvg('x', 11);
            x.addEventListener('click', clearTable);
            crumb.appendChild(x);
        }
        tabs.appendChild(crumb);
        const defs = st.table
            ? [['browse', 'Browse'], ['structure', 'Structure'], ['sql', 'SQL'], ['search', 'Search'], ['insert', 'Insert'], ['export', 'Export'], ['import', 'Import'], ['operations', 'Operations']]
            : [['tables', 'Structure'], ['sql', 'SQL'], ['search', 'Search'], ['export', 'Export'], ['import', 'Import'], ['operations', 'Operations']];
        defs.forEach(function (pair) {
            const t = el('button', 'db-tab' + (st.view === pair[0] ? ' is-active' : ''));
            t.type = 'button';
            t.textContent = pair[1];
            t.addEventListener('click', function () {
                if (st.view === pair[0]) { return; }
                st.view = pair[0];
                st.inline = null;
                renderMain();
            });
            tabs.appendChild(t);
        });
        return tabs;
    }

    // ---- 视图分发 ----
    async function renderMain() {
        if (st.view === 'sql') { return renderSql(); }
        if (st.view === 'search') { return renderSearch(); }
        if (st.view === 'export') { return renderExport(); }
        if (st.view === 'import') { return renderImport(); }
        if (!st.table) {
            if (st.view === 'operations') { return renderDbOperations(); }
            return renderTables();
        }
        if (st.view === 'browse') { return renderBrowse(); }
        if (st.view === 'structure') { return renderStructure(); }
        if (st.view === 'insert') { return renderInsert(); }
        if (st.view === 'operations') { return renderTableOperations(); }
        return renderTables();
    }

    function rowActionBtn(icon, title, fn, danger) {
        const b = el('button', 'db-icon-btn' + (danger ? ' is-danger' : ''));
        b.type = 'button';
        b.title = title;
        b.innerHTML = iconSvg(icon, 14);
        b.addEventListener('click', fn);
        return b;
    }

    function linkBtn(label, fn, danger) {
        const b = el('button', 'dbx-link' + (danger ? ' is-danger' : ''), label);
        b.type = 'button';
        b.addEventListener('click', fn);
        return b;
    }

    // ---- 库级结构（表清单） ----
    function renderTables() {
        main.innerHTML = '';
        main.appendChild(renderTabs());
        const o = st.overview || {};
        const bar = el('div', 'db-bar dbx-bar');
        bar.appendChild(el('span', 'db-meta', st.tables.length + ' tables · ' + fmtBytes(o.size) + ' · ' + (o.rows || 0) + ' rows'));
        const nt = btn('New table', 'btn-primary', 'plus');
        nt.addEventListener('click', newTable);
        bar.appendChild(nt);
        main.appendChild(bar);

        const wrap = el('div', 'db-grid-wrap');
        const table = el('table', 'db-grid dbx-grid');
        const thead = el('thead');
        const hr = el('tr');
        ['#', 'Table', 'Type', 'Rows', 'Size', 'Engine', 'Collation', 'Action'].forEach(function (h) { hr.appendChild(el('th', 'db-th', h)); });
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        if (!st.tables.length) {
            const r = el('tr');
            const td = el('td', 'db-empty-cell', 'No tables yet.');
            td.colSpan = 8;
            r.appendChild(td); tbody.appendChild(r);
        }
        st.tables.forEach(function (t, i) {
            const r = el('tr');
            r.appendChild(el('td', 'db-td dbx-num', String(i + 1)));
            const nameCell = el('td', 'db-td');
            const link = el('button', 'dbx-link');
            link.type = 'button';
            link.innerHTML = '<b class="mono">' + t.name + '</b>';
            link.addEventListener('click', function () { openTable(t.name); });
            nameCell.appendChild(link);
            r.appendChild(nameCell);
            r.appendChild(el('td', 'db-td', t.type === 'view' ? 'view' : 'table'));
            r.appendChild(el('td', 'db-td dbx-num', String(t.rows)));
            r.appendChild(el('td', 'db-td mono', fmtBytes(t.size)));
            r.appendChild(el('td', 'db-td', 'SQLite'));
            r.appendChild(el('td', 'db-td', '—'));
            const act = el('td', 'db-td db-td-actions');
            act.appendChild(rowActionBtn('list', 'Browse', function () { openTable(t.name); }));
            act.appendChild(rowActionBtn('sliders', 'Structure', function () { st.table = t.name; st.view = 'structure'; renderSide(); renderMain(); }));
            act.appendChild(rowActionBtn('x', 'Empty table', function () { truncate(t.name); }));
            act.appendChild(rowActionBtn('trash', 'Drop table', function () { dropTable(t.name); }, true));
            r.appendChild(act);
            tbody.appendChild(r);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        main.appendChild(wrap);
    }

    // ---- 浏览视图 ----
    async function renderBrowse() {
        let res;
        try { res = await loadRows(); }
        catch (err) { ctx.toast(err.message || 'Failed to load rows', 'error'); return; }
        st.rowsData = res;
        main.innerHTML = '';
        main.appendChild(renderTabs());

        const bar = el('div', 'db-bar dbx-bar');
        bar.appendChild(el('span', 'db-meta', res.total + ' row' + (res.total === 1 ? '' : 's')));
        const search = input({ placeholder: 'Filter rows…', value: st.search });
        search.classList.add('dbx-search');
        search.addEventListener('keydown', function (e) { if (e.key === 'Enter') { st.search = search.value.trim(); st.page = 1; renderBrowse(); } });
        bar.appendChild(search);
        const colSel = select('dbx_col', st.column, [{ value: '', label: 'All columns' }].concat(res.columns.map(function (c) { return { value: c, label: c }; })));
        colSel.addEventListener('change', function () { st.column = colSel.value; st.page = 1; renderBrowse(); });
        bar.appendChild(colSel);
        const sizeSel = select('dbx_size', st.pageSize, PAGE_SIZES.map(function (n) { return { value: String(n), label: n + ' rows' }; }));
        sizeSel.addEventListener('change', function () { st.pageSize = Number(sizeSel.value); st.page = 1; renderBrowse(); });
        bar.appendChild(sizeSel);
        const findBtn = btn('Filter', 'btn-ghost', 'search');
        findBtn.addEventListener('click', function () { st.search = search.value.trim(); st.page = 1; renderBrowse(); });
        bar.appendChild(findBtn);
        const insertBtn = btn('Insert row', 'btn-primary', 'plus');
        insertBtn.addEventListener('click', function () { st.view = 'insert'; st.prefill = null; renderMain(); });
        bar.appendChild(insertBtn);
        const reloadBtn = btn('Refresh', 'btn-ghost', 'refresh');
        reloadBtn.addEventListener('click', function () { renderBrowse(); });
        bar.appendChild(reloadBtn);
        main.appendChild(bar);

        const selectedKeys = Object.keys(st.selected);
        if (selectedKeys.length) {
            const sel = el('div', 'dbx-withsel');
            sel.appendChild(el('span', 'dbx-withsel-label', 'With selected (' + selectedKeys.length + '):'));
            const dup = btn('Duplicate', 'btn-ghost', 'copy');
            dup.addEventListener('click', duplicateSelected);
            const exp = btn('Export', 'btn-ghost', 'download');
            exp.addEventListener('click', exportSelected);
            const del = btn('Delete', 'btn-danger', 'trash');
            del.addEventListener('click', deleteSelected);
            const clr = btn('Clear', 'btn-ghost', 'x');
            clr.addEventListener('click', function () { st.selected = Object.create(null); renderBrowse(); });
            sel.appendChild(dup); sel.appendChild(exp); sel.appendChild(del); sel.appendChild(clr);
            main.appendChild(sel);
        }

        const wrap = el('div', 'db-grid-wrap');
        const table = el('table', 'db-grid dbx-grid');
        const thead = el('thead');
        const hr = el('tr');
        const allTh = el('th', 'db-th dbx-check');
        const allBox = document.createElement('input');
        allBox.type = 'checkbox';
        const pageKeys = res.rows.map(function (r) { return rowKeyOf(r, res.pk); });
        allBox.checked = pageKeys.length > 0 && pageKeys.every(function (k) { return st.selected[k]; });
        allBox.addEventListener('change', function () {
            pageKeys.forEach(function (k) { if (allBox.checked) { st.selected[k] = true; } else { delete st.selected[k]; } });
            renderBrowse();
        });
        allTh.appendChild(allBox);
        hr.appendChild(allTh);
        hr.appendChild(el('th', 'db-th db-th-actions', ''));
        hr.appendChild(el('th', 'db-th dbx-num', '#'));
        res.columns.forEach(function (c) {
            const th = el('th', 'db-th');
            const active = st.sort === c;
            th.classList.toggle('is-sorted', active);
            const b = el('button', 'db-sort');
            b.type = 'button';
            b.innerHTML = '<span>' + c + '</span>' + (active ? iconSvg(st.dir === 'desc' ? 'arrow-down' : 'arrow-up', 12) : '');
            b.addEventListener('click', function () {
                if (st.sort === c) { st.dir = st.dir === 'asc' ? 'desc' : 'asc'; } else { st.sort = c; st.dir = 'asc'; }
                renderBrowse();
            });
            th.appendChild(b);
            hr.appendChild(th);
        });
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        if (st.inline && st.inline.mode === 'insert') { tbody.appendChild(inlineRow(res.columns, true, null, res.pk)); }
        if (!res.rows.length && !(st.inline && st.inline.mode === 'insert')) {
            const r = el('tr');
            const td = el('td', 'db-empty-cell', st.search ? 'No rows match the filter.' : 'This table has no rows.');
            td.colSpan = res.columns.length + 3;
            r.appendChild(td); tbody.appendChild(r);
        }
        res.rows.forEach(function (row, i) {
            const key = rowKeyOf(row, res.pk);
            if (st.inline && st.inline.mode === 'edit' && st.inline.key === key) {
                tbody.appendChild(inlineRow(res.columns, false, row, res.pk));
                return;
            }
            const r = el('tr');
            const chk = el('td', 'db-td dbx-check');
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = !!st.selected[key];
            box.addEventListener('change', function () { if (box.checked) { st.selected[key] = row; } else { delete st.selected[key]; } renderBrowse(); });
            chk.appendChild(box);
            r.appendChild(chk);
            const act = el('td', 'db-td db-td-actions');
            act.appendChild(rowActionBtn('edit', 'Edit row', function () { st.inline = { mode: 'edit', key: key, row: row }; renderBrowse(); }));
            act.appendChild(rowActionBtn('copy', 'Duplicate row', function () { st.view = 'insert'; st.prefill = row; renderMain(); }));
            act.appendChild(rowActionBtn('trash', 'Delete row', function () { deleteRow(row); }, true));
            r.appendChild(act);
            r.appendChild(el('td', 'db-td dbx-num', String((res.page - 1) * res.pageSize + i + 1)));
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

        const totalPages = Math.max(1, Math.ceil(res.total / res.pageSize));
        const pager = el('div', 'db-pager');
        const prev = btn('Previous', 'btn-ghost');
        prev.disabled = res.page <= 1;
        prev.addEventListener('click', function () { st.page = Math.max(1, res.page - 1); renderBrowse(); });
        const next = btn('Next', 'btn-ghost');
        next.disabled = res.page >= totalPages;
        next.addEventListener('click', function () { st.page = Math.min(totalPages, res.page + 1); renderBrowse(); });
        const from = res.total === 0 ? 0 : (res.page - 1) * res.pageSize + 1;
        const to = Math.min(res.total, res.page * res.pageSize);
        const label = el('span', 'db-page-label', 'Rows ' + from + '–' + to + ' of ' + res.total + ' · page ' + res.page + ' / ' + totalPages);
        pager.appendChild(prev); pager.appendChild(label); pager.appendChild(next);
        main.appendChild(pager);

        const foot = el('div', 'dbx-foot');
        const addInline = btn('Insert a new row', 'btn-ghost', 'plus');
        addInline.addEventListener('click', function () { st.inline = { mode: 'insert', values: {} }; renderBrowse(); });
        foot.appendChild(addInline);
        main.appendChild(foot);
    }

    function inlineRow(columns, isInsert, row, pk) {
        const tr = el('tr', 'dbx-inline');
        tr.appendChild(el('td', 'db-td dbx-check'));
        const act = el('td', 'db-td db-td-actions');
        act.appendChild(rowActionBtn('check', isInsert ? 'Insert row' : 'Save row', function () { saveInline(pk); }));
        act.appendChild(rowActionBtn('x', 'Cancel', function () { st.inline = null; renderBrowse(); }));
        tr.appendChild(act);
        tr.appendChild(el('td', 'db-td dbx-num', isInsert ? '+' : ''));
        const inputs = {};
        columns.forEach(function (c) {
            const td = el('td', 'db-td');
            const val = row ? (row[c] === null || row[c] === undefined ? '' : String(row[c])) : '';
            const inp = input({ name: c, value: val, placeholder: c });
            inp.classList.add('dbx-inline-input', 'mono');
            inputs[c] = inp;
            td.appendChild(inp);
            tr.appendChild(td);
        });
        st.inlineInputs = inputs;
        return tr;
    }

    async function saveInline(pk) {
        const inputs = st.inlineInputs || {};
        const values = {};
        Object.keys(inputs).forEach(function (c) { values[c] = inputs[c].value; });
        try {
            if (st.inline.mode === 'insert') {
                await call('insert', { body: { table: st.table, values: values } });
                ctx.toast('Row inserted');
            } else {
                const row = st.inline.row;
                Object.keys(inputs).forEach(function (c) {
                    if (typeof row[c] === 'number' && values[c] !== '' && Number.isFinite(Number(values[c]))) { values[c] = Number(values[c]); }
                });
                await call('update', { body: { table: st.table, key: keyOf(row, pk), values: values } });
                ctx.toast('Row updated');
            }
            st.inline = null;
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Save failed', 'error'); }
    }

    async function deleteRow(row) {
        const pk = st.rowsData ? st.rowsData.pk : [];
        const ok = await confirmDialog({
            title: 'Delete row?',
            desc: 'This row will be permanently removed from the table.',
            confirmLabel: 'Delete row',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('delete', { body: { table: st.table, keys: [keyOf(row, pk)] } });
            ctx.toast('Row deleted');
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Delete failed', 'error'); }
    }

    async function deleteSelected() {
        const pk = st.rowsData ? st.rowsData.pk : [];
        const rows = Object.keys(st.selected).map(function (k) { return st.selected[k]; });
        const ok = await confirmDialog({
            title: 'Delete ' + rows.length + ' row(s)?',
            desc: 'The selected rows will be permanently removed from the table.',
            confirmLabel: 'Delete rows',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('delete', { body: { table: st.table, keys: rows.map(function (r) { return keyOf(r, pk); }) } });
            st.selected = Object.create(null);
            ctx.toast('Rows deleted');
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Delete failed', 'error'); }
    }

    async function duplicateSelected() {
        const res = st.rowsData;
        if (!res) { return; }
        const rows = Object.keys(st.selected).map(function (k) { return st.selected[k]; });
        try {
            for (let i = 0; i < rows.length; i++) {
                const values = {};
                res.columns.forEach(function (c) { values[c] = rows[i][c]; });
                await call('insert', { body: { table: st.table, values: values } });
            }
            st.selected = Object.create(null);
            ctx.toast('Duplicated ' + rows.length + ' row(s)');
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Duplicate failed', 'error'); }
    }

    function exportSelected() {
        const res = st.rowsData;
        if (!res) { return; }
        const rows = Object.keys(st.selected).map(function (k) { return st.selected[k]; });
        const lines = [res.columns.map(csvEscape).join(',')];
        rows.forEach(function (r) { lines.push(res.columns.map(function (c) { return csvEscape(r[c]); }).join(',')); });
        download(st.table + '-selected.csv', lines.join('\r\n') + '\r\n', 'text/csv');
        ctx.toast('Exported ' + rows.length + ' row(s)');
    }

    // ---- 单表结构 ----
    async function renderStructure() {
        let info;
        try { info = await ensureStructure(); }
        catch (err) { ctx.toast(err.message || 'Failed to load structure', 'error'); return; }
        main.innerHTML = '';
        main.appendChild(renderTabs());

        const bar = el('div', 'db-bar dbx-bar');
        bar.appendChild(el('span', 'db-meta', info.rows + ' rows · ' + info.columns.length + ' columns · ' + fmtBytes(info.size)));
        const rb = btn('Rename', 'btn-ghost', 'edit');
        rb.addEventListener('click', renameTableDialog);
        bar.appendChild(rb);
        const cb = btn('Copy', 'btn-ghost', 'copy');
        cb.addEventListener('click', copyTableDialog);
        bar.appendChild(cb);
        const eb = btn('Empty', 'btn-ghost', 'x');
        eb.addEventListener('click', function () { truncate(); });
        bar.appendChild(eb);
        const dbtn = btn('Drop', 'btn-danger', 'trash');
        dbtn.addEventListener('click', function () { dropTable(); });
        bar.appendChild(dbtn);
        main.appendChild(bar);

        const wrap = el('div', 'db-grid-wrap');
        const table = el('table', 'db-grid dbx-grid');
        const thead = el('thead');
        const hr = el('tr');
        ['#', 'Column', 'Type', 'Not Null', 'Default', 'Key', 'Action'].forEach(function (h) { hr.appendChild(el('th', 'db-th', h)); });
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        info.columns.forEach(function (c, i) {
            const r = el('tr');
            r.appendChild(el('td', 'db-td dbx-num', String(i + 1)));
            const nameCell = el('td', 'db-td');
            nameCell.innerHTML = '<b class="mono">' + c.name + '</b>';
            r.appendChild(nameCell);
            r.appendChild(el('td', 'db-td mono', c.type || '—'));
            r.appendChild(el('td', 'db-td', c.notnull ? 'NO' : 'YES'));
            r.appendChild(el('td', 'db-td mono', c.dflt === null || c.dflt === undefined ? '—' : String(c.dflt)));
            r.appendChild(el('td', 'db-td', c.pk ? 'PRI' : ''));
            const act = el('td', 'db-td dbx-actions');
            act.appendChild(linkBtn('Change', function () { changeColumnDialog(c); }));
            act.appendChild(linkBtn('Drop', function () { dropColumn(c.name); }, true));
            r.appendChild(act);
            tbody.appendChild(r);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        main.appendChild(wrap);

        main.appendChild(el('h3', 'db-subtitle', 'Add column'));
        main.appendChild(addColumnForm());

        main.appendChild(el('h3', 'db-subtitle', 'Indexes'));
        main.appendChild(indexGrid(info));

        main.appendChild(el('h3', 'db-subtitle', 'Create index'));
        main.appendChild(indexForm(info));

        if (info.sql) {
            main.appendChild(el('h3', 'db-subtitle', 'Statement'));
            main.appendChild(el('pre', 'db-sql-view', info.sql));
        }
    }

    function addColumnForm() {
        const form = el('div', 'dbx-addform dbx-inline-form');
        const name = input({ placeholder: 'column name' });
        const type = input({ placeholder: 'TEXT / INTEGER / REAL', value: 'TEXT' });
        const dflt = input({ placeholder: 'default (optional)' });
        const nnWrap = el('label', 'dbx-inline-check');
        const nn = document.createElement('input');
        nn.type = 'checkbox';
        nnWrap.appendChild(nn);
        nnWrap.appendChild(el('span', null, 'Not null'));
        const go = btn('Add column', 'btn-ghost', 'plus');
        go.addEventListener('click', async function () {
            try {
                await call('columns/add', { body: { table: st.table, column: { name: name.value.trim(), type: type.value.trim(), notnull: nn.checked, dflt: dflt.value.trim() } } });
                ctx.toast('Column added');
                st.info = null; st.infoTable = null;
                await refresh(false);
            } catch (err) { ctx.toast(err.message || 'Add column failed', 'error'); }
        });
        form.appendChild(name); form.appendChild(type); form.appendChild(dflt); form.appendChild(nnWrap); form.appendChild(go);
        return form;
    }

    function indexGrid(info) {
        const wrap = el('div', 'db-grid-wrap');
        const table = el('table', 'db-grid');
        const thead = el('thead');
        const hr = el('tr');
        ['Name', 'Columns', 'Unique', 'Kind', 'Action'].forEach(function (h) { hr.appendChild(el('th', 'db-th', h)); });
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        if (!info.indexes || !info.indexes.length) {
            const r = el('tr');
            const td = el('td', 'db-empty-cell', 'No indexes.');
            td.colSpan = 5;
            r.appendChild(td); tbody.appendChild(r);
        }
        (info.indexes || []).forEach(function (ix) {
            const r = el('tr');
            r.appendChild(el('td', 'db-td mono', ix.name));
            r.appendChild(el('td', 'db-td mono', ix.columns.join(', ')));
            r.appendChild(el('td', 'db-td', ix.unique ? 'YES' : 'NO'));
            r.appendChild(el('td', 'db-td', ix.origin === 'pk' ? 'primary' : (ix.origin === 'u' ? 'unique' : 'index')));
            const act = el('td', 'db-td dbx-actions');
            if (ix.origin === 'c') { act.appendChild(linkBtn('Drop', function () { dropIndexAction(ix.name); }, true)); }
            else { act.appendChild(el('span', 'db-field-hint', 'system')); }
            r.appendChild(act);
            tbody.appendChild(r);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        return wrap;
    }

    function indexForm(info) {
        const form = el('div', 'dbx-addform dbx-inline-form');
        const cols = info.columns.filter(function (c) { return c.name !== 'pos'; }).map(function (c) { return c.name; });
        const name = input({ placeholder: 'index name', value: st.table + '_idx' });
        const columns = input({ placeholder: 'columns, comma separated', value: cols.join(',') });
        const uniqueWrap = el('label', 'dbx-inline-check');
        const unique = document.createElement('input');
        unique.type = 'checkbox';
        uniqueWrap.appendChild(unique);
        uniqueWrap.appendChild(el('span', null, 'Unique'));
        const go = btn('Create index', 'btn-ghost', 'plus');
        go.addEventListener('click', async function () {
            const list = columns.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
            try {
                await call('index/create', { body: { table: st.table, name: name.value.trim(), columns: list, unique: unique.checked } });
                ctx.toast('Index created');
                st.info = null; st.infoTable = null;
                await refresh(false);
            } catch (err) { ctx.toast(err.message || 'Create index failed', 'error'); }
        });
        form.appendChild(name); form.appendChild(columns); form.appendChild(uniqueWrap); form.appendChild(go);
        return form;
    }

    // ---- 插入视图 ----
    async function renderInsert() {
        let info;
        try { info = await ensureStructure(); }
        catch (err) { ctx.toast(err.message || 'Failed to load structure', 'error'); return; }
        main.innerHTML = '';
        main.appendChild(renderTabs());
        main.appendChild(el('p', 'db-meta', 'Fill in the values and click Insert. Leave a field empty to store NULL.'));
        const form = el('div', 'dbx-addform');
        const fields = {};
        const prefill = st.prefill;
        info.columns.forEach(function (c) {
            const f = el('label', 'db-field');
            f.appendChild(el('span', 'db-field-label', c.name + (c.pk ? ' · PK' : '')));
            const val = (prefill && Object.prototype.hasOwnProperty.call(prefill, c.name)) ? (prefill[c.name] === null ? '' : String(prefill[c.name])) : '';
            const inp = input({ name: c.name, value: val, placeholder: c.type || 'value' });
            inp.classList.add('mono');
            fields[c.name] = inp;
            f.appendChild(inp);
            form.appendChild(f);
        });
        const actionsBar = el('div', 'db-editor-actions');
        const cancel = btn('Cancel', 'btn-ghost');
        cancel.addEventListener('click', function () { st.view = 'browse'; st.prefill = null; renderMain(); });
        const save = btn('Insert', 'btn-primary', 'check');
        save.addEventListener('click', async function () {
            const values = {};
            Object.keys(fields).forEach(function (c) { values[c] = fields[c].value; });
            try {
                await call('insert', { body: { table: st.table, values: values } });
                ctx.toast('Row inserted');
                st.prefill = null;
                st.view = 'browse';
                await refresh(false);
            } catch (err) { ctx.toast(err.message || 'Insert failed', 'error'); }
        });
        actionsBar.appendChild(cancel); actionsBar.appendChild(save);
        form.appendChild(actionsBar);
        main.appendChild(form);
        st.prefill = null;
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
        if (!rows || !rows.length) {
            const r = el('tr');
            const td = el('td', 'db-empty-cell', 'No rows.');
            td.colSpan = Math.max(1, (columns || []).length);
            r.appendChild(td); tbody.appendChild(r);
        }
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

    // ---- SQL 控制台 ----
    function renderSql() {
        main.innerHTML = '';
        main.appendChild(renderTabs());
        const box = el('div', 'db-sql-box');
        const defaultSql = st.sqlText || (st.table ? 'SELECT * FROM "' + st.table + '" LIMIT 50;' : "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;");
        const ta = textarea('db_sql', defaultSql, { rows: 8, placeholder: 'SELECT * FROM tenCodes LIMIT 20;' });
        ta.classList.add('mono');
        box.appendChild(ta);
        const bar = el('div', 'db-sql-bar');
        const run = btn('Run query', 'btn-primary', 'play');
        const explain = btn('Explain', 'btn-ghost', 'search');
        const clr = btn('Clear', 'btn-ghost', 'x');
        bar.appendChild(run);
        bar.appendChild(explain);
        bar.appendChild(clr);
        bar.appendChild(el('span', 'db-field-hint', 'Ctrl+Enter runs the query. Read statements show a grid; DDL and DML run directly.'));
        box.appendChild(bar);
        main.appendChild(box);
        const resultBox = el('div', 'db-sql-result');
        main.appendChild(resultBox);
        if (st.sqlHistory.length) {
            const hist = el('div', 'dbx-history');
            hist.appendChild(el('span', 'db-field-hint', 'History:'));
            st.sqlHistory.forEach(function (h) {
                const b = el('button', 'dbx-hist-item mono', cellText(h, 60));
                b.type = 'button';
                b.addEventListener('click', function () { ta.value = h; ta.focus(); });
                hist.appendChild(b);
            });
            main.appendChild(hist);
        }
        function showResult(res) {
            resultBox.innerHTML = '';
            if (res.error) { resultBox.appendChild(el('div', 'db-sql-error', res.error)); return; }
            if (res.read) {
                resultBox.appendChild(el('div', 'db-meta', res.rowCount + ' row' + (res.rowCount === 1 ? '' : 's') + (res.timeMs != null ? ' · ' + res.timeMs + ' ms' : '')));
                resultBox.appendChild(buildResultGrid(res.columns, res.rows));
            } else {
                resultBox.appendChild(el('div', 'db-sql-ok', 'Statement executed' + (res.timeMs != null ? ' in ' + res.timeMs + ' ms' : '') + '.'));
            }
        }
        async function doRun(isExplain) {
            st.sqlText = ta.value;
            const trimmed = ta.value.trim();
            if (trimmed && st.sqlHistory[0] !== trimmed) {
                st.sqlHistory.unshift(trimmed);
                st.sqlHistory = st.sqlHistory.slice(0, 10);
            }
            run.disabled = true; explain.disabled = true;
            try {
                const res = await call('query', { body: { sql: ta.value, explain: !!isExplain } });
                showResult(res);
                await loadOverview();
                updateTop();
                renderSide();
            } catch (err) {
                resultBox.innerHTML = '';
                resultBox.appendChild(el('div', 'db-sql-error', err.message || 'Query failed'));
            } finally {
                run.disabled = false; explain.disabled = false;
            }
        }
        ta.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doRun(false); } });
        run.addEventListener('click', function () { doRun(false); });
        explain.addEventListener('click', function () { doRun(true); });
        clr.addEventListener('click', function () { ta.value = ''; resultBox.innerHTML = ''; ta.focus(); });
    }

    // ---- 搜索 ----
    function renderSearch() {
        main.innerHTML = '';
        main.appendChild(renderTabs());
        const bar = el('div', 'db-bar dbx-bar');
        const term = input({ placeholder: 'Search term…', value: st.searchTerm });
        term.classList.add('dbx-search');
        const scopeSel = select('dbx_scope', st.searchScope, st.table
            ? [{ value: 'table', label: 'This table' }, { value: 'db', label: 'Whole database' }]
            : [{ value: 'db', label: 'Whole database' }]);
        scopeSel.addEventListener('change', function () { st.searchScope = scopeSel.value; });
        const go = btn('Search', 'btn-primary', 'search');
        bar.appendChild(term); bar.appendChild(scopeSel); bar.appendChild(go);
        main.appendChild(bar);
        const result = el('div', 'db-sql-result');
        main.appendChild(result);
        async function run() {
            const t = term.value.trim();
            st.searchTerm = t;
            if (!t) { return; }
            try {
                if (st.searchScope === 'table' && st.table) {
                    const res = await call('rows', { query: { table: st.table, search: t, pageSize: 100 } });
                    result.innerHTML = '';
                    result.appendChild(el('div', 'db-meta', res.total + ' match' + (res.total === 1 ? '' : 'es') + ' in ' + st.table + ' (showing up to 100)'));
                    result.appendChild(buildResultGrid(res.columns, res.rows));
                } else {
                    const res = await call('search', { query: { term: t, limit: 50 } });
                    result.innerHTML = '';
                    result.appendChild(el('div', 'db-meta', (res.total || 0) + ' match' + (res.total === 1 ? '' : 'es') + ' across ' + (res.tables || []).length + ' table(s)'));
                    (res.tables || []).forEach(function (g) {
                        result.appendChild(el('h3', 'db-subtitle', g.table + ' — ' + g.matches + ' match' + (g.matches === 1 ? '' : 'es')));
                        result.appendChild(buildResultGrid(g.columns, g.rows));
                    });
                }
            } catch (err) {
                result.innerHTML = '';
                result.appendChild(el('div', 'db-sql-error', err.message || 'Search failed'));
            }
        }
        term.addEventListener('keydown', function (e) { if (e.key === 'Enter') { run(); } });
        go.addEventListener('click', run);
        if (st.searchTerm) { run(); }
    }

    // ---- 导出 ----
    function renderExport() {
        main.innerHTML = '';
        main.appendChild(renderTabs());
        const bar = el('div', 'db-bar dbx-bar');
        bar.appendChild(el('span', 'db-meta', st.table ? ('Table: ' + st.table) : 'Whole database'));
        main.appendChild(bar);
        const form = el('div', 'dbx-addform');
        const fmt = select('dbx_fmt', 'sql', [
            { value: 'sql', label: 'SQL' },
            { value: 'csv', label: 'CSV' },
            { value: 'json', label: 'JSON' }
        ]);
        const scope = select('dbx_escope', 'structdata', [
            { value: 'structdata', label: 'Structure and data' },
            { value: 'data', label: 'Data only' },
            { value: 'struct', label: 'Structure only' }
        ]);
        const addField = function (label, control) {
            const f = el('label', 'db-field');
            f.appendChild(el('span', 'db-field-label', label));
            f.appendChild(control);
            return f;
        };
        form.appendChild(addField('Format', fmt));
        if (st.table) { form.appendChild(addField('Scope', scope)); }
        else { form.appendChild(el('span', 'db-field-hint', 'A whole-database export is available as SQL (schema + data) or JSON.')); }
        const actionsBar = el('div', 'db-editor-actions');
        const go = btn('Export', 'btn-primary', 'download');
        go.addEventListener('click', async function () {
            try {
                const f = fmt.value;
                if (!st.table) {
                    const r = f === 'json' ? await call('export', { query: { json: '1' } }) : await call('export', { query: { sql: '1' } });
                    download(r.filename, r.content, r.mime || 'text/plain');
                    ctx.toast('Export ready');
                    return;
                }
                if (f === 'csv') {
                    const r = await call('export', { query: { table: st.table, format: 'csv' } });
                    download(r.filename, r.content, r.mime || 'text/csv');
                } else {
                    const r = await call('export', { query: { table: st.table, format: f, structure: scope.value === 'data' ? '0' : '1', data: scope.value === 'struct' ? '0' : '1' } });
                    download(r.filename, r.content, r.mime || 'text/plain');
                }
                ctx.toast('Export ready');
            } catch (err) { ctx.toast(err.message || 'Export failed', 'error'); }
        });
        actionsBar.appendChild(go);
        form.appendChild(actionsBar);
        main.appendChild(form);
    }

    // ---- 导入 ----
    function renderImport() {
        main.innerHTML = '';
        main.appendChild(renderTabs());
        const bar = el('div', 'db-bar dbx-bar');
        bar.appendChild(el('span', 'db-meta', 'Run a SQL script, or load CSV / JSON rows into a table.'));
        main.appendChild(bar);
        const tableOpts = [{ value: '', label: '— select a table —' }].concat(st.tables.map(function (t) { return { value: t.name, label: t.name }; }));
        const fmt = select('dbx_ifmt', 'sql', [
            { value: 'sql', label: 'SQL script' },
            { value: 'csv', label: 'CSV into table' },
            { value: 'json', label: 'JSON into table' }
        ]);
        const target = select('dbx_itarget', st.table || '', tableOpts);
        const mode = select('dbx_imode', 'append', [
            { value: 'append', label: 'Append rows' },
            { value: 'replace', label: 'Replace existing rows' }
        ]);
        const file = document.createElement('input');
        file.type = 'file';
        file.className = 'input';
        const content = textarea('dbx_icontent', '', { rows: 7, placeholder: 'Paste SQL / CSV / JSON here, or choose a file above…' });
        content.classList.add('mono');
        file.addEventListener('change', function () {
            const f = file.files && file.files[0];
            if (!f) { return; }
            const fr = new FileReader();
            fr.onload = function () { content.value = String(fr.result); };
            fr.readAsText(f);
        });
        const form = el('div', 'dbx-addform');
        const addField = function (label, control) {
            const f = el('label', 'db-field');
            f.appendChild(el('span', 'db-field-label', label));
            f.appendChild(control);
            return f;
        };
        form.appendChild(addField('Format', fmt));
        form.appendChild(addField('Target table', target));
        form.appendChild(addField('Mode (CSV / JSON)', mode));
        form.appendChild(addField('File', file));
        form.appendChild(addField('Content', content));
        const actionsBar = el('div', 'db-editor-actions');
        const go = btn('Import', 'btn-primary', 'upload');
        go.addEventListener('click', async function () {
            const f = fmt.value;
            try {
                if (f === 'sql') {
                    await call('import/sql', { body: { sql: content.value } });
                    ctx.toast('SQL script executed');
                } else {
                    if (!target.value) { ctx.toast('Choose a target table', 'error'); return; }
                    const r = await call(f === 'csv' ? 'import/csv' : 'import/json', { body: { table: target.value, mode: mode.value, content: content.value } });
                    ctx.toast('Imported ' + r.inserted + ' row(s)');
                }
                await refresh(false);
            } catch (err) { ctx.toast(err.message || 'Import failed', 'error'); }
        });
        actionsBar.appendChild(go);
        form.appendChild(actionsBar);
        main.appendChild(form);
    }

    // ---- 表操作 ----
    function renderTableOperations() {
        main.innerHTML = '';
        main.appendChild(renderTabs());
        const bar = el('div', 'db-bar dbx-bar');
        bar.appendChild(el('span', 'db-meta', 'Operations for table "' + st.table + '"'));
        main.appendChild(bar);
        const grid = el('div', 'dbx-ops');
        grid.appendChild(opCard('Rename table', 'Change the table name; data and indexes stay intact.', 'Rename', 'btn-ghost', renameTableDialog));
        grid.appendChild(opCard('Copy table', 'Create a new table from this one, structure and optionally data.', 'Copy', 'btn-ghost', copyTableDialog));
        grid.appendChild(opCard('Optimize', 'Rebuild the database file and reclaim unused space (VACUUM).', 'Optimize', 'btn-ghost', optimizeDb));
        grid.appendChild(opCard('Empty table', 'Delete every row but keep the structure.', 'Empty', 'btn-ghost', function () { truncate(); }));
        grid.appendChild(opCard('Drop table', 'Permanently delete the table and all of its rows.', 'Drop', 'btn-danger', function () { dropTable(); }));
        main.appendChild(grid);
    }

    // ---- 库操作 ----
    function renderDbOperations() {
        main.innerHTML = '';
        main.appendChild(renderTabs());
        const bar = el('div', 'db-bar dbx-bar');
        bar.appendChild(el('span', 'db-meta', 'Database operations'));
        main.appendChild(bar);
        const grid = el('div', 'dbx-ops');
        grid.appendChild(opCard('Optimize', 'Rebuild the database file and reclaim unused space (VACUUM).', 'Optimize', 'btn-ghost', optimizeDb));
        grid.appendChild(opCard('Export SQL', 'Download the whole database as a SQL dump.', 'Export', 'btn-ghost', function () { exportDb('sql'); }));
        grid.appendChild(opCard('Export JSON', 'Download every table as JSON.', 'Export', 'btn-ghost', function () { exportDb('json'); }));
        grid.appendChild(opCard('New table', 'Create an empty table by defining its columns.', 'Create', 'btn-primary', newTable));
        main.appendChild(grid);
    }

    function opCard(title, desc, label, cls, fn) {
        const card = el('div', 'dbx-op');
        card.appendChild(el('h3', 'dbx-op-title', title));
        card.appendChild(el('p', 'dbx-op-desc', desc));
        const b = btn(label, cls);
        b.addEventListener('click', fn);
        card.appendChild(b);
        return card;
    }

    async function exportDb(format) {
        try {
            const r = format === 'json' ? await call('export', { query: { json: '1' } }) : await call('export', { query: { sql: '1' } });
            download(r.filename, r.content, r.mime || 'text/plain');
            ctx.toast('Export ready');
        } catch (err) { ctx.toast(err.message || 'Export failed', 'error'); }
    }

    // ---- 各类操作 ----
    async function newTable() {
        const res = await dbDialog(ctx, {
            title: 'Create table',
            desc: 'Define the columns in SQLite syntax (one comma-separated list, no trailing semicolon).',
            fields: [
                { key: 'name', label: 'Table name', placeholder: 'e.g. notes' },
                { key: 'columns', label: 'Columns', type: 'textarea', mono: true, rows: 4, placeholder: 'id TEXT PRIMARY KEY, title TEXT, body TEXT, createdAt INTEGER' }
            ],
            confirmLabel: 'Create table'
        });
        if (!res) { return; }
        try {
            await call('tables/create', { body: { name: res.name, columns: res.columns } });
            ctx.toast('Table created');
            openTable(res.name);
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Create failed', 'error'); }
    }

    async function renameTableDialog() {
        if (!st.table) { return; }
        const res = await dbDialog(ctx, {
            title: 'Rename table',
            desc: 'Enter a new name for the table.',
            fields: [{ key: 'newName', label: 'New name', value: st.table }],
            confirmLabel: 'Rename'
        });
        if (!res || !res.newName || res.newName === st.table) { return; }
        try {
            await call('tables/rename', { body: { name: st.table, newName: res.newName } });
            ctx.toast('Table renamed');
            st.table = res.newName;
            st.info = null; st.infoTable = null;
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Rename failed', 'error'); }
    }

    async function copyTableDialog() {
        if (!st.table) { return; }
        const res = await dbDialog(ctx, {
            title: 'Copy table',
            desc: 'Create a new table from the current one.',
            fields: [
                { key: 'newName', label: 'New table name', value: st.table + '_copy' },
                { key: 'data', label: 'Copy rows too', type: 'checkbox', value: true }
            ],
            confirmLabel: 'Copy'
        });
        if (!res || !res.newName) { return; }
        try {
            await call('tables/copy', { body: { name: st.table, newName: res.newName, data: !!res.data } });
            ctx.toast('Table copied');
            openTable(res.newName);
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Copy failed', 'error'); }
    }

    async function optimizeDb() {
        try {
            const r = await call('tables/optimize', { body: {} });
            ctx.toast('Database optimized (' + fmtBytes(r.size) + ')');
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Optimize failed', 'error'); }
    }

    async function dropTable(argName) {
        const name = argName || st.table;
        if (!name) { return; }
        const ok = await confirmDialog({
            title: 'Drop table "' + name + '"?',
            desc: 'The table and all of its rows will be permanently deleted.',
            confirmLabel: 'Drop table',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('tables/drop', { body: { name: name } });
            ctx.toast('Table dropped');
            if (st.table === name) { st.table = null; st.view = 'tables'; }
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Drop failed', 'error'); }
    }

    async function truncate(argName) {
        const name = argName || st.table;
        if (!name) { return; }
        const ok = await confirmDialog({
            title: 'Empty table "' + name + '"?',
            desc: 'Every row will be removed. The table structure stays intact.',
            confirmLabel: 'Empty table',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('tables/truncate', { body: { name: name } });
            ctx.toast('Table emptied');
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Failed', 'error'); }
    }

    async function dropColumn(name) {
        const ok = await confirmDialog({
            title: 'Drop column "' + name + '"?',
            desc: 'The column and its data will be permanently removed from the table.',
            confirmLabel: 'Drop column',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('columns/drop', { body: { table: st.table, column: name } });
            ctx.toast('Column dropped');
            st.info = null; st.infoTable = null;
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Drop failed', 'error'); }
    }

    async function changeColumnDialog(col) {
        const res = await dbDialog(ctx, {
            title: 'Change column',
            desc: 'Edit the column. Changing the type rebuilds the table.',
            fields: [
                { key: 'name', label: 'Name', value: col.name },
                { key: 'type', label: 'Type', value: col.type || '', placeholder: 'TEXT / INTEGER / REAL / BLOB' },
                { key: 'notnull', label: 'Not null', type: 'checkbox', value: !!col.notnull },
                { key: 'dflt', label: 'Default', value: col.dflt === null || col.dflt === undefined ? '' : String(col.dflt), placeholder: "e.g. 0 or 'none'" }
            ],
            confirmLabel: 'Save column'
        });
        if (!res) { return; }
        try {
            await call('columns/alter', { body: { table: st.table, column: col.name, values: { name: res.name, type: res.type, notnull: !!res.notnull, dflt: res.dflt } } });
            ctx.toast('Column updated');
            st.info = null; st.infoTable = null;
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Change failed', 'error'); }
    }

    async function dropIndexAction(name) {
        const ok = await confirmDialog({
            title: 'Drop index "' + name + '"?',
            desc: 'The index will be removed from the table.',
            confirmLabel: 'Drop index',
            danger: true
        });
        if (!ok) { return; }
        try {
            await call('index/drop', { body: { name: name } });
            ctx.toast('Index dropped');
            st.info = null; st.infoTable = null;
            await refresh(false);
        } catch (err) { ctx.toast(err.message || 'Drop index failed', 'error'); }
    }

    // 初次加载
    (async function () {
        try {
            await loadOverview();
            updateTop();
            renderSide();
            await renderMain();
        } catch (err) {
            ctx.toast(err.message || 'Failed to load database', 'error');
            main.innerHTML = '';
            main.appendChild(el('div', 'db-sql-error', err.message || 'Failed to load database'));
        }
    })();

    return root;
}
