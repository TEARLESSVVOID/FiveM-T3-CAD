// 各设置面板：外观、部门、账户、密钥、代码表、记录模板、日志与危险区域
import { el, btn, input, textarea, select, check, colorField, rangeField, field, readForm, listEditor, playTone, playSample, confirmDialog } from './controls.js';
import { iconSvg } from './icons.js';
import { SECTIONS, findSection } from './schema.js';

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

// 带导入/导出按钮的数据工具栏，用于 10-Codes、Penal Codes 等可批量迁移的数据集
function dataToolbar(onExportJson, onExportCsv, onImport) {
    const bar = el('div', 'data-toolbar');
    const e1 = btn('Export JSON', 'btn-ghost btn-sm', 'copy');
    e1.addEventListener('click', onExportJson);
    const e2 = btn('Export CSV', 'btn-ghost btn-sm', 'copy');
    e2.addEventListener('click', onExportCsv);
    const im = btn('Import JSON / CSV', 'btn-ghost btn-sm', 'plus');
    im.addEventListener('click', function () { pickFile('.json,.csv,application/json,text/csv', onImport); });
    bar.appendChild(e1);
    bar.appendChild(e2);
    bar.appendChild(im);
    return bar;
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
    const p = frame(ctx, { title: 'Community information', desc: 'Community name and server logo.', icon: 'building' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveConfig(ctx, { community: { name: data.name, logo: data.logo } });
        }
    });
    const logoImg = el('img', 'logo-preview');
    logoImg.alt = '';
    logoImg.src = cfg.logo || '';
    const logoIn = input({ name: 'logo', value: cfg.logo || '', placeholder: '/media/images/server-logo.webp' });
    logoIn.addEventListener('input', function () { logoImg.src = logoIn.value; });
    const c = card(
        grid2(
            field('Community name', input({ name: 'name', value: cfg.name || '', placeholder: 'San Diego' })),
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
    const theme = ctx.config.theme || { accent: '#e2a33d', displayFont: 'Barlow Condensed' };
    const p = frame(ctx, { title: 'Style', desc: 'Accent color, typography and interface tone.', icon: 'palette' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveConfig(ctx, {
                theme: { accent: data.accent, displayFont: data.displayFont },
                geo: {
                    timezone: data.geo_timezone,
                    callIdFormat: data.geo_callIdFormat,
                    emergencyNumber: data.geo_emergencyNumber,
                    tenCodeName: data.geo_tenCodeName,
                    boloName: data.geo_boloName,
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
    p.body.appendChild(card(
        grid2(
            field('Accent color', colorField('accent', theme.accent), 'Used for highlights, active dots and primary buttons.'),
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

    function refreshPreview() {
        const data = readForm(p.body);
        const accent = /^#[0-9a-fA-F]{6}$/.test(data.accent || '') ? data.accent : '#e2a33d';
        document.documentElement.style.setProperty('--admin-preview-accent', accent);
        pv.style.setProperty('--pv-accent', accent);
        word.style.fontFamily = '"' + (data.displayFont === 'IBM Plex Sans' ? 'IBM Plex Sans' : 'Barlow Condensed') + '", "IBM Plex Sans", sans-serif';
    }
    p.body.addEventListener('input', refreshPreview);
    refreshPreview();

    // 地理与术语设置：与公开配置同步，供门户、记录与日志使用
    const geo = ctx.config.geo || {};
    const terms = geo.terms || {};
    const geoCard = card(cardTitle('Regional & terminology'));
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
        field('Call ID format', input({ name: 'geo_callIdFormat', value: geo.callIdFormat || '', placeholder: '{YEAR2}{MONTH}{DAY}{ID}' }), 'Tokens: {YEAR2} {YEAR4} {MONTH} {DAY} {ID}. Example output: 2612290007.'),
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
    p.body.appendChild(geoCard);
    return p.root;
}

function cfgClone(v) { return clone(v); }

function loginPanel(ctx) {
    const portal = ctx.config.portal || {};
    const p = frame(ctx, { title: 'Custom login screen', desc: 'Background, tint and portal copy.', icon: 'log-in' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveConfig(ctx, {
                discordUrl: data.discordUrl,
                portal: {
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
    const p = frame(ctx, { title: 'Community ID', desc: 'Unique ID used by integrations and external services.', icon: 'hash' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveConfig(ctx, { community: { id: data.id } });
        }
    });
    const idInput = input({ name: 'id', value: cfg.id || '', placeholder: 't3-community' });
    const group = el('div', 'input-group');
    const copyBtn = btn('Copy', 'btn-ghost', 'copy');
    copyBtn.addEventListener('click', function () {
        if (navigator.clipboard) { navigator.clipboard.writeText(idInput.value).then(function () { ctx.toast('Community ID copied'); }); }
    });
    group.appendChild(idInput);
    group.appendChild(copyBtn);
    p.body.appendChild(card(
        field('Community ID', group, 'Lowercase letters, numbers and hyphens. Used by the game server and permission keys to address this community.'),
        hint('Changing the ID takes effect immediately for the website. Update any external integration that stores the old value.')
    ));
    return p.root;
}

function departmentsPanel(ctx) {
    const limit = ctx.admin.limits.maxDepartments;
    const p = frame(ctx, { title: 'Departments', desc: 'Departments shown on the community portal.', icon: 'layers' }, {
        onSave: async function () {
            await saveConfig(ctx, { departments: editor.read() });
        }
    });
    p.body.appendChild(card(
        hint('Up to ' + limit + ' departments. The ID is what players type in game with /dept <id>. Hidden departments disappear from the portal carousel but stay selectable in game. Link is where the department card goes when clicked — a site path such as /dept/police or an https:// address; leave empty to use the built-in department page. Changes reach the portal instantly.')
    ));
    const editor = listEditor({
        items: ctx.config.departments || [],
        addLabel: 'Add department',
        blank: function () { return { id: '', label: '', role: '', color: '#8b929c', visible: true, link: '' }; },
        fields: [
            { key: 'label', label: 'Name', placeholder: 'Police' },
            { key: 'role', label: 'Description', placeholder: 'Patrol and investigations' },
            { key: 'color', label: 'Color', type: 'color' },
            { key: 'id', label: 'ID', placeholder: 'police' },
            { key: 'link', label: 'Link', placeholder: '/dept/police' },
            { key: 'visible', label: 'Shown', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

// ============ Personnel & Access ============

function accountsPanel(ctx) {
    const me = ctx.account;
    const p = frame(ctx, { title: 'Accounts', desc: 'Create accounts and manage their access.', icon: 'user' }, { readOnly: true });

    p.body.appendChild(card(
        hint('Admin sections control which parts of this console an account can open and change. Roles are starting presets — admin: all sections, moderator: customization and records, dispatcher: records. New accounts inherit their role preset; fine-tune each account below. The community owner always has full access and is changed only through Transfer ownership.')
    ));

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
    const pw = input({ name: 'password', type: 'password', placeholder: 'At least 4 characters', autocomplete: 'new-password' });
    newCard.appendChild(grid2(
        field('Username', u),
        field('Display name', d),
        field('Unit', unit),
        field('Role', role),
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
    (ctx.admin.accounts || []).forEach(function (acc) {
        const isOwner = acc.role === 'owner';
        const isMe = acc.id === me.id;
        const c = el('div', 'card account-card');
        const head = el('div', 'account-head');
        head.appendChild(el('strong', 'account-username', acc.username));
        head.appendChild(el('span', 'role-badge' + (isOwner ? ' is-owner' : ''), acc.role));
        if (isMe) { head.appendChild(el('span', 'tag-you', 'You')); }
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
        if (!isOwner) {
            const cWrap = el('div', 'field');
            cWrap.appendChild(el('span', 'field-label', 'Status'));
            cWrap.appendChild(check('disabled', 'Account disabled', acc.disabled));
            fields.appendChild(cWrap);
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
    return p.root;
}

function identifiersPanel(ctx) {
    const p = frame(ctx, { title: 'Unit identifiers', desc: 'Custom identifiers assigned to members.', icon: 'idcard' }, {
        onSave: async function () { await saveCollection(ctx, 'unitIdentifiers', editor.read()); }
    });
    p.body.appendChild(card(hint('Identifiers appear on member profiles and in unit lists, for example a badge number or a callsign.')));
    const editor = listEditor({
        items: ctx.admin.unitIdentifiers || [],
        addLabel: 'Add identifier',
        blank: function () { return { label: '', type: 'text', required: false }; },
        fields: [
            { key: 'label', label: 'Identifier', placeholder: 'Badge Number' },
            { key: 'type', label: 'Format', type: 'select', options: [
                { value: 'text', label: 'Text' },
                { value: 'number', label: 'Number' },
                { value: 'select', label: 'Predefined list' }
            ] },
            { key: 'required', label: 'Required', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

function keysPanel(ctx) {
    const p = frame(ctx, { title: 'Permission keys', desc: 'API keys for external integrations.', icon: 'key' }, { readOnly: true });
    p.body.appendChild(card(
        hint('Send a key as the x-t3-token header on the game state endpoint POST /api/state. Keys can be revoked at any time.')
    ));

    const create = card(cardTitle('Create key'));
    const labelIn = input({ name: 'label', placeholder: 'Dispatch tablet' });
    const roleIn = select('role', 'integration', [
        { value: 'integration', label: 'Integration — read and write state' },
        { value: 'readonly', label: 'Read only' }
    ]);
    create.appendChild(grid2(field('Label', labelIn), field('Scope', roleIn)));
    const createBtn = btn('Create key', 'btn-primary', 'plus');
    createBtn.addEventListener('click', async function () {
        try {
            await ctx.request('key/create', { label: labelIn.value, role: roleIn.value });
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

function unitGroupsPanel(ctx) {
    const p = frame(ctx, { title: 'Persistent unit groups', desc: 'Saved groups that stay together in the field.', icon: 'users' }, {
        onSave: async function () { await saveCollection(ctx, 'unitGroups', editor.read()); }
    });
    p.body.appendChild(card(hint('Group members by unit or callsign so the same units are assigned together.')));
    const editor = listEditor({
        items: ctx.admin.unitGroups || [],
        addLabel: 'Add group',
        blank: function () { return { name: '', members: [] }; },
        fields: [
            { key: 'name', label: 'Group name', placeholder: 'Patrol Group A' },
            { key: 'members', label: 'Members', type: 'tags', placeholder: 'A-01, A-02, A-03' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

function limitsPanel(ctx) {
    const lim = ctx.admin.limits || {};
    const p = frame(ctx, { title: 'User account rules', desc: 'Limits applied to member accounts.', icon: 'shield' }, {
        onSave: async function () { await saveCollection(ctx, 'limits', readForm(p.body)); }
    });
    const c = card(
        grid2(
            field('Maximum accounts', input({ name: 'maxAccounts', type: 'number', value: lim.maxAccounts, min: 1, max: 200 })),
            field('Maximum departments', input({ name: 'maxDepartments', type: 'number', value: lim.maxDepartments, min: 1, max: 32 })),
            field('Maximum records', input({ name: 'maxRecords', type: 'number', value: lim.maxRecords, min: 0, max: 5000 }), 'Combined total of codes, addresses, templates and custom records.'),
            field('Civilian characters per user', input({ name: 'maxCivilianCharacters', type: 'number', value: lim.maxCivilianCharacters === undefined ? 2 : lim.maxCivilianCharacters, min: 0, max: 50 }), 'Cap on civilian characters each member can register. Set 0 for unlimited.')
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
    const p = frame(ctx, { title: 'Dispatch call layout', desc: 'Call types and their priorities.', icon: 'layout' }, {
        onSave: async function () { await saveCollection(ctx, 'callTypes', editor.read()); }
    });
    p.body.appendChild(card(hint('Call types drive the CAD call queue. Priority controls ordering and color highlights the row.')));
    const editor = listEditor({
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
    p.body.appendChild(editor.el);
    return p.root;
}

function unitStatusPanel(ctx) {
    const p = frame(ctx, { title: 'Unit status codes', desc: 'Statuses units can set on the radio.', icon: 'shield' }, {
        onSave: async function () { await saveCollection(ctx, 'unitStatuses', editor.read()); }
    });
    p.body.appendChild(card(hint('Mark one status as default. If several are marked, the first one wins.')));
    const editor = listEditor({
        items: ctx.admin.unitStatuses || [],
        addLabel: 'Add status',
        blank: function () { return { code: '', label: '', color: '#8b929c', default: false }; },
        fields: [
            { key: 'code', label: 'Code', placeholder: '10-8' },
            { key: 'label', label: 'Status', placeholder: 'Available' },
            { key: 'color', label: 'Color', type: 'color' },
            { key: 'default', label: 'Default', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

function notificationsPanel(ctx) {
    const snd = ctx.admin.sounds || { enabled: true, volume: 0.6, events: { call: 'chime', message: 'ping', alert: 'alert' } };
    const p = frame(ctx, { title: 'Notification sounds', desc: 'Sound alerts for dispatch events.', icon: 'bell' }, {
        onSave: async function () {
            const data = readForm(p.body);
            await saveCollection(ctx, 'sounds', {
                enabled: data.enabled,
                volume: data.volume,
                events: { call: data.ev_call, message: data.ev_message, alert: data.ev_alert }
            });
        }
    });
    const c = card();
    c.appendChild(check('enabled', 'Enable notification sounds', snd.enabled !== false));
    c.appendChild(field('Volume', rangeField('volume', snd.volume, { min: 0, max: 1, step: 0.05 })));
    p.body.appendChild(c);

    const events = [
        { key: 'call', label: 'New call' },
        { key: 'message', label: 'New message' },
        { key: 'alert', label: 'Alert' }
    ];
    const evCard = card(cardTitle('Event tones'));
    events.forEach(function (ev) {
        const row = el('div', 'event-row');
        row.appendChild(el('span', 'event-label', ev.label));
        const sel = select('ev_' + ev.key, (snd.events || {})[ev.key], TONE_OPTIONS);
        row.appendChild(sel);
        const play = btn('', 'btn-ghost btn-sm', 'play');
        play.title = 'Test tone';
        play.addEventListener('click', function () {
            const volume = Number(p.body.querySelector('[data-name="volume"]').value);
            playTone(sel.value, volume);
        });
        row.appendChild(play);
        evCard.appendChild(row);
    });
    p.body.appendChild(evCard);
    return p.root;
}

function soundboardPanel(ctx) {
    const p = frame(ctx, { title: 'Soundboard', desc: 'Tones dispatch can play on demand.', icon: 'volume' }, {
        onSave: async function () { await saveCollection(ctx, 'soundboard', editor.read()); }
    });
    p.body.appendChild(card(hint('Leave Audio URL empty to use the built-in synthesized tone, or paste a direct audio link (.mp3 / .wav) or site path such as /media/tones/alert.mp3. Button color tags the tone across the CAD.')));
    const editor = listEditor({
        items: ctx.admin.soundboard || [],
        addLabel: 'Add tone',
        blank: function () { return { label: '', tone: 'beep', url: '', color: '#8b929c' }; },
        fields: [
            { key: 'label', label: 'Label', placeholder: 'Dispatch Beep' },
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
        }
    });
    p.body.appendChild(editor.el);
    return p.root;
}

function quickIntelPanel(ctx) {
    const p = frame(ctx, { title: 'Quick intelligence', desc: 'Ready-made dispatch text snippets.', icon: 'sparkles' }, {
        onSave: async function () { await saveCollection(ctx, 'quickIntel', editor.read()); }
    });
    p.body.appendChild(card(hint('Snippets are reusable radio and call-note text that dispatchers can insert in one click.')));
    const editor = listEditor({
        items: ctx.admin.quickIntel || [],
        addLabel: 'Add snippet',
        blank: function () { return { label: '', text: '' }; },
        fields: [
            { key: 'label', label: 'Title', placeholder: 'Traffic stop' },
            { key: 'text', label: 'Text', type: 'textarea', full: true, placeholder: 'Unit out on a traffic stop...' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

function automationsPanel(ctx) {
    const p = frame(ctx, { title: 'Automations', desc: 'Actions run when CAD events happen.', icon: 'zap' }, {
        onSave: async function () { await saveCollection(ctx, 'automations', editor.read()); }
    });
    p.body.appendChild(card(hint('When the trigger fires, the action runs against the target. Webhook targets receive a JSON POST.')));
    const editor = listEditor({
        items: ctx.admin.automations || [],
        addLabel: 'Add automation',
        blank: function () { return { name: '', trigger: 'call_created', action: 'notify_dispatch', target: '', enabled: true }; },
        fields: [
            { key: 'name', label: 'Name', placeholder: 'Broadcast new calls' },
            { key: 'trigger', label: 'Trigger', type: 'select', options: [
                { value: 'call_created', label: 'Call created' },
                { value: 'unit_status_changed', label: 'Unit status changed' },
                { value: 'player_joined', label: 'Player joined' },
                { value: 'record_created', label: 'Record created' }
            ] },
            { key: 'action', label: 'Action', type: 'select', options: [
                { value: 'notify_dispatch', label: 'Notify dispatch' },
                { value: 'play_sound', label: 'Play sound' },
                { value: 'log_event', label: 'Write log entry' },
                { value: 'webhook', label: 'POST to webhook' }
            ] },
            { key: 'target', label: 'Target', placeholder: 'dispatch or https://...' },
            { key: 'enabled', label: 'Enabled', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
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
    p.body.appendChild(card(hint('Import or export the whole list as JSON or CSV. CSV uses two columns: code, meaning. Importing replaces the current list after validation.')));
    const editor = listEditor({
        items: ctx.admin.tenCodes || [],
        addLabel: 'Add code',
        blank: function () { return { code: '', meaning: '' }; },
        fields: [
            { key: 'code', label: 'Code', placeholder: '10-4' },
            { key: 'meaning', label: 'Meaning', placeholder: 'Acknowledged' }
        ]
    });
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
    }));
    p.body.appendChild(editor.el);
    return p.root;
}

function penalCodesPanel(ctx) {
    const p = frame(ctx, { title: 'Penal codes', desc: 'Charges, fines and jail time.', icon: 'scale' }, {
        onSave: async function () { await saveCollection(ctx, 'penalCodes', editor.read()); }
    });
    p.body.appendChild(card(hint('Import or export charges as JSON or CSV. CSV columns: code, title, class, fine, jail months, description. Common JSON aliases such as name, class, bondAmount and months are mapped automatically.')));
    const editor = listEditor({
        items: ctx.admin.penalCodes || [],
        addLabel: 'Add charge',
        blank: function () { return { code: '', title: '', cls: 'Misdemeanor', fine: 0, jailMonths: 0, description: '' }; },
        fields: [
            { key: 'code', label: 'Code', placeholder: 'PC 459' },
            { key: 'title', label: 'Charge', placeholder: 'Burglary' },
            { key: 'cls', label: 'Class', type: 'select', options: [
                { value: 'Infraction', label: 'Infraction' },
                { value: 'Misdemeanor', label: 'Misdemeanor' },
                { value: 'Felony', label: 'Felony' }
            ] },
            { key: 'fine', label: 'Fine ($)', type: 'number', min: 0, step: 50 },
            { key: 'jailMonths', label: 'Jail (months)', type: 'number', min: 0, step: 1 },
            { key: 'description', label: 'Description', type: 'textarea', full: true }
        ]
    });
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
        const fineRaw = it.fine !== undefined ? it.fine : (it.bondAmount !== undefined ? it.bondAmount : (it.bond !== undefined ? it.bond : it.fineAmount));
        const jailRaw = it.jailMonths !== undefined ? it.jailMonths : (it.months !== undefined ? it.months : (it.jail !== undefined ? it.jail : it.jailTime));
        return {
            code: code,
            title: title,
            cls: mapClass(it.cls !== undefined ? it.cls : (it.class !== undefined ? it.class : it.type)) || 'Misdemeanor',
            fine: Math.max(0, Math.round(Number(fineRaw) || 0)),
            jailMonths: Math.max(0, Math.round(Number(jailRaw) || 0)),
            description: String(it.description !== undefined ? it.description : (it.details || it.notes || '')).trim()
        };
    }
    p.body.appendChild(dataToolbar(function () {
        downloadJson('penal-codes.json', editor.read());
    }, function () {
        downloadCsv('penal-codes.csv', ['code', 'title', 'class', 'fine', 'jailMonths', 'description'], editor.read().map(function (it) {
            return [it.code, it.title, it.cls, it.fine, it.jailMonths, it.description];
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
                        code: r[0], title: r[1], class: r[2], fine: r[3], months: r[4], description: r[5]
                    });
                }).filter(Boolean);
        }
        items = items.filter(function (it) { return it.code || it.title; });
        if (!items.length) { ctx.toast('No charges found in that file', 'error'); return; }
        if (items.length > 500) { ctx.toast('Too many charges — the limit is 500', 'error'); return; }
        saveImported(ctx, 'penalCodes', items, 'charges').catch(function (err) { ctx.toast(err.message, 'error'); });
    }));
    p.body.appendChild(editor.el);
    return p.root;
}

function addressesPanel(ctx) {
    const p = frame(ctx, { title: 'Addresses', desc: 'Addresses searchable in the CAD.', icon: 'map-pin' }, {
        onSave: async function () { await saveCollection(ctx, 'addresses', editor.read()); }
    });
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
    p.body.appendChild(editor.el);
    return p.root;
}

function searchTypesPanel(ctx) {
    const p = frame(ctx, { title: 'Search types', desc: 'What members can search records by.', icon: 'search' }, {
        onSave: async function () { await saveCollection(ctx, 'searchTypes', editor.read()); }
    });
    p.body.appendChild(card(hint('Separate fields with commas. Members pick a search type, then fill any of its fields.')));
    const editor = listEditor({
        items: ctx.admin.searchTypes || [],
        addLabel: 'Add search type',
        blank: function () { return { label: '', fields: [] }; },
        fields: [
            { key: 'label', label: 'Search type', placeholder: 'Person' },
            { key: 'fields', label: 'Fields', type: 'tags', placeholder: 'name, dob, license' }
        ]
    });
    p.body.appendChild(editor.el);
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
    const ai = ctx.admin.ai || { enabled: false, requests: 0, tokens: 0 };
    const p = frame(ctx, { title: 'AI usage', desc: 'How much AI your community used.', icon: 'cpu' }, { readOnly: true });
    const stats = el('div', 'stat-grid');
    function stat(label, value) {
        const s = el('div', 'stat');
        s.appendChild(el('span', 'stat-label', label));
        s.appendChild(el('span', 'stat-value mono', value));
        return s;
    }
    stats.appendChild(stat('Status', ai.enabled ? 'Enabled' : 'Not enabled'));
    stats.appendChild(stat('Requests', String(ai.requests || 0)));
    stats.appendChild(stat('Tokens', String(ai.tokens || 0)));
    p.body.appendChild(card(stats));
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
    p.body.appendChild(card(
        hint('Limits are self-imposed guardrails you control in Personnel & Access. T3 CAD is free and open source — there are no license tiers or paid caps.')
    ));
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
    p.body.appendChild(card(hint('Choose exactly what to remove. This cannot be undone and is recorded in the logs. Account and configuration data are not touched.')));
    const datasets = [
        { key: 'recordTemplates', label: 'Custom records', count: (admin.recordTemplates || []).length },
        { key: 'penalCodes', label: 'Penal codes', count: (admin.penalCodes || []).length },
        { key: 'tenCodes', label: '10-Codes', count: (admin.tenCodes || []).length },
        { key: 'addresses', label: 'Addresses', count: (admin.addresses || []).length },
        { key: 'logs', label: 'Audit logs', count: (admin.logs || []).length }
    ];
    const c = card();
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
    const accounts = (ctx.admin.accounts || []).filter(function (a) { return a.role !== 'owner' && !a.disabled; });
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
    const p = frame(ctx, { title: 'Manage FiveM integration', desc: 'Connect the FiveM resource and push live unit state.', icon: 'cpu' }, { readOnly: true });
    p.body.appendChild(card(hint('T3-Core runs the portal inside the FiveM resource: website/server.js starts with the resource and integrations/roster.lua pushes on-duty units, department membership and server status to /api/state automatically.')));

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
    const p = frame(ctx, { title: 'Database sync', desc: 'Storage overview and settings backup snapshot.', icon: 'layers' }, { readOnly: true });
    p.body.appendChild(card(hint('T3-Core is dependency-light and file-based: website settings live in config/website.json and admin data in config/admin.json. No external database is required. Download a JSON snapshot of your community settings and datasets to move or back them up.')));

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
    ['unitIdentifiers', 'unitGroups', 'limits', 'unitStatuses', 'callTypes', 'quickLinks', 'automations', 'sounds', 'soundboard', 'quickIntel', 'tenCodes', 'penalCodes', 'addresses', 'searchTypes', 'recordTemplates', 'discord', 'servers'].forEach(function (name) {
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
    const cur = ctx.admin.discord || { webhookUrl: '', alerts: { call: true, unit: true, record: false, audit: false } };
    const p = frame(ctx, { title: 'Discord integration', desc: 'Webhook alerts, invite link and role sync notes.', icon: 'message' }, {
        onSave: async function () {
            const webhookUrl = p.body.querySelector('input[data-name="webhookUrl"]').value.trim();
            const alerts = {
                call: p.body.querySelector('input[data-name="alert_call"]').checked,
                unit: p.body.querySelector('input[data-name="alert_unit"]').checked,
                record: p.body.querySelector('input[data-name="alert_record"]').checked,
                audit: p.body.querySelector('input[data-name="alert_audit"]').checked
            };
            const res = await ctx.request('collection', { name: 'discord', items: { webhookUrl: webhookUrl, alerts: alerts } });
            ctx.applyCollection('discord', res.value);
            ctx.toast('Saved');
        }
    });
    p.body.appendChild(card(hint('Send CAD alerts to a Discord channel through an incoming webhook. Create one in Discord under Channel settings → Integrations → Webhooks and paste the URL below.')));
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
        const webhookUrl = p.body.querySelector('input[data-name="webhookUrl"]').value.trim();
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
    p.body.appendChild(c);
    const inviteCard = card(cardTitle('Community invite link'));
    inviteCard.appendChild(el('p', 'field-hint', 'Current Discord invite used across the portal:'));
    const linkRow = el('div', 'key-code-row');
    linkRow.appendChild(el('code', 'key-code', ctx.config.discordUrl || 'Not set'));
    inviteCard.appendChild(linkRow);
    inviteCard.appendChild(hint('Change the invite URL in Customization → Custom login screen or Community information so the portal and Discord Rich invites stay in sync.'));
    p.body.appendChild(inviteCard);
    return p.root;
}

function webApiPanel(ctx) {
    const p = frame(ctx, { title: 'Web API', desc: 'Manage tool keys connected to the CAD.', icon: 'key' }, { readOnly: true });
    p.body.appendChild(card(hint('External tools authenticate with a permission key sent in the x-t3-token header. Keys can be created for a single integration and revoked at any time.')));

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
    const createBtn = btn('Create key', 'btn-primary', 'plus');
    createBtn.addEventListener('click', async function () {
        try {
            await ctx.request('key/create', { label: labelIn.value, role: roleIn.value });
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
    p.body.appendChild(card(hint('List the game servers that belong to this community. Each entry has a display name, an optional connect URL and an enabled switch; integrations can read this list to separate units per server.')));
    const editor = listEditor({
        items: ctx.admin.servers || [],
        addLabel: 'Add server',
        blank: function () { return { name: '', connectUrl: '', enabled: true }; },
        fields: [
            { key: 'name', label: 'Server name', placeholder: 'Main server' },
            { key: 'connectUrl', label: 'Connect URL', placeholder: 'fivem://connect/... or https://cfx.re/join/...' },
            { key: 'enabled', label: 'Enabled', type: 'checkbox' }
        ]
    });
    p.body.appendChild(editor.el);
    return p.root;
}

const PANELS = {
    fivem: fiveMPanel,
    datasync: dataSyncPanel,
    discord: discordPanel,
    webapi: webApiPanel,
    servers: serversPanel,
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
