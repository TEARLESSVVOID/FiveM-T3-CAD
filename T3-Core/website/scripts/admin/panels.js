// 各设置面板：外观、部门、账户、密钥、代码表、记录模板、日志与危险区域
import { el, btn, input, textarea, select, check, colorField, rangeField, field, readForm, listEditor, playTone, playSample, playEventSample, confirmDialog } from './controls.js';
import { iconSvg } from './icons.js';
import { SECTIONS, findSection } from './schema.js';
import { applyTheme } from '../themes.js';
import { renderDbPanel } from './dbpanel.js';

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function sectionLabel(id) { return findSection(id).label; }

function fmtTime(ts) {
    if (!ts) { return '—'; }
    const d = new Date(ts);
    const pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function card() {
    const c = el('div', 'card');
    for (let i = 0; i < arguments.length; i++) { if (arguments[i]) { c.appendChild(arguments[i]); } }
    return c;
}

function cardTitle(text) { return el('h3', 'card-title', text); }
function hint(text) { return el('p', 'field-hint', text); }
function grid2() {
    const g = el('div', 'grid-2');
    for (let i = 0; i < arguments.length; i++) { if (arguments[i]) { g.appendChild(arguments[i]); } }
    return g;
}

async function saveConfig(ctx, patch) {
    const res = await ctx.request('config', patch);
    ctx.applyConfig(res.config);
    ctx.toast('Configuration saved');
}

async function saveCollection(ctx, name, items) {
    const res = await ctx.request('collection', { name: name, items: items });
    ctx.applyCollection(name, res.value);
    ctx.toast('Saved');
}

function slugify(value, fallback) {
    const out = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return out || (fallback || 'export');
}

function downloadText(name, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = el('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

function downloadJson(name, data) {
    downloadText(name, JSON.stringify(data, null, 4), 'application/json');
}

function csvCell(value) {
    const s = String(value === undefined || value === null ? '' : value);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function downloadCsv(name, header, rows) {
    const lines = [header.join(',')].concat(rows.map(function (r) { return r.map(csvCell).join(','); }));
    downloadText(name, lines.join('\r\n'), 'text/csv');
}

// 简单 CSV 解析：支持引号、转义引号与 CRLF
function parseCsv(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (quoted) {
            if (ch === '"') {
                if (src[i + 1] === '"') { cell += '"'; i++; }
                else { quoted = false; }
            } else { cell += ch; }
        } else if (ch === '"') { quoted = true; }
        else if (ch === ',') { row.push(cell); cell = ''; }
        else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && src[i + 1] === '\n') { i++; }
            row.push(cell);
            cell = '';
            if (row.some(function (c) { return String(c).trim() !== ''; })) { rows.push(row); }
            row = [];
        } else { cell += ch; }
    }
    row.push(cell);
    if (row.some(function (c) { return String(c).trim() !== ''; })) { rows.push(row); }
    return rows;
}

function isJsonText(text) {
    const trimmed = String(text || '').trim();
    return trimmed.charAt(0) === '[' || trimmed.charAt(0) === '{';
}

function pickFile(accept, cb) {
    const inp = el('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', function () {
        const file = inp.files && inp.files[0];
        inp.remove();
        if (!file) { return; }
        const reader = new FileReader();
        reader.onload = function () { cb(String(reader.result || ''), file.name || ''); };
        reader.onerror = function () { cb('', file.name || ''); };
        reader.readAsText(file);
    });
    inp.click();
}

// 遮蔽敏感信息（API key），保留前后少量字符
function maskSecret(value) {
    const s = String(value || '');
    if (s.length <= 8) { return '••••••••'; }
    return s.slice(0, 6) + '••••••••' + s.slice(-4);
}

// 复制文本到剪贴板并弹出提示
function copyValue(ctx, value, label) {
    const text = String(value || '');
    if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(function () { ctx.toast(label + ' copied'); });
    }
}

// 选择音频文件并读取为 data URL：限制 300KB，编码后不超过后端 420KB 上限
function pickAudioFile(ctx, cb) {
    const inp = el('input');
    inp.type = 'file';
    inp.accept = 'audio/*,.mp3,.wav,.ogg,.m4a';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', function () {
        const file = inp.files && inp.files[0];
        inp.remove();
        if (!file) { return; }
        if (file.size > 300 * 1024) { ctx.toast('Audio file must be 300 KB or smaller', 'error'); return; }
        const reader = new FileReader();
        reader.onload = function () { cb(String(reader.result || '')); };
        reader.onerror = function () { ctx.toast('Could not read audio file', 'error'); };
        reader.readAsDataURL(file);
    });
    inp.click();
}

function tmpId(prefix) {
    return prefix + '_' + Math.random().toString(36).slice(2, 8);
}

function codeCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
}

// 按关键字过滤 listEditor 渲染出的 .item 行，不删除数据（隐藏不匹配项）
function wireListSearch(editorEl, inputEl) {
    function apply() {
        const q = inputEl.value.trim().toLowerCase();
        editorEl.querySelectorAll('.item').forEach(function (row) {
            const hay = Array.from(row.querySelectorAll('input,textarea,select')).map(function (n) {
                return n.type === 'checkbox' ? '' : String(n.value || '');
            }).join(' ').toLowerCase();
            row.hidden = !!q && hay.indexOf(q) < 0;
        });
    }
    inputEl.addEventListener('input', apply);
    return apply;
}

// 简易标签页：每个标签内容构建时一次性写入，切换仅隐藏/显示
function makeTabs(defs) {
    const wrap = el('div', 'tabs-wrap');
    const bar = el('div', 'tabs-bar');
    const panes = [];
    const defList = defs || [];
    defList.forEach(function (def, i) {
        const b = btn(def.label, 'tab-btn' + (i === 0 ? ' is-active' : ''));
        b.addEventListener('click', function () { select(i); });
        bar.appendChild(b);
        const pane = el('div', 'tab-pane');
        if (def.build) { def.build(pane); }
        if (i !== 0) { pane.hidden = true; }
        panes.push({ btn: b, pane: pane });
    });
    wrap.appendChild(bar);
    panes.forEach(function (p) { wrap.appendChild(p.pane); });
    function select(i) {
        panes.forEach(function (p, idx) {
            p.pane.hidden = idx !== i;
            p.btn.classList.toggle('is-active', idx === i);
        });
        if (defList[i] && defList[i].onShow) { defList[i].onShow(); }
    }
    return { el: wrap, select: select };
}

// 宽版弹层：用于 Discord 角色同步等配置弹窗
function openSheet(title, build) {
    const root = document.getElementById('modalRoot');
    root.hidden = false;
    root.innerHTML = '';
    const card = el('div', 'modal-card modal-card-wide');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    const head = el('div', 'modal-head');
    head.appendChild(el('h2', 'modal-title', title));
    const x = el('button', 'icon-btn');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.innerHTML = iconSvg('x', 16);
    head.appendChild(x);
    card.appendChild(head);
    const body = el('div', 'modal-body');
    card.appendChild(body);
    root.appendChild(card);
    function close() {
        root.hidden = true;
        root.innerHTML = '';
    }
    x.addEventListener('click', close);
    root.addEventListener('click', function (e) { if (e.target === root) { close(); } });
    build(body, close);
    return close;
}

// 带导入/导出按钮的数据工具栏，用于 10-Codes、Penal Codes 等可批量迁移的数据集
function dataToolbar(onExportJson, onExportCsv, onImport, onRefresh) {
    const bar = el('div', 'data-toolbar');
    const e1 = btn('Export JSON', 'btn-ghost btn-sm', 'copy');
    e1.addEventListener('click', onExportJson);
    const e2 = btn('Export CSV', 'btn-ghost btn-sm', 'copy');
    e2.addEventListener('click', onExportCsv);
    const im = btn('Import JSON / CSV', 'btn-ghost btn-sm', 'upload');
    im.addEventListener('click', function () { pickFile('.json,.csv,application/json,text/csv', onImport); });
    bar.appendChild(e1);
    bar.appendChild(e2);
    bar.appendChild(im);
    if (onRefresh) {
        const rf = btn('Refresh', 'btn-ghost btn-sm', 'swap');
        rf.addEventListener('click', onRefresh);
        bar.appendChild(rf);
    }
    return bar;
}

// 构造搜索框 + 工具栏输入行
function searchBar(placeholder) {
    const wrap = el('div', 'search-row');
    const inp = input({ placeholder: placeholder || 'Search' });
    inp.classList.add('search-input');
    wrap.appendChild(inp);
    return { el: wrap, input: inp };
}

// 卡片式单选：隐藏 input 保存值，点击卡片切换选中态
function cardChoice(name, current, options) {
    const wrap = el('div', 'choice-grid');
    const hid = document.createElement('input');
    hid.type = 'hidden';
    hid.dataset.name = name;
    hid.value = current || (options[0] && options[0].value) || '';
    wrap.appendChild(hid);
    const cards = [];
    function select(v) {
        hid.value = v;
        cards.forEach(function (c) { c.classList.toggle('is-active', c.dataset.value === v); });
        hid.dispatchEvent(new Event('input', { bubbles: true }));
    }
    options.forEach(function (opt) {
        const item = el('button', 'choice-card');
        item.type = 'button';
        item.dataset.value = opt.value;
        item.appendChild(el('span', 'choice-title', opt.label));
        if (opt.desc) { item.appendChild(el('span', 'choice-desc', opt.desc)); }
        item.addEventListener('click', function () { select(opt.value); });
        cards.push(item);
        wrap.appendChild(item);
    });
    cards.forEach(function (c) { c.classList.toggle('is-active', c.dataset.value === hid.value); });
    return wrap;
}

// 小标题 + 说明的通用配置区块
function sectionBlock(title, desc) {
    const box = el('div', 'panel-block');
    box.appendChild(el('h4', 'block-title', title));
    if (desc) { box.appendChild(hint(desc)); }
    return box;
}

async function saveImported(ctx, name, items, label) {
    const res = await ctx.request('collection', { name: name, items: items });
    ctx.applyCollection(name, res.value);
    ctx.toast('Imported ' + items.length + ' ' + label);
    await ctx.reload();
}

// 面板外框：返回按钮、标题、保存按钮与脏状态
function frame(ctx, meta, opts) {
    const o = opts || {};
    const root = el('div', 'panel');
    const back = el('button', 'panel-back');
    back.type = 'button';
    back.innerHTML = iconSvg('arrow-left', 14) + '<span>' + sectionLabel(ctx.section) + '</span>';
    back.addEventListener('click', ctx.goList);
    root.appendChild(back);

    const head = el('header', 'panel-head');
    const titles = el('div', 'panel-titles');
    const hrow = el('div', 'panel-title-row');
    const iconBox = el('span', 'panel-icon');
    iconBox.innerHTML = iconSvg(meta.icon || 'info', 20);
    hrow.appendChild(iconBox);
    hrow.appendChild(el('h1', 'panel-title', meta.title));
    titles.appendChild(hrow);
    if (meta.desc) { titles.appendChild(el('p', 'panel-desc', meta.desc)); }
    head.appendChild(titles);

    const actions = el('div', 'panel-actions');
    const status = el('span', 'save-state', '');
    actions.appendChild(status);
    let saveBtn = null;
    if (!o.readOnly) {
        saveBtn = btn(o.saveLabel || 'Save changes', 'btn-primary');
        saveBtn.disabled = true;
        actions.appendChild(saveBtn);
    }
    head.appendChild(actions);
    root.appendChild(head);

    const body = el('div', 'panel-body');
    root.appendChild(body);

    const api = {
        root: root,
        body: body,
        setDirty(isDirty) {
            if (!saveBtn) { return; }
            saveBtn.disabled = !isDirty;
            status.classList.remove('is-saved');
            status.classList.toggle('is-dirty', isDirty);
            status.textContent = isDirty ? 'Unsaved changes' : '';
            if (ctx.onDirtyChange) { ctx.onDirtyChange(isDirty); }
        },
        markSaved() {
            if (saveBtn) { saveBtn.disabled = true; }
            status.classList.remove('is-dirty');
            status.classList.add('is-saved');
            status.textContent = 'Saved';
            if (ctx.onDirtyChange) { ctx.onDirtyChange(false); }
            setTimeout(function () {
                if (status.textContent === 'Saved') {
                    status.textContent = '';
                    status.classList.remove('is-saved');
                }
            }, 2000);
        }
    };

    root.addEventListener('input', function () {
        if (saveBtn) {
            saveBtn.disabled = false;
            status.classList.remove('is-saved');
            status.classList.add('is-dirty');
            status.textContent = 'Unsaved changes';
            if (ctx.onDirtyChange) { ctx.onDirtyChange(true); }
        }
    });

    if (saveBtn) {
        saveBtn.addEventListener('click', async function () {
            saveBtn.disabled = true;
            status.textContent = 'Saving...';
            try {
                await o.onSave();
                api.markSaved();
            } catch (err) {
                api.setDirty(true);
                ctx.toast(err.message || 'Save failed', 'error');
            }
        });
    }
    return api;
}

const TONE_OPTIONS = [
    { value: 'chime', label: 'Chime' },
    { value: 'ping', label: 'Ping' },
    { value: 'alert', label: 'Alert' },
    { value: 'beep', label: 'Beep' },
    { value: 'none', label: 'None' }
];

// ============ Customization ============

function communityPanel(ctx) {
    const cfg = ctx.config.community || {};
    const p = frame(ctx, { title: 'Community information', desc: 'Community identity, links and voice keyword.', icon: 'building' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveConfig(ctx, {
                community: {
                    id: data.id,
                    name: data.name,
                    subname: data.subname,
                    logo: data.logo,
                    website: data.website,
                    showWebsite: data.showWebsite,
                    discord: data.discord,
                    showDiscord: data.showDiscord,
                    voiceKeyword: data.voiceKeyword
                }
            });
        }
    });
    const logoImg = el('img', 'logo-preview');
    logoImg.alt = '';
    logoImg.src = cfg.logo || '';
    const logoIn = input({ name: 'logo', value: cfg.logo || '', placeholder: '/media/images/server-logo.webp' });
    logoIn.addEventListener('input', function () { logoImg.src = logoIn.value; });

    // Community ID 只读 + 复制
    const idGroup = el('div', 'input-group');
    const idIn = input({ name: 'id', value: cfg.id || '' });
    idIn.readOnly = true;
    idGroup.appendChild(idIn);
    const idCopy = btn('Copy', 'btn-ghost', 'copy');
    idCopy.addEventListener('click', function () { copyValue(ctx, idIn.value, 'Community ID'); });
    idGroup.appendChild(idCopy);

    const c = card(
        field('Community ID', idGroup, 'Unique ID used by integrations. Change it from Community ID in System settings.'),
        grid2(
            field('Community name', input({ name: 'name', value: cfg.name || '', placeholder: 'San Diego' })),
            field('Subname', input({ name: 'subname', value: cfg.subname || '', placeholder: 'Roleplay community' }), 'Displayed below the community name on the portal.')
        ),
        grid2(
            field('Official website', input({ name: 'website', value: cfg.website || '', placeholder: 'https://example.com' })),
            field('Display website link', check('showWebsite', 'Show website link on the portal', !!cfg.showWebsite))
        ),
        grid2(
            field('Discord invite', input({ name: 'discord', value: cfg.discord || '', placeholder: 'https://discord.gg/...' })),
            field('Display Discord link', check('showDiscord', 'Show Discord link on the portal', !!cfg.showDiscord))
        ),
        grid2(
            field('Voice command keyword', input({ name: 'voiceKeyword', value: cfg.voiceKeyword || 'cad', placeholder: 'cad' }), 'Keyword spoken in game to open the CAD voice interface.'),
            field('Logo URL', logoIn)
        )
    );
    const prev = el('div', 'logo-row');
    prev.appendChild(logoImg);
    prev.appendChild(hint('Shown in the portal header and loading screen. Fully qualified URLs are allowed.'));
    c.appendChild(prev);
    p.body.appendChild(c);
    return p.root;
}

function stylePanel(ctx) {
    const theme = Object.assign({ accent: '#e2a33d', displayFont: 'Barlow Condensed' }, ctx.config.theme || {});
    const geo = ctx.config.geo || {};
    const terms = geo.terms || {};
    const labels = Object.assign({ civilian: 'Civilian', dmv: 'DMV', law: 'Law', police: 'Police', fire: 'Fire', ems: 'EMS', dispatch: 'Dispatch', admin: 'Admin' }, geo.menuLabels || {});
    const p = frame(ctx, { title: 'Style', desc: 'Accent color, typography and terminology settings.', icon: 'palette' }, {
        onSave: async function () {
            const data = readForm(p.body);
            const menuLabels = {};
            ['civilian', 'dmv', 'law', 'police', 'fire', 'ems', 'dispatch', 'admin'].forEach(function (k) {
                menuLabels[k] = data['geo_label_' + k];
            });
            await saveConfig(ctx, {
                theme: {
                    accent: data.accent,
                    displayFont: data.displayFont
                },
                geo: {
                    timezone: data.geo_timezone,
                    callIdFormat: data.geo_callIdFormat,
                    emergencyNumber: data.geo_emergencyNumber,
                    tenCodeName: data.geo_tenCodeName,
                    boloName: data.geo_boloName,
                    menuStyle: data.geo_menuStyle,
                    menuLabels: menuLabels,
                    terms: {
                        penalName: data.term_penalName,
                        chargeName: data.term_chargeName,
                        bailTypeName: data.term_bailTypeName,
                        bailAmountName: data.term_bailAmountName,
                        jailTimeName: data.term_jailTimeName,
                        currency: data.term_currency
                    }
                }
            });
        }
    });
    const accentControl = colorField('accent', theme.accent);
    p.body.appendChild(card(
        cardTitle('Theme'),
        hint('Default Ember palette. Additional theme presets and visual effects are planned for a later release.'),
        grid2(
            field('Accent color', accentControl, 'Used for highlights, active dots and primary buttons.'),
            field('Display font', select('displayFont', theme.displayFont, [
                { value: 'Barlow Condensed', label: 'Barlow Condensed — editorial' },
                { value: 'IBM Plex Sans', label: 'IBM Plex Sans — neutral' }
            ]), 'Applied to the portal masthead and card titles.')
        )
    ));
    const preview = card();
    preview.appendChild(cardTitle('Preview'));
    const round = cfgClone(ctx.config.community || {});
    const pv = el('div', 'theme-preview');
    const pvLogo = el('img', 'theme-preview-logo');
    pvLogo.src = round.logo || '';
    pvLogo.alt = '';
    const word = el('span', 'theme-preview-title');
    word.textContent = round.name || 'Community';
    const pill = el('span', 'theme-preview-dot');
    const pvBtn = el('span', 'theme-preview-btn');
    pvBtn.textContent = ctx.config.portal && ctx.config.portal.joinLabel ? ctx.config.portal.joinLabel : 'Join Discord';
    pv.appendChild(pvLogo);
    pv.appendChild(word);
    pv.appendChild(pill);
    pv.appendChild(pvBtn);
    preview.appendChild(pv);
    p.body.appendChild(preview);

    // 社区菜单样式：GTA 高卡片 / 经典紧凑磁贴
    const menuStyleCard = card(
        cardTitle('Community menu style'),
        cardChoice('geo_menuStyle', geo.menuStyle === 'classic' ? 'classic' : 'gta', [
            { value: 'gta', label: 'GTA V', desc: 'Tall character cards for Civilian, DMV, Law, Police, Fire, EMS, Dispatch and Admin.' },
            { value: 'classic', label: 'Classic', desc: 'Compact tiles in a single flat grid.' }
        ])
    );
    p.body.appendChild(menuStyleCard);

    function refreshPreview() {
        const data = readForm(p.body);
        const accent = /^#[0-9a-fA-F]{6}$/.test(data.accent || '') ? data.accent : '#e2a33d';
        document.documentElement.style.setProperty('--admin-preview-accent', accent);
        pv.style.setProperty('--pv-accent', accent);
        word.style.fontFamily = '"' + (data.displayFont === 'IBM Plex Sans' ? 'IBM Plex Sans' : 'Barlow Condensed') + '", "IBM Plex Sans", sans-serif';
        // 实时预览：未保存的强调色与字体立即套用到整个后台
        applyTheme({
            accent: accent,
            displayFont: data.displayFont
        });
    }
    p.body.addEventListener('input', refreshPreview);
    p.body.addEventListener('change', refreshPreview);
    refreshPreview();

    // 地理与术语设置：与公开配置同步，供门户、记录与日志使用
    const geoCard = card(cardTitle('Geographic & terminology settings'));

    // 序列化当前表单内的 geo 值，用于导出
    function currentGeo() {
        const data = readForm(p.body);
        const menuLabels = {};
        ['civilian', 'dmv', 'law', 'police', 'fire', 'ems', 'dispatch', 'admin'].forEach(function (k) {
            menuLabels[k] = data['geo_label_' + k];
        });
        return {
            timezone: data.geo_timezone,
            callIdFormat: data.geo_callIdFormat,
            emergencyNumber: data.geo_emergencyNumber,
            tenCodeName: data.geo_tenCodeName,
            boloName: data.geo_boloName,
            menuStyle: data.geo_menuStyle,
            menuLabels: menuLabels,
            terms: {
                penalName: data.term_penalName,
                chargeName: data.term_chargeName,
                bailTypeName: data.term_bailTypeName,
                bailAmountName: data.term_bailAmountName,
                jailTimeName: data.term_jailTimeName,
                currency: data.term_currency
            }
        };
    }
    // 把导入的 geo JSON 写回各输入框并标记为待保存
    function applyGeo(obj) {
        const g = obj && typeof obj === 'object' ? obj : {};
        const t = g.terms && typeof g.terms === 'object' ? g.terms : {};
        const ml = g.menuLabels && typeof g.menuLabels === 'object' ? g.menuLabels : {};
        function setVal(name, val) {
            const node = p.body.querySelector('[data-name="' + name + '"]');
            if (node && val !== undefined && val !== null) { node.value = String(val); }
        }
        setVal('geo_timezone', g.timezone);
        setVal('geo_callIdFormat', g.callIdFormat);
        setVal('geo_emergencyNumber', g.emergencyNumber);
        setVal('geo_tenCodeName', g.tenCodeName);
        setVal('geo_boloName', g.boloName);
        setVal('term_penalName', t.penalName);
        setVal('term_chargeName', t.chargeName);
        setVal('term_bailTypeName', t.bailTypeName);
        setVal('term_bailAmountName', t.bailAmountName);
        setVal('term_jailTimeName', t.jailTimeName);
        setVal('term_currency', t.currency);
        ['civilian', 'dmv', 'law', 'police', 'fire', 'ems', 'dispatch', 'admin'].forEach(function (k) {
            if (ml[k] !== undefined) { setVal('geo_label_' + k, ml[k]); }
        });
        if (g.menuStyle === 'classic' || g.menuStyle === 'gta') {
            const hid = p.body.querySelector('[data-name="geo_menuStyle"]');
            if (hid) {
                hid.value = g.menuStyle;
                const grid = hid.closest('.choice-grid');
                if (grid) {
                    grid.querySelectorAll('.choice-card').forEach(function (c) { c.classList.toggle('is-active', c.dataset.value === g.menuStyle); });
                }
            }
        }
        p.setDirty(true);
        refreshPreview();
        ctx.toast('Geographic settings loaded — save to apply');
    }
    const geoBar = el('div', 'data-toolbar');
    const geoUp = btn('Upload settings', 'btn-ghost btn-sm', 'upload');
    geoUp.addEventListener('click', function () {
        pickFile('.json,application/json', function (text, name) {
            try {
                const parsed = JSON.parse(text);
                applyGeo(parsed && parsed.geo ? parsed.geo : parsed);
            } catch (err) { ctx.toast('Invalid JSON file', 'error'); }
        });
    });
    const geoDown = btn('Export settings', 'btn-ghost btn-sm', 'download');
    geoDown.addEventListener('click', function () { downloadJson('t3-geo-settings.json', currentGeo()); });
    geoBar.appendChild(geoUp);
    geoBar.appendChild(geoDown);
    geoCard.appendChild(geoBar);

    // 呼叫编号示例与变量说明
    const callFmtIn = input({ name: 'geo_callIdFormat', value: geo.callIdFormat || '{YEAR2}{MONTH}{DAY}{ID}', placeholder: '{YEAR2}{MONTH}{DAY}{ID}' });
    const exampleBox = el('span', 'callid-example mono');
    const varsBox = el('div', 'callid-vars');
    varsBox.hidden = true;
    varsBox.appendChild(el('div', 'vars-title', 'Call ID variables'));
    [
        ['{YEAR2}', 'Last two digits of the year (26)'],
        ['{YEAR4}', 'Full four-digit year (2026)'],
        ['{MONTH}', 'Two-digit month (01–12)'],
        ['{DAY}', 'Two-digit day (01–31)'],
        ['{ID}', 'Incrementing call number']
    ].forEach(function (pair) {
        const row = el('div', 'var-row');
        row.appendChild(el('code', 'var-token', pair[0]));
        row.appendChild(el('span', 'var-desc', pair[1]));
        varsBox.appendChild(row);
    });
    function updateExample() {
        const now = new Date();
        const pad = function (n) { return (n < 10 ? '0' : '') + n; };
        const vals = {
            '{YEAR2}': String(now.getFullYear()).slice(-2),
            '{YEAR4}': String(now.getFullYear()),
            '{MONTH}': pad(now.getMonth() + 1),
            '{DAY}': pad(now.getDate()),
            '{ID}': '0007'
        };
        let out = callFmtIn.value || '';
        Object.keys(vals).forEach(function (k) { out = out.split(k).join(vals[k]); });
        exampleBox.textContent = 'Example: ' + out;
    }
    callFmtIn.addEventListener('input', updateExample);
    updateExample();
    const varsBtn = btn('View call ID variables', 'btn-ghost btn-sm');
    varsBtn.addEventListener('click', function () { varsBox.hidden = !varsBox.hidden; });
    const callFmtWrap = el('div', 'stack-sm');
    const callFmtRow = el('div', 'input-group');
    callFmtRow.appendChild(callFmtIn);
    callFmtRow.appendChild(varsBtn);
    callFmtWrap.appendChild(callFmtRow);
    callFmtWrap.appendChild(exampleBox);
    callFmtWrap.appendChild(varsBox);

    geoCard.appendChild(grid2(
        field('Timezone', select('geo_timezone', geo.timezone || 'UTC', [
            { value: 'UTC', label: 'UTC' },
            { value: 'America/New_York', label: 'Eastern — America/New_York' },
            { value: 'America/Chicago', label: 'Central — America/Chicago' },
            { value: 'America/Denver', label: 'Mountain — America/Denver' },
            { value: 'America/Los_Angeles', label: 'Pacific — America/Los_Angeles' },
            { value: 'Europe/London', label: 'Europe/London' },
            { value: 'Europe/Berlin', label: 'Europe/Berlin' },
            { value: 'Asia/Shanghai', label: 'Asia/Shanghai' },
            { value: 'Australia/Sydney', label: 'Australia/Sydney' }
        ]), 'Used for log timestamps and call numbering.'),
        field('Emergency number', input({ name: 'geo_emergencyNumber', value: geo.emergencyNumber || '911', placeholder: '911' }))
    ));
    geoCard.appendChild(grid2(
        field('Dispatch call ID format', callFmtWrap),
        field('10-Code name', input({ name: 'geo_tenCodeName', value: geo.tenCodeName || '10-Code', placeholder: '10-Code' }))
    ));
    geoCard.appendChild(field('BOLO name', input({ name: 'geo_boloName', value: geo.boloName || 'BOLO', placeholder: 'BOLO' })));
    geoCard.appendChild(el('span', 'field-label', 'Legal & financial terms'));
    geoCard.appendChild(grid2(
        field('Code book name', input({ name: 'term_penalName', value: terms.penalName || 'Penal Codes', placeholder: 'Penal Codes' })),
        field('Charge type name', input({ name: 'term_chargeName', value: terms.chargeName || 'Charges', placeholder: 'Charges' })),
        field('Bail type name', input({ name: 'term_bailTypeName', value: terms.bailTypeName || 'Bail Type', placeholder: 'Bail Type' })),
        field('Bail amount name', input({ name: 'term_bailAmountName', value: terms.bailAmountName || 'Bail Amount', placeholder: 'Bail Amount' })),
        field('Jail time name', input({ name: 'term_jailTimeName', value: terms.jailTimeName || 'Jail Time', placeholder: 'Jail Time' })),
        field('Currency symbol', input({ name: 'term_currency', value: terms.currency || '$', placeholder: '$' }))
    ));
    geoCard.appendChild(el('span', 'field-label', 'Community menu labels'));
    geoCard.appendChild(grid2(
        field('Civilian label', input({ name: 'geo_label_civilian', value: labels.civilian })),
        field('DMV label', input({ name: 'geo_label_dmv', value: labels.dmv })),
        field('Law label', input({ name: 'geo_label_law', value: labels.law })),
        field('Police label', input({ name: 'geo_label_police', value: labels.police })),
        field('Fire label', input({ name: 'geo_label_fire', value: labels.fire })),
        field('EMS label', input({ name: 'geo_label_ems', value: labels.ems })),
        field('Dispatch label', input({ name: 'geo_label_dispatch', value: labels.dispatch })),
        field('Admin label', input({ name: 'geo_label_admin', value: labels.admin }))
    ));
    p.body.appendChild(geoCard);
    return p.root;
}

function cfgClone(v) { return clone(v); }

function loginPanel(ctx) {
    const portal = ctx.config.portal || {};
    const p = frame(ctx, { title: 'Custom login screen', desc: 'Custom domain, background, tint and portal copy.', icon: 'log-in' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveConfig(ctx, {
                discordUrl: data.discordUrl,
                portal: {
                    customDomain: data.customDomain,
                    joinLabel: data.joinLabel,
                    waitingText: data.waitingText,
                    offlineText: data.offlineText,
                    onlineText: data.onlineText,
                    showLoopCount: data.showLoopCount,
                    showLoopDots: data.showLoopDots,
                    showRoster: data.showRoster,
                    background: data.background,
                    backgroundTint: data.backgroundTint,
                    backgroundShade: data.backgroundShade
                }
            });
        }
    });

    // 自定义域名：展示当前社区地址与自定义域设置
    const origin = window.location.origin;
    const urlGroup = el('div', 'input-group');
    const urlIn = input({ name: 'communityUrl', value: origin });
    urlIn.readOnly = true;
    urlGroup.appendChild(urlIn);
    const urlCopy = btn('Copy', 'btn-ghost', 'copy');
    urlCopy.addEventListener('click', function () { copyValue(ctx, origin, 'Community URL'); });
    urlGroup.appendChild(urlCopy);
    const domainIn = input({ name: 'customDomain', value: portal.customDomain || '', placeholder: 'cad.example.com' });
    const domainStatus = el('p', 'field-hint');
    function updateDomainStatus() {
        const d = domainIn.value.trim().toLowerCase();
        if (!d) { domainStatus.textContent = 'Using the default community URL above.'; return; }
        domainStatus.textContent = 'Custom domain saves as https://' + d.replace(/^https?:\/\//, '').replace(/\/.*$/, '') + '/ once you click Save changes.';
    }
    domainIn.addEventListener('input', updateDomainStatus);
    updateDomainStatus();
    const domainCard = card(
        cardTitle('Custom login screen domain'),
        field('Community URL', urlGroup, 'Share this URL with members to reach the community portal.'),
        field('Choose your domain', domainIn, 'You must own the domain and point it to this server. Enter the hostname only, for example cad.example.com.'),
        domainStatus
    );
    const tutorial = el('a', 'link-inline', 'Read the custom domain guide');
    tutorial.href = '#';
    tutorial.addEventListener('click', function (e) {
        e.preventDefault();
        ctx.toast('Point a DNS CNAME record for your domain to this server, then save the domain here.', 'info');
    });
    domainCard.appendChild(tutorial);
    p.body.appendChild(domainCard);

    const appearance = card(
        cardTitle('Background'),
        grid2(
            field('Background image URL', input({ name: 'background', value: portal.background || '', placeholder: '/media/images/portal-bg.webp' }), 'Leave empty for a flat tinted background.'),
            field('Background tint', colorField('backgroundTint', portal.backgroundTint || '#101114'))
        ),
        field('Shade strength', rangeField('backgroundShade', typeof portal.backgroundShade === 'number' ? portal.backgroundShade : 0.45, { min: 0, max: 1, step: 0.05 }), 'How strongly the tint covers the background image.')
    );
    p.body.appendChild(appearance);

    const copy = card(
        cardTitle('Portal copy'),
        grid2(
            field('Join button label', input({ name: 'joinLabel', value: portal.joinLabel || '', placeholder: 'Join Discord' }), 'Empty hides the button.'),
            field('Button URL', input({ name: 'discordUrl', value: ctx.config.discordUrl || '#', placeholder: 'https://discord.gg/...' })),
            field('Waiting text', input({ name: 'waitingText', value: portal.waitingText || '', placeholder: 'Waiting for sync' })),
            field('Offline text', input({ name: 'offlineText', value: portal.offlineText || '', placeholder: 'Server offline' }))
        ),
        field('Online text', input({ name: 'onlineText', value: portal.onlineText || '', placeholder: '{count} {players} connected — {server}' }), 'Tokens: {count} players online, {players} player/players, {server} server name.')
    );
    p.body.appendChild(copy);

    const layout = card(cardTitle('Layout'));
    const checks = el('div', 'check-grid');
    checks.appendChild(check('showLoopCount', 'Show loop counter', portal.showLoopCount !== false));
    checks.appendChild(check('showLoopDots', 'Show loop dots', portal.showLoopDots !== false));
    checks.appendChild(check('showRoster', 'Show player roster', portal.showRoster !== false));
    layout.appendChild(checks);
    p.body.appendChild(layout);
    return p.root;
}

function communityIdPanel(ctx) {
    const cfg = ctx.config.community || {};
    const p = frame(ctx, { title: 'Community ID', desc: 'Unique ID used by integrations and external services.', icon: 'hash' }, { readOnly: true });
    const curGroup = el('div', 'input-group');
    const curIn = input({ name: 'communityIdCurrent', value: cfg.id || '' });
    curIn.readOnly = true;
    curGroup.appendChild(curIn);
    const copyBtn = btn('Copy', 'btn-ghost', 'copy');
    copyBtn.addEventListener('click', function () { copyValue(ctx, curIn.value, 'Community ID'); });
    curGroup.appendChild(copyBtn);

    const newIn = input({ name: 'communityIdNew', value: '', placeholder: 'new-community-id' });
    const status = el('p', 'field-hint');
    const requestBtn = btn('Request Change', 'btn-primary');
    requestBtn.disabled = true;
    const pattern = /^[a-z0-9][a-z0-9-]{2,39}$/;
    function validate() {
        const v = newIn.value.trim().toLowerCase();
        if (!v) { status.textContent = 'Lowercase letters, numbers and hyphens, 3–40 characters.'; requestBtn.disabled = true; return; }
        if (!pattern.test(v)) { status.textContent = 'Invalid ID — use 3–40 lowercase letters, numbers or hyphens.'; requestBtn.disabled = true; return; }
        if (v === String(curIn.value || '').toLowerCase()) { status.textContent = 'That is already the current community ID.'; requestBtn.disabled = true; return; }
        status.textContent = 'New ID will replace "' + curIn.value + '" everywhere integrations use it.';
        requestBtn.disabled = false;
    }
    newIn.addEventListener('input', validate);
    requestBtn.addEventListener('click', async function () {
        const v = newIn.value.trim().toLowerCase();
        if (!pattern.test(v)) { return; }
        const ok = await confirmDialog({
            title: 'Change community ID?',
            desc: 'Your community ID will change from "' + curIn.value + '" to "' + v + '". Update any FiveM resource or permission key that uses the old ID.',
            confirmLabel: 'Change ID',
            danger: true
        });
        if (!ok) { return; }
        try {
            await saveConfig(ctx, { community: { id: v } });
            await ctx.reload();
        } catch (err) { ctx.toast(err.message || 'Could not change community ID', 'error'); }
    });
    p.body.appendChild(card(
        cardTitle('Current community ID'),
        field('Community ID', curGroup, 'Used by the game server, portal links and permission keys to address this community.'),
        sectionBlock('Change community ID', 'Changing the ID takes effect immediately for the website. External integrations that store the old value must be updated.'),
        field('New community ID', newIn),
        status,
        requestBtn
    ));
    return p.root;
}

function departmentsPanel(ctx) {
    const limit = ctx.admin.limits.maxDepartments;
    const state = {
        agencies: clone(ctx.admin.agencies || []),
        departments: clone(ctx.config.departments || [])
    };
    const p = frame(ctx, { title: 'Departments', desc: 'Agencies, departments and who can access them.', icon: 'layers' }, {
        onSave: async function () {
            await saveConfig(ctx, { departments: state.departments });
            const res = await ctx.request('collection', { name: 'agencies', items: state.agencies });
            ctx.applyCollection('agencies', res.value);
            ctx.toast('Departments saved');
        }
    });
    const holder = el('div', 'dept-builder');
    const search = searchBar('Search agencies and departments');
    p.body.appendChild(search.el);
    p.body.appendChild(card(hint('Up to ' + limit + ' departments. Agencies group departments — each agency shows how many departments belong to it. The ID is what players type in game with /dept <id>. Hidden departments stay selectable in game but disappear from the portal carousel.')));
    p.body.appendChild(holder);

    function agencyById(id) {
        return state.agencies.find(function (a) { return a.id === id; });
    }

    function makeDeptRow(dept) {
        const row = el('div', 'dept-row');
        const head = el('div', 'dept-row-head');
        head.appendChild(el('span', 'dept-row-title', dept.label || 'New department'));
        const del = btn('Remove', 'btn-ghost btn-sm', 'x');
        del.addEventListener('click', function () {
            const depts = state.departments.filter(function (d) { return d !== dept; });
            state.departments = depts;
            p.setDirty(true);
            render();
        });
        head.appendChild(del);
        row.appendChild(head);

        const labelIn = input({ value: dept.label || '', placeholder: 'Police' });
        labelIn.addEventListener('input', function () { dept.label = labelIn.value; head.querySelector('.dept-row-title').textContent = labelIn.value || 'New department'; });
        const roleIn = input({ value: dept.role || '', placeholder: 'Patrol and investigations' });
        roleIn.addEventListener('input', function () { dept.role = roleIn.value; });
        const colorWrap = colorField('dept_color_' + (dept.id || 'x'), dept.color || '#8b929c');
        colorWrap.addEventListener('input', function () {
            const hex = colorWrap.querySelector('.color-hex');
            if (hex) { dept.color = hex.value; }
        });
        const idIn = input({ value: dept.id || '', placeholder: 'police' });
        idIn.addEventListener('input', function () { dept.id = idIn.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''); });
        const linkIn = input({ value: dept.link || '', placeholder: '/dept/police' });
        linkIn.addEventListener('input', function () { dept.link = linkIn.value; });
        const shown = check('dept_visible_' + (dept.id || 'x'), 'Shown on portal', dept.visible !== false);
        const box = shown.querySelector('input');
        box.addEventListener('change', function () { dept.visible = box.checked; });
        const agencySel = select('dept_agency_' + (dept.id || 'x'), dept.agencyId || '', [{ value: '', label: 'Unassigned' }].concat(state.agencies.map(function (a) { return { value: a.id, label: a.name || 'Untitled agency' }; })));
        agencySel.addEventListener('change', function () { dept.agencyId = agencySel.value; p.setDirty(true); render(); });

        row.appendChild(grid2(
            field('Department name', labelIn),
            field('Description', roleIn)
        ));
        row.appendChild(grid2(
            field('Color', colorWrap),
            field('ID', idIn),
            field('Link', linkIn)
        ));
        row.appendChild(grid2(
            field('Agency', agencySel),
            field('Visibility', shown)
        ));
        return row;
    }

    function applySearch() {
        const q = search.input.value.trim().toLowerCase();
        holder.querySelectorAll('.dept-row').forEach(function (row) {
            const hay = Array.from(row.querySelectorAll('input,select')).map(function (n) { return n.type === 'checkbox' ? '' : n.value; }).join(' ').toLowerCase();
            row.hidden = !!q && hay.indexOf(q) < 0;
        });
        holder.querySelectorAll('.agency-card').forEach(function (c) {
            if (!q) { c.hidden = false; return; }
            const own = Array.from(c.querySelectorAll(':scope > .agency-head input')).map(function (n) { return n.value; }).join(' ').toLowerCase();
            const anyRow = Array.from(c.querySelectorAll('.dept-row')).some(function (r) { return !r.hidden; });
            c.hidden = !(own.indexOf(q) >= 0 || anyRow);
        });
    }
    search.input.addEventListener('input', applySearch);

    function render() {
        holder.innerHTML = '';

        // 机构列表
        const agCard = card(cardTitle('Agencies'));
        const agHead = el('div', 'toolbar-row');
        const addAg = btn('Add Agency', 'btn-primary btn-sm', 'plus');
        addAg.addEventListener('click', function () {
            state.agencies.push({ id: tmpId('ag'), name: '', description: '', color: '#5f7ea8' });
            p.setDirty(true);
            render();
        });
        agHead.appendChild(addAg);
        agCard.appendChild(agHead);
        if (!state.agencies.length) { agCard.appendChild(el('div', 'empty-state', 'No agencies yet. Add an agency to group departments.')); }

        state.agencies.forEach(function (ag) {
            const box = el('div', 'agency-card');
            const head = el('div', 'agency-head');
            const nameIn = input({ value: ag.name || '', placeholder: 'Agency name' });
            nameIn.addEventListener('input', function () { ag.name = nameIn.value; applySearch(); });
            const descIn = input({ value: ag.description || '', placeholder: 'Short description' });
            descIn.addEventListener('input', function () { ag.description = descIn.value; });
            const colorWrap = colorField('ag_color_' + ag.id, ag.color || '#5f7ea8');
            colorWrap.addEventListener('input', function () {
                const hex = colorWrap.querySelector('.color-hex');
                if (hex) { ag.color = hex.value; }
            });
            const count = state.departments.filter(function (d) { return d.agencyId === ag.id; }).length;
            head.appendChild(el('span', 'agency-name', (ag.name || 'Untitled agency') + ' · ' + count + ' department' + (count === 1 ? '' : 's')));
            const openBtn = btn('Open', 'btn-ghost btn-sm');
            const moreBtn = btn('More actions', 'btn-ghost btn-sm');
            const moreBox = el('div', 'agency-more');
            moreBox.hidden = true;
            const addDept = btn('Add department', 'btn-ghost btn-sm', 'plus');
            addDept.addEventListener('click', function () {
                if (state.departments.length >= limit) { ctx.toast('Department limit reached', 'error'); return; }
                state.departments.push({ id: tmpId('d'), label: 'New department', role: '', color: ag.color || '#8b929c', visible: true, link: '', agencyId: ag.id });
                p.setDirty(true); render();
            });
            const removeAg = btn('Delete agency', 'btn-ghost btn-sm', 'x');
            removeAg.addEventListener('click', async function () {
                const ok = await confirmDialog({ title: 'Delete agency?', desc: 'Departments in "' + (ag.name || 'Untitled agency') + '" will become unassigned. Departments themselves are not deleted.', confirmLabel: 'Delete agency', danger: true });
                if (!ok) { return; }
                state.agencies = state.agencies.filter(function (a) { return a !== ag; });
                state.departments.forEach(function (d) { if (d.agencyId === ag.id) { d.agencyId = ''; } });
                p.setDirty(true); render();
            });
            moreBox.appendChild(addDept);
            moreBox.appendChild(removeAg);
            moreBtn.addEventListener('click', function () { moreBox.hidden = !moreBox.hidden; });
            head.appendChild(openBtn);
            head.appendChild(moreBtn);
            box.appendChild(head);
            box.appendChild(moreBox);
            box.appendChild(grid2(
                field('Agency name', nameIn),
                field('Description', descIn)
            ));
            box.appendChild(field('Color', colorWrap));
            const listBox = el('div', 'dept-list');
            const linked = state.departments.filter(function (d) { return d.agencyId === ag.id; });
            if (!linked.length) { listBox.appendChild(el('div', 'empty-state', 'No departments in this agency yet. Use More actions → Add department.')); }
            linked.forEach(function (d) { listBox.appendChild(makeDeptRow(d)); });
            box.appendChild(listBox);
            agCard.appendChild(box);
        });
        holder.appendChild(agCard);

        // 未分配部门的机构
        const loose = state.departments.filter(function (d) { return !d.agencyId || !agencyById(d.agencyId); });
        const looseCard = card(cardTitle('Unassigned departments'));
        const addLoose = btn('Add department', 'btn-ghost btn-sm', 'plus');
        addLoose.addEventListener('click', function () {
            if (state.departments.length >= limit) { ctx.toast('Department limit reached', 'error'); return; }
            state.departments.push({ id: tmpId('d'), label: 'New department', role: '', color: '#8b929c', visible: true, link: '', agencyId: '' });
            p.setDirty(true); render();
        });
        looseCard.appendChild(addLoose);
        if (!loose.length) { looseCard.appendChild(el('div', 'empty-state', 'No unassigned departments.')); }
        loose.forEach(function (d) { looseCard.appendChild(makeDeptRow(d)); });
        holder.appendChild(looseCard);
        applySearch();
    }
    render();
    return p.root;
}

// ============ Personnel & Access ============

// Discord 角色同步配置弹窗：账户、权限密钥、Discord 集成面板共用
function openRoleSyncEditor(ctx) {
    openSheet('Discord role sync', function (body, close) {
        body.appendChild(hint('Map Discord roles to CAD permissions. Members run /sync in Discord to apply their roles to their CAD account.'));
        const editor = listEditor({
            items: (ctx.admin.discordRoleSync && ctx.admin.discordRoleSync.mappings) || [],
            addLabel: 'Add mapping',
            blank: function () { return { discordRole: '', cadRole: 'dispatcher' }; },
            fields: [
                { key: 'discordRole', label: 'Discord role', placeholder: 'Dispatcher' },
                { key: 'cadRole', label: 'CAD role', type: 'select', options: [
                    { value: 'admin', label: 'Admin' },
                    { value: 'moderator', label: 'Moderator' },
                    { value: 'dispatcher', label: 'Dispatcher' }
                ] }
            ]
        });
        body.appendChild(editor.el);
        const actions = el('div', 'modal-actions');
        const cancel = btn('Cancel', 'btn-ghost');
        cancel.addEventListener('click', close);
        const save = btn('Save mappings', 'btn-primary');
        save.addEventListener('click', async function () {
            try {
                await saveCollection(ctx, 'discordRoleSync', { mappings: editor.read() });
                close();
            } catch (err) { ctx.toast(err.message || 'Save failed', 'error'); }
        });
        actions.appendChild(cancel);
        actions.appendChild(save);
        body.appendChild(actions);
    });
}

// 角色同步提示卡片（账号 / 权限密钥面板顶部复用）
function roleSyncCard(ctx) {
    const box = card(
        cardTitle('Discord role sync'),
        hint('Map Discord roles to CAD permissions. Members run /sync in Discord to apply their roles.')
    );
    const configure = btn('Configure', 'btn-ghost', 'settings');
    configure.addEventListener('click', function () { openRoleSyncEditor(ctx); });
    box.appendChild(configure);
    return box;
}

// 邀请成员卡片：复制社区地址与社区 ID
function inviteCard(ctx) {
    const cfg = ctx.config.community || {};
    const box = card(
        cardTitle('Invite members'),
        hint('Share these with members so they can join the community portal and connect their account.')
    );
    const row = el('div', 'toolbar-row');
    const copyUrl = btn('Copy community URL', 'btn-ghost btn-sm', 'copy');
    copyUrl.addEventListener('click', function () { copyValue(ctx, window.location.origin, 'Community URL'); });
    const copyId = btn('Copy community ID', 'btn-ghost btn-sm', 'copy');
    copyId.addEventListener('click', function () { copyValue(ctx, cfg.id || '', 'Community ID'); });
    row.appendChild(copyUrl);
    row.appendChild(copyId);
    box.appendChild(row);
    return box;
}

function accountsPanel(ctx) {
    const me = ctx.account;
    const p = frame(ctx, { title: 'Accounts', desc: 'Create accounts and manage their access.', icon: 'user' }, { readOnly: true });

    // 顶部：Discord 角色同步 + 邀请成员
    p.body.appendChild(grid2(roleSyncCard(ctx), inviteCard(ctx)));

    p.body.appendChild(card(
        hint('Admin sections control which parts of this console an account can open and change. Roles are starting presets — admin: all sections, moderator: customization and records, dispatcher: records. Suspended and banned accounts cannot sign in. The community owner always has full access and is changed only through Transfer ownership.')
    ));

    // 状态标签 + 搜索 + 刷新 + 更多操作
    const tabs = el('div', 'status-tabs');
    const statuses = [
        { id: 'active', label: 'Active' },
        { id: 'suspended', label: 'Suspended' },
        { id: 'banned', label: 'Banned' }
    ];
    const accounts = ctx.admin.accounts || [];
    const tabBtns = {};
    let currentStatus = 'active';
    statuses.forEach(function (st) {
        const count = accounts.filter(function (a) { return (a.status || (a.disabled ? 'suspended' : 'active')) === st.id; }).length;
        const b = btn(st.label + ' (' + count + ')', 'tab-btn' + (st.id === 'active' ? ' is-active' : ''));
        b.dataset.status = st.id;
        b.addEventListener('click', function () {
            currentStatus = st.id;
            Object.keys(tabBtns).forEach(function (k) { tabBtns[k].classList.toggle('is-active', k === currentStatus); });
            applyFilter();
        });
        tabBtns[st.id] = b;
        tabs.appendChild(b);
    });
    p.body.appendChild(tabs);

    const search = searchBar('Search accounts');
    const barRow = el('div', 'toolbar-row');
    barRow.appendChild(search.el);
    const refreshBtn = btn('Refresh', 'btn-ghost btn-sm', 'swap');
    refreshBtn.addEventListener('click', function () { ctx.reload(); });
    barRow.appendChild(refreshBtn);
    // 更多账号操作菜单
    const moreWrap = el('div', 'menu-wrap');
    const moreBtn = btn('More account actions', 'btn-ghost btn-sm', 'chevron-down');
    const moreMenu = el('div', 'menu-pop');
    moreMenu.hidden = true;
    const expCsv = btn('Export accounts CSV', 'menu-item');
    expCsv.addEventListener('click', function () {
        downloadCsv('t3-accounts.csv', ['username', 'displayName', 'unit', 'role', 'status', 'lastLogin'], accounts.map(function (a) {
            return [a.username, a.displayName || '', a.unit || '', a.role, a.status || (a.disabled ? 'suspended' : 'active'), a.lastLogin ? new Date(a.lastLogin).toISOString() : ''];
        }));
        moreMenu.hidden = true;
    });
    const copyNames = btn('Copy usernames', 'menu-item');
    copyNames.addEventListener('click', function () { copyValue(ctx, accounts.map(function (a) { return a.username; }).join(', '), 'Usernames'); moreMenu.hidden = true; });
    const copyUrl2 = btn('Copy community URL', 'menu-item');
    copyUrl2.addEventListener('click', function () { copyValue(ctx, window.location.origin, 'Community URL'); moreMenu.hidden = true; });
    moreMenu.appendChild(expCsv);
    moreMenu.appendChild(copyNames);
    moreMenu.appendChild(copyUrl2);
    moreBtn.addEventListener('click', function () { moreMenu.hidden = !moreMenu.hidden; });
    moreWrap.appendChild(moreBtn);
    moreWrap.appendChild(moreMenu);
    barRow.appendChild(moreWrap);
    p.body.appendChild(barRow);

    // 新建账户
    const newCard = card(cardTitle('New account'));
    const u = input({ name: 'username', placeholder: 'jdoe' });
    const d = input({ name: 'displayName', placeholder: 'John Doe' });
    const unit = input({ name: 'unit', placeholder: 'A-01' });
    const role = select('role', 'dispatcher', [
        { value: 'admin', label: 'Admin' },
        { value: 'moderator', label: 'Moderator' },
        { value: 'dispatcher', label: 'Dispatcher' }
    ]);
    const statusSel = select('status', 'active', [
        { value: 'active', label: 'Active' },
        { value: 'suspended', label: 'Suspended' },
        { value: 'banned', label: 'Banned' }
    ]);
    const pw = input({ name: 'password', type: 'password', placeholder: 'At least 4 characters', autocomplete: 'new-password' });
    newCard.appendChild(grid2(
        field('Username', u),
        field('Display name', d),
        field('Unit', unit),
        field('Role', role),
        field('Status', statusSel),
        field('Password', pw)
    ));
    const createBtn = btn('Create account', 'btn-primary', 'plus');
    createBtn.addEventListener('click', async function () {
        try {
            await ctx.request('account/save', readForm(newCard));
            ctx.toast('Account created');
            await ctx.reload();
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    newCard.appendChild(el('div', 'card-actions')).appendChild(createBtn);
    p.body.appendChild(newCard);

    const listBox = el('div', 'item-list');
    accounts.forEach(function (acc) {
        const isOwner = acc.role === 'owner';
        const isMe = acc.id === me.id;
        const accStatus = acc.status || (acc.disabled ? 'suspended' : 'active');
        const c = el('div', 'card account-card');
        c.dataset.status = accStatus;
        const head = el('div', 'account-head');
        head.appendChild(el('strong', 'account-username', acc.username));
        head.appendChild(el('span', 'role-badge' + (isOwner ? ' is-owner' : ''), acc.role));
        head.appendChild(el('span', 'role-badge status-badge is-' + accStatus, accStatus));
        if (isMe) { head.appendChild(el('span', 'tag-you', 'You')); }
        head.appendChild(el('span', 'account-meta', 'ID ' + acc.id + ' · Last login ' + fmtTime(acc.lastLogin)));
        c.appendChild(head);

        const fields = el('div', 'grid-2');
        fields.appendChild(field('Username', input({ name: 'username', value: acc.username })));
        fields.appendChild(field('Display name', input({ name: 'displayName', value: acc.displayName || '' })));
        fields.appendChild(field('Unit', input({ name: 'unit', value: acc.unit || '', placeholder: 'A-01' })));
        if (isOwner) {
            const locked = el('div', 'input input-locked');
            locked.appendChild(el('span', '', 'Owner — use Transfer ownership to change'));
            fields.appendChild(field('Role', locked));
        } else {
            fields.appendChild(field('Role', select('role', acc.role, [
                { value: 'admin', label: 'Admin' },
                { value: 'moderator', label: 'Moderator' },
                { value: 'dispatcher', label: 'Dispatcher' }
            ])));
        }
        fields.appendChild(field('New password', input({ name: 'password', type: 'password', placeholder: 'Leave blank to keep current', autocomplete: 'new-password' })));
        if (isOwner) {
            const lockedStatus = el('div', 'input input-locked');
            lockedStatus.appendChild(el('span', '', 'Active — owner cannot be suspended'));
            fields.appendChild(field('Status', lockedStatus));
        } else {
            const stSel = select('status', accStatus, [
                { value: 'active', label: 'Active — can sign in' },
                { value: 'suspended', label: 'Suspended — sign in blocked' },
                { value: 'banned', label: 'Banned — sign in blocked' }
            ]);
            if (isMe) { stSel.disabled = true; }
            fields.appendChild(field('Status', stSel, isMe ? 'You cannot change your own status.' : 'Suspended and banned accounts are blocked from signing in.'));
        }
        c.appendChild(fields);

        if (!isOwner) {
            const perms = acc.permissions || [];
            const permBox = el('div', 'account-perms');
            permBox.appendChild(el('span', 'field-label', 'Admin sections'));
            const permGrid = el('div', 'perm-grid');
            SECTIONS.forEach(function (sec) {
                permGrid.appendChild(check('perm_' + sec.id, sec.label, perms.indexOf(sec.id) >= 0));
            });
            permBox.appendChild(permGrid);
            permBox.appendChild(el('p', 'field-hint', 'Checked sections can be opened and edited by this account. Owner always has full access.'));
            c.appendChild(permBox);
        }

        const actions = el('div', 'card-actions');
        const saveBtn = btn('Save', 'btn-primary', 'check');
        saveBtn.addEventListener('click', async function () {
            const data = readForm(c);
            if (!data.password) { delete data.password; }
            data.id = acc.id;
            if (isOwner) {
                delete data.role;
                delete data.status;
                delete data.disabled;
            } else {
                data.permissions = SECTIONS.map(function (s) { return s.id; }).filter(function (id) { return !!data['perm_' + id]; });
                SECTIONS.forEach(function (s) { delete data['perm_' + s.id]; });
            }
            try {
                await ctx.request('account/save', data);
                ctx.toast('Account updated');
                await ctx.reload();
            } catch (err) { ctx.toast(err.message, 'error'); }
        });
        actions.appendChild(saveBtn);
        if (!isOwner && !isMe) {
            const del = btn('Delete', 'btn-danger', 'trash');
            del.addEventListener('click', async function () {
                const ok = await confirmDialog({
                    title: 'Delete account?',
                    desc: 'The account "' + acc.username + '" will lose access immediately. This cannot be undone.',
                    confirmLabel: 'Delete account',
                    danger: true,
                    requireText: acc.username
                });
                if (!ok) { return; }
                try {
                    await ctx.request('account/delete', { id: acc.id });
                    ctx.toast('Account deleted');
                    await ctx.reload();
                } catch (err) { ctx.toast(err.message, 'error'); }
            });
            actions.appendChild(del);
        }
        c.appendChild(actions);
        listBox.appendChild(c);
    });
    p.body.appendChild(listBox);

    function applyFilter() {
        const q = search.input.value.trim().toLowerCase();
        listBox.querySelectorAll('.account-card').forEach(function (c) {
            const matchStatus = c.dataset.status === currentStatus;
            const hay = Array.from(c.querySelectorAll('input,select')).map(function (n) { return n.type === 'password' ? '' : n.value; }).join(' ').toLowerCase() + ' ' + c.querySelector('.account-username').textContent.toLowerCase();
            c.hidden = !matchStatus || (!!q && hay.indexOf(q) < 0);
        });
    }
    search.input.addEventListener('input', applyFilter);
    applyFilter();
    return p.root;
}

function identifiersPanel(ctx) {
    const p = frame(ctx, { title: 'Unit identifiers', desc: 'Callsigns and assignments for community members.', icon: 'idcard' }, {
        onSave: async function () { await saveCollection(ctx, 'unitAssignments', editor.read()); }
    });
    p.body.appendChild(card(hint('Search by username or callsign to find a member\'s unit assignment. Assignments show on the CAD unit list and in dispatch.')));
    const barRow = el('div', 'toolbar-row');
    const userSearch = searchBar('Search by username');
    const callSearch = searchBar('Search by callsign');
    barRow.appendChild(userSearch.el);
    barRow.appendChild(callSearch.el);
    const refreshBtn = btn('Refresh', 'btn-ghost btn-sm', 'swap');
    refreshBtn.addEventListener('click', function () { userSearch.input.value = ''; callSearch.input.value = ''; applyFilter(); });
    barRow.appendChild(refreshBtn);
    p.body.appendChild(barRow);

    const editor = listEditor({
        items: ctx.admin.unitAssignments || [],
        addLabel: 'Add assignment',
        blank: function () { return { username: '', callsign: '', assignment: '' }; },
        fields: [
            { key: 'username', label: 'Username', placeholder: 'jdoe' },
            { key: 'callsign', label: 'Callsign', placeholder: 'A-01' },
            { key: 'assignment', label: 'Assignment', placeholder: 'Patrol — Central' }
        ]
    });
    p.body.appendChild(editor.el);

    function applyFilter() {
        const uq = userSearch.input.value.trim().toLowerCase();
        const cq = callSearch.input.value.trim().toLowerCase();
        editor.el.querySelectorAll('.item').forEach(function (row) {
            const userIn = row.querySelector('[data-name="username"]');
            const callIn = row.querySelector('[data-name="callsign"]');
            const uv = userIn ? String(userIn.value || '').toLowerCase() : '';
            const cv = callIn ? String(callIn.value || '').toLowerCase() : '';
            row.hidden = (!!uq && uv.indexOf(uq) < 0) || (!!cq && cv.indexOf(cq) < 0);
        });
    }
    userSearch.input.addEventListener('input', applyFilter);
    callSearch.input.addEventListener('input', applyFilter);
    return p.root;
}

function keysPanel(ctx) {
    const p = frame(ctx, { title: 'Permission keys', desc: 'API keys and page permissions for integrations.', icon: 'key' }, { readOnly: true });
    p.body.appendChild(grid2(roleSyncCard(ctx), card(
        cardTitle('Permission keys'),
        hint('Send a key as the x-t3-token header on the game state endpoint POST /api/state. Each key lists the admin pages it can open. Keys can be revoked at any time.')
    )));

    const search = searchBar('Search keys');
    const barRow = el('div', 'toolbar-row');
    barRow.appendChild(search.el);
    const refreshBtn = btn('Refresh', 'btn-ghost btn-sm', 'swap');
    refreshBtn.addEventListener('click', function () { search.input.value = ''; applySearch(); ctx.reload(); });
    barRow.appendChild(refreshBtn);
    const newToggle = btn('New key', 'btn-primary btn-sm', 'plus');
    newToggle.addEventListener('click', function () { create.hidden = !create.hidden; });
    barRow.appendChild(newToggle);
    p.body.appendChild(barRow);

    const create = card(cardTitle('Create key'));
    create.hidden = true;
    const labelIn = input({ name: 'label', placeholder: 'Dispatch tablet' });
    const roleIn = select('role', 'integration', [
        { value: 'integration', label: 'Integration — read and write state' },
        { value: 'readonly', label: 'Read only' }
    ]);
    create.appendChild(grid2(field('Label', labelIn), field('Scope', roleIn)));
    create.appendChild(el('span', 'field-label', 'Page permissions'));
    const permGrid = el('div', 'perm-grid');
    SECTIONS.forEach(function (sec) {
        permGrid.appendChild(check('key_perm_' + sec.id, sec.label, true));
    });
    create.appendChild(permGrid);
    create.appendChild(hint('Checked pages can be opened with this key. Select at least one page.'));
    const createBtn = btn('Create key', 'btn-primary', 'plus');
    createBtn.addEventListener('click', async function () {
        const perms = SECTIONS.map(function (s) { return s.id; }).filter(function (id) {
            const box = create.querySelector('[data-name="key_perm_' + id + '"]');
            return box && box.checked;
        });
        if (!perms.length) { ctx.toast('Select at least one page permission', 'error'); return; }
        try {
            await ctx.request('key/create', { label: labelIn.value, role: roleIn.value, permissions: perms });
            ctx.toast('Key created');
            await ctx.reload();
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    create.appendChild(el('div', 'card-actions')).appendChild(createBtn);
    p.body.appendChild(create);

    const listBox = el('div', 'item-list');
    if (!(ctx.admin.keys || []).length) {
        listBox.appendChild(el('div', 'empty-state', 'No keys yet.'));
    }
    (ctx.admin.keys || []).forEach(function (key) {
        const c = el('div', 'card key-card');
        const head = el('div', 'account-head');
        head.appendChild(el('strong', 'account-username', key.label));
        head.appendChild(el('span', 'role-badge', key.role));
        const del = btn('Revoke', 'btn-danger btn-sm', 'trash');
        del.addEventListener('click', async function () {
            const ok = await confirmDialog({
                title: 'Revoke key?',
                desc: 'Integrations using "' + key.label + '" will stop working immediately.',
                confirmLabel: 'Revoke key',
                danger: true
            });
            if (!ok) { return; }
            try {
                await ctx.request('key/delete', { id: key.id });
                ctx.toast('Key revoked');
                await ctx.reload();
            } catch (err) { ctx.toast(err.message, 'error'); }
        });
        head.appendChild(del);
        c.appendChild(head);
        const codeRow = el('div', 'key-code-row');
        codeRow.appendChild(el('code', 'key-code', key.key));
        const cp = btn('Copy', 'btn-ghost btn-sm', 'copy');
        cp.addEventListener('click', function () { copyValue(ctx, key.key, 'Key'); });
        codeRow.appendChild(cp);
        c.appendChild(codeRow);
        const perms = Array.isArray(key.permissions) && key.permissions.length ? key.permissions : SECTIONS.map(function (s) { return s.id; });
        c.appendChild(el('p', 'key-perms', 'Page permissions: ' + perms.map(function (id) { return sectionLabel(id); }).join(', ')));
        c.appendChild(el('p', 'field-hint', 'Created ' + fmtTime(key.createdAt) + ' · Last used ' + fmtTime(key.lastUsed)));
        listBox.appendChild(c);
    });
    p.body.appendChild(listBox);

    function applySearch() {
        const q = search.input.value.trim().toLowerCase();
        listBox.querySelectorAll('.key-card').forEach(function (c) {
            c.hidden = !!q && c.textContent.toLowerCase().indexOf(q) < 0;
        });
    }
    search.input.addEventListener('input', applySearch);
    return p.root;
}

function unitGroupsPanel(ctx) {
    const p = frame(ctx, { title: 'Persistent unit groups', desc: 'Groups that always show in dispatch even when empty.', icon: 'users' }, {
        onSave: async function () { await saveCollection(ctx, 'unitGroups', editor.read()); }
    });
    p.body.appendChild(card(hint('These groups always show in dispatch even when empty. Group members by unit or callsign so the same units are assigned together.')));
    const editor = listEditor({
        items: ctx.admin.unitGroups || [],
        addLabel: 'Add group',
        blank: function () { return { name: '', members: [], persistent: true }; },
        fields: [
            { key: 'name', label: 'Group name', placeholder: 'Patrol Group A' },
            { key: 'members', label: 'Members', type: 'tags', placeholder: 'A-01, A-02, A-03' },
            { key: 'persistent', label: 'Always show in dispatch', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

function limitsPanel(ctx) {
    const lim = ctx.admin.limits || {};
    const p = frame(ctx, { title: 'User account rules', desc: 'Limits applied to member accounts.', icon: 'shield' }, {
        onSave: async function () {
            const data = readForm(p.body);
            data.maxCivilianCharacters = Math.round(Number(data.maxCivilianCharacters));
            await saveCollection(ctx, 'limits', data);
        }
    });
    const c = card(
        sectionBlock('Civilian characters', 'Maximum number of civilian characters each member can create.'),
        rangeField('maxCivilianCharacters', lim.maxCivilianCharacters === undefined ? 100 : lim.maxCivilianCharacters, { min: 0, max: 100, step: 1 }),
        hint('0 disables civilian character creation. Maximum allowed value is 100.'),
        grid2(
            field('Maximum accounts', input({ name: 'maxAccounts', type: 'number', value: lim.maxAccounts, min: 1, max: 200 })),
            field('Maximum departments', input({ name: 'maxDepartments', type: 'number', value: lim.maxDepartments, min: 1, max: 32 })),
            field('Maximum records', input({ name: 'maxRecords', type: 'number', value: lim.maxRecords, min: 0, max: 5000 }), 'Combined total of codes, addresses, templates and custom records.')
        )
    );
    const cw = el('div', 'check-grid');
    cw.appendChild(check('requireApproval', 'Require owner approval for new accounts', lim.requireApproval));
    c.appendChild(cw);
    p.body.appendChild(c);
    return p.root;
}

// ============ Dispatch & workflows ============

function callLayoutPanel(ctx) {
    const layouts = clone((ctx.admin.callLayouts && ctx.admin.callLayouts.length) ? ctx.admin.callLayouts : []);
    if (!layouts.length) { layouts.push({ id: tmpId('cl'), name: 'Default call layout', default: true, sections: [] }); }
    let sel = 0;
    const p = frame(ctx, { title: 'Dispatch call layout', desc: 'Build the call form with sections, areas and fields.', icon: 'layout' }, {
        onSave: async function () {
            syncFromDom();
            await saveCollection(ctx, 'callLayouts', layouts);
            await saveCollection(ctx, 'callTypes', typeEditor.read());
        }
    });

    const layoutCard = card(cardTitle('Call layouts'));
    layoutCard.appendChild(hint('Arrange the fields dispatch sees when creating or viewing a call. Each layout is built from sections that contain areas, and areas contain fields.'));
    const layoutList = el('div', 'layout-list');
    layoutCard.appendChild(layoutList);

    const actionRow = el('div', 'toolbar-row');
    const addLayout = btn('New layout', 'btn-primary btn-sm', 'plus');
    const cloneBtn = btn('Clone', 'btn-ghost btn-sm', 'copy');
    const defaultBtn = btn('Set as Default', 'btn-ghost btn-sm', 'check');
    const delBtn = btn('Delete layout', 'btn-ghost btn-sm', 'trash');
    const uploadBtn = btn('Upload JSON', 'btn-ghost btn-sm', 'upload');
    const exportBtn = btn('Export JSON', 'btn-ghost btn-sm', 'download');
    [addLayout, cloneBtn, defaultBtn, delBtn, uploadBtn, exportBtn].forEach(function (b) { actionRow.appendChild(b); });
    layoutCard.appendChild(actionRow);

    const nameInput = input({ value: '', placeholder: 'Layout name' });
    nameInput.classList.add('layout-name', 'input');
    nameInput.removeAttribute('data-name');
    const nameCard = card(field('Layout Name', nameInput));
    layoutCard.appendChild(nameCard);

    const sectionsBox = el('div', 'layout-sections');
    layoutCard.appendChild(sectionsBox);
    p.body.appendChild(layoutCard);

    // 次级卡片：呼叫类型
    const typeCard = card(cardTitle('Call types'));
    typeCard.appendChild(hint('Call types drive the CAD call queue. Priority controls ordering and color highlights the row.'));
    const typeEditor = listEditor({
        items: ctx.admin.callTypes || [],
        addLabel: 'Add call type',
        blank: function () { return { code: '', label: '', priority: 'medium', color: '#a89a5f' }; },
        fields: [
            { key: 'code', label: 'Code', placeholder: 'TC' },
            { key: 'label', label: 'Call type', placeholder: 'Traffic Collision' },
            { key: 'priority', label: 'Priority', type: 'select', options: [
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' }
            ] },
            { key: 'color', label: 'Color', type: 'color' }
        ]
    });
    typeCard.appendChild(typeEditor.el);
    p.body.appendChild(typeCard);

    function renderList() {
        layoutList.innerHTML = '';
        layouts.forEach(function (layout, i) {
            const b = btn((layout.name || 'Untitled layout') + (layout.default ? ' · Default' : ''), 'layout-tab' + (i === sel ? ' is-active' : ''));
            b.addEventListener('click', function () {
                if (i === sel) { return; }
                syncFromDom();
                sel = i;
                renderAll();
            });
            layoutList.appendChild(b);
        });
    }

    function makeMoveBtns(obj, arr, rerender) {
        const up = btn('', 'btn-ghost btn-sm', 'arrow-up');
        up.title = 'Move up';
        up.addEventListener('click', function () {
            syncFromDom();
            const idx = arr.indexOf(obj);
            if (idx <= 0) { return; }
            const prev = arr[idx - 1];
            arr[idx - 1] = arr[idx];
            arr[idx] = prev;
            rerender();
        });
        const down = btn('', 'btn-ghost btn-sm', 'arrow-down');
        down.title = 'Move down';
        down.addEventListener('click', function () {
            syncFromDom();
            const idx = arr.indexOf(obj);
            if (idx < 0 || idx >= arr.length - 1) { return; }
            const next = arr[idx + 1];
            arr[idx + 1] = arr[idx];
            arr[idx] = next;
            rerender();
        });
        return [up, down];
    }

    function renderSections() {
        sectionsBox.innerHTML = '';
        const layout = layouts[sel];
        if (!layout.sections.length) {
            sectionsBox.appendChild(el('div', 'empty-state', 'No sections yet. Click Add section to start building this layout.'));
        }
        layout.sections.forEach(function (sec) {
            const secEl = el('div', 'sec-card');
            secEl.dataset.id = sec.id || tmpId('sec');
            const secHead = el('div', 'sec-head');
            secHead.appendChild(el('span', 'sec-badge', 'Section'));
            const secTitle = input({ value: sec.title || '', placeholder: 'Section title' });
            secTitle.classList.add('sec-title', 'input');
            secHead.appendChild(secTitle);
            makeMoveBtns(sec, layout.sections, renderSections).forEach(function (b) { secHead.appendChild(b); });
            const rmSec = btn('', 'btn-ghost btn-sm', 'trash');
            rmSec.title = 'Remove section';
            rmSec.addEventListener('click', function () {
                syncFromDom();
                layout.sections = layout.sections.filter(function (s) { return s !== sec; });
                renderSections();
            });
            secHead.appendChild(rmSec);
            secEl.appendChild(secHead);

            const secBody = el('div', 'sec-body');
            sec.areas.forEach(function (area) {
                const areaEl = el('div', 'area-card');
                areaEl.dataset.id = area.id || tmpId('area');
                const areaHead = el('div', 'area-head');
                areaHead.appendChild(el('span', 'area-badge', 'Area'));
                const areaTitle = input({ value: area.title || '', placeholder: 'Area title' });
                areaTitle.classList.add('area-title', 'input');
                areaHead.appendChild(areaTitle);
                makeMoveBtns(area, sec.areas, renderSections).forEach(function (b) { areaHead.appendChild(b); });
                const rmArea = btn('', 'btn-ghost btn-sm', 'trash');
                rmArea.title = 'Remove area';
                rmArea.addEventListener('click', function () {
                    syncFromDom();
                    sec.areas = sec.areas.filter(function (a) { return a !== area; });
                    renderSections();
                });
                areaHead.appendChild(rmArea);
                areaEl.appendChild(areaHead);

                const fieldsBox = el('div', 'area-fields');
                area.fields.forEach(function (f) {
                    const row = el('div', 'field-row');
                    row.dataset.id = f.id || tmpId('fld');
                    const labelIn = input({ value: f.label || '', placeholder: 'Field label' });
                    labelIn.classList.add('fld-label', 'input');
                    const typeSel = select('fld_type', f.type || 'text', [
                        { value: 'text', label: 'Text' },
                        { value: 'textarea', label: 'Text area' },
                        { value: 'number', label: 'Number' },
                        { value: 'select', label: 'Select' },
                        { value: 'date', label: 'Date' },
                        { value: 'checkbox', label: 'Checkbox' }
                    ]);
                    typeSel.classList.add('fld-type');
                    typeSel.removeAttribute('data-name');
                    const phIn = input({ value: f.placeholder || '', placeholder: 'Placeholder / default' });
                    phIn.classList.add('fld-placeholder', 'input');
                    row.appendChild(labelIn);
                    row.appendChild(typeSel);
                    row.appendChild(phIn);
                    makeMoveBtns(f, area.fields, renderSections).forEach(function (b) { row.appendChild(b); });
                    const rmF = btn('', 'btn-ghost btn-sm', 'x');
                    rmF.title = 'Remove field';
                    rmF.addEventListener('click', function () {
                        syncFromDom();
                        area.fields = area.fields.filter(function (x) { return x !== f; });
                        renderSections();
                    });
                    row.appendChild(rmF);
                    fieldsBox.appendChild(row);
                });
                areaEl.appendChild(fieldsBox);

                const addField = btn('Add Field', 'btn-ghost btn-sm', 'plus');
                addField.addEventListener('click', function () {
                    syncFromDom();
                    area.fields.push({ id: tmpId('fld'), label: '', type: 'text', placeholder: '' });
                    renderSections();
                });
                areaEl.appendChild(addField);
                secBody.appendChild(areaEl);
            });
            secEl.appendChild(secBody);

            const addArea = btn('Add Area', 'btn-ghost btn-sm', 'plus');
            addArea.addEventListener('click', function () {
                syncFromDom();
                sec.areas.push({ id: tmpId('area'), title: 'Area', fields: [] });
                renderSections();
            });
            secEl.appendChild(addArea);
            sectionsBox.appendChild(secEl);
        });
        const addSection = btn('Add Section', 'btn-primary btn-sm', 'plus');
        addSection.addEventListener('click', function () {
            syncFromDom();
            layout.sections.push({ id: tmpId('sec'), title: 'New section', areas: [] });
            renderSections();
        });
        sectionsBox.appendChild(addSection);
    }

    function renderAll() {
        renderList();
        nameInput.value = layouts[sel].name || '';
        renderSections();
    }

    function syncFromDom() {
        if (!layouts[sel]) { return; }
        layouts[sel].name = nameInput.value;
        const curSecs = layouts[sel].sections;
        const domSecs = Array.from(sectionsBox.querySelectorAll('.sec-card'));
        // 原地更新已有对象，保持数组与对象引用稳定，移动/删除按钮才能继续正确操作
        domSecs.forEach(function (secEl, si) {
            const sec = curSecs[si] || (curSecs[si] = { id: secEl.dataset.id, title: '', areas: [] });
            sec.title = (secEl.querySelector('.sec-title') || {}).value || '';
            const domAreas = Array.from(secEl.querySelectorAll('.area-card'));
            domAreas.forEach(function (areaEl, ai) {
                const area = sec.areas[ai] || (sec.areas[ai] = { id: areaEl.dataset.id, title: '', fields: [] });
                area.title = (areaEl.querySelector('.area-title') || {}).value || '';
                const domFields = Array.from(areaEl.querySelectorAll('.field-row'));
                domFields.forEach(function (fEl, fi) {
                    const f = area.fields[fi] || (area.fields[fi] = { id: fEl.dataset.id, label: '', type: 'text', placeholder: '' });
                    f.label = (fEl.querySelector('.fld-label') || {}).value || '';
                    f.type = (fEl.querySelector('.fld-type') || {}).value || 'text';
                    f.placeholder = (fEl.querySelector('.fld-placeholder') || {}).value || '';
                });
                area.fields.length = domFields.length;
            });
            sec.areas.length = domAreas.length;
        });
        curSecs.length = domSecs.length;
    }

    nameInput.addEventListener('input', function () {
        layouts[sel].name = nameInput.value;
        const active = layoutList.children[sel];
        if (active) { active.textContent = (nameInput.value || 'Untitled layout') + (layouts[sel].default ? ' · Default' : ''); }
    });

    addLayout.addEventListener('click', function () {
        syncFromDom();
        layouts.push({ id: tmpId('cl'), name: 'New layout', default: false, sections: [] });
        sel = layouts.length - 1;
        renderAll();
        p.setDirty(true);
    });
    cloneBtn.addEventListener('click', function () {
        syncFromDom();
        const copy = clone(layouts[sel]);
        copy.id = tmpId('cl');
        copy.name = (copy.name || 'Layout') + ' copy';
        copy.default = false;
        layouts.push(copy);
        sel = layouts.length - 1;
        renderAll();
        p.setDirty(true);
    });
    defaultBtn.addEventListener('click', function () {
        syncFromDom();
        layouts.forEach(function (l, i) { l.default = i === sel; });
        renderAll();
        p.setDirty(true);
        ctx.toast('Default layout set — save to apply');
    });
    delBtn.addEventListener('click', async function () {
        syncFromDom();
        if (layouts.length <= 1) { ctx.toast('At least one layout is required', 'error'); return; }
        const ok = await confirmDialog({ title: 'Delete layout?', desc: '"' + (layouts[sel].name || 'Untitled layout') + '" will be removed when you save.', confirmLabel: 'Delete layout', danger: true });
        if (!ok) { return; }
        layouts.splice(sel, 1);
        if (!layouts.some(function (l) { return l.default; })) { layouts[0].default = true; }
        sel = Math.max(0, sel - 1);
        renderAll();
        p.setDirty(true);
    });
    uploadBtn.addEventListener('click', function () {
        pickFile('.json,application/json', function (text) {
            try {
                const parsed = JSON.parse(text);
                const incoming = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.layouts) ? parsed.layouts : [parsed]);
                if (!incoming.length) { ctx.toast('No layouts found in file', 'error'); return; }
                syncFromDom();
                incoming.forEach(function (raw) {
                    const l = clone(raw && raw.layouts === undefined ? raw : raw);
                    l.id = tmpId('cl');
                    l.name = l.name || 'Imported layout';
                    l.default = false;
                    l.sections = (Array.isArray(l.sections) ? l.sections : []).map(function (s) {
                        s.id = s.id || tmpId('sec');
                        s.areas = (Array.isArray(s.areas) ? s.areas : []).map(function (a) {
                            a.id = a.id || tmpId('area');
                            a.fields = (Array.isArray(a.fields) ? a.fields : []).map(function (f) { f.id = f.id || tmpId('fld'); return f; });
                            return a;
                        });
                        return s;
                    });
                    layouts.push(l);
                });
                sel = layouts.length - 1;
                renderAll();
                p.setDirty(true);
                ctx.toast('Layout imported — save to apply');
            } catch (err) { ctx.toast('Invalid JSON file', 'error'); }
        });
    });
    exportBtn.addEventListener('click', function () {
        syncFromDom();
        downloadJson('t3-call-layout.json', layouts[sel]);
    });

    renderAll();
    return p.root;
}

function unitStatusPanel(ctx) {
    const p = frame(ctx, { title: 'Unit status codes', desc: 'Statuses units can set on the radio.', icon: 'shield' }, {
        onSave: async function () { await saveCollection(ctx, 'unitStatuses', editor.read()); }
    });
    p.body.appendChild(card(hint('Mark one status as default. If several are marked, the first one wins. Use the arrows on each card to change the order units see in game. Default statuses: Busy → BUSY, Unavailable / Out → UNAVAILABLE, Available → AVAILABLE, Enroute → ENROUTE, On Scene → ON SCENE.')));
    const editor = listEditor({
        items: ctx.admin.unitStatuses || [],
        addLabel: 'Add status',
        reorder: true,
        blank: function () { return { code: '', label: '', color: '#8b929c', default: false }; },
        fields: [
            { key: 'code', label: 'Code', placeholder: 'AVAILABLE' },
            { key: 'label', label: 'Status', placeholder: 'Available' },
            { key: 'color', label: 'Color', type: 'color' },
            { key: 'default', label: 'Default', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

const SOUND_MEDIA_BASE = '/media/audio/notifications';
const SOUND_MODE_OPTIONS = [
    { value: 'tone', label: 'Tone only' },
    { value: 'voice', label: 'Voice only' },
    { value: 'both', label: 'Tone then voice' }
];
// file 为内置音频文件名，mode 为其默认播放模式
const SOUND_SUCCESS_EVENTS = [
    { key: 'call_assigned', label: 'Assigned to call', tone: 'chime', file: 'callAssigned', mode: 'both' },
    { key: 'call_removed', label: 'Removed from call', tone: 'ping', file: 'callRemoved', mode: 'both' },
    { key: 'call_priority', label: 'Call priority changed', tone: 'beep', file: 'callPriority', mode: 'both' },
    { key: 'dispatch_update', label: 'Dispatch update', tone: 'ping', file: 'callEdit', mode: 'tone' },
    { key: 'call_closed', label: 'Call closed', tone: 'chime', file: 'callClose', mode: 'both' },
    { key: 'dispatch_note', label: 'Dispatch note added', tone: 'ping', file: 'dispatchNote', mode: 'tone' },
    { key: 'new_call', label: 'New dispatch call', tone: 'alert', file: 'callOpen', mode: 'both' },
    { key: 'emergency_call', label: 'Incoming emergency call', tone: 'alert', file: 'emergencyCall', mode: 'both' },
    { key: 'unit_message', label: 'Unit message', tone: 'ping', file: 'chat', mode: 'tone' },
    { key: 'unit_emergency', label: 'Unit emergency', tone: 'alert', file: 'panic', mode: 'both' },
    { key: 'signal_activated', label: 'Signal activated', tone: 'beep', file: 'signal', mode: 'both' },
    { key: 'signal_cleared', label: 'Signal cleared', tone: 'beep', file: 'signalClear', mode: 'both' },
    { key: 'status_updated', label: 'Status updated', tone: 'ping', file: 'statusChange', mode: 'tone' },
    { key: 'timer_expired', label: 'Timer expired', tone: 'chime', file: 'timer', mode: 'both' }
];

function notificationToneUrl(ev) { return SOUND_MEDIA_BASE + '/tone/' + ev.file + '.mp3'; }
function notificationVoiceUrl(ev) { return SOUND_MEDIA_BASE + '/voice/' + ev.file + '.mp3'; }

function notificationsPanel(ctx) {
    const snd = ctx.admin.sounds || { enabled: true, volume: 0.6, events: {} };
    const sndEvents = snd.events || {};
    const p = frame(ctx, { title: 'Notification sounds', desc: 'Custom sounds or default tones for dispatch events.', icon: 'bell' }, {
        onSave: async function () {
            const data = readForm(p.body);
            const events = {};
            SOUND_SUCCESS_EVENTS.forEach(function (ev) {
                events[ev.key] = {
                    url: String(data['ev_' + ev.key + '_url'] || ''),
                    tone: data['ev_' + ev.key + '_tone'] || ev.tone,
                    mode: SOUND_MODE_OPTIONS.some(function (m) { return m.value === data['ev_' + ev.key + '_mode']; }) ? data['ev_' + ev.key + '_mode'] : ev.mode
                };
            });
            await saveCollection(ctx, 'sounds', { enabled: data.enabled, volume: data.volume, events: events });
        }
    });
    const c = card();
    c.appendChild(check('enabled', 'Enable notification sounds', snd.enabled !== false));
    c.appendChild(field('Volume', rangeField('volume', typeof snd.volume === 'number' ? snd.volume : 0.6, { min: 0, max: 1, step: 0.05 })));
    p.body.appendChild(c);

    const evCard = card(cardTitle('Event sounds'));
    evCard.appendChild(hint('Each event uses default clips bundled with the site: a tone at /media/audio/notifications/tone and a voice clip at /media/audio/notifications/voice. Choose Tone, Voice or Tone then voice. Uploading a file or pasting a URL only replaces the tone clip (max 300 KB); the fallback tone plays if audio cannot be played.'));
    SOUND_SUCCESS_EVENTS.forEach(function (ev) {
        const current = sndEvents[ev.key] && typeof sndEvents[ev.key] === 'object' ? sndEvents[ev.key] : { url: '', tone: ev.tone, mode: ev.mode };
        const row = el('div', 'event-card');
        const head = el('div', 'event-card-head');
        head.appendChild(el('span', 'event-label', ev.label));
        const urlIn = input({ name: 'ev_' + ev.key + '_url', value: current.url || notificationToneUrl(ev), placeholder: notificationToneUrl(ev) });
        const toneSel = select('ev_' + ev.key + '_tone', TONE_OPTIONS.some(function (t) { return t.value === current.tone; }) ? current.tone : ev.tone, TONE_OPTIONS.filter(function (t) { return t.value !== 'none'; }));
        const modeSel = select('ev_' + ev.key + '_mode', SOUND_MODE_OPTIONS.some(function (m) { return m.value === current.mode; }) ? current.mode : ev.mode, SOUND_MODE_OPTIONS);
        const play = btn('Play', 'btn-ghost btn-sm', 'play');
        play.addEventListener('click', function () {
            const vol = Number((p.body.querySelector('[data-name="volume"]') || {}).value || 0.6);
            playEventSample(urlIn.value, toneSel.value, notificationVoiceUrl(ev), modeSel.value, vol);
        });
        const upload = btn('Upload', 'btn-ghost btn-sm', 'upload');
        upload.addEventListener('click', function () {
            pickAudioFile(ctx, function (dataUrl) {
                urlIn.value = dataUrl;
                urlIn.dispatchEvent(new Event('input', { bubbles: true }));
                ctx.toast('Audio attached — save changes to apply');
            });
        });
        const useDefault = btn('Use default tone', 'btn-ghost btn-sm');
        useDefault.addEventListener('click', function () {
            urlIn.value = notificationToneUrl(ev);
            toneSel.value = ev.tone;
            modeSel.value = ev.mode;
            urlIn.dispatchEvent(new Event('input', { bubbles: true }));
        });
        head.appendChild(play);
        head.appendChild(upload);
        head.appendChild(useDefault);
        row.appendChild(head);
        row.appendChild(field('Tone audio URL', urlIn));
        row.appendChild(field('Sound mode', modeSel));
        row.appendChild(field('Fallback tone', toneSel));
        evCard.appendChild(row);
    });
    p.body.appendChild(evCard);
    return p.root;
}

const SOUNDBOARD_ICONS = [
    { value: 'broadcast', label: 'Broadcast Tower' },
    { value: 'bell', label: 'Bell' },
    { value: 'volume', label: 'Speaker' },
    { value: 'alert', label: 'Alert' },
    { value: 'shield', label: 'Shield' },
    { value: 'zap', label: 'Zap' },
    { value: 'message', label: 'Message' },
    { value: 'heart', label: 'Heart' },
    { value: 'key', label: 'Key' }
];

function soundboardPanel(ctx) {
    const p = frame(ctx, { title: 'Soundboard', desc: 'Tones dispatch can play on demand.', icon: 'volume' }, {
        onSave: async function () { await saveCollection(ctx, 'soundboard', editor.read()); }
    });
    p.body.appendChild(card(hint('Defaults use bundled notification clips under /media/audio/notifications/tone (for example /media/audio/notifications/tone/callOpen.mp3). Leave Audio URL empty to use only the synthesized fallback tone, or paste a direct audio link (.mp3 / .wav), or upload an audio file (max 300 KB). Pick an icon and color to tag the tone across the CAD.')));
    const editor = listEditor({
        items: ctx.admin.soundboard || [],
        addLabel: 'Add tone board',
        blank: function () { return { label: '', icon: 'broadcast', tone: 'beep', url: '', color: '#8b929c' }; },
        fields: [
            { key: 'label', label: 'Name', placeholder: 'Dispatch Beep' },
            { key: 'icon', label: 'Icon', type: 'select', options: SOUNDBOARD_ICONS },
            { key: 'tone', label: 'Fallback tone', type: 'select', options: TONE_OPTIONS.filter(function (t) { return t.value !== 'none'; }) },
            { key: 'url', label: 'Audio URL', placeholder: 'https://.../tone.mp3' },
            { key: 'color', label: 'Button color', type: 'color' }
        ],
        rowExtra: function (actions, item, row) {
            const play = btn('', 'btn-ghost btn-sm', 'play');
            play.title = 'Play tone';
            play.addEventListener('click', function () {
                const sel = row.querySelector('[data-name="tone"]');
                const urlIn = row.querySelector('[data-name="url"]');
                playSample(urlIn ? urlIn.value : item.url, sel ? sel.value : item.tone, 0.7);
            });
            actions.appendChild(play);
            const upload = btn('Upload', 'btn-ghost btn-sm', 'upload');
            upload.addEventListener('click', function () {
                pickAudioFile(ctx, function (dataUrl) {
                    const urlIn = row.querySelector('[data-name="url"]');
                    if (urlIn) {
                        urlIn.value = dataUrl;
                        urlIn.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    ctx.toast('Audio attached — save changes to apply');
                });
            });
            actions.appendChild(upload);
        }
    });
    p.body.appendChild(editor.el);
    return p.root;
}

function quickIntelPanel(ctx) {
    const src = ctx.admin.rapidIq || {};
    const state = {
        questions: clone(src.questions || []),
        defaultPaths: clone(src.defaultPaths || []),
        codes: clone(src.codes || []),
        flows: clone(src.flows || [])
    };
    let qSel = 0;
    let editorIndex = -1;

    const p = frame(ctx, { title: 'RapidIQ', desc: 'Questions, paths, codes and flows for rapid call intake.', icon: 'sparkles' }, {
        onSave: async function () {
            syncQuestion();
            await saveCollection(ctx, 'rapidIq', state);
        }
    });

    // 问题编辑器元素（跨渲染复用引用）
    let editorBox = null;
    let listBox = null;
    let searchInp = null;
    const ANSWER_TYPE_OPTIONS = [
        { value: 'text', label: 'Text' },
        { value: 'number', label: 'Number' },
        { value: 'address', label: 'Address' },
        { value: 'truefalse', label: 'Yes / No' },
        { value: 'multiplechoice', label: 'Multiple choice' }
    ];

    function syncQuestion() {
        if (!editorBox || !state.questions[qSel]) { return; }
        // 编辑器 DOM 必须与当前选中的题目一致，避免切换题目时把上一题的输入覆盖到新题
        if (editorIndex !== qSel || !editorBox.querySelector('.rq-type')) { return; }
        const q = state.questions[qSel];
        const keyIn = editorBox.querySelector('.rq-key');
        const textIn = editorBox.querySelector('.rq-text');
        const typeSel = editorBox.querySelector('.rq-type');
        const maskIn = editorBox.querySelector('.rq-mask');
        if (keyIn) { q.key = keyIn.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'); }
        if (textIn) { q.text = textIn.value; }
        if (typeSel) { q.answerType = typeSel.value; }
        if (q.answerType === 'multiplechoice') {
            const opts = [];
            editorBox.querySelectorAll('.opt-row').forEach(function (row) {
                opts.push({
                    value: (row.querySelector('.opt-value') || {}).value || '',
                    label: (row.querySelector('.opt-label') || {}).value || ''
                });
            });
            q.options = opts;
            q.mask = '';
        } else if (q.answerType === 'truefalse') {
            q.options = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
            q.mask = '';
        } else {
            q.options = [];
            q.mask = maskIn ? String(maskIn.value || '').trim().slice(0, 40) : (q.mask || '');
        }
    }

    function renderList() {
        listBox.innerHTML = '';
        const q = searchInp.value.trim().toLowerCase();
        if (!state.questions.length) {
            listBox.appendChild(el('div', 'empty-state', 'No questions yet. Click Add question.'));
            return;
        }
        state.questions.forEach(function (item, i) {
            const hay = ((item.key || '') + ' ' + (item.text || '')).toLowerCase();
            if (q && hay.indexOf(q) < 0) { return; }
            const b = el('button', 'rq-list-item' + (i === qSel ? ' is-active' : ''));
            b.type = 'button';
            b.appendChild(el('strong', 'rq-list-text', item.text || 'Untitled question'));
            b.appendChild(el('span', 'rq-list-key mono', '{' + (item.key || 'question') + '}'));
            b.addEventListener('click', function () {
                if (i === qSel) { return; }
                syncQuestion();
                qSel = i;
                renderQuestions();
            });
            listBox.appendChild(b);
        });
    }

    function renderEditor() {
        editorBox.innerHTML = '';
        const q = state.questions[qSel];
        if (!q) {
            editorIndex = -1;
            editorBox.appendChild(el('div', 'empty-state', 'Select or add a question to edit it.'));
            return;
        }
        editorIndex = qSel;
        const grid = el('div', 'grid-2');
        const keyIn = input({ value: q.key || '', placeholder: 'aed' });
        keyIn.classList.add('rq-key', 'input');
        keyIn.addEventListener('input', function () { renderList(); });
        const typeSel = select('rq_type', q.answerType || 'truefalse', ANSWER_TYPE_OPTIONS);
        typeSel.classList.add('rq-type');
        typeSel.removeAttribute('data-name');
        typeSel.addEventListener('change', function () {
            syncQuestion();
            renderEditor();
        });
        grid.appendChild(field('Question key', keyIn, 'Used in flows and paths, for example {aed}.'));
        grid.appendChild(field('Answer type', typeSel));
        editorBox.appendChild(grid);
        const textIn = textarea('rq_text', q.text || '', { placeholder: 'Is there a defibrillator (AED) available?', rows: 2 });
        textIn.classList.add('rq-text', 'textarea');
        editorBox.appendChild(field('Question', textIn));

        if (q.answerType === 'text' || q.answerType === 'number' || q.answerType === 'address') {
            const maskIn = input({ value: q.mask || '', placeholder: '(###) ###-####' });
            maskIn.classList.add('rq-mask', 'input');
            const maskHint = q.answerType === 'address'
                ? 'Free-form address answer. Optional input mask, for example ### ## Street Name.'
                : 'Optional input mask shown while answering, for example (###) ###-####.';
            editorBox.appendChild(field('Input mask', maskIn, maskHint));
        } else if (q.answerType === 'truefalse') {
            editorBox.appendChild(el('p', 'field-hint', 'Answers: Yes / No.'));
        } else if (q.answerType === 'multiplechoice') {
            const optLabel = el('span', 'field-label', 'Answer options');
            editorBox.appendChild(optLabel);
            const optsBox = el('div', 'opt-list');
            (q.options && q.options.length ? q.options : [{ value: '', label: '' }]).forEach(function (opt, optIdx) {
                const row = el('div', 'opt-row');
                const valIn = input({ value: opt.value || '', placeholder: 'value' });
                valIn.classList.add('opt-value', 'input');
                const labIn = input({ value: opt.label || '', placeholder: 'Label' });
                labIn.classList.add('opt-label', 'input');
                const rm = btn('', 'btn-ghost btn-sm', 'x');
                rm.title = 'Remove option';
                rm.addEventListener('click', function () { syncQuestion(); q.options = q.options.filter(function (o, idx) { return idx !== optIdx; }); renderEditor(); });
                row.appendChild(valIn);
                row.appendChild(labIn);
                row.appendChild(rm);
                optsBox.appendChild(row);
            });
            editorBox.appendChild(optsBox);
            const addOpt = btn('Add option', 'btn-ghost btn-sm', 'plus');
            addOpt.addEventListener('click', function () { syncQuestion(); q.options.push({ value: '', label: '' }); renderEditor(); });
            editorBox.appendChild(addOpt);
        }

        const actions = el('div', 'toolbar-row');
        const rmQ = btn('Remove question', 'btn-danger btn-sm', 'trash');
        rmQ.addEventListener('click', async function () {
            syncQuestion();
            const ok = await confirmDialog({ title: 'Remove question?', desc: 'The question "' + (q.text || q.key) + '" will be removed when you save.', confirmLabel: 'Remove question', danger: true });
            if (!ok) { return; }
            state.questions = state.questions.filter(function (x) { return x !== q; });
            qSel = Math.min(qSel, Math.max(0, state.questions.length - 1));
            renderQuestions();
            p.setDirty(true);
        });
        actions.appendChild(rmQ);
        editorBox.appendChild(actions);
    }

    function renderQuestions() {
        syncQuestion();
        if (!searchInp) { return; }
        renderList();
        renderEditor();
    }

    // 问题标签页
    function buildQuestions(pane) {
        const barRow = el('div', 'toolbar-row');
        const sb = searchBar('Search questions');
        searchInp = sb.input;
        searchInp.addEventListener('input', renderList);
        barRow.appendChild(sb.el);
        const addBtn = btn('Add question', 'btn-primary btn-sm', 'plus');
        addBtn.addEventListener('click', function () {
            syncQuestion();
            state.questions.push({ id: tmpId('rq'), key: 'question_' + (state.questions.length + 1), text: '', answerType: 'truefalse', mask: '', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] });
            qSel = state.questions.length - 1;
            renderQuestions();
            p.setDirty(true);
        });
        barRow.appendChild(addBtn);
        const upload = btn('Upload JSON', 'btn-ghost btn-sm', 'upload');
        upload.addEventListener('click', function () {
            pickFile('.json,application/json', async function (text) {
                try {
                    const parsed = JSON.parse(text);
                    if (!parsed || typeof parsed !== 'object') { throw new Error('bad'); }
                    syncQuestion();
                    await saveCollection(ctx, 'rapidIq', parsed);
                    await ctx.reload();
                } catch (err) { ctx.toast('Invalid RapidIQ JSON file', 'error'); }
            });
        });
        const exportBtn = btn('Export JSON', 'btn-ghost btn-sm', 'download');
        exportBtn.addEventListener('click', function () {
            syncQuestion();
            downloadJson('t3-rapidiq.json', state);
        });
        barRow.appendChild(upload);
        barRow.appendChild(exportBtn);
        pane.appendChild(barRow);

        const layout = el('div', 'rq-layout');
        listBox = el('div', 'rq-list');
        editorBox = el('div', 'rq-editor');
        layout.appendChild(listBox);
        layout.appendChild(editorBox);
        pane.appendChild(layout);
        renderQuestions();
    }

    // 默认路径 / 代码 / 流程 的通用行编辑器
    function buildRowsPane(key, emptyText) {
        const box = el('div', 'rapid-rows');
        const pane = el('div');
        pane.appendChild(box);
        function render() {
            box.innerHTML = '';
            if (!state[key].length) { box.appendChild(el('div', 'empty-state', emptyText)); }
            state[key].forEach(function (row) {
                const item = el('div', 'rapid-row');
                const labelIn = input({ value: row.label || '', placeholder: 'Label' });
                labelIn.addEventListener('input', function () { row.label = labelIn.value; });
                const valueIn = input({ value: row.value || '', placeholder: 'Value' });
                valueIn.addEventListener('input', function () { row.value = valueIn.value; });
                const rm = btn('', 'btn-ghost btn-sm', 'x');
                rm.title = 'Remove';
                rm.addEventListener('click', function () {
                    state[key] = state[key].filter(function (x) { return x !== row; });
                    render();
                });
                item.appendChild(labelIn);
                item.appendChild(valueIn);
                item.appendChild(rm);
                box.appendChild(item);
            });
            const add = btn('Add ' + (key === 'defaultPaths' ? 'path' : key === 'codes' ? 'code' : 'flow'), 'btn-primary btn-sm', 'plus');
            add.addEventListener('click', function () {
                state[key].push({ id: tmpId('rp'), label: '', value: '' });
                render();
                p.setDirty(true);
            });
            box.appendChild(add);
        }
        render();
        return pane;
    }

    const tabs = makeTabs([
        { label: 'Questions', build: buildQuestions },
        { label: 'Default Paths', build: function (pane) { pane.appendChild(hint('Default answer paths dispatch can apply in one click.')); pane.appendChild(buildRowsPane('defaultPaths', 'No default paths yet.')); } },
        { label: 'Codes', build: function (pane) { pane.appendChild(hint('Quick codes returned by RapidIQ flows.')); pane.appendChild(buildRowsPane('codes', 'No codes yet.')); } },
        { label: 'Flows', build: function (pane) { pane.appendChild(hint('Ordered question flows used for rapid call intake.')); pane.appendChild(buildRowsPane('flows', 'No flows yet.')); } }
    ]);
    p.body.appendChild(card(tabs.el));
    return p.root;
}

function automationsPanel(ctx) {
    const templates = (ctx.admin.recordTemplates || []).map(function (t) { return t.name; });
    const defaultTypes = ['Incident Report', 'Arrest Report', 'Field Interview', 'Civilian Character', 'Vehicle', 'License', 'BOLO', 'Warrant', 'Citation'];
    const typeNames = [];
    templates.concat(defaultTypes).forEach(function (n) { if (n && typeNames.indexOf(n) < 0) { typeNames.push(n); } });
    const state = { items: clone(ctx.admin.recordAutomations || []) };
    const p = frame(ctx, { title: 'Automations', desc: 'Automatically update record fields when a record is created or saved.', icon: 'zap' }, {
        onSave: async function () { syncFromDom(); await saveCollection(ctx, 'recordAutomations', state.items); }
    });
    p.body.appendChild(card(hint('Automations run on custom records. Add one or more conditions; when they all match on the selected trigger, the listed field updates are applied to the record.')));
    const holder = el('div', 'automation-list');
    p.body.appendChild(holder);

    const OP_OPTIONS = [
        { value: 'equals', label: 'equals' },
        { value: 'not_equals', label: 'does not equal' },
        { value: 'contains', label: 'contains' },
        { value: 'empty', label: 'is empty' },
        { value: 'not_empty', label: 'is not empty' }
    ];
    const TRIGGER_OPTIONS = [
        { value: 'created', label: 'Record created' },
        { value: 'saved', label: 'Record saved' }
    ];

    function buildRow(kind, auto, obj) {
        const row = el('div', 'automation-row');
        row.dataset.kind = kind;
        if (kind === 'condition') {
            const f = input({ value: obj.field || '', placeholder: 'Field key' });
            f.classList.add('auto-field');
            const op = select('auto_op', obj.operator || 'equals', OP_OPTIONS);
            op.classList.add('auto-op');
            op.removeAttribute('data-name');
            const v = input({ value: obj.value || '', placeholder: 'Value' });
            v.classList.add('auto-value');
            const rm = btn('', 'btn-ghost btn-sm', 'x');
            rm.addEventListener('click', function () { removeRow(kind, auto, row); });
            row.appendChild(f);
            row.appendChild(op);
            row.appendChild(v);
            row.appendChild(rm);
        } else {
            const f = input({ value: obj.field || '', placeholder: 'Field key' });
            f.classList.add('auto-field');
            const v = input({ value: obj.value || '', placeholder: 'New value' });
            v.classList.add('auto-value');
            const rm = btn('', 'btn-ghost btn-sm', 'x');
            rm.addEventListener('click', function () { removeRow(kind, auto, row); });
            row.appendChild(f);
            row.appendChild(v);
            row.appendChild(rm);
        }
        return row;
    }
    // 先同步 DOM 到状态，再按行在容器内的序号删除对应条件/更新
    function removeRow(kind, auto, row) {
        const idx = Array.from(row.parentElement.children).indexOf(row);
        syncFromDom();
        const listName = kind === 'condition' ? 'conditions' : 'updates';
        const fresh = state.items.find(function (x) { return x.id === auto.id; });
        if (fresh && idx >= 0 && Array.isArray(fresh[listName])) {
            fresh[listName].splice(idx, 1);
        }
        render();
    }

    function render() {
        holder.innerHTML = '';
        if (!state.items.length) { holder.appendChild(el('div', 'empty-state', 'No record automations yet. Click Add automation.')); }
        state.items.forEach(function (auto) {
            const box = el('div', 'card automation-card');
            const head = el('div', 'account-head');
            head.appendChild(el('strong', 'account-username', auto.name || 'Untitled automation'));
            const enabledWrap = check('auto_enabled', 'Enabled', auto.enabled !== false);
            enabledWrap.classList.add('auto-enabled');
            head.appendChild(enabledWrap);
            const rm = btn('Delete', 'btn-danger btn-sm', 'trash');
            rm.addEventListener('click', async function () {
                syncFromDom();
                const ok = await confirmDialog({ title: 'Delete automation?', desc: '"' + (auto.name || 'Untitled automation') + '" will be removed when you save.', confirmLabel: 'Delete automation', danger: true });
                if (!ok) { return; }
                state.items = state.items.filter(function (x) { return x !== auto; });
                render();
                p.setDirty(true);
            });
            head.appendChild(rm);
            box.appendChild(head);

            const grid = el('div', 'grid-2');
            const nameIn = input({ value: auto.name || '', placeholder: 'Mark incident reviewed' });
            nameIn.classList.add('auto-name');
            nameIn.addEventListener('input', function () { head.querySelector('.account-username').textContent = nameIn.value || 'Untitled automation'; });
            const typeSel = select('auto_type', auto.recordType || typeNames[0], typeNames.map(function (n) { return { value: n, label: n }; }));
            typeSel.classList.add('auto-type');
            typeSel.removeAttribute('data-name');
            const trigSel = select('auto_trigger', auto.trigger || 'saved', TRIGGER_OPTIONS);
            trigSel.classList.add('auto-trigger');
            trigSel.removeAttribute('data-name');
            grid.appendChild(field('Automation name', nameIn));
            grid.appendChild(field('Record type', typeSel));
            grid.appendChild(field('Trigger', trigSel));
            box.appendChild(grid);

            box.appendChild(el('span', 'field-label', 'Conditions (all must match)'));
            const condBox = el('div', 'automation-rows');
            condBox.dataset.kind = 'condition';
            (auto.conditions || []).forEach(function (c) { condBox.appendChild(buildRow('condition', auto, c)); });
            box.appendChild(condBox);
            const addCond = btn('Add condition', 'btn-ghost btn-sm', 'plus');
            addCond.addEventListener('click', function () {
                syncFromDom();
                auto.conditions = auto.conditions || [];
                auto.conditions.push({ field: '', operator: 'equals', value: '' });
                render();
                p.setDirty(true);
            });
            box.appendChild(addCond);

            box.appendChild(el('span', 'field-label', 'Field updates'));
            const updBox = el('div', 'automation-rows');
            updBox.dataset.kind = 'update';
            (auto.updates || []).forEach(function (u) { updBox.appendChild(buildRow('update', auto, u)); });
            box.appendChild(updBox);
            const addUpd = btn('Add update', 'btn-ghost btn-sm', 'plus');
            addUpd.addEventListener('click', function () {
                syncFromDom();
                auto.updates = auto.updates || [];
                auto.updates.push({ field: '', value: '' });
                render();
                p.setDirty(true);
            });
            box.appendChild(addUpd);
            holder.appendChild(box);
        });
        const addAuto = btn('Add automation', 'btn-primary', 'plus');
        addAuto.addEventListener('click', function () {
            syncFromDom();
            state.items.push({ id: tmpId('ra'), name: '', recordType: typeNames[0], trigger: 'saved', enabled: true, conditions: [], updates: [] });
            render();
            p.setDirty(true);
        });
        holder.appendChild(addAuto);
    }

    function syncFromDom() {
        const cards = Array.from(holder.querySelectorAll('.automation-card'));
        cards.forEach(function (box, i) {
            const auto = state.items[i];
            if (!auto) { return; }
            auto.name = (box.querySelector('.auto-name') || {}).value || '';
            auto.recordType = (box.querySelector('.auto-type') || {}).value || '';
            auto.trigger = (box.querySelector('.auto-trigger') || {}).value || 'saved';
            const en = box.querySelector('.auto-enabled input');
            auto.enabled = en ? en.checked : true;
            auto.conditions = [];
            box.querySelectorAll('.automation-rows[data-kind="condition"] .automation-row').forEach(function (row) {
                auto.conditions.push({
                    field: (row.querySelector('.auto-field') || {}).value || '',
                    operator: (row.querySelector('.auto-op') || {}).value || 'equals',
                    value: (row.querySelector('.auto-value') || {}).value || ''
                });
            });
            auto.updates = [];
            box.querySelectorAll('.automation-rows[data-kind="update"] .automation-row').forEach(function (row) {
                auto.updates.push({
                    field: (row.querySelector('.auto-field') || {}).value || '',
                    value: (row.querySelector('.auto-value') || {}).value || ''
                });
            });
        });
    }

    render();
    return p.root;
}

function quickLinksPanel(ctx) {
    const p = frame(ctx, { title: 'Quick links', desc: 'Shortcuts shared with every member.', icon: 'link' }, {
        onSave: async function () { await saveCollection(ctx, 'quickLinks', editor.read()); }
    });
    const editor = listEditor({
        items: ctx.admin.quickLinks || [],
        addLabel: 'Add link',
        blank: function () { return { label: '', url: '' }; },
        fields: [
            { key: 'label', label: 'Label', placeholder: 'Department policy' },
            { key: 'url', label: 'URL', placeholder: 'https://...' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

// ============ Records & Codes ============

function recordsPanel(ctx) {
    let list = clone(ctx.admin.recordTemplates || []);
    const p = frame(ctx, { title: 'Custom records', desc: 'Record templates and their fields.', icon: 'file-text' }, {
        onSave: async function () {
            await saveCollection(ctx, 'recordTemplates', readTemplates());
            list = clone(ctx.admin.recordTemplates || []);
            render();
        }
    });
    p.body.appendChild(card(hint('Each template becomes a record type. Field keys are used in stored records and exports, labels appear on the form. Flags control validation and record permissions: Required blocks empty saves, Read-only locks field edits, Supervisor only needs the supervisor permission, Limited edit lets other users change opted-in fields only, Show in lookup includes the field in search previews. Export templates as JSON to share them with other communities.')));

    const box = el('div', 'item-list');
    const fieldTypes = [
        { value: 'text', label: 'Text' },
        { value: 'textarea', label: 'Long text' },
        { value: 'number', label: 'Number' },
        { value: 'date', label: 'Date' },
        { value: 'checkbox', label: 'Checkbox' }
    ];
    const flags = [
        { key: 'required', label: 'Required' },
        { key: 'readOnly', label: 'Read-only' },
        { key: 'supervisorOnly', label: 'Supervisor only' },
        { key: 'limitedEdit', label: 'Limited edit' },
        { key: 'showInLookup', label: 'Show in lookup' }
    ];

    function readTemplates() {
        return Array.from(box.querySelectorAll('.tpl')).map(function (cardEl) {
            const tpl = {
                name: cardEl.querySelector('[data-name="name"]').value,
                fields: Array.from(cardEl.querySelectorAll('.tpl-field')).map(function (fr) {
                    const field = {
                        key: fr.querySelector('[data-name="key"]').value,
                        label: fr.querySelector('[data-name="label"]').value,
                        type: fr.querySelector('[data-name="type"]').value
                    };
                    flags.forEach(function (flag) {
                        const node = fr.querySelector('[data-name="' + flag.key + '"]');
                        field[flag.key] = !!(node && node.checked);
                    });
                    return field;
                })
            };
            if (cardEl.dataset.id) { tpl.id = cardEl.dataset.id; }
            return tpl;
        });
    }

    function sync() { list = readTemplates(); }

    function markDirty() { box.dispatchEvent(new Event('input', { bubbles: true })); }

    function normalizeTemplate(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const fieldsIn = Array.isArray(src.fields) ? src.fields : [];
        const out = {
            name: String(src.name || 'Imported template').slice(0, 60),
            fields: fieldsIn.map(function (f) {
                const item = f && typeof f === 'object' ? f : {};
                const outField = {
                    key: String(item.key || '').slice(0, 40),
                    label: String(item.label || '').slice(0, 60),
                    type: fieldTypes.some(function (t) { return t.value === item.type; }) ? item.type : 'text'
                };
                flags.forEach(function (flag) { outField[flag.key] = !!item[flag.key]; });
                return outField;
            }).filter(function (f) { return f.key || f.label; })
        };
        return out;
    }

    function exportTemplate(tpl) {
        downloadJson(slugify(tpl.name, 'record-template') + '.json', {
            name: tpl.name || '',
            fields: (tpl.fields || []).map(function (f) {
                const outField = { key: f.key || '', label: f.label || '', type: f.type || 'text' };
                flags.forEach(function (flag) { if (f[flag.key]) { outField[flag.key] = true; } });
                return outField;
            })
        });
    }

    function fieldRow(f) {
        const row = el('div', 'tpl-field');
        row.appendChild(input({ name: 'key', value: f.key || '', placeholder: 'key' }));
        row.appendChild(input({ name: 'label', value: f.label || '', placeholder: 'Label' }));
        row.appendChild(select('type', f.type || 'text', fieldTypes));
        const rm = el('button', 'icon-btn item-remove');
        rm.type = 'button';
        rm.title = 'Remove field';
        rm.innerHTML = iconSvg('x', 14);
        rm.addEventListener('click', function () {
            row.remove();
            markDirty();
        });
        row.appendChild(rm);
        const flagWrap = el('div', 'tpl-flags');
        flags.forEach(function (flag) {
            flagWrap.appendChild(check(flag.key, flag.label, f[flag.key]));
        });
        row.appendChild(flagWrap);
        return row;
    }

    function render() {
        box.innerHTML = '';
        if (!list.length) { box.appendChild(el('div', 'empty-state', 'No record templates yet.')); }
        list.forEach(function (tpl) {
            const cardEl = el('div', 'card tpl');
            if (tpl.id) { cardEl.dataset.id = tpl.id; }
            const head = el('div', 'tpl-head');
            head.appendChild(input({ name: 'name', value: tpl.name || '', placeholder: 'Template name' }));
            const exportBtn = btn('Export', 'btn-ghost btn-sm', 'copy');
            exportBtn.title = 'Download this template as JSON';
            exportBtn.addEventListener('click', function () {
                sync();
                const idx = Array.from(box.querySelectorAll('.tpl')).indexOf(cardEl);
                if (idx >= 0) { exportTemplate(list[idx]); }
            });
            head.appendChild(exportBtn);
            const dup = btn('Duplicate', 'btn-ghost btn-sm', 'layers');
            dup.title = 'Duplicate template';
            dup.addEventListener('click', function () {
                sync();
                const idx = Array.from(box.querySelectorAll('.tpl')).indexOf(cardEl);
                if (idx < 0) { return; }
                const copy = clone(list[idx]);
                delete copy.id;
                copy.name = (copy.name || 'Template') + ' copy';
                list.splice(idx + 1, 0, copy);
                render();
                markDirty();
            });
            head.appendChild(dup);
            const del = btn('Delete', 'btn-danger btn-sm', 'trash');
            del.title = 'Delete template';
            del.addEventListener('click', function () {
                sync();
                const idx = Array.from(box.querySelectorAll('.tpl')).indexOf(cardEl);
                if (idx >= 0) { list.splice(idx, 1); render(); }
            });
            head.appendChild(del);
            cardEl.appendChild(head);

            const fieldsBox = el('div', 'tpl-fields');
            (tpl.fields || []).forEach(function (f) { fieldsBox.appendChild(fieldRow(f)); });
            cardEl.appendChild(fieldsBox);

            const addField = btn('Add field', 'btn-ghost btn-sm', 'plus');
            addField.addEventListener('click', function () {
                fieldsBox.appendChild(fieldRow({ key: '', label: '', type: 'text' }));
                markDirty();
                const inputs = fieldsBox.querySelectorAll('.tpl-field:last-child input');
                if (inputs.length) { inputs[0].focus(); }
            });
            cardEl.appendChild(addField);
            box.appendChild(cardEl);
        });
    }

    render();
    p.body.appendChild(box);

    const footer = el('div', 'tpl-footer');
    const addTpl = btn('Add template', 'btn-ghost btn-add', 'plus');
    addTpl.addEventListener('click', function () {
        sync();
        list.push({ name: '', fields: [{ key: 'summary', label: 'Summary', type: 'textarea' }] });
        render();
        markDirty();
    });
    footer.appendChild(addTpl);
    const importBtn = btn('Import JSON', 'btn-ghost', 'plus');
    importBtn.title = 'Import one or more templates from a JSON file — review, then Save changes';
    importBtn.addEventListener('click', function () {
        pickFile('.json,application/json', function (text) {
            let parsed;
            try { parsed = JSON.parse(text); }
            catch (err) { ctx.toast('That file is not valid JSON', 'error'); return; }
            const rawList = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.templates) ? parsed.templates : [parsed]);
            const incoming = rawList.map(normalizeTemplate).filter(function (t) { return t.fields.length || t.name; });
            if (!incoming.length) { ctx.toast('No templates found in that file', 'error'); return; }
            sync();
            incoming.forEach(function (tpl) { list.push(tpl); });
            render();
            markDirty();
            ctx.toast('Imported ' + incoming.length + ' template(s) — review and Save changes');
        });
    });
    footer.appendChild(importBtn);
    p.body.appendChild(footer);
    return p.root;
}

function tenCodesPanel(ctx) {
    const p = frame(ctx, { title: '10-Codes', desc: 'Codes used on the radio.', icon: 'hash' }, {
        onSave: async function () { await saveCollection(ctx, 'tenCodes', editor.read()); }
    });
    p.body.appendChild(card(hint('Starts with the default 10-code list. Add codes one line at a time with Quick add (for example "10-4 Acknowledged" or "10-4: Acknowledged"), reorder rows with the arrow buttons, or import/export the whole list as JSON or CSV (columns: code, meaning). Importing replaces the current list after validation. Use Auto sort to order codes numerically and Refresh to clear the search filter.')));
    const editor = listEditor({
        items: ctx.admin.tenCodes || [],
        addLabel: 'Add code',
        reorder: true,
        fields: [
            { key: 'code', label: 'Code', placeholder: '10-4' },
            { key: 'meaning', label: 'Meaning', placeholder: 'Acknowledged' }
        ]
    });
    const search = searchBar('Search 10-codes');
    const applySearch = wireListSearch(editor.el, search.input);
    // 单行快速添加：支持 "10-4 Acknowledged" 或 "10-4: Acknowledged"
    const quickRow = el('div', 'toolbar-row');
    const quickIn = input({ placeholder: 'Quick add: 10-4 Acknowledged or 10-4: Acknowledged' });
    quickIn.classList.add('tc-quick-input');
    const quickBtn = btn('Quick add', 'btn-primary btn-sm', 'plus');
    function quickAdd() {
        const raw = quickIn.value.trim();
        if (!raw) { return; }
        let code = raw;
        let meaning = '';
        const colon = raw.match(/^([^\s:]+)\s*:\s*(.*)$/);
        if (colon) {
            code = colon[1];
            meaning = colon[2];
        } else {
            const sp = raw.match(/^(\S+)\s+(.*)$/);
            if (sp) { code = sp[1]; meaning = sp[2]; }
        }
        code = code.trim().slice(0, 12);
        meaning = meaning.trim().slice(0, 80);
        if (!code) { return; }
        const items = editor.read();
        if (items.length >= 300) { ctx.toast('Too many codes — the limit is 300', 'error'); return; }
        const lower = code.toLowerCase();
        if (items.some(function (it) { return String(it.code || '').trim().toLowerCase() === lower; })) {
            ctx.toast('Code ' + code + ' already exists', 'error');
            return;
        }
        items.push({ code: code, meaning: meaning });
        editor.set(items);
        quickIn.value = '';
        applySearch();
        p.setDirty(true);
        ctx.toast('Added ' + code + ' — save to apply');
    }
    quickBtn.addEventListener('click', quickAdd);
    quickIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); quickAdd(); } });
    quickRow.appendChild(quickIn);
    quickRow.appendChild(quickBtn);
    p.body.appendChild(quickRow);
    const row = el('div', 'toolbar-row');
    row.appendChild(search.el);
    const sortBtn = btn('Auto sort', 'btn-ghost btn-sm', 'sort');
    sortBtn.addEventListener('click', function () {
        const items = editor.read().sort(function (a, b) { return codeCompare(a.code, b.code); });
        editor.set(items);
        applySearch();
        p.setDirty(true);
        ctx.toast('Sorted by code — save to apply');
    });
    row.appendChild(sortBtn);
    p.body.appendChild(row);
    p.body.appendChild(dataToolbar(function () {
        downloadJson('10-codes.json', editor.read());
    }, function () {
        downloadCsv('10-codes.csv', ['code', 'meaning'], editor.read().map(function (it) { return [it.code, it.meaning]; }));
    }, function (text) {
        let items = [];
        if (isJsonText(text)) {
            let parsed;
            try { parsed = JSON.parse(text); } catch (err) { ctx.toast('That file is not valid JSON', 'error'); return; }
            const raw = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.tenCodes) ? parsed.tenCodes : []);
            items = raw.map(function (it) {
                if (typeof it === 'string') {
                    const m = it.trim().match(/^(\S+)\s+(.+)$/);
                    return m ? { code: m[1], meaning: m[2] } : { code: it.trim(), meaning: '' };
                }
                if (it && typeof it === 'object') {
                    return { code: String(it.code || '').trim(), meaning: String(it.meaning !== undefined ? it.meaning : (it.description || '')).trim() };
                }
                return null;
            }).filter(Boolean);
        } else {
            items = parseCsv(text)
                .filter(function (r) { return r.length >= 2 && !/^code$/i.test(String(r[0]).trim()); })
                .map(function (r) { return { code: String(r[0] || '').trim(), meaning: String(r[1] || '').trim() }; });
        }
        items = items.filter(function (it) { return it.code; });
        if (!items.length) { ctx.toast('No 10-codes found in that file', 'error'); return; }
        if (items.length > 300) { ctx.toast('Too many codes — the limit is 300', 'error'); return; }
        saveImported(ctx, 'tenCodes', items, '10-codes').catch(function (err) { ctx.toast(err.message, 'error'); });
    }, function () {
        search.input.value = '';
        applySearch();
        ctx.toast('List refreshed');
    }));
    p.body.appendChild(editor.el);
    return p.root;
}

function penalCodesPanel(ctx) {
    const chargeTypes = clone(ctx.admin.chargeTypes || []);
    const bondTypes = clone(ctx.admin.bondTypes || []);
    const p = frame(ctx, { title: 'Penal codes', desc: 'Charges, fines and jail time.', icon: 'scale' }, {
        onSave: async function () {
            await saveCollection(ctx, 'chargeTypes', chargeTypes);
            await saveCollection(ctx, 'bondTypes', bondTypes);
            await saveCollection(ctx, 'penalCodes', editor.read());
        }
    });
    p.body.appendChild(card(hint('Define charge types and bond types first; each charge picks one of each. Import or export charges as JSON or CSV. CSV columns: code, title, charge type, bond type, fine, jail months, description.')));

    // 费用类型 / 保释类型 列表
    function buildTypeList(title, list, onChange) {
        const cardEl = card(cardTitle(title));
        const rowsBox = el('div', 'type-list');
        const addRow = el('div', 'type-add-row');
        const addIn = input({ placeholder: 'New ' + title.toLowerCase().replace(/s$/, '') });
        const addBtn = btn('Add', 'btn-ghost btn-sm', 'plus');
        function add() {
            const val = addIn.value.trim();
            if (!val) { return; }
            if (list.indexOf(val) >= 0) { ctx.toast('Already exists', 'error'); return; }
            list.push(val);
            addIn.value = '';
            render();
            onChange();
            p.setDirty(true);
        }
        addBtn.addEventListener('click', add);
        addIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
        addRow.appendChild(addIn);
        addRow.appendChild(addBtn);
        function render() {
            rowsBox.innerHTML = '';
            list.forEach(function (val, i) {
                const row = el('div', 'type-row');
                const inp = input({ value: val, placeholder: title });
                inp.addEventListener('input', function () { list[i] = inp.value; });
                inp.addEventListener('change', onChange);
                row.appendChild(inp);
                const up = btn('', 'btn-ghost btn-sm', 'arrow-up');
                up.title = 'Move up';
                up.addEventListener('click', function () {
                    if (i <= 0) { return; }
                    const tmp = list[i - 1]; list[i - 1] = list[i]; list[i] = tmp;
                    render(); onChange(); p.setDirty(true);
                });
                const down = btn('', 'btn-ghost btn-sm', 'arrow-down');
                down.title = 'Move down';
                down.addEventListener('click', function () {
                    if (i >= list.length - 1) { return; }
                    const tmp = list[i + 1]; list[i + 1] = list[i]; list[i] = tmp;
                    render(); onChange(); p.setDirty(true);
                });
                const rm = btn('', 'btn-ghost btn-sm', 'x');
                rm.title = 'Remove';
                rm.addEventListener('click', function () {
                    list.splice(i, 1);
                    render(); onChange(); p.setDirty(true);
                });
                row.appendChild(up);
                row.appendChild(down);
                row.appendChild(rm);
                rowsBox.appendChild(row);
            });
            if (!list.length) { rowsBox.appendChild(el('div', 'empty-state', 'No entries yet.')); }
        }
        render();
        cardEl.appendChild(rowsBox);
        cardEl.appendChild(addRow);
        return cardEl;
    }

    const chargeOptions = chargeTypes.map(function (t) { return { value: t, label: t }; });
    const bondOptions = bondTypes.map(function (t) { return { value: t, label: t }; });

    const editor = listEditor({
        items: ctx.admin.penalCodes || [],
        addLabel: 'Create new charge',
        blank: function () { return { code: '', title: '', chargeType: chargeTypes[0] || 'Misdemeanor', bondType: bondTypes[0] || '', fine: 0, jailMonths: 0, description: '' }; },
        fields: [
            { key: 'code', label: 'Code', placeholder: 'PC 459' },
            { key: 'title', label: 'Charge', placeholder: 'Burglary' },
            { key: 'chargeType', label: 'Charge Type', type: 'select', options: chargeOptions },
            { key: 'bondType', label: 'Bond Type', type: 'select', options: bondOptions },
            { key: 'fine', label: 'Fine Amount ($)', type: 'number', min: 0, step: 50 },
            { key: 'jailMonths', label: 'Jail Time (months)', type: 'number', min: 0, step: 1 },
            { key: 'description', label: 'Description', type: 'textarea', full: true }
        ]
    });

    // 新增/修改类型后把新选项同步进下拉框（先读取当前编辑值再重绘）
    function refreshOptions() {
        chargeOptions.length = 0;
        chargeTypes.forEach(function (t) { chargeOptions.push({ value: t, label: t }); });
        bondOptions.length = 0;
        bondTypes.forEach(function (t) { bondOptions.push({ value: t, label: t }); });
        const current = editor.read();
        editor.set(current);
        applySearch();
    }

    p.body.appendChild(grid2(
        buildTypeList('Charge Types', chargeTypes, refreshOptions),
        buildTypeList('Bond Types', bondTypes, refreshOptions)
    ));

    const search = searchBar('Search charges');
    const applySearch = wireListSearch(editor.el, search.input);
    const row = el('div', 'toolbar-row');
    row.appendChild(search.el);
    const sortBtn = btn('Auto sort', 'btn-ghost btn-sm', 'sort');
    sortBtn.addEventListener('click', function () {
        const items = editor.read().sort(function (a, b) { return codeCompare(a.code, b.code); });
        editor.set(items);
        applySearch();
        p.setDirty(true);
        ctx.toast('Sorted by code — save to apply');
    });
    row.appendChild(sortBtn);

    // 选择列：按字段标签隐藏/显示列
    const colLabels = { code: 'Code', title: 'Charge', chargeType: 'Charge Type', bondType: 'Bond Type', fine: 'Fine Amount ($)', jailMonths: 'Jail Time (months)', description: 'Description' };
    const hiddenCols = {};
    const colWrap = el('div', 'menu-wrap');
    const colBtn = btn('Select columns', 'btn-ghost btn-sm', 'layout');
    const colMenu = el('div', 'menu-pop menu-pop-wide');
    colMenu.hidden = true;
    colMenu.appendChild(el('div', 'menu-title', 'Select columns'));
    function applyColumns() {
        editor.el.querySelectorAll('.item .field').forEach(function (f) {
            const lab = f.querySelector('.field-label');
            const name = lab ? lab.textContent.trim() : '';
            let key = null;
            Object.keys(colLabels).forEach(function (k) { if (colLabels[k] === name) { key = k; } });
            if (key) { f.hidden = !!hiddenCols[key]; }
        });
    }
    Object.keys(colLabels).forEach(function (key) {
        const cw = check('col_' + key, colLabels[key], true);
        const box = cw.querySelector('input');
        box.addEventListener('change', function () { hiddenCols[key] = !box.checked; applyColumns(); });
        colMenu.appendChild(cw);
    });
    colBtn.addEventListener('click', function () { colMenu.hidden = !colMenu.hidden; });
    colWrap.appendChild(colBtn);
    colWrap.appendChild(colMenu);
    row.appendChild(colWrap);
    p.body.appendChild(row);

    function mapClass(value) {
        const s = String(value || '').toLowerCase();
        if (s.indexOf('infract') >= 0 || s === 'i') { return 'Infraction'; }
        if (s.indexOf('felon') >= 0 || s === 'f') { return 'Felony'; }
        if (s.indexOf('misd') >= 0 || s === 'm') { return 'Misdemeanor'; }
        return '';
    }
    function mapCharge(it) {
        if (!it || typeof it !== 'object') { return null; }
        const code = String(it.code || it.number || '').trim();
        const title = String(it.title || it.name || it.charge || '').trim();
        const fineRaw = it.fine !== undefined ? it.fine : (it.fineAmount !== undefined ? it.fineAmount : (it.bondAmount !== undefined ? it.bondAmount : it.bond));
        const jailRaw = it.jailMonths !== undefined ? it.jailMonths : (it.months !== undefined ? it.months : (it.jail !== undefined ? it.jail : it.jailTime));
        const chargeType = String(it.chargeType || it.cls || it.class || it.type || '').trim() || mapClass(it.cls !== undefined ? it.cls : (it.class !== undefined ? it.class : it.type)) || 'Misdemeanor';
        return {
            code: code,
            title: title,
            chargeType: chargeType,
            bondType: String(it.bondType || '').trim(),
            fine: Math.max(0, Math.round(Number(fineRaw) || 0)),
            jailMonths: Math.max(0, Math.round(Number(jailRaw) || 0)),
            description: String(it.description !== undefined ? it.description : (it.details || it.notes || '')).trim()
        };
    }
    p.body.appendChild(dataToolbar(function () {
        downloadJson('penal-codes.json', editor.read());
    }, function () {
        downloadCsv('penal-codes.csv', ['code', 'title', 'chargeType', 'bondType', 'fine', 'jailMonths', 'description'], editor.read().map(function (it) {
            return [it.code, it.title, it.chargeType, it.bondType, it.fine, it.jailMonths, it.description];
        }));
    }, function (text) {
        let items = [];
        if (isJsonText(text)) {
            let parsed;
            try { parsed = JSON.parse(text); } catch (err) { ctx.toast('That file is not valid JSON', 'error'); return; }
            const raw = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.penalCodes) ? parsed.penalCodes : []);
            items = raw.map(mapCharge).filter(Boolean);
        } else {
            items = parseCsv(text)
                .filter(function (r) { return r.length >= 2 && !/^(code|number)$/i.test(String(r[0]).trim()); })
                .map(function (r) {
                    return mapCharge({
                        code: r[0], title: r[1], chargeType: r[2], bondType: r[3], fine: r[4], months: r[5], description: r[6]
                    });
                }).filter(Boolean);
        }
        items = items.filter(function (it) { return it.code || it.title; });
        if (!items.length) { ctx.toast('No charges found in that file', 'error'); return; }
        if (items.length > 500) { ctx.toast('Too many charges — the limit is 500', 'error'); return; }
        saveImported(ctx, 'penalCodes', items, 'charges').catch(function (err) { ctx.toast(err.message, 'error'); });
    }, function () {
        search.input.value = '';
        applySearch();
        ctx.toast('List refreshed');
    }));
    p.body.appendChild(editor.el);
    return p.root;
}

function addressesPanel(ctx) {
    const p = frame(ctx, { title: 'Addresses', desc: 'Addresses searchable in the CAD.', icon: 'map-pin' }, {
        onSave: async function () { await saveCollection(ctx, 'addresses', editor.read()); }
    });
    p.body.appendChild(card(hint('Import or export addresses as JSON or CSV. CSV columns: street, city, postal, zone.')));
    const editor = listEditor({
        items: ctx.admin.addresses || [],
        addLabel: 'Add address',
        blank: function () { return { street: '', city: '', postal: '', zone: '' }; },
        fields: [
            { key: 'street', label: 'Street', placeholder: '1400 Imperial Ave' },
            { key: 'city', label: 'City', placeholder: 'San Diego' },
            { key: 'postal', label: 'Postal code', placeholder: '92101' },
            { key: 'zone', label: 'Zone', placeholder: 'Central' }
        ]
    });
    const search = searchBar('Search addresses');
    const applySearch = wireListSearch(editor.el, search.input);
    p.body.appendChild(search.el);
    p.body.appendChild(dataToolbar(function () {
        downloadJson('addresses.json', editor.read());
    }, function () {
        downloadCsv('addresses.csv', ['street', 'city', 'postal', 'zone'], editor.read().map(function (it) { return [it.street, it.city, it.postal, it.zone]; }));
    }, function (text) {
        let items = [];
        if (isJsonText(text)) {
            let parsed;
            try { parsed = JSON.parse(text); } catch (err) { ctx.toast('That file is not valid JSON', 'error'); return; }
            const raw = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.addresses) ? parsed.addresses : []);
            items = raw.map(function (it) {
                if (!it || typeof it !== 'object') { return null; }
                return {
                    street: String(it.street || it.address || '').trim(),
                    city: String(it.city || '').trim(),
                    postal: String(it.postal || it.zip || it.postalCode || '').trim(),
                    zone: String(it.zone || it.area || '').trim()
                };
            }).filter(Boolean);
        } else {
            items = parseCsv(text)
                .filter(function (r) { return r.length >= 1 && !/^street$/i.test(String(r[0]).trim()); })
                .map(function (r) {
                    return { street: String(r[0] || '').trim(), city: String(r[1] || '').trim(), postal: String(r[2] || '').trim(), zone: String(r[3] || '').trim() };
                }).filter(Boolean);
        }
        items = items.filter(function (it) { return it.street; });
        if (!items.length) { ctx.toast('No addresses found in that file', 'error'); return; }
        if (items.length > 500) { ctx.toast('Too many addresses — the limit is 500', 'error'); return; }
        saveImported(ctx, 'addresses', items, 'addresses').catch(function (err) { ctx.toast(err.message, 'error'); });
    }, function () {
        search.input.value = '';
        applySearch();
        ctx.toast('List refreshed');
    }));
    p.body.appendChild(editor.el);
    return p.root;
}

function searchTypesPanel(ctx) {
    // 规范化旧数据：字符串字段转为 { label, placeholder }
    const state = (clone(ctx.admin.searchTypes || [])).map(function (t) {
        const fields = (Array.isArray(t.fields) ? t.fields : []).map(function (f) {
            if (typeof f === 'string') { return { label: f, placeholder: f }; }
            const item = f && typeof f === 'object' ? f : {};
            return { label: item.label || '', placeholder: item.placeholder || '' };
        });
        return { id: t.id || tmpId('st'), label: t.label || '', mode: t.mode === 'advanced' ? 'advanced' : 'basic', fields: fields.length ? fields : [{ label: '', placeholder: '' }] };
    });
    const p = frame(ctx, { title: 'Search types', desc: 'What members can search records by.', icon: 'search' }, {
        onSave: async function () {
            syncFromDom();
            await saveCollection(ctx, 'searchTypes', state);
        }
    });
    p.body.appendChild(card(hint('Each search type has a Basic mode (single search field) or Advanced mode (multiple fields, for example plate + VIN + make + model). Members pick a search type, then fill its fields.')));

    // 重建记录索引
    const reindexCard = card(
        cardTitle('Records index'),
        hint('Rebuild the search index so newly added records, search types, addresses and codes are searchable right away.')
    );
    const reindexBtn = btn('Re-index all records', 'btn-primary btn-sm', 'swap');
    reindexBtn.addEventListener('click', async function () {
        try {
            const res = await ctx.request('records/reindex', {});
            ctx.toast('Re-indexed ' + (res.records || 0) + ' records');
            await ctx.reload();
        } catch (err) { ctx.toast(err.message || 'Re-index failed', 'error'); }
    });
    reindexCard.appendChild(reindexBtn);
    p.body.appendChild(reindexCard);

    const holder = el('div', 'searchtype-list');
    p.body.appendChild(holder);

    function syncFromDom() {
        const cards = Array.from(holder.querySelectorAll('.st-card'));
        state.length = 0;
        cards.forEach(function (c) {
            const mode = (c.querySelector('.st-mode') || {}).value === 'advanced' ? 'advanced' : 'basic';
            const fields = [];
            c.querySelectorAll('.st-field-row').forEach(function (row) {
                if (mode === 'basic' && fields.length >= 1) { return; }
                fields.push({
                    label: (row.querySelector('.st-f-label') || {}).value || '',
                    placeholder: (row.querySelector('.st-f-placeholder') || {}).value || ''
                });
            });
            state.push({
                id: c.dataset.id || tmpId('st'),
                label: (c.querySelector('.st-label') || {}).value || '',
                mode: mode,
                fields: fields.length ? fields : [{ label: '', placeholder: '' }]
            });
        });
    }

    function render() {
        holder.innerHTML = '';
        state.forEach(function (item, idx) {
            const box = el('div', 'card st-card');
            box.dataset.id = item.id;
            const head = el('div', 'account-head');
            const labelIn = input({ value: item.label, placeholder: 'Search type name' });
            labelIn.classList.add('st-label', 'input');
            head.appendChild(labelIn);
            const modeSel = select('st_mode', item.mode, [
                { value: 'basic', label: 'Basic — single search field' },
                { value: 'advanced', label: 'Advanced — multiple fields' }
            ]);
            modeSel.classList.add('st-mode');
            modeSel.removeAttribute('data-name');
            modeSel.addEventListener('change', function () {
                syncFromDom();
                if (modeSel.value === 'advanced' && state[idx].fields.length < 2) {
                    state[idx].fields.push({ label: '', placeholder: '' });
                }
                render();
                p.setDirty(true);
            });
            head.appendChild(modeSel);
            const rm = btn('Delete', 'btn-danger btn-sm', 'trash');
            rm.addEventListener('click', async function () {
                syncFromDom();
                const ok = await confirmDialog({ title: 'Delete search type?', desc: 'Search type "' + (state[idx].label || 'Untitled') + '" will be removed when you save.', confirmLabel: 'Delete search type', danger: true });
                if (!ok) { return; }
                state.splice(idx, 1);
                render();
                p.setDirty(true);
            });
            head.appendChild(rm);
            box.appendChild(head);

            const fieldsBox = el('div', 'st-fields');
            const list = item.mode === 'basic' ? item.fields.slice(0, 1) : item.fields;
            list.forEach(function (f, fi) {
                const row = el('div', 'st-field-row');
                const labIn = input({ value: f.label || '', placeholder: 'Field label (Name)' });
                labIn.classList.add('st-f-label', 'input');
                const phIn = input({ value: f.placeholder || '', placeholder: 'Placeholder (Full name)' });
                phIn.classList.add('st-f-placeholder', 'input');
                row.appendChild(labIn);
                row.appendChild(phIn);
                if (item.mode === 'advanced') {
                    const up = btn('', 'btn-ghost btn-sm', 'arrow-up');
                    up.title = 'Move up';
                    up.addEventListener('click', function () {
                        syncFromDom();
                        if (fi <= 0) { return; }
                        const tmp = state[idx].fields[fi - 1]; state[idx].fields[fi - 1] = state[idx].fields[fi]; state[idx].fields[fi] = tmp;
                        render();
                    });
                    const down = btn('', 'btn-ghost btn-sm', 'arrow-down');
                    down.title = 'Move down';
                    down.addEventListener('click', function () {
                        syncFromDom();
                        if (fi >= state[idx].fields.length - 1) { return; }
                        const tmp = state[idx].fields[fi + 1]; state[idx].fields[fi + 1] = state[idx].fields[fi]; state[idx].fields[fi] = tmp;
                        render();
                    });
                    const rmF = btn('', 'btn-ghost btn-sm', 'x');
                    rmF.title = 'Remove field';
                    rmF.addEventListener('click', function () {
                        syncFromDom();
                        if (state[idx].fields.length <= 1) { ctx.toast('At least one field is required', 'error'); return; }
                        state[idx].fields.splice(fi, 1);
                        render();
                    });
                    row.appendChild(up);
                    row.appendChild(down);
                    row.appendChild(rmF);
                }
                fieldsBox.appendChild(row);
            });
            box.appendChild(fieldsBox);
            if (item.mode === 'advanced') {
                const addF = btn('Add field', 'btn-ghost btn-sm', 'plus');
                addF.addEventListener('click', function () {
                    syncFromDom();
                    state[idx].fields.push({ label: '', placeholder: '' });
                    render();
                    p.setDirty(true);
                });
                box.appendChild(addF);
            }
            holder.appendChild(box);
        });
        if (!state.length) { holder.appendChild(el('div', 'empty-state', 'No search types yet.')); }
        const addBtn = btn('Add search type', 'btn-primary', 'plus');
        addBtn.addEventListener('click', function () {
            syncFromDom();
            state.push({ id: tmpId('st'), label: '', mode: 'basic', fields: [{ label: '', placeholder: '' }] });
            render();
            p.setDirty(true);
        });
        holder.appendChild(addBtn);
    }
    render();
    return p.root;
}

// ============ System ============

function logsPanel(ctx) {
    const p = frame(ctx, { title: 'Logs', desc: 'What administrators changed and when.', icon: 'history' }, { readOnly: true });
    const logs = ctx.admin.logs || [];

    const toolbar = el('div', 'logs-toolbar');
    const actors = Array.from(new Set(logs.map(function (l) { return l.actor; }).filter(Boolean))).sort();
    const actions = Array.from(new Set(logs.map(function (l) { return l.action; }).filter(Boolean))).sort();
    const filter = input({ placeholder: 'Search text' });
    filter.classList.add('logs-search');
    const actorSel = select('logActor', '', [{ value: '', label: 'All users' }].concat(actors.map(function (a) { return { value: a, label: a }; })));
    const actionSel = select('logAction', '', [{ value: '', label: 'All types' }].concat(actions.map(function (a) { return { value: a, label: a }; })));
    const dateIn = el('input', 'input log-date');
    dateIn.type = 'date';
    dateIn.title = 'Show entries from this date onward';
    toolbar.appendChild(filter);
    toolbar.appendChild(actorSel);
    toolbar.appendChild(actionSel);
    toolbar.appendChild(dateIn);
    const searchBtn = btn('Search', 'btn-ghost btn-sm', 'search');
    searchBtn.addEventListener('click', function () { render(); });
    toolbar.appendChild(searchBtn);

    const count = el('span', 'logs-count mono', logs.length + ' entries');
    toolbar.appendChild(count);

    function filtered() {
        const q = filter.value.trim().toLowerCase();
        const actor = actorSel.value;
        const action = actionSel.value;
        let fromTs = 0;
        if (dateIn.value) {
            const t = new Date(dateIn.value + 'T00:00:00').getTime();
            if (!isNaN(t)) { fromTs = t; }
        }
        return logs.filter(function (l) {
            if (actor && l.actor !== actor) { return false; }
            if (action && l.action !== action) { return false; }
            if (fromTs && !(l.time >= fromTs)) { return false; }
            if (!q) { return true; }
            return ((l.actor || '') + ' ' + (l.action || '') + ' ' + (l.detail || '')).toLowerCase().indexOf(q) >= 0;
        });
    }

    const exportBtn = btn('Export CSV', 'btn-ghost btn-sm', 'copy');
    exportBtn.addEventListener('click', function () {
        const rows = filtered().map(function (l) {
            return [l.time ? new Date(l.time).toISOString() : '', l.actor || 'system', l.action || '', l.detail || ''];
        });
        downloadCsv('audit-logs.csv', ['time', 'actor', 'action', 'detail'], rows);
    });
    toolbar.appendChild(exportBtn);

    const clearBtn = btn('Clear logs', 'btn-danger btn-sm', 'trash');
    clearBtn.addEventListener('click', async function () {
        const ok = await confirmDialog({ title: 'Clear audit logs?', desc: 'All recorded administrator activity will be removed.', confirmLabel: 'Clear logs', danger: true });
        if (!ok) { return; }
        try {
            await ctx.request('log/clear', {});
            ctx.toast('Logs cleared');
            await ctx.reload();
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    toolbar.appendChild(clearBtn);
    p.body.appendChild(toolbar);

    const list = el('div', 'log-list');
    function render() {
        const rows = filtered();
        count.textContent = rows.length + ' of ' + logs.length + ' entries';
        list.innerHTML = '';
        if (!rows.length) { list.appendChild(el('div', 'empty-state', 'No log entries match.')); return; }
        rows.forEach(function (l) {
            const row = el('div', 'log-row');
            row.appendChild(el('span', 'log-time mono', fmtTime(l.time)));
            row.appendChild(el('span', 'log-actor', l.actor || 'system'));
            row.appendChild(el('span', 'log-action mono', l.action || ''));
            row.appendChild(el('span', 'log-detail', l.detail || ''));
            list.appendChild(row);
        });
    }
    filter.addEventListener('input', render);
    actorSel.addEventListener('change', render);
    actionSel.addEventListener('change', render);
    dateIn.addEventListener('change', render);
    render();
    p.body.appendChild(list);
    return p.root;
}

function aiPanel(ctx) {
    const ai = ctx.admin.ai || { enabled: false, requests: 0, tokens: 0, month: '', history: [] };
    const p = frame(ctx, { title: 'AI usage', desc: 'How much AI your community used.', icon: 'cpu' }, { readOnly: true });
    const stats = el('div', 'stat-grid');
    function stat(label, value) {
        const s = el('div', 'stat');
        s.appendChild(el('span', 'stat-label', label));
        s.appendChild(el('span', 'stat-value mono', value));
        return s;
    }
    stats.appendChild(stat('Status', ai.enabled ? 'Enabled' : 'Not enabled'));
    stats.appendChild(stat('Requests this month', String(ai.requests || 0)));
    stats.appendChild(stat('Tokens this month', String(ai.tokens || 0)));
    stats.appendChild(stat('Resets', '1st of next month'));
    p.body.appendChild(card(stats));

    // 近 6 个月用量柱状图（无历史数据时补 0）
    const now = new Date();
    const months = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = d.getFullYear() + '-' + (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
        months.push(key);
    }
    const curKey = months[months.length - 1];
    const history = Array.isArray(ai.history) ? ai.history.slice() : [];
    if (!history.some(function (h) { return h.month === curKey; })) {
        history.push({ month: curKey, requests: ai.requests || 0, tokens: ai.tokens || 0 });
    }
    const chartCard = card(cardTitle('AI usage — last 6 months'));
    const chart = el('div', 'ai-chart');
    const values = months.map(function (m) {
        const hit = history.find(function (h) { return h.month === m; });
        return { month: m, requests: hit ? hit.requests || 0 : 0, tokens: hit ? hit.tokens || 0 : 0 };
    });
    const max = Math.max.apply(null, values.map(function (v) { return v.requests; }).concat([1]));
    values.forEach(function (v) {
        const col = el('div', 'ai-bar-col');
        const num = el('span', 'ai-bar-value mono', String(v.requests));
        const track = el('div', 'ai-bar-track');
        const bar = el('div', 'ai-bar-fill');
        bar.style.height = Math.max(2, Math.round((v.requests / max) * 100)) + '%';
        track.appendChild(bar);
        const label = el('span', 'ai-bar-label mono', v.month);
        col.appendChild(num);
        col.appendChild(track);
        col.appendChild(label);
        col.title = v.month + ': ' + v.requests + ' requests, ' + v.tokens + ' tokens';
        chart.appendChild(col);
    });
    chartCard.appendChild(chart);
    chartCard.appendChild(hint('Bars show AI requests per month. T3 CAD does not call external AI services, so usage stays at zero unless AI features are enabled by an integration.'));
    p.body.appendChild(chartCard);

    p.body.appendChild(card(
        cardTitle('No AI features are enabled'),
        hint('T3 CAD is free and open source and does not call external AI services. Nothing is metered, billed or sent to a third party.')
    ));
    return p.root;
}

function limitsInfoPanel(ctx) {
    const limits = ctx.admin.limits || {};
    const config = ctx.config || {};
    const admin = ctx.admin || {};
    const accountsUsed = (admin.accounts || []).length;
    const deptsUsed = (config.departments || []).length;
    const recordsUsed = (admin.tenCodes || []).length + (admin.penalCodes || []).length + (admin.addresses || []).length
        + (admin.searchTypes || []).length + (admin.recordTemplates || []).length;

    const p = frame(ctx, { title: 'Limits', desc: 'See what the community is limited to.', icon: 'gauge' }, { readOnly: true });
    const c = card(cardTitle('Current usage'));
    function usage(label, used, max) {
        const row = el('div', 'usage-row');
        const top = el('div', 'usage-top');
        top.appendChild(el('span', 'usage-label', label));
        top.appendChild(el('span', 'usage-value mono', used + ' / ' + max));
        row.appendChild(top);
        const bar = el('div', 'usage-bar');
        const fill = el('div', 'usage-fill');
        fill.style.width = Math.min(100, max > 0 ? (used / max) * 100 : 0).toFixed(1) + '%';
        bar.appendChild(fill);
        row.appendChild(bar);
        return row;
    }
    c.appendChild(usage('Accounts', accountsUsed, limits.maxAccounts || 25));
    c.appendChild(usage('Departments', deptsUsed, limits.maxDepartments || 16));
    c.appendChild(usage('Records and codes', recordsUsed, limits.maxRecords || 500));
    p.body.appendChild(c);

    // 套餐与功能表：明确当前社区为免费开源版及各项功能支持情况
    const planCard = card();
    const planHead = el('div', 'plan-head');
    planHead.appendChild(el('span', 'plan-badge', 'FREE'));
    planHead.appendChild(el('strong', 'plan-name', 'Open-source community'));
    planCard.appendChild(planHead);
    planCard.appendChild(hint('T3 CAD is free and open source — there are no license tiers or paid caps. Limits below are self-imposed guardrails you control in Personnel & Access.'));
    const table = el('table', 'feature-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    ['Feature', 'Included', 'Current'].forEach(function (h) { const th = document.createElement('th'); th.textContent = h; hr.appendChild(th); });
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    const serversUsed = (admin.servers || []).length;
    const keysUsed = (admin.keys || []).length;
    const rows = [
        ['Accounts', 'Supported', accountsUsed + ' / ' + (limits.maxAccounts || 25)],
        ['Departments', 'Supported', deptsUsed + ' / ' + (limits.maxDepartments || 16)],
        ['Game servers', 'Supported', String(serversUsed)],
        ['Custom community ID', 'Supported', (config.community && config.community.id) || '—'],
        ['Database sync', 'Supported', admin.datasyncSettings && admin.datasyncSettings.enabled ? 'Connected' : 'Available'],
        ['Permission keys', 'Supported', keysUsed + ' active'],
        ['Record templates', 'Supported', String((admin.recordTemplates || []).length)],
        ['AI features', 'Not enabled', 'Not used']
    ];
    rows.forEach(function (r) {
        const tr = document.createElement('tr');
        r.forEach(function (cell) { const td = document.createElement('td'); td.textContent = cell; tr.appendChild(td); });
        tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    planCard.appendChild(table);
    p.body.appendChild(planCard);
    return p.root;
}

function donationsPanel(ctx) {
    const p = frame(ctx, { title: 'Donations', desc: 'Support and licensing for T3 CAD.', icon: 'heart' }, { readOnly: true });
    const hero = card();
    hero.appendChild(el('div', 'info-badge', 'Free and open source'));
    hero.appendChild(el('h3', 'info-title', 'T3 CAD is free to use'));
    hero.appendChild(el('p', 'info-text', 'No subscriptions, no license fees and no feature locks. The project is published so the community can read, audit and build on it.'));
    const list = el('ul', 'info-list');
    [
        'View, use and modify the code for your own community.',
        'Do not sell or republish modified versions — keep changes for personal use.',
        'Bundled third-party components keep their own licenses.'
    ].forEach(function (t) { list.appendChild(el('li', '', t)); });
    hero.appendChild(list);
    const links = el('div', 'info-links');
    const repo = el('a', 'btn btn-primary');
    repo.href = 'https://github.com/TEARLESSVVOID/FiveM-T3-CAD';
    repo.target = '_blank';
    repo.rel = 'noopener';
    repo.innerHTML = iconSvg('external', 14) + '<span>GitHub repository</span>';
    const portal = el('a', 'btn btn-ghost');
    portal.href = '/';
    portal.innerHTML = iconSvg('arrow-up-right', 14) + '<span>Open portal</span>';
    links.appendChild(repo);
    links.appendChild(portal);
    hero.appendChild(links);
    p.body.appendChild(hero);
    return p.root;
}

// ============ Danger zone ============

function wipePanel(ctx) {
    const admin = ctx.admin || {};
    const p = frame(ctx, { title: 'Wipe records', desc: 'Remove records, codes and audit logs.', icon: 'trash' }, { readOnly: true });
    p.body.appendChild(card(hint('Choose exactly what to remove. This cannot be undone and is logged. Account and configuration data are not touched.')));

    // 按记录类型清空：记录删库面板会列出 10 类记录
    const RECORD_TYPES = [
        { key: 'civilians', label: 'Civilians' },
        { key: 'dispatchCalls', label: 'Dispatch calls' },
        { key: 'emergencyCalls', label: 'Emergency calls' },
        { key: 'arrests', label: 'Arrests & reports' },
        { key: 'bolos', label: 'BOLOs' },
        { key: 'warrants', label: 'Warrants' },
        { key: 'generalCitations', label: 'General citations' },
        { key: 'vehicleCitations', label: 'Vehicle citations' },
        { key: 'vehicleRegistrations', label: 'Vehicle registrations' },
        { key: 'licenses', label: 'Licenses' }
    ];
    const records = admin.records || {};
    const recCard = card(cardTitle('Records by type'));
    recCard.appendChild(hint('Wipe one record type at a time. Counts show how many entries are currently stored for each type.'));
    const recBox = el('div', 'wipe-list');
    RECORD_TYPES.forEach(function (rt) {
        const list = Array.isArray(records[rt.key]) ? records[rt.key] : [];
        const row = el('div', 'wipe-row wipe-record-row');
        row.appendChild(el('span', 'wipe-label', rt.label));
        row.appendChild(el('span', 'wipe-count mono', String(list.length)));
        const wb = btn('Wipe ' + rt.label, 'btn-danger btn-sm', 'trash');
        wb.disabled = !list.length;
        wb.addEventListener('click', async function () {
            const ok = await confirmDialog({
                title: 'Wipe ' + rt.label + '?',
                desc: 'All ' + list.length + ' ' + rt.label.toLowerCase() + ' record(s) will be permanently removed. This cannot be undone.',
                confirmLabel: 'Wipe ' + rt.label,
                danger: true
            });
            if (!ok) { return; }
            try {
                const res = await ctx.request('danger/wipe', { targets: ['records:' + rt.key] });
                const n = res && res.counts ? (res.counts['records:' + rt.key] || 0) : list.length;
                ctx.toast(n + ' ' + rt.label.toLowerCase() + ' record(s) wiped');
                await ctx.reload();
            } catch (err) { ctx.toast(err.message, 'error'); }
        });
        row.appendChild(wb);
        recBox.appendChild(row);
    });
    recCard.appendChild(recBox);
    p.body.appendChild(recCard);

    const otherCard = card(cardTitle('Other datasets'));
    const datasets = [
        { key: 'recordTemplates', label: 'Custom records', count: (admin.recordTemplates || []).length },
        { key: 'penalCodes', label: 'Penal codes', count: (admin.penalCodes || []).length },
        { key: 'tenCodes', label: '10-Codes', count: (admin.tenCodes || []).length },
        { key: 'addresses', label: 'Addresses', count: (admin.addresses || []).length },
        { key: 'logs', label: 'Audit logs', count: (admin.logs || []).length }
    ];
    const c = otherCard;
    const box = el('div', 'wipe-list');
    datasets.forEach(function (ds) {
        const row = el('div', 'wipe-row');
        row.appendChild(check('wipe_' + ds.key, ds.label, false));
        row.appendChild(el('span', 'wipe-count mono', String(ds.count)));
        box.appendChild(row);
    });
    c.appendChild(box);
    const actions = el('div', 'card-actions');
    const wBtn = btn('Wipe selected data', 'btn-danger', 'trash');
    wBtn.addEventListener('click', async function () {
        const targets = datasets.filter(function (ds) {
            const node = c.querySelector('[data-name="wipe_' + ds.key + '"]');
            return node && node.checked;
        }).map(function (ds) { return ds.key; });
        if (!targets.length) { ctx.toast('Select at least one dataset', 'error'); return; }
        const ok = await confirmDialog({
            title: 'Permanently wipe data?',
            desc: 'You are about to remove: ' + targets.join(', ') + '. This cannot be undone.',
            confirmLabel: 'Wipe data',
            danger: true,
            requireText: 'WIPE'
        });
        if (!ok) { return; }
        try {
            await ctx.request('danger/wipe', { targets: targets });
            ctx.toast('Selected data wiped');
            await ctx.reload();
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    actions.appendChild(wBtn);
    c.appendChild(actions);
    p.body.appendChild(c);
    return p.root;
}

function transferPanel(ctx) {
    const accounts = (ctx.admin.accounts || []).filter(function (a) {
        const st = a.status || (a.disabled ? 'suspended' : 'active');
        return a.role !== 'owner' && st === 'active';
    });
    const current = (ctx.admin.accounts || []).find(function (a) { return a.id === ctx.admin.ownerId; });
    const p = frame(ctx, { title: 'Transfer ownership', desc: 'Move community ownership to another account.', icon: 'swap' }, { readOnly: true });
    p.body.appendChild(card(hint('Current owner: ' + (current ? current.username : '—') + '. The current owner becomes an admin and the selected account becomes the new owner.')));
    const c = el('div', 'card danger-card');
    if (!accounts.length) {
        c.appendChild(hint('There are no other enabled accounts to transfer ownership to. Create one in Personnel & Access → Accounts first.'));
    } else {
        const sel = select('target', accounts[0].id, accounts.map(function (a) {
            return { value: a.id, label: a.username + (a.displayName ? ' — ' + a.displayName : '') + ' (' + a.role + ')' };
        }));
        const searchIn = input({ placeholder: 'Search accounts by username or display name' });
        function rebuildOptions() {
            const q = searchIn.value.trim().toLowerCase();
            const filtered = accounts.filter(function (a) {
                return !q || ((a.username || '') + ' ' + (a.displayName || '')).toLowerCase().indexOf(q) >= 0;
            });
            const prev = sel.value;
            sel.innerHTML = '';
            if (!filtered.length) {
                const none = document.createElement('option');
                none.value = '';
                none.disabled = true;
                none.textContent = 'No accounts match that search';
                sel.appendChild(none);
                return;
            }
            filtered.forEach(function (a) {
                const opt = document.createElement('option');
                opt.value = a.id;
                opt.textContent = a.username + (a.displayName ? ' — ' + a.displayName : '') + ' (' + a.role + ')';
                sel.appendChild(opt);
            });
            if (Array.from(sel.options).some(function (o) { return o.value === prev; })) { sel.value = prev; }
        }
        searchIn.addEventListener('input', rebuildOptions);
        c.appendChild(field('Search accounts', searchIn));
        c.appendChild(field('New owner', sel));
        const actions = el('div', 'card-actions');
        const tBtn = btn('Transfer ownership', 'btn-danger', 'swap');
        tBtn.addEventListener('click', async function () {
            const target = accounts.find(function (a) { return a.id === sel.value; });
            if (!target) { return; }
            const ok = await confirmDialog({
                title: 'Transfer community ownership?',
                desc: 'Ownership moves to "' + target.username + '". Your account becomes an admin.',
                confirmLabel: 'Transfer ownership',
                danger: true,
                requireText: target.username
            });
            if (!ok) { return; }
            try {
                await ctx.request('danger/transfer', { accountId: target.id });
                ctx.toast('Ownership transferred to ' + target.username);
                await ctx.refreshSession();
                await ctx.reload();
            } catch (err) { ctx.toast(err.message, 'error'); }
        });
        actions.appendChild(tBtn);
        c.appendChild(actions);
    }
    p.body.appendChild(c);
    return p.root;
}

function deletePanel(ctx) {
    const name = (ctx.config.community && ctx.config.community.name) || '';
    const p = frame(ctx, { title: 'Delete community', desc: 'Reset website configuration and admin data.', icon: 'alert' }, { readOnly: true });
    const c = el('div', 'card danger-card');
    c.appendChild(el('p', 'danger-text', 'This resets the portal configuration, departments, theme and all admin data (accounts, codes, records, logs) back to a fresh install. The default admin account is restored. This cannot be undone.'));
    const confirmIn = input({ placeholder: name });
    c.appendChild(field('Type "' + name + '" to confirm', confirmIn));
    const actions = el('div', 'card-actions');
    const dBtn = btn('Delete community', 'btn-danger', 'trash');
    dBtn.disabled = true;
    confirmIn.addEventListener('input', function () { dBtn.disabled = confirmIn.value.trim() !== name; });
    dBtn.addEventListener('click', async function () {
        const ok = await confirmDialog({
            title: 'Reset this community?',
            desc: 'Every setting, account and record will be reset to defaults and you will be signed out.',
            confirmLabel: 'Delete community',
            danger: true,
            requireText: name
        });
        if (!ok) { return; }
        try {
            await ctx.request('danger/delete', { confirm: name });
            ctx.toast('Community reset to defaults');
            await ctx.onCommunityDeleted();
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    actions.appendChild(dBtn);
    c.appendChild(actions);
    p.body.appendChild(c);
    return p.root;
}

// ============ Integrations ============

function fiveMPanel(ctx) {
    const fs = ctx.admin.fivemSettings || { enabled: true, manualPush: false, liveMap: true, notifications: true, ipPort: '', resourceVersion: '1.0.0', plugins: { liveMap: true, notifications: true, voice: true, bridge: false } };
    const plugins = fs.plugins || {};
    const p = frame(ctx, { title: 'Manage FiveM integration', desc: 'Connect the FiveM resource and push live unit state.', icon: 'cpu' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveCollection(ctx, 'fivemSettings', {
                enabled: data.enabled,
                manualPush: data.manualPush,
                liveMap: data.liveMap,
                notifications: data.notifications,
                ipPort: data.ipPort,
                resourceVersion: data.resourceVersion,
                plugins: {
                    liveMap: data.plugin_liveMap,
                    notifications: data.plugin_notifications,
                    voice: data.plugin_voice,
                    bridge: data.plugin_bridge
                }
            });
        }
    });
    p.body.appendChild(card(hint('T3-Core runs the portal inside the FiveM resource: website/server.js starts with the resource and integrations/roster.lua pushes on-duty units, department membership and server status to /api/state automatically.')));

    // FiveM 集成设置
    const settingsCard = card(cardTitle('FiveM integration settings'));
    const sw = el('div', 'check-grid');
    sw.appendChild(check('enabled', 'Integration enabled', fs.enabled !== false));
    sw.appendChild(check('manualPush', 'Push events manually only', !!fs.manualPush));
    sw.appendChild(check('liveMap', 'Live map unit positions', fs.liveMap !== false));
    sw.appendChild(check('notifications', 'Push notifications to CAD', fs.notifications !== false));
    settingsCard.appendChild(sw);
    settingsCard.appendChild(grid2(
        field('Server IP:port', input({ name: 'ipPort', value: fs.ipPort || '', placeholder: '127.0.0.1:30120' }), 'Optional public server address shown on the portal.'),
        field('Resource version', input({ name: 'resourceVersion', value: fs.resourceVersion || '1.0.0', placeholder: '1.0.0' }))
    ));
    p.body.appendChild(settingsCard);

    // 支持的插件列表
    const pluginsCard = card(cardTitle('Supported plugins'));
    pluginsCard.appendChild(hint('Enable the companion features exposed by the T3-Core resource to the CAD.'));
    const pgrid = el('div', 'check-grid');
    pgrid.appendChild(check('plugin_liveMap', 'Live map', plugins.liveMap !== false));
    pgrid.appendChild(check('plugin_notifications', 'Push notifications', plugins.notifications !== false));
    pgrid.appendChild(check('plugin_voice', 'Voice / radio bridge', plugins.voice !== false));
    pgrid.appendChild(check('plugin_bridge', 'Framework bridge (ESX / QBCore)', !!plugins.bridge));
    pluginsCard.appendChild(pgrid);
    p.body.appendChild(pluginsCard);

    // 已登记的游戏服务器
    const srvCard = card(cardTitle('Registered servers'));
    const servers = ctx.admin.servers || [];
    if (!servers.length) { srvCard.appendChild(el('div', 'empty-state', 'No servers registered yet. Add one from Servers.')); }
    servers.forEach(function (srv) {
        const row = el('div', 'kv-row');
        row.appendChild(el('span', 'role-badge' + (srv.enabled === false ? '' : ' is-owner'), srv.enabled === false ? 'Off' : 'On'));
        row.appendChild(el('strong', 'account-username', srv.name));
        row.appendChild(el('span', 'field-hint', srv.connectUrl || 'No connect URL'));
        srvCard.appendChild(row);
    });
    p.body.appendChild(srvCard);

    const infoCard = card(cardTitle('Connection'));
    const endpointCode = el('code', 'key-code', 'Loading...');
    const tokenCode = el('code', 'key-code', '••••••••••••');
    const endpointRow = el('div', 'key-code-row');
    endpointRow.appendChild(el('span', 'kv-label', 'Portal endpoint'));
    endpointRow.appendChild(endpointCode);
    const tokenRow = el('div', 'key-code-row');
    tokenRow.appendChild(el('span', 'kv-label', 'Sync token'));
    tokenRow.appendChild(tokenCode);
    const copyEndpoint = btn('Copy', 'btn-ghost btn-sm', 'copy');
    copyEndpoint.addEventListener('click', function () {
        if (navigator.clipboard && endpointCode.textContent && endpointCode.textContent !== 'Loading...') {
            navigator.clipboard.writeText(endpointCode.textContent).then(function () { ctx.toast('Endpoint copied'); });
        }
    });
    endpointRow.appendChild(copyEndpoint);
    const copyToken = btn('Copy', 'btn-ghost btn-sm', 'copy');
    copyToken.addEventListener('click', function () {
        if (navigator.clipboard && tokenCode.textContent && tokenCode.textContent.indexOf('•') < 0) {
            navigator.clipboard.writeText(tokenCode.textContent).then(function () { ctx.toast('Sync token copied'); });
        }
    });
    tokenRow.appendChild(copyToken);
    const regen = btn('Regenerate token', 'btn-ghost btn-sm', 'swap');
    regen.addEventListener('click', async function () {
        const ok = await confirmDialog({
            title: 'Regenerate sync token?',
            desc: 'The FiveM resource reads config/website.json on every push, so it switches to the new token automatically. Any external script using the old token will stop working.',
            confirmLabel: 'Regenerate',
            danger: true
        });
        if (!ok) { return; }
        try {
            const res = await ctx.request('integration/regenerate', {});
            tokenCode.textContent = res.syncToken;
            ctx.toast('Sync token regenerated');
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    tokenRow.appendChild(regen);
    infoCard.appendChild(endpointRow);
    infoCard.appendChild(tokenRow);
    infoCard.appendChild(hint('The resource reads this token from config/website.json, so regenerating takes effect on the next push without editing Lua.'));
    p.body.appendChild(infoCard);

    const routesCard = card(cardTitle('API routes'));
    const routes = [
        ['GET', '/api/config', 'Public community configuration, theme and departments'],
        ['GET', '/api/events', 'Server-sent events for live roster and config updates'],
        ['POST', '/api/state', 'Push unit roster and duty state (x-t3-token header)']
    ];
    routes.forEach(function (r) {
        const row = el('div', 'key-code-row');
        row.appendChild(el('span', 'role-badge', r[0]));
        row.appendChild(el('code', 'key-code', r[1]));
        row.appendChild(el('span', 'field-hint', r[2]));
        routesCard.appendChild(row);
    });
    p.body.appendChild(routesCard);

    const steps = card(cardTitle('Setup checklist'));
    [
        'Ensure the T3-Core resource is started in server.cfg (ensure T3-Core).',
        'Open config/website.json and confirm host/port match your server network settings.',
        'In game run /dept <department id> to assign yourself, then /dept leave to go off duty.',
        'Watch units appear on the portal and department pages in real time.'
    ].forEach(function (line, i) {
        const row = el('div', 'kv-row');
        row.appendChild(el('span', 'role-badge', String(i + 1)));
        row.appendChild(el('span', 'field-hint', line));
        steps.appendChild(row);
    });
    p.body.appendChild(steps);

    fetch('/api/admin/integration/info', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (info) {
            if (info) {
                endpointCode.textContent = info.endpoint || location.origin;
                tokenCode.textContent = info.syncToken || 'Not set';
            } else {
                endpointCode.textContent = location.origin;
                tokenCode.textContent = 'Unavailable';
            }
        })
        .catch(function () { endpointCode.textContent = location.origin; tokenCode.textContent = 'Unavailable'; });
    return p.root;
}

function dataSyncPanel(ctx) {
    const ds = ctx.admin.datasyncSettings || { enabled: false, host: '', port: 3306, database: '', characters: true, licenses: true, vehicles: true, records: false };
    const p = frame(ctx, { title: 'Database sync', desc: 'Look up FiveM characters, licenses and vehicles in CAD.', icon: 'layers' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveCollection(ctx, 'datasyncSettings', {
                enabled: data.enabled,
                host: data.host,
                port: data.port,
                database: data.database,
                characters: data.characters,
                licenses: data.licenses,
                vehicles: data.vehicles,
                records: data.records
            });
        }
    });
    p.body.appendChild(card(hint('Connect the CAD to your FiveM framework database so officers can look up characters, licenses, vehicles and records while writing reports. T3-Core stores its own settings in config/website.json and config/admin.json; no external database is required for the CAD itself.')));

    // 数据库同步连接设置
    const connCard = card(cardTitle('Database connection'));
    connCard.appendChild(check('enabled', 'Enable database sync', !!ds.enabled));
    connCard.appendChild(grid2(
        field('Database host', input({ name: 'host', value: ds.host || '', placeholder: '127.0.0.1' })),
        field('Database port', input({ name: 'port', type: 'number', value: ds.port || 3306, min: 1, max: 65535 })),
        field('Database name', input({ name: 'database', value: ds.database || '', placeholder: 'fivem' }))
    ));
    connCard.appendChild(el('span', 'field-label', 'Tables to sync'));
    const syncGrid = el('div', 'perm-grid');
    syncGrid.appendChild(check('characters', 'Characters', ds.characters !== false));
    syncGrid.appendChild(check('licenses', 'Licenses', ds.licenses !== false));
    syncGrid.appendChild(check('vehicles', 'Vehicles', ds.vehicles !== false));
    syncGrid.appendChild(check('records', 'Records', !!ds.records));
    connCard.appendChild(syncGrid);
    connCard.appendChild(hint('Use a read-only database user for lookups. Credentials are kept in your resource configuration and are never sent to third parties.'));
    p.body.appendChild(connCard);

    const stats = el('div', 'stat-grid');
    function stat(label, value, note) {
        const s = el('div', 'stat');
        s.appendChild(el('span', 'stat-label', label));
        s.appendChild(el('strong', 'stat-value', String(value)));
        if (note) { s.appendChild(el('span', 'stat-note', note)); }
        stats.appendChild(s);
    }
    stat('Accounts', (ctx.admin.accounts || []).length, 'config/admin.json');
    stat('Departments', (ctx.config.departments || []).length, 'config/website.json');
    stat('Record templates', (ctx.admin.recordTemplates || []).length, 'admin.json');
    stat('Penal codes', (ctx.admin.penalCodes || []).length, 'admin.json');
    stat('10-Codes', (ctx.admin.tenCodes || []).length, 'admin.json');
    stat('Log entries', (ctx.admin.logs || []).length, 'audit trail');
    p.body.appendChild(stats);

    const backup = card(cardTitle('Settings backup'));
    const snapshot = {
        type: 't3-cad-settings',
        version: 1,
        exportedAt: new Date().toISOString(),
        community: ctx.config.community || {},
        config: {
            discordUrl: ctx.config.discordUrl,
            theme: ctx.config.theme,
            departments: ctx.config.departments,
            portal: ctx.config.portal,
            geo: ctx.config.geo
        },
        collections: {}
    };
    ['unitIdentifiers', 'unitAssignments', 'agencies', 'unitGroups', 'limits', 'unitStatuses', 'callTypes', 'callLayouts', 'quickLinks', 'automations', 'recordAutomations', 'sounds', 'soundboard', 'quickIntel', 'rapidIq', 'tenCodes', 'penalCodes', 'chargeTypes', 'bondTypes', 'addresses', 'searchTypes', 'recordTemplates', 'discord', 'servers', 'fivemSettings', 'datasyncSettings', 'discordRich', 'inferno', 'discordRoleSync'].forEach(function (name) {
        snapshot.collections[name] = ctx.admin[name];
    });
    const exportBtn = btn('Export settings JSON', 'btn-primary', 'copy');
    exportBtn.addEventListener('click', function () {
        downloadJson('t3-cad-settings-' + new Date().toISOString().slice(0, 10) + '.json', snapshot);
        ctx.toast('Settings snapshot exported');
    });
    backup.appendChild(el('p', 'field-hint', 'Includes theme, departments, portal copy and every dataset (records, codes, departments, servers, notification settings). Accounts, password hashes and API keys are intentionally excluded.'));
    const backupActions = el('div', 'card-actions');
    backupActions.appendChild(exportBtn);
    backup.appendChild(backupActions);
    p.body.appendChild(backup);
    return p.root;
}

function discordPanel(ctx) {
    const cur = Object.assign({ webhookUrl: '', alerts: { call: true, unit: true, record: false, audit: false }, banner: true }, ctx.admin.discord || {});
    const roleEditor = listEditor({
        items: (ctx.admin.discordRoleSync && ctx.admin.discordRoleSync.mappings) || [],
        addLabel: 'Add mapping',
        blank: function () { return { discordRole: '', cadRole: 'dispatcher' }; },
        fields: [
            { key: 'discordRole', label: 'Discord role', placeholder: 'Dispatcher' },
            { key: 'cadRole', label: 'CAD role', type: 'select', options: [
                { value: 'admin', label: 'Admin' },
                { value: 'moderator', label: 'Moderator' },
                { value: 'dispatcher', label: 'Dispatcher' }
            ] }
        ]
    });
    const p = frame(ctx, { title: 'Discord integration', desc: 'Invite the bot, push messages and sync roles.', icon: 'message' }, {
        onSave: async function () {
            const webhookUrl = (p.body.querySelector('input[data-name="webhookUrl"]') || {}).value || '';
            const alerts = {
                call: !!(p.body.querySelector('input[data-name="alert_call"]') || {}).checked,
                unit: !!(p.body.querySelector('input[data-name="alert_unit"]') || {}).checked,
                record: !!(p.body.querySelector('input[data-name="alert_record"]') || {}).checked,
                audit: !!(p.body.querySelector('input[data-name="alert_audit"]') || {}).checked
            };
            const banner = !!(p.body.querySelector('input[data-name="banner"]') || {}).checked;
            const res = await ctx.request('collection', { name: 'discord', items: { webhookUrl: webhookUrl.trim(), alerts: alerts, banner: banner } });
            ctx.applyCollection('discord', res.value);
            await saveCollection(ctx, 'discordRoleSync', { mappings: roleEditor.read() });
        }
    });
    p.body.appendChild(card(hint('Connect Discord to your CAD: show the Discord link banner on login, send alerts through a webhook, and sync Discord roles to CAD roles.')));

    // 邀请机器人标签页
    const invitePane = el('div');
    const info = { communityId: (ctx.config.community && ctx.config.community.id) || '', apiKey: '' };
    const inviteBanner = card();
    inviteBanner.appendChild(check('banner', 'Show Discord account link banner', cur.banner !== false));
    inviteBanner.appendChild(hint('When enabled, members see a banner prompting them to link their Discord account on the community portal.'));
    const bannerCopyRow = el('div', 'card-actions');
    const bannerCopy = btn('Copy Discord invite link', 'btn-ghost btn-sm', 'copy');
    bannerCopy.addEventListener('click', function () { copyValue(ctx, ctx.config.discordUrl || '', 'Invite link'); });
    bannerCopyRow.appendChild(bannerCopy);
    inviteBanner.appendChild(bannerCopyRow);
    invitePane.appendChild(inviteBanner);

    const inviteInfo = card(cardTitle('Invite the Discord bot'));
    inviteInfo.appendChild(hint('Add the bot to your Discord server, then use the community credentials below to link it.'));
    const cidRow = el('div', 'key-code-row');
    cidRow.appendChild(el('span', 'kv-label', 'Community ID'));
    const cidCode = el('code', 'key-code', info.communityId || '—');
    cidRow.appendChild(cidCode);
    const cidCopy = btn('Copy', 'btn-ghost btn-sm', 'copy');
    cidCopy.addEventListener('click', function () { copyValue(ctx, info.communityId, 'Community ID'); });
    cidRow.appendChild(cidCopy);
    inviteInfo.appendChild(cidRow);
    const keyRow = el('div', 'key-code-row');
    keyRow.appendChild(el('span', 'kv-label', 'API key'));
    const keyCode = el('code', 'key-code', 'Loading...');
    keyRow.appendChild(keyCode);
    const keyCopy = btn('Copy', 'btn-ghost btn-sm', 'copy');
    keyCopy.addEventListener('click', function () { copyValue(ctx, info.apiKey, 'API key'); });
    keyRow.appendChild(keyCopy);
    inviteInfo.appendChild(keyRow);
    inviteInfo.appendChild(hint('Use the API key from Web API → Community credentials. Keep it private; regenerate it if it leaks.'));
    const linkBtn = btn('Open invite guide', 'btn-ghost btn-sm', 'link');
    linkBtn.addEventListener('click', function () { ctx.toast('Invite the bot with the permissions messages.send and roles.read, then enter the API key in the bot configuration.', 'info'); });
    inviteInfo.appendChild(linkBtn);
    invitePane.appendChild(inviteInfo);

    // 消息推送标签页
    const pushPane = el('div');
    const c = card(cardTitle('Webhook'));
    c.appendChild(field('Discord webhook URL', input({ name: 'webhookUrl', value: cur.webhookUrl || '', placeholder: 'https://discord.com/api/webhooks/...' }), 'Only https://discord.com/api/webhooks/... URLs are accepted.'));
    const alertGrid = el('div', 'perm-grid');
    alertGrid.appendChild(check('alert_call', 'Dispatch calls', cur.alerts.call !== false));
    alertGrid.appendChild(check('alert_unit', 'Unit status changes', cur.alerts.unit !== false));
    alertGrid.appendChild(check('alert_record', 'New records', !!cur.alerts.record));
    alertGrid.appendChild(check('alert_audit', 'Admin audit events', !!cur.alerts.audit));
    c.appendChild(el('span', 'field-label', 'Send alerts for'));
    c.appendChild(alertGrid);
    const testBtn = btn('Send test message', 'btn-ghost btn-sm', 'play');
    testBtn.addEventListener('click', async function () {
        const webhookUrl = (p.body.querySelector('input[data-name="webhookUrl"]') || {}).value.trim();
        if (!webhookUrl) { ctx.toast('Enter a Discord webhook URL first', 'error'); return; }
        testBtn.disabled = true;
        try {
            await ctx.request('discord/test', { webhookUrl: webhookUrl });
            ctx.toast('Test message sent to Discord');
        } catch (err) { ctx.toast(err.message, 'error'); }
        testBtn.disabled = false;
    });
    const testRow = el('div', 'card-actions');
    testRow.appendChild(testBtn);
    c.appendChild(testRow);
    pushPane.appendChild(c);
    pushPane.appendChild(card(hint('Create a webhook in Discord under Channel settings → Integrations → Webhooks and paste the URL above.')));

    // 角色同步标签页
    const rolePane = el('div');
    rolePane.appendChild(card(cardTitle('Discord role sync')));
    rolePane.appendChild(card(hint('Map Discord roles to CAD permissions. Members run /sync in Discord to apply their roles to their CAD account.')));
    rolePane.appendChild(roleEditor.el);

    const tabs = makeTabs([
        { label: 'Invite Bot', build: function (pane) { pane.appendChild(invitePane); } },
        { label: 'Message push', build: function (pane) { pane.appendChild(pushPane); } },
        { label: 'Role sync', build: function (pane) { pane.appendChild(rolePane); } }
    ]);
    p.body.appendChild(card(tabs.el));

    fetch('/api/admin/integration/info', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (res) {
            if (!res) { keyCode.textContent = 'Unavailable'; return; }
            info.communityId = res.communityId || info.communityId;
            info.apiKey = res.apiKey || '';
            cidCode.textContent = info.communityId || '—';
            keyCode.textContent = info.apiKey || 'Unavailable';
        })
        .catch(function () { keyCode.textContent = 'Unavailable'; });
    return p.root;
}

function webApiPanel(ctx) {
    const p = frame(ctx, { title: 'Web API', desc: 'Community ID, URL, API key and tool keys.', icon: 'key' }, { readOnly: true });
    p.body.appendChild(card(hint('External tools authenticate with a permission key sent in the x-t3-token header. Keys can be created for a single integration and revoked at any time.')));

    // 社区凭据：社区 ID、社区地址、Web API 密钥
    const cred = { communityId: (ctx.config.community && ctx.config.community.id) || '', apiKey: '' };
    const credCard = card(cardTitle('Community credentials'));
    function codeRow(label) {
        const row = el('div', 'key-code-row');
        row.appendChild(el('span', 'kv-label', label));
        const code = el('code', 'key-code', 'Loading...');
        row.appendChild(code);
        return { row: row, code: code };
    }
    const cidRow = codeRow('Community ID');
    const cidCopy = btn('Copy', 'btn-ghost btn-sm', 'copy');
    cidCopy.addEventListener('click', function () { copyValue(ctx, cred.communityId, 'Community ID'); });
    cidRow.row.appendChild(cidCopy);
    credCard.appendChild(cidRow.row);

    const urlRow = codeRow('Community URL');
    urlRow.code.textContent = location.origin;
    const urlCopy = btn('Copy', 'btn-ghost btn-sm', 'copy');
    urlCopy.addEventListener('click', function () { copyValue(ctx, location.origin, 'Community URL'); });
    urlRow.row.appendChild(urlCopy);
    credCard.appendChild(urlRow.row);

    const keyRow = codeRow('API key');
    const keyCopy = btn('Copy', 'btn-ghost btn-sm', 'copy');
    keyCopy.addEventListener('click', function () { copyValue(ctx, cred.apiKey, 'API key'); });
    keyRow.row.appendChild(keyCopy);
    const keyToggle = btn('Show', 'btn-ghost btn-sm');
    let keyVisible = false;
    keyToggle.addEventListener('click', function () {
        keyVisible = !keyVisible;
        keyToggle.textContent = keyVisible ? 'Hide' : 'Show';
        keyRow.code.textContent = cred.apiKey ? (keyVisible ? cred.apiKey : maskSecret(cred.apiKey)) : 'Loading...';
    });
    keyRow.row.appendChild(keyToggle);
    credCard.appendChild(keyRow.row);

    const changeKey = btn('Change API key', 'btn-danger btn-sm', 'swap');
    changeKey.addEventListener('click', async function () {
        const ok = await confirmDialog({
            title: 'Regenerate API key?',
            desc: 'The current community API key stops working immediately. Any Discord bot or external tool using it must be updated.',
            confirmLabel: 'Regenerate key',
            danger: true
        });
        if (!ok) { return; }
        try {
            const res = await ctx.request('integration/regenerate-api-key', {});
            cred.apiKey = res.apiKey || '';
            keyRow.code.textContent = keyVisible ? cred.apiKey : maskSecret(cred.apiKey);
            ctx.toast('API key regenerated');
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    credCard.appendChild(changeKey);
    credCard.appendChild(hint('Use the API key for the Discord bot and community-level API calls. Tool keys below are issued per integration.'));
    p.body.appendChild(credCard);

    fetch('/api/admin/integration/info', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (res) {
            if (!res) { keyRow.code.textContent = 'Unavailable'; return; }
            cred.communityId = res.communityId || cred.communityId;
            cred.apiKey = res.apiKey || '';
            cidRow.code.textContent = cred.communityId || 'Not set';
            keyRow.code.textContent = cred.apiKey ? maskSecret(cred.apiKey) : 'Unavailable';
        })
        .catch(function () { keyRow.code.textContent = 'Unavailable'; });

    const docs = card(cardTitle('Endpoints'));
    const origin = location.origin;
    [
        ['GET', origin + '/api/config', 'Read public configuration, theme and departments'],
        ['GET', origin + '/api/events', 'Subscribe to SSE roster and config updates'],
        ['POST', origin + '/api/state', 'Write unit roster and duty state (x-t3-token required)']
    ].forEach(function (r) {
        const row = el('div', 'key-code-row');
        row.appendChild(el('span', 'role-badge', r[0]));
        row.appendChild(el('code', 'key-code', r[1]));
        row.appendChild(el('span', 'field-hint', r[2]));
        docs.appendChild(row);
    });
    const sample = card();
    sample.appendChild(el('pre', 'key-code api-sample', 'curl -X POST ' + origin + '/api/state \\\n  -H "Content-Type: application/json" \\\n  -H "x-t3-token: t3k_..." \\\n  -d \'{"units":[]}\''));
    p.body.appendChild(docs);
    p.body.appendChild(sample);

    const create = card(cardTitle('Create API key'));
    const labelIn = input({ name: 'label', placeholder: 'Dispatch tablet' });
    const roleIn = select('role', 'integration', [
        { value: 'integration', label: 'Integration — read and write state' },
        { value: 'readonly', label: 'Read only' }
    ]);
    create.appendChild(grid2(field('Label', labelIn), field('Scope', roleIn)));
    create.appendChild(el('span', 'field-label', 'Page permissions'));
    const permGrid = el('div', 'perm-grid');
    SECTIONS.forEach(function (sec) {
        permGrid.appendChild(check('api_perm_' + sec.id, sec.label, true));
    });
    create.appendChild(permGrid);
    const createBtn = btn('Create key', 'btn-primary', 'plus');
    createBtn.addEventListener('click', async function () {
        const perms = SECTIONS.map(function (s) { return s.id; }).filter(function (id) {
            const box = create.querySelector('[data-name="api_perm_' + id + '"]');
            return box && box.checked;
        });
        if (!perms.length) { ctx.toast('Select at least one page permission', 'error'); return; }
        try {
            await ctx.request('key/create', { label: labelIn.value, role: roleIn.value, permissions: perms });
            ctx.toast('Key created');
            await ctx.reload();
        } catch (err) { ctx.toast(err.message, 'error'); }
    });
    create.appendChild(el('div', 'card-actions')).appendChild(createBtn);
    p.body.appendChild(create);

    const listBox = el('div', 'item-list');
    if (!(ctx.admin.keys || []).length) { listBox.appendChild(el('div', 'empty-state', 'No API keys yet.')); }
    (ctx.admin.keys || []).forEach(function (key) {
        const c = el('div', 'card key-card');
        const head = el('div', 'account-head');
        head.appendChild(el('strong', 'account-username', key.label));
        head.appendChild(el('span', 'role-badge', key.role));
        const del = btn('Revoke', 'btn-danger btn-sm', 'trash');
        del.addEventListener('click', async function () {
            const ok = await confirmDialog({ title: 'Revoke key?', desc: 'Integrations using "' + key.label + '" will stop working immediately.', confirmLabel: 'Revoke key', danger: true });
            if (!ok) { return; }
            try { await ctx.request('key/delete', { id: key.id }); ctx.toast('Key revoked'); await ctx.reload(); }
            catch (err) { ctx.toast(err.message, 'error'); }
        });
        head.appendChild(del);
        c.appendChild(head);
        const codeRow = el('div', 'key-code-row');
        codeRow.appendChild(el('code', 'key-code', key.key));
        const cp = btn('Copy', 'btn-ghost btn-sm', 'copy');
        cp.addEventListener('click', function () {
            if (navigator.clipboard) { navigator.clipboard.writeText(key.key).then(function () { ctx.toast('Key copied'); }); }
        });
        codeRow.appendChild(cp);
        c.appendChild(codeRow);
        c.appendChild(el('p', 'field-hint', 'Created ' + fmtTime(key.createdAt) + ' · Last used ' + fmtTime(key.lastUsed)));
        listBox.appendChild(c);
    });
    p.body.appendChild(listBox);
    return p.root;
}

function serversPanel(ctx) {
    const p = frame(ctx, { title: 'Servers', desc: 'Game servers that can push units to the portal.', icon: 'layers' }, {
        onSave: async function () { await saveCollection(ctx, 'servers', editor.read()); }
    });
    p.body.appendChild(card(hint('List the game servers that belong to this community. Each entry has a display name, a description, an optional connect URL and an enabled switch; integrations can read this list to separate units per server.')));
    const editor = listEditor({
        items: ctx.admin.servers || [],
        addLabel: 'Add server',
        blank: function () { return { name: '', description: 'Default server description', connectUrl: '', enabled: true }; },
        fields: [
            { key: 'name', label: 'Server name', placeholder: 'Main server' },
            { key: 'description', label: 'Description', placeholder: 'Default server description' },
            { key: 'connectUrl', label: 'Connect URL', placeholder: 'fivem://connect/... or https://cfx.re/join/...' },
            { key: 'enabled', label: 'Enabled', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

// Discord Rich Presence：应用资料、图标名与两个按钮
function discordRichPanel(ctx) {
    const rich = Object.assign({ userId: '', iconName: 'icon', buttons: [{ label: '', url: '' }, { label: '', url: '' }] }, ctx.admin.discordRich || {});
    const buttons = rich.buttons || [];
    const b1 = buttons[0] || { label: '', url: '' };
    const b2 = buttons[1] || { label: '', url: '' };
    const p = frame(ctx, { title: 'Discord Rich Presence', desc: 'Discord application profile and buttons.', icon: 'message' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveCollection(ctx, 'discordRich', {
                userId: data.userId,
                iconName: data.iconName,
                buttons: [
                    { label: data.btn1_label, url: data.btn1_url },
                    { label: data.btn2_label, url: data.btn2_url }
                ]
            });
        }
    });
    p.body.appendChild(card(hint('Connect the CAD to a Discord application so members see rich presence with quick action buttons on their Discord profile.')));
    const c = card(cardTitle('Application'));
    c.appendChild(grid2(
        field('Discord application / user ID', input({ name: 'userId', value: rich.userId || '', placeholder: '123456789012345678' })),
        field('Rich presence icon name', input({ name: 'iconName', value: rich.iconName || 'icon', placeholder: 'icon' }), 'Asset key uploaded in the Discord developer portal.')
    ));
    p.body.appendChild(c);

    const btnCard = card(cardTitle('Buttons'));
    btnCard.appendChild(hint('Discord allows up to two buttons. Button URLs must start with https://.'));
    btnCard.appendChild(grid2(
        field('Button 1 label', input({ name: 'btn1_label', value: b1.label || '', placeholder: 'Learn More' })),
        field('Button 1 URL', input({ name: 'btn1_url', value: b1.url || '', placeholder: 'https://example.com' })),
        field('Button 2 label', input({ name: 'btn2_label', value: b2.label || '', placeholder: 'Join our CAD!' })),
        field('Button 2 URL', input({ name: 'btn2_url', value: b2.url || '', placeholder: 'https://discord.gg/...' }))
    ));
    p.body.appendChild(btnCard);
    return p.root;
}

// Inferno 分页器：树形节点（父级、路由、优先级、启用）
function infernoPanel(ctx) {
    const initial = clone((ctx.admin.inferno && Array.isArray(ctx.admin.inferno.nodes)) ? ctx.admin.inferno.nodes : []);
    const state = { nodes: initial };
    const p = frame(ctx, { title: 'Inferno pager', desc: 'Pager node tree for emergency dispatch routing.', icon: 'bell' }, {
        onSave: async function () {
            syncFromDom();
            await saveCollection(ctx, 'inferno', { nodes: state.nodes });
        }
    });
    p.body.appendChild(card(hint('Build the pager node tree your dispatch centre uses. Child nodes inherit their parent route; each node can define its own route, priority and enabled state. Nodes can be imported or exported as JSON.')));

    const toolbar = el('div', 'toolbar-row');
    const addRoot = btn('Add root node', 'btn-primary btn-sm', 'plus');
    const upload = btn('Upload JSON', 'btn-ghost btn-sm', 'upload');
    const exportBtn = btn('Export JSON', 'btn-ghost btn-sm', 'download');
    toolbar.appendChild(addRoot);
    toolbar.appendChild(upload);
    toolbar.appendChild(exportBtn);
    p.body.appendChild(toolbar);

    const holder = el('div', 'tree-holder');
    p.body.appendChild(holder);

    function syncFromDom() {
        const rows = Array.from(holder.querySelectorAll('.node-row'));
        const fresh = [];
        rows.forEach(function (row) {
            fresh.push({
                id: row.dataset.id || tmpId('nd'),
                name: (row.querySelector('.node-name') || {}).value || '',
                parentId: row.dataset.parent || '',
                route: (row.querySelector('.node-route') || {}).value || '',
                priority: Math.round(Number((row.querySelector('.node-priority') || {}).value) || 0),
                enabled: row.querySelector('.node-enabled') ? row.querySelector('.node-enabled').checked : true
            });
        });
        state.nodes = fresh;
    }

    function nodeRow(node, depth) {
        const row = el('div', 'node-row');
        row.dataset.id = node.id;
        row.dataset.parent = node.parentId || '';
        row.style.marginLeft = (depth * 26) + 'px';
        const line = el('div', 'node-line');
        const nameIn = input({ value: node.name || '', placeholder: 'Node name' });
        nameIn.classList.add('node-name', 'input');
        const routeIn = input({ value: node.route || '', placeholder: 'route.prefix or route prefix' });
        routeIn.classList.add('node-route', 'input');
        const prioIn = input({ value: node.priority === undefined ? 1 : node.priority, type: 'number', min: 0, max: 99 });
        prioIn.classList.add('node-priority', 'input', 'node-prio');
        const enWrap = check('node_enabled', 'Enabled', node.enabled !== false);
        const enIn = enWrap.querySelector('input');
        enIn.classList.add('node-enabled');
        enIn.removeAttribute('data-name');
        line.appendChild(nameIn);
        line.appendChild(routeIn);
        line.appendChild(prioIn);
        line.appendChild(enWrap);
        row.appendChild(line);

        const actions = el('div', 'node-actions');
        const addChild = btn('Add child', 'btn-ghost btn-sm', 'plus');
        addChild.addEventListener('click', function () {
            syncFromDom();
            const fresh = state.nodes.find(function (n) { return n.id === node.id; });
            const child = { id: tmpId('nd'), name: 'New pager node', parentId: fresh ? fresh.id : '', route: '', priority: 1, enabled: true };
            state.nodes.push(child);
            render();
            p.setDirty(true);
        });
        const rm = btn('Delete', 'btn-danger btn-sm', 'trash');
        rm.addEventListener('click', async function () {
            syncFromDom();
            const kids = state.nodes.filter(function (n) { return n.parentId === node.id; });
            const ok = await confirmDialog({
                title: 'Delete pager node?',
                desc: '"' + (node.name || 'Node') + '" will be removed' + (kids.length ? ' and its ' + kids.length + ' child node(s) promoted to the parent level' : '') + ' when you save.',
                confirmLabel: 'Delete node',
                danger: true
            });
            if (!ok) { return; }
            const parentId = node.parentId || '';
            state.nodes = state.nodes.filter(function (n) { return n.id !== node.id; });
            state.nodes.forEach(function (n) { if (n.parentId === node.id) { n.parentId = parentId; } });
            render();
            p.setDirty(true);
        });
        actions.appendChild(addChild);
        actions.appendChild(rm);
        row.appendChild(actions);
        return row;
    }

    function render() {
        holder.innerHTML = '';
        const nodes = state.nodes;
        const ids = {};
        nodes.forEach(function (n) { ids[n.id] = true; });
        // 按父级关系渲染树，孤立节点按根节点处理
        const childrenOf = function (pid) { return nodes.filter(function (n) { return (n.parentId || '') === pid; }); };
        const rendered = {};
        function walk(parentId, depth) {
            childrenOf(parentId).forEach(function (n) {
                if (rendered[n.id]) { return; }
                rendered[n.id] = true;
                holder.appendChild(nodeRow(n, depth));
                walk(n.id, depth + 1);
            });
        }
        walk('', 0);
        // 兜底渲染：父级指向自身/循环引用的节点也作为根节点展示，避免丢失
        nodes.forEach(function (n) {
            if (rendered[n.id]) { return; }
            rendered[n.id] = true;
            holder.appendChild(nodeRow(n, 0));
            walk(n.id, 1);
        });
        if (!nodes.length) { holder.appendChild(el('div', 'empty-state', 'No pager nodes yet. Click Add root node to begin.')); }
    }

    addRoot.addEventListener('click', function () {
        syncFromDom();
        state.nodes.push({ id: tmpId('nd'), name: 'New pager node', parentId: '', route: '', priority: 1, enabled: true });
        render();
        p.setDirty(true);
    });
    upload.addEventListener('click', function () {
        pickFile('.json,application/json', function (text) {
            try {
                const parsed = JSON.parse(text);
                const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.nodes) ? parsed.nodes : []);
                if (!list.length) { ctx.toast('No pager nodes found in file', 'error'); return; }
                syncFromDom();
                const oldIds = {};
                state.nodes.forEach(function (n) { oldIds[n.id] = true; });
                const remap = {};
                const incoming = list.map(function (n) {
                    const item = n && typeof n === 'object' ? n : {};
                    return { id: tmpId('nd'), name: item.name || 'Pager node', parentId: '', route: item.route || '', priority: Math.round(Number(item.priority) || 0), enabled: item.enabled !== false };
                });
                // 回填父级：优先文件内映射，其次已有节点
                const byOld = {};
                list.forEach(function (item, idx) { if (item && item.id !== undefined) { byOld[String(item.id)] = incoming[idx].id; } });
                incoming.forEach(function (n, idx) {
                    const oldParent = String((list[idx] && list[idx].parentId) || '');
                    if (!oldParent) { n.parentId = ''; }
                    else if (byOld[oldParent]) { n.parentId = byOld[oldParent]; }
                    else if (oldIds[oldParent]) { n.parentId = oldParent; }
                    else { n.parentId = ''; }
                });
                state.nodes = state.nodes.concat(incoming);
                render();
                p.setDirty(true);
                ctx.toast('Pager nodes imported — save to apply');
            } catch (err) { ctx.toast('Invalid JSON file', 'error'); }
        });
    });
    exportBtn.addEventListener('click', function () {
        syncFromDom();
        downloadJson('t3-inferno-nodes.json', { nodes: state.nodes });
    });

    render();
    return p.root;
}

// ============ System ============

// 版本与更新：服务端并发探测 GitHub API 与国内可达 CDN 镜像，后台只读取 /api/version
function versionPanel(ctx) {
    const upd = Object.assign({ enabled: true, repo: 'TEARLESSVVOID/FiveM-T3-CAD', branch: 'main' }, ctx.config.updates || {});
    const p = frame(ctx, {
        title: 'Version & updates',
        desc: 'Check GitHub for new releases through built-in CDN mirrors, so checks stay reachable from mainland China.',
        icon: 'download'
    }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveConfig(ctx, {
                updates: {
                    enabled: !!data.updates_enabled,
                    repo: data.updates_repo,
                    branch: data.updates_branch
                }
            });
            loadVersion(false);
        }
    });

    function tile(labelText) {
        const box = el('div', 'version-tile');
        box.appendChild(el('span', 'version-tile-label', labelText));
        const value = el('span', 'version-tile-value', '—');
        box.appendChild(value);
        return { el: box, value: value };
    }
    const curTile = tile('Installed');
    const latTile = tile('Latest');
    const srcTile = tile('Mirror');
    const tiles = el('div', 'version-grid');
    tiles.appendChild(curTile.el);
    tiles.appendChild(latTile.el);
    tiles.appendChild(srcTile.el);

    const statusRow = el('div', 'version-status');
    const pill = el('span', 'version-pill', 'Not checked');
    const statusText = el('span', null, 'Run a check to see if a newer release is published.');
    statusRow.appendChild(pill);
    statusRow.appendChild(statusText);

    const notes = el('p', 'version-notes');
    notes.hidden = true;

    const checkBtn = btn('Check for updates', 'btn-ghost', 'swap');
    const repoLink = el('a', 'btn btn-ghost');
    repoLink.href = 'https://github.com/' + upd.repo + '/releases';
    repoLink.target = '_blank';
    repoLink.rel = 'noopener noreferrer';
    repoLink.innerHTML = iconSvg('external', 14) + '<span>Open releases</span>';
    const actionBar = el('div', 'data-toolbar');
    actionBar.appendChild(checkBtn);
    actionBar.appendChild(repoLink);

    function renderInfo(info) {
        if (!info) { return; }
        curTile.value.textContent = info.current ? 'v' + info.current : '—';
        latTile.value.textContent = info.latest ? 'v' + info.latest : '—';
        srcTile.value.textContent = info.source && info.source.label ? info.source.label : '—';
        pill.classList.remove('is-update', 'is-ok', 'is-error');
        if (info.enabled === false) {
            pill.textContent = 'Disabled';
            statusText.textContent = 'Update checks are turned off below.';
        } else if (info.error && !info.latest) {
            pill.classList.add('is-error');
            pill.textContent = 'Unreachable';
            statusText.textContent = info.error || 'GitHub and all CDN mirrors failed.';
        } else if (info.hasUpdate) {
            pill.classList.add('is-update');
            pill.textContent = 'Update available';
            statusText.textContent = 'v' + info.latest + ' is available — you are on v' + info.current + '.';
        } else if (info.latest) {
            pill.classList.add('is-ok');
            pill.textContent = 'Up to date';
            statusText.textContent = 'You are running the latest release' + (info.checkedAt ? ' · checked ' + fmtTime(info.checkedAt) : '') + '.';
        } else {
            pill.textContent = 'Waiting';
            statusText.textContent = 'No version information yet.';
        }
        if (info.notes) {
            notes.hidden = false;
            notes.textContent = info.notes;
        } else {
            notes.hidden = true;
            notes.textContent = '';
        }
        if (info.repo) { repoLink.href = 'https://github.com/' + info.repo + '/releases'; }
    }

    async function loadVersion(force) {
        checkBtn.disabled = true;
        pill.classList.remove('is-update', 'is-ok', 'is-error');
        pill.textContent = 'Checking...';
        statusText.textContent = 'Probing GitHub and CDN mirrors';
        try {
            let info;
            if (force) {
                info = await ctx.request('version/check', {});
            } else {
                const res = await fetch('/api/version');
                info = await res.json();
            }
            renderInfo(info);
            if (ctx.setVersionInfo) { ctx.setVersionInfo(info); }
        } catch (err) {
            pill.classList.add('is-error');
            pill.textContent = 'Unreachable';
            statusText.textContent = 'Could not run a version check.';
        } finally {
            checkBtn.disabled = false;
        }
    }
    checkBtn.addEventListener('click', function () { loadVersion(true); });

    const statusCard = card(
        cardTitle('Release status'),
        tiles,
        statusRow,
        notes,
        actionBar
    );
    p.body.appendChild(statusCard);

    const settingsCard = card(
        cardTitle('Update source'),
        grid2(
            field('GitHub repository', input({ name: 'updates_repo', value: upd.repo, placeholder: 'owner/repo' }), 'Repository in owner/name form; a full github.com URL also works.'),
            field('Branch', input({ name: 'updates_branch', value: upd.branch, placeholder: 'main' }), 'Used by CDN mirrors to read fxmanifest.lua when no release exists.')
        ),
        check('updates_enabled', 'Check for updates and show version status to admins', upd.enabled),
        hint('The browser only calls this server (/api/version). The server races GitHub API, jsDelivr (Fastly / Gcore), ghproxy.net, gh-proxy.com, ghfast.top and GitHub Raw, keeps the first valid reply and caches it for 10 minutes.')
    );
    p.body.appendChild(settingsCard);

    loadVersion(false);
    return p.root;
}

const PANELS = {
    fivem: fiveMPanel,
    datasync: dataSyncPanel,
    discord: discordPanel,
    webapi: webApiPanel,
    servers: serversPanel,
    discordrich: discordRichPanel,
    inferno: infernoPanel,
    community: communityPanel,
    style: stylePanel,
    login: loginPanel,
    communityid: communityIdPanel,
    departments: departmentsPanel,
    accounts: accountsPanel,
    identifiers: identifiersPanel,
    keys: keysPanel,
    unitgroups: unitGroupsPanel,
    limits: limitsPanel,
    calllayout: callLayoutPanel,
    unitstatus: unitStatusPanel,
    notifications: notificationsPanel,
    soundboard: soundboardPanel,
    quickintel: quickIntelPanel,
    automations: automationsPanel,
    quicklinks: quickLinksPanel,
    records: recordsPanel,
    tencodes: tenCodesPanel,
    penalcodes: penalCodesPanel,
    addresses: addressesPanel,
    searchtypes: searchTypesPanel,
    logs: logsPanel,
    database: renderDbPanel,
    version: versionPanel,
    ai: aiPanel,
    limitsinfo: limitsInfoPanel,
    donations: donationsPanel,
    wipe: wipePanel,
    transfer: transferPanel,
    delete: deletePanel
};

export function renderAdminPanel(panelId, container, ctx) {
    const renderer = PANELS[panelId];
    if (!renderer) { return false; }
    container.appendChild(renderer(ctx));
    return true;
}
