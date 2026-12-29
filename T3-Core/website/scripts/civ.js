// 民事门户（Civilian Portal）：角色档案 / 记录查询与 DMV 申请 / 911 呼叫
// 无需登录：浏览器本地生成客户端 ID，后端按 ID 隔离各自角色与提交记录
import { applyTheme } from './themes.js';
import { iconSvg } from './admin/icons.js';

const CLIENT_KEY = 't3_civ_client';
const SELECT_KEY = 't3_civ_selected';
const SERVER_KEY = 't3_civ_server';
const FIELD_MAX = 80;

const SEX_OPTIONS = ['Male', 'Female', 'Other', 'Unspecified'];
const HAIR_OPTIONS = ['Black', 'Brown', 'Blonde', 'Red', 'Gray', 'White', 'Bald', 'Other'];
const EYE_OPTIONS = ['Brown', 'Blue', 'Green', 'Hazel', 'Gray', 'Black', 'Other'];
const LICENSE_CLASSES = ['Class C — Standard', 'Class A — Commercial', 'Class B — Commercial', 'Class M — Motorcycle'];
const EMERGENCY_TYPES = ['Police', 'Fire', 'EMS', 'Other'];

const state = {
    config: {},
    clientId: '',
    servers: [],
    serverId: '',
    templates: [],
    limits: {},
    geo: {},
    emergencyNumber: '911',
    characters: [],
    submissions: [],
    selectedId: '',
    tab: 'character',
    lookup: { characterId: '', query: '', results: [], searched: false, loading: false, error: '' },
    emergency: { type: 'Police', caller: '', location: '', description: '', submitting: false }
};

const memoryStore = {};
let lookupSeq = 0;
let modalCloser = null;
let lastFocus = null;

/* ---------- 基础工具 ---------- */
function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (text !== undefined && text !== null) { node.textContent = text; }
    return node;
}

function esc(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

function storeGet(key) {
    try { return localStorage.getItem(key) || ''; } catch (err) { return memoryStore[key] || ''; }
}

function storeSet(key, value) {
    try { localStorage.setItem(key, value); } catch (err) { memoryStore[key] = value; }
}

function ensureClientId() {
    let id = storeGet(CLIENT_KEY);
    if (!/^civ_[a-f0-9]{20,40}$/.test(id)) {
        const bytes = new Uint8Array(12);
        crypto.getRandomValues(bytes);
        id = 'civ_' + Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
        storeSet(CLIENT_KEY, id);
    }
    return id;
}

async function api(action, options) {
    const opts = options || {};
    const hasBody = Object.prototype.hasOwnProperty.call(opts, 'body');
    const res = await fetch('/api/civilian/' + action, {
        method: hasBody ? 'POST' : 'GET',
        headers: hasBody
            ? { 'Content-Type': 'application/json', 'X-Civ-Client': state.clientId }
            : { 'X-Civ-Client': state.clientId },
        body: hasBody ? JSON.stringify(opts.body) : undefined
    });
    let data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (!res.ok) { throw new Error((data && data.error) || 'Request failed'); }
    return data || {};
}

function toast(message, type) {
    const root = document.getElementById('toastRoot');
    const node = el('div', 'civ-toast' + (type === 'error' ? ' is-error' : ''));
    const ic = el('span', 'civ-toast-icon');
    ic.innerHTML = iconSvg(type === 'error' ? 'alert' : 'check', 15);
    node.appendChild(ic);
    node.appendChild(el('span', null, message));
    root.appendChild(node);
    setTimeout(function () {
        node.style.opacity = '0';
        node.style.transform = 'translateY(6px)';
        node.style.transition = 'opacity .2s, transform .2s';
        setTimeout(function () { node.remove(); }, 220);
    }, 3200);
}

function fmtDate(ts) {
    if (!ts) { return ''; }
    const d = new Date(ts);
    if (isNaN(d.getTime())) { return ''; }
    return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

function fmtDateTime(ts) {
    if (!ts) { return ''; }
    const d = new Date(ts);
    if (isNaN(d.getTime())) { return ''; }
    return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
        + ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function formatDob(dob) {
    if (!dob) { return ''; }
    const d = new Date(dob + 'T00:00:00');
    if (isNaN(d.getTime())) { return dob; }
    return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

function computeAge(dob) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) { return ''; }
    const d = new Date(dob + 'T00:00:00');
    if (isNaN(d.getTime())) { return ''; }
    const now = new Date();
    let age = now.getFullYear() - d.getFullYear();
    const m = now.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) { age--; }
    if (age < 0 || age > 120) { return ''; }
    return String(age);
}

function fullName(c) {
    if (!c) { return ''; }
    const mi = c.middleInitial ? c.middleInitial.replace(/\.$/, '') + '.' : '';
    return [c.firstName, mi, c.lastName].filter(Boolean).join(' ');
}

function shortName(c) {
    if (!c) { return ''; }
    return [c.firstName, c.lastName].filter(Boolean).join(' ');
}

function selectedCharacter() {
    return state.characters.find(function (c) { return c.id === state.selectedId; }) || null;
}

function shortId(id) {
    return String(id || '').replace(/^cit_/, '').toUpperCase();
}

function resultIcon(kind) {
    if (kind === 'license') { return 'idcard'; }
    if (kind === 'vehicle') { return 'car'; }
    if (kind === 'report') { return 'clipboard'; }
    if (kind === 'emergency') { return 'phone'; }
    return 'file-text';
}

function readPhotoFile(file) {
    return new Promise(function (resolve, reject) {
        if (!file) { reject(new Error('No file selected')); return; }
        if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) { reject(new Error('Use a PNG, JPG or WEBP image')); return; }
        if (file.size > 6 * 1024 * 1024) { reject(new Error('Image must be 6 MB or smaller')); return; }
        const reader = new FileReader();
        reader.onerror = function () { reject(new Error('Could not read image')); };
        reader.onload = function () {
            const img = new Image();
            img.onerror = function () { reject(new Error('Could not load image')); };
            img.onload = function () {
                const max = 480;
                let w = img.naturalWidth || img.width;
                let h = img.naturalHeight || img.height;
                const scale = Math.min(1, max / Math.max(w, h));
                w = Math.max(1, Math.round(w * scale));
                h = Math.max(1, Math.round(h * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                let dataUrl = '';
                try { dataUrl = canvas.toDataURL('image/jpeg', 0.82); } catch (err) { reject(new Error('Could not process image')); return; }
                resolve(dataUrl);
            };
            img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
    });
}

/* ---------- 品牌与主题 ---------- */
function applyBranding() {
    const cfg = state.config || {};
    const community = cfg.community || {};
    applyTheme(cfg.theme);

    document.title = (community.name ? community.name + ' CAD' : 'T3 CAD') + ' — Civilian Portal';
    const word = document.getElementById('brandWord');
    if (word) { word.textContent = community.name ? community.name + ' CAD' : 'T3 CAD'; }
    const logo = document.getElementById('brandLogo');
    if (logo) {
        if (community.logo) {
            logo.src = community.logo;
            logo.classList.remove('is-empty');
        } else {
            logo.classList.add('is-empty');
        }
        logo.onerror = function () { logo.classList.add('is-empty'); };
    }
    const kicker = document.getElementById('civKicker');
    if (kicker) {
        kicker.textContent = 'Civilian services' + (community.name ? ' — ' + community.name : '');
    }
}

/* ---------- 数据加载 ---------- */
function pickServerId() {
    const saved = storeGet(SERVER_KEY);
    if (saved && state.servers.some(function (s) { return s.id === saved; })) { return saved; }
    return state.servers.length ? state.servers[0].id : '';
}

async function loadData(opts) {
    opts = opts || {};
    setRefreshing(true);
    try {
        const data = await api('data');
        state.servers = data.servers || [];
        state.templates = data.templates || [];
        state.limits = data.limits || {};
        state.geo = data.geo || {};
        state.emergencyNumber = data.emergencyNumber || '911';
        state.characters = data.characters || [];
        state.submissions = data.submissions || [];
        state.serverId = pickServerId();

        if (state.selectedId && !state.characters.some(function (c) { return c.id === state.selectedId; })) {
            state.selectedId = '';
        }
        if (!state.selectedId) {
            const saved = storeGet(SELECT_KEY);
            const found = state.characters.find(function (c) { return c.id === saved; }) || state.characters[0];
            state.selectedId = found ? found.id : '';
        }
        if (state.selectedId) { storeSet(SELECT_KEY, state.selectedId); }

        renderHeader();
        renderToolbar();
        renderActivePanel();
        if (opts.toast) { toast(opts.toast); }
    } catch (err) {
        toast(err.message || 'Could not load civilian data', 'error');
        renderHeader();
        renderToolbar();
        renderActivePanel();
    } finally {
        setRefreshing(false);
    }
}

function setRefreshing(on) {
    const btn = document.getElementById('refreshBtn');
    if (!btn) { return; }
    btn.disabled = !!on;
    btn.classList.toggle('is-spinning', !!on);
}

/* ---------- 顶部与工具栏 ---------- */
function renderHeader() {
    const sel = document.getElementById('serverSelect');
    if (!sel) { return; }
    sel.innerHTML = '';
    if (!state.servers.length) {
        const opt = el('option', null, 'No server available');
        opt.value = '';
        sel.appendChild(opt);
        sel.disabled = true;
        return;
    }
    sel.disabled = false;
    state.servers.forEach(function (s) {
        const opt = el('option', null, s.name || 'Server');
        opt.value = s.id;
        sel.appendChild(opt);
    });
    sel.value = state.serverId;
    const note = document.getElementById('civFootNote');
    if (note) {
        note.textContent = 'Civilian data is stored per browser. No account required. Emergency number: ' + state.emergencyNumber + '.';
    }
}

function updateTabState() {
    const hasChar = !!selectedCharacter();
    ['records', 'emergency'].forEach(function (tab) {
        const btn = document.getElementById('tab-' + tab);
        if (btn) {
            btn.disabled = !hasChar;
            btn.title = hasChar ? '' : 'Select or create a citizen first';
        }
    });
    const hint = document.getElementById('tabHint');
    if (hint) { hint.hidden = hasChar; }
    ['character', 'records', 'emergency'].forEach(function (tab) {
        const btn = document.getElementById('tab-' + tab);
        const active = state.tab === tab;
        if (btn) {
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        }
        const panel = document.getElementById('panel-' + tab);
        if (panel) { panel.hidden = !active; }
    });
}

function renderToolbar() {
    const sel = document.getElementById('citizenSelect');
    const avatar = document.getElementById('citizenAvatar');
    if (sel) {
        sel.innerHTML = '';
        if (!state.characters.length) {
            const opt = el('option', null, 'No citizens yet');
            opt.value = '';
            sel.appendChild(opt);
            sel.disabled = true;
        } else {
            sel.disabled = false;
            state.characters.forEach(function (c) {
                const opt = el('option', null, shortName(c));
                opt.value = c.id;
                sel.appendChild(opt);
            });
            sel.value = state.selectedId;
        }
    }
    if (avatar) {
        const c = selectedCharacter();
        avatar.innerHTML = '';
        if (c && c.photo) {
            const img = el('img');
            img.src = c.photo;
            img.alt = '';
            avatar.appendChild(img);
        } else {
            avatar.innerHTML = iconSvg('user', 19);
        }
    }
    updateTabState();
}

function renderActivePanel() {
    updateTabState();
    if (state.tab === 'character') { renderCharacterPanel(); }
    else if (state.tab === 'records') { renderRecordsPanel(); }
    else { renderEmergencyPanel(); }
}

/* ---------- 角色页 ---------- */
function detailHtml(label, value, full) {
    const has = value !== undefined && value !== null && String(value).trim() !== '';
    return '<div class="civ-detail' + (full ? ' is-full' : '') + '">'
        + '<span>' + esc(label) + '</span>'
        + '<strong class="' + (has ? '' : 'is-empty') + '">' + (has ? esc(value) : '—') + '</strong>'
        + '</div>';
}

function renderCharacterPanel() {
    const panel = document.getElementById('panel-character');
    if (!panel) { return; }
    const c = selectedCharacter();
    if (!c) {
        panel.innerHTML = ''
            + '<div class="civ-empty">'
            + '<div class="civ-empty-icon">' + iconSvg('user', 28) + '</div>'
            + '<h2>No citizens yet</h2>'
            + '<p>Create your first civilian character to unlock records lookup, DMV requests and 911 calling.</p>'
            + '<button class="civ-btn civ-btn-primary" id="emptyNewBtn" type="button">' + iconSvg('plus', 15) + ' New citizen</button>'
            + '</div>';
        const btn = panel.querySelector('#emptyNewBtn');
        if (btn) { btn.addEventListener('click', function () { openCharacterModal(null); }); }
        return;
    }

    const badges = [];
    if (c.age) { badges.push('<span class="civ-badge">Age ' + esc(c.age) + '</span>'); }
    if (c.sex) { badges.push('<span class="civ-badge">' + esc(c.sex) + '</span>'); }
    if (c.occupation) { badges.push('<span class="civ-badge">' + esc(c.occupation) + '</span>'); }
    badges.push('<span class="civ-badge civ-badge-accent">Citizen ' + esc(shortId(c.id)) + '</span>');

    const portrait = c.photo
        ? '<img src="' + esc(c.photo) + '" alt="' + esc(fullName(c)) + '">'
        : '<span class="civ-portrait-fallback">' + iconSvg('user', 62) + '</span>';

    const grid1 = [
        detailHtml('Date of birth', formatDob(c.dob)),
        detailHtml('Age', c.age ? String(c.age) : ''),
        detailHtml('Sex', c.sex),
        detailHtml('A.K.A.', c.aka),
        detailHtml('Residence', c.residence),
        detailHtml('ZIP code', c.zipCode),
        detailHtml('Occupation', c.occupation),
        detailHtml('Height', c.height),
        detailHtml('Weight', c.weight),
        detailHtml('Skin tone', c.skinTone),
        detailHtml('Hair color', c.hairColor),
        detailHtml('Eye color', c.eyeColor)
    ].join('');

    const grid2 = [
        detailHtml('Emergency contact', c.emergencyContact),
        detailHtml('Relationship', c.relationship),
        detailHtml('Contact number', c.contactNumber)
    ].join('');

    panel.innerHTML = ''
        + '<div class="civ-profile">'
        + '  <div class="civ-profile-head">'
        + '    <figure class="civ-portrait">' + portrait + '</figure>'
        + '    <div class="civ-profile-main">'
        + '      <span class="civ-kicker">Citizen record — ' + esc(shortId(c.id)) + '</span>'
        + '      <h2 class="civ-name">' + esc(fullName(c)) + '</h2>'
        + '      <div class="civ-badges">' + badges.join('') + '</div>'
        + '      <div class="civ-profile-actions">'
        + '        <button class="civ-btn" id="editCharBtn" type="button">' + iconSvg('edit', 15) + ' Edit citizen</button>'
        + '        <button class="civ-btn civ-btn-ghost-danger" id="removeCharBtn" type="button">' + iconSvg('trash', 14) + ' Remove</button>'
        + '      </div>'
        + '    </div>'
        + '  </div>'
        + '  <div class="civ-section-label">Personal information</div>'
        + '  <div class="civ-detail-grid">' + grid1 + '</div>'
        + '  <div class="civ-section-label">Emergency contact</div>'
        + '  <div class="civ-detail-grid">' + grid2 + '</div>'
        + '</div>';

    const editBtn = panel.querySelector('#editCharBtn');
    if (editBtn) { editBtn.addEventListener('click', function () { openCharacterModal(c); }); }
    const removeBtn = panel.querySelector('#removeCharBtn');
    if (removeBtn) { removeBtn.addEventListener('click', function () { openConfirmRemove(c); }); }
}

/* ---------- 记录页 ---------- */
function serviceDefs() {
    const defs = [
        { kind: 'license', icon: 'idcard', title: 'Driver License', desc: 'Apply for a new license or update your license information.' },
        { kind: 'vehicle', icon: 'car', title: 'Vehicle Registration', desc: 'Register a vehicle or update plate and vehicle details.' }
    ];
    state.templates.forEach(function (t) {
        defs.push({ kind: 'report', templateId: t.id, icon: 'clipboard', title: t.name, desc: 'Submit a new ' + t.name + ' to the records system.' });
    });
    return defs;
}

function resetLookup() {
    lookupSeq++;
    state.lookup = { characterId: '', query: '', results: [], searched: false, loading: false, error: '' };
}

function renderRecordsPanel() {
    const panel = document.getElementById('panel-records');
    if (!panel) { return; }
    const c = selectedCharacter();
    if (!c) {
        panel.innerHTML = '<div class="civ-results-note">Select or create a citizen to view records.</div>';
        return;
    }

    const servicesHtml = serviceDefs().map(function (s) {
        return '<button class="civ-service" type="button" data-kind="' + esc(s.kind) + '" data-template="' + esc(s.templateId || '') + '">'
            + '<span class="civ-service-icon">' + iconSvg(s.icon, 18) + '</span>'
            + '<span class="civ-service-title">' + esc(s.title) + '</span>'
            + '<span class="civ-service-desc">' + esc(s.desc) + '</span>'
            + '<span class="civ-service-more">Open request ' + iconSvg('chevron-right', 11) + '</span>'
            + '</button>';
    }).join('');

    panel.innerHTML = ''
        + '<section class="civ-services">'
        + '  <div class="civ-section-head"><h2>Services</h2><p>DMV requests and report types you can file from the portal.</p></div>'
        + '  <div class="civ-service-grid">' + servicesHtml + '</div>'
        + '</section>'
        + '<section class="civ-lookup">'
        + '  <div class="civ-section-head"><h2>Records lookup</h2><p>Records linked to ' + esc(fullName(c)) + '.</p></div>'
        + '  <form class="civ-lookup-form" id="lookupForm" role="search">'
        + '    <div class="civ-search"><span class="civ-search-icon">' + iconSvg('search', 16) + '</span>'
        + '      <input id="lookupInput" type="search" placeholder="Search by name, plate or keyword" value="' + esc(state.lookup.query) + '" autocomplete="off" maxlength="80" aria-label="Search records"></div>'
        + '    <button class="civ-btn civ-btn-primary" type="submit">Search records</button>'
        + '  </form>'
        + '  <div class="civ-results" id="lookupResults"></div>'
        + '</section>';

    panel.querySelectorAll('.civ-service').forEach(function (btn) {
        btn.addEventListener('click', function () {
            openServiceModal({ kind: btn.dataset.kind, templateId: btn.dataset.template || '' });
        });
    });

    const form = panel.querySelector('#lookupForm');
    const input = panel.querySelector('#lookupInput');
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        state.lookup.query = input.value.trim() || fullName(c);
        performLookup();
    });

    if (state.lookup.characterId !== c.id) {
        state.lookup = { characterId: c.id, query: fullName(c), results: [], searched: false, loading: false, error: '' };
        input.value = state.lookup.query;
    }
    if (!state.lookup.searched) {
        performLookup();
    } else {
        renderLookupResults();
    }
}

async function performLookup() {
    const c = selectedCharacter();
    if (!c) { return; }
    const seq = ++lookupSeq;
    state.lookup.loading = true;
    state.lookup.error = '';
    renderLookupResults();
    try {
        const data = await api('records/lookup', { body: { characterId: c.id, query: state.lookup.query } });
        if (seq !== lookupSeq) { return; }
        state.lookup.results = Array.isArray(data.results) ? data.results : [];
        state.lookup.searched = true;
    } catch (err) {
        if (seq !== lookupSeq) { return; }
        state.lookup.error = err.message || 'Search failed';
    } finally {
        if (seq === lookupSeq) {
            state.lookup.loading = false;
            renderLookupResults();
        }
    }
}

function renderLookupResults() {
    const box = document.getElementById('lookupResults');
    if (!box) { return; }
    const lookup = state.lookup;
    if (lookup.loading) {
        box.innerHTML = '<div class="civ-results-note">Searching records…</div>';
        return;
    }
    if (lookup.error) {
        box.innerHTML = '<div class="civ-results-note">Could not load records: ' + esc(lookup.error) + '</div>';
        return;
    }
    if (!lookup.results.length) {
        box.innerHTML = '<div class="civ-results-note">No records found for “' + esc(lookup.query) + '”. Try a broader name, plate or keyword.</div>';
        return;
    }
    box.innerHTML = lookup.results.map(function (r, i) {
        return '<button class="civ-result" type="button" data-idx="' + i + '">'
            + '<span class="civ-result-icon">' + iconSvg(resultIcon(r.kind), 16) + '</span>'
            + '<span class="civ-result-body">'
            + '  <span class="civ-result-top"><span class="civ-result-label">' + esc(r.label) + '</span>'
            + (r.status ? '<span class="civ-result-status">' + esc(r.status) + '</span>' : '')
            + '  </span>'
            + '  <span class="civ-result-title">' + esc(r.title) + '</span>'
            + (r.subtitle ? '<span class="civ-result-sub">' + esc(r.subtitle) + '</span>' : '')
            + '</span>'
            + (r.createdAt ? '<span class="civ-result-date">' + esc(fmtDate(r.createdAt)) + '</span>' : '')
            + '</button>';
    }).join('');
    box.querySelectorAll('.civ-result').forEach(function (btn) {
        btn.addEventListener('click', function () {
            const r = state.lookup.results[Number(btn.dataset.idx)];
            if (r) { openRecordDetail(r); }
        });
    });
}

/* ---------- 911 页 ---------- */
function ensureEmergencyDefaults(force) {
    const c = selectedCharacter();
    if (!c) { return; }
    if (force) {
        state.emergency = { type: state.emergency.type || 'Police', caller: fullName(c), location: '', description: '', submitting: false };
    } else if (!state.emergency.caller) {
        state.emergency.caller = fullName(c);
    }
}

function renderEmergencyPanel() {
    const panel = document.getElementById('panel-emergency');
    if (!panel) { return; }
    const c = selectedCharacter();
    if (!c) {
        panel.innerHTML = '<div class="civ-results-note">Select or create a citizen to call emergency services.</div>';
        return;
    }
    ensureEmergencyDefaults(false);
    const em = state.emergency;
    const number = state.emergencyNumber || '911';
    const calls = state.submissions.filter(function (s) { return s.kind === 'emergency' && s.characterId === c.id; }).slice(0, 5);

    const typeOptions = EMERGENCY_TYPES.map(function (t) {
        return '<option value="' + esc(t) + '"' + (em.type === t ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('');

    const callsHtml = calls.length ? calls.map(function (s) {
        return '<div class="civ-call-item">'
            + '<span class="civ-call-title">' + esc(s.title) + '</span>'
            + '<span class="civ-call-meta"><span class="is-status">' + esc(s.status) + '</span><span>' + esc(fmtDateTime(s.createdAt)) + '</span></span>'
            + '</div>';
    }).join('') : '<div class="civ-results-note" style="border:none;padding:12px 0;text-align:left;background:none;">No emergency calls submitted yet.</div>';

    panel.innerHTML = ''
        + '<div class="civ-emergency-grid">'
        + '  <form class="civ-card civ-emergency-form" id="emergencyForm" novalidate>'
        + '    <div class="civ-emergency-head">'
        + '      <span class="civ-emergency-badge">' + esc(number) + '</span>'
        + '      <div><h2>Emergency call</h2><p>Report an emergency to dispatch. Include a clear location and what is happening.</p></div>'
        + '    </div>'
        + '    <div class="civ-form-grid">'
        + '      <div class="civ-field"><label for="emType">Emergency type</label>'
        + '        <div class="civ-select-wrap"><select class="civ-select" id="emType">' + typeOptions + '</select><span class="civ-select-caret"></span></div></div>'
        + '      <div class="civ-field"><label for="emCaller">Caller name</label>'
        + '        <input id="emCaller" type="text" maxlength="80" placeholder="Who is calling?" value="' + esc(em.caller) + '"></div>'
        + '      <div class="civ-field is-full"><label for="emLocation">Location</label>'
        + '        <input id="emLocation" type="text" maxlength="120" placeholder="Street, landmark or area" value="' + esc(em.location) + '"></div>'
        + '      <div class="civ-field is-full"><label for="emDescription">Description</label>'
        + '        <textarea id="emDescription" maxlength="500" rows="4" placeholder="Describe the emergency">' + esc(em.description) + '</textarea></div>'
        + '    </div>'
        + '    <div class="civ-form-actions">'
        + '      <span class="civ-hint">Your citizen profile and active server are attached to this call.</span>'
        + '      <button class="civ-btn civ-btn-danger" id="emSubmit" type="submit">' + iconSvg('phone', 15) + ' Submit ' + esc(number) + ' call</button>'
        + '    </div>'
        + '  </form>'
        + '  <aside class="civ-card civ-call-log">'
        + '    <div class="civ-section-head"><h2>Recent calls</h2><p>Your latest emergency submissions.</p></div>'
        + '    <div class="civ-call-list">' + callsHtml + '</div>'
        + '    <p class="civ-card-note">Emergency calls are forwarded to dispatch as a ' + esc(number) + ' call on ' + esc(serverNameById(state.serverId) || 'the active server') + '.</p>'
        + '  </aside>'
        + '</div>';

    const typeEl = panel.querySelector('#emType');
    const callerEl = panel.querySelector('#emCaller');
    const locationEl = panel.querySelector('#emLocation');
    const descEl = panel.querySelector('#emDescription');
    typeEl.addEventListener('change', function () { state.emergency.type = typeEl.value; });
    callerEl.addEventListener('input', function () { state.emergency.caller = callerEl.value; });
    locationEl.addEventListener('input', function () { state.emergency.location = locationEl.value; });
    descEl.addEventListener('input', function () { state.emergency.description = descEl.value; });

    const form = panel.querySelector('#emergencyForm');
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        submitEmergency();
    });
    const submitBtn = panel.querySelector('#emSubmit');
    if (state.emergency.submitting) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending…';
    }
}

function serverNameById(id) {
    const found = state.servers.find(function (s) { return s.id === id; });
    return found ? found.name : '';
}

async function submitEmergency() {
    const c = selectedCharacter();
    if (!c || state.emergency.submitting) { return; }
    const payload = {
        characterId: c.id,
        serverId: state.serverId,
        emergencyType: state.emergency.type,
        caller: state.emergency.caller.trim(),
        location: state.emergency.location.trim(),
        description: state.emergency.description.trim()
    };
    if (!payload.caller) { toast('Caller name is required', 'error'); return; }
    if (!payload.location) { toast('Location is required', 'error'); return; }
    if (!payload.description) { toast('Description is required', 'error'); return; }
    state.emergency.submitting = true;
    renderEmergencyPanel();
    try {
        await api('emergency', { body: payload });
        state.emergency.submitting = false;
        state.emergency.location = '';
        state.emergency.description = '';
        toast(state.emergencyNumber + ' call submitted to dispatch');
        await loadData({ silent: true });
    } catch (err) {
        state.emergency.submitting = false;
        toast(err.message || 'Could not submit the call', 'error');
        renderEmergencyPanel();
    }
}

/* ---------- 弹层基础 ---------- */
function openModal(opts) {
    const root = document.getElementById('modalRoot');
    lastFocus = document.activeElement;
    root.hidden = false;
    root.innerHTML = '';

    const card = el('div', 'civ-modal' + (opts.size === 'sm' ? ' civ-modal-sm' : ''));
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const head = el('div', 'civ-modal-head');
    const headText = el('div');
    headText.appendChild(el('h2', null, opts.title || ''));
    if (opts.subtitle) { headText.appendChild(el('p', null, opts.subtitle)); }
    head.appendChild(headText);

    const closeBtn = el('button', 'civ-modal-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.innerHTML = iconSvg('x', 16);
    closeBtn.addEventListener('click', function () { closeModal(); });
    head.appendChild(closeBtn);
    card.appendChild(head);

    const body = el('div', 'civ-modal-body');
    if (typeof opts.body === 'string') { body.innerHTML = opts.body; }
    else if (opts.body) { body.appendChild(opts.body); }
    card.appendChild(body);

    if (opts.footer) {
        const foot = el('div', 'civ-modal-foot');
        foot.appendChild(opts.footer);
        card.appendChild(foot);
    }

    root.appendChild(card);
    root.onclick = function (e) { if (e.target === root) { closeModal(); } };
    modalCloser = opts.onClose || null;

    const focusable = card.querySelector('input:not([type="hidden"]):not([readonly]), select, textarea, button');
    if (focusable) {
        setTimeout(function () { try { focusable.focus(); } catch (err) {} }, 30);
    }
    return { card: card, body: body };
}

function closeModal(silent) {
    const root = document.getElementById('modalRoot');
    if (!root || root.hidden) { return; }
    root.hidden = true;
    root.innerHTML = '';
    root.onclick = null;
    const cb = modalCloser;
    modalCloser = null;
    if (cb && !silent) { cb(); }
    if (lastFocus && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus(); } catch (err) {}
    }
}

function fieldWrap(labelText, control, opts) {
    opts = opts || {};
    const wrap = el('div', 'civ-field' + (opts.full ? ' is-full' : ''));
    const inner = control.tagName === 'SELECT' ? control : (control.querySelector ? control.querySelector('select') : null);
    const target = inner || control;
    const id = target.id || ('civ_' + Math.random().toString(36).slice(2, 9));
    target.id = id;
    const label = el('label', null, labelText);
    label.htmlFor = id;
    wrap.appendChild(label);
    wrap.appendChild(control);
    return wrap;
}

function textInput(value, attrs) {
    attrs = attrs || {};
    const inp = el('input');
    inp.type = attrs.type || 'text';
    inp.value = value === undefined || value === null ? '' : String(value);
    if (attrs.placeholder) { inp.placeholder = attrs.placeholder; }
    if (attrs.maxLength) { inp.maxLength = attrs.maxLength; }
    if (attrs.readOnly) { inp.readOnly = true; }
    if (attrs.inputMode) { inp.inputMode = attrs.inputMode; }
    if (attrs.min !== undefined) { inp.min = attrs.min; }
    if (attrs.max !== undefined) { inp.max = attrs.max; }
    return inp;
}

function textArea(value, attrs) {
    attrs = attrs || {};
    const ta = el('textarea');
    ta.value = value === undefined || value === null ? '' : String(value);
    if (attrs.placeholder) { ta.placeholder = attrs.placeholder; }
    if (attrs.maxLength) { ta.maxLength = attrs.maxLength; }
    if (attrs.rows) { ta.rows = attrs.rows; }
    return ta;
}

function selectControl(options, value) {
    const wrap = el('div', 'civ-select-wrap');
    const sel = el('select', 'civ-select');
    options.forEach(function (o) {
        const opt = el('option', null, o.label);
        opt.value = o.value;
        sel.appendChild(opt);
    });
    sel.value = value === undefined || value === null ? '' : String(value);
    wrap.appendChild(sel);
    wrap.appendChild(el('span', 'civ-select-caret'));
    return { wrap: wrap, sel: sel };
}

/* ---------- 新建 / 编辑市民 ---------- */
function photoMarkup(photo) {
    if (photo) { return '<img src="' + esc(photo) + '" alt="">'; }
    return '<span class="civ-photo-fallback">' + iconSvg('user', 30) + '</span>';
}

function openCharacterModal(character) {
    const isEdit = !!character;
    const draft = { photo: (character && character.photo) || '' };
    const form = el('form');
    form.noValidate = true;
    form.className = 'civ-char-form';
    form.id = 'civCharForm';

    /* 照片区 */
    const photoRow = el('div', 'civ-photo-row');
    const preview = el('div', 'civ-photo-preview');
    preview.innerHTML = photoMarkup(draft.photo);
    const photoInfo = el('div', 'civ-photo-info');
    const photoActions = el('div', 'civ-photo-actions');
    const uploadBtn = el('button', 'civ-btn civ-btn-sm');
    uploadBtn.type = 'button';
    uploadBtn.innerHTML = iconSvg('camera', 14) + ' Upload photo';
    const removePhotoBtn = el('button', 'civ-btn civ-btn-sm civ-btn-ghost-danger');
    removePhotoBtn.type = 'button';
    removePhotoBtn.textContent = 'Remove photo';
    removePhotoBtn.hidden = !draft.photo;
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp';
    fileInput.hidden = true;
    photoActions.appendChild(uploadBtn);
    photoActions.appendChild(removePhotoBtn);
    photoInfo.appendChild(photoActions);
    photoInfo.appendChild(el('p', null, 'PNG, JPG or WEBP. Images are resized to fit 480 px and stored with the citizen profile.'));
    photoRow.appendChild(preview);
    photoRow.appendChild(photoInfo);
    photoRow.appendChild(fileInput);

    uploadBtn.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (!file) { return; }
        readPhotoFile(file).then(function (dataUrl) {
            draft.photo = dataUrl;
            preview.innerHTML = photoMarkup(draft.photo);
            removePhotoBtn.hidden = false;
        }).catch(function (err) {
            toast(err.message || 'Could not read image', 'error');
        });
    });
    removePhotoBtn.addEventListener('click', function () {
        draft.photo = '';
        preview.innerHTML = photoMarkup('');
        removePhotoBtn.hidden = true;
    });
    form.appendChild(photoRow);

    const refs = {};
    function addInput(grid, key, label, control) {
        refs[key] = control;
        grid.appendChild(fieldWrap(label, control));
    }
    function addSelect(grid, key, label, options, value) {
        const sc = selectControl(options, value);
        refs[key] = sc.sel;
        grid.appendChild(fieldWrap(label, sc.wrap));
    }

    /* 身份信息 */
    const identity = el('div', 'civ-form-section');
    identity.appendChild(el('div', 'civ-form-section-title', 'Identity'));
    const grid1 = el('div', 'civ-form-grid civ-form-grid-3');
    identity.appendChild(grid1);
    addInput(grid1, 'firstName', 'First name *', textInput(character && character.firstName, { maxLength: 40, placeholder: 'First name' }));
    addInput(grid1, 'lastName', 'Last name *', textInput(character && character.lastName, { maxLength: 40, placeholder: 'Last name' }));
    addInput(grid1, 'mi', 'M.I.', textInput(character && character.middleInitial, { maxLength: 4, placeholder: 'Middle initial' }));
    addInput(grid1, 'dob', 'Date of birth', textInput(character && character.dob, { type: 'date' }));
    const ageInput = textInput(character && character.age ? character.age : computeAge(character && character.dob), { type: 'number', readOnly: true, placeholder: 'Auto' });
    ageInput.min = '0';
    ageInput.max = '120';
    addInput(grid1, 'age', 'Age', ageInput);
    addSelect(grid1, 'sex', 'Sex', [{ value: '', label: 'Select sex' }].concat(SEX_OPTIONS.map(function (s) { return { value: s, label: s }; })), (character && character.sex) || '');
    addInput(grid1, 'aka', 'A.K.A.', textInput(character && character.aka, { maxLength: 80, placeholder: 'Also known as' }));
    refs.dob.addEventListener('change', function () { refs.age.value = computeAge(refs.dob.value); });
    refs.dob.addEventListener('input', function () { refs.age.value = computeAge(refs.dob.value); });
    form.appendChild(identity);

    /* 体貌特征 */
    const looks = el('div', 'civ-form-section');
    looks.appendChild(el('div', 'civ-form-section-title', 'Description'));
    const grid2 = el('div', 'civ-form-grid civ-form-grid-3');
    looks.appendChild(grid2);
    addInput(grid2, 'height', 'Height', textInput(character && character.height, { maxLength: 16, placeholder: 'e.g. 5 ft 10 in' }));
    addInput(grid2, 'weight', 'Weight', textInput(character && character.weight, { maxLength: 16, placeholder: 'e.g. 165 lbs' }));
    addInput(grid2, 'skinTone', 'Skin tone', textInput(character && character.skinTone, { maxLength: 30, placeholder: 'e.g. Light' }));
    addSelect(grid2, 'hair', 'Hair color', [{ value: '', label: 'Select hair color' }].concat(HAIR_OPTIONS.map(function (s) { return { value: s, label: s }; })), (character && character.hairColor) || '');
    addSelect(grid2, 'eye', 'Eye color', [{ value: '', label: 'Select eye color' }].concat(EYE_OPTIONS.map(function (s) { return { value: s, label: s }; })), (character && character.eyeColor) || '');
    form.appendChild(looks);

    /* 居住与职业 */
    const home = el('div', 'civ-form-section');
    home.appendChild(el('div', 'civ-form-section-title', 'Residence & occupation'));
    const grid3 = el('div', 'civ-form-grid civ-form-grid-3');
    home.appendChild(grid3);
    const residenceField = fieldWrap('Residence', textInput(character && character.residence, { maxLength: 120, placeholder: 'Street, city' }), { full: true });
    refs.residence = residenceField.querySelector('input');
    grid3.appendChild(residenceField);
    addInput(grid3, 'zip', 'ZIP code', textInput(character && character.zipCode, { maxLength: 12, placeholder: 'ZIP code' }));
    addInput(grid3, 'occupation', 'Occupation', textInput(character && character.occupation, { maxLength: 60, placeholder: 'Occupation' }));
    form.appendChild(home);

    /* 紧急联系人 */
    const contact = el('div', 'civ-form-section');
    contact.appendChild(el('div', 'civ-form-section-title', 'Emergency contact'));
    const grid4 = el('div', 'civ-form-grid civ-form-grid-3');
    contact.appendChild(grid4);
    addInput(grid4, 'emergencyContact', 'Emergency contact', textInput(character && character.emergencyContact, { maxLength: 80, placeholder: 'Full name' }));
    addInput(grid4, 'relationship', 'Relationship', textInput(character && character.relationship, { maxLength: 40, placeholder: 'e.g. Spouse' }));
    addInput(grid4, 'contactNumber', 'Contact number', textInput(character && character.contactNumber, { maxLength: 30, inputMode: 'tel', placeholder: 'Phone number' }));
    form.appendChild(contact);

    /* 底部按钮 */
    const footSplit = el('div', 'civ-modal-foot-split');
    const leftGroup = el('div');
    if (isEdit) {
        const removeBtn = el('button', 'civ-btn civ-btn-ghost-danger');
        removeBtn.type = 'button';
        removeBtn.innerHTML = iconSvg('trash', 14) + ' Remove';
        removeBtn.addEventListener('click', function () { closeModal(true); openConfirmRemove(character); });
        leftGroup.appendChild(removeBtn);
    }
    footSplit.appendChild(leftGroup);
    const rightGroup = el('div', 'civ-modal-foot-right');
    const cancelBtn = el('button', 'civ-btn');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () { closeModal(); });
    const saveBtn = el('button', 'civ-btn civ-btn-primary');
    saveBtn.type = 'submit';
    saveBtn.setAttribute('form', 'civCharForm');
    saveBtn.innerHTML = iconSvg('check', 15) + (isEdit ? ' Save changes' : ' Add citizen');
    rightGroup.appendChild(cancelBtn);
    rightGroup.appendChild(saveBtn);
    footSplit.appendChild(rightGroup);

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        saveCharacter();
    });

    async function saveCharacter() {
        const payload = {
            firstName: refs.firstName.value.trim(),
            lastName: refs.lastName.value.trim(),
            middleInitial: refs.mi.value.trim(),
            dob: refs.dob.value,
            age: refs.age.value,
            sex: refs.sex.value,
            aka: refs.aka.value.trim(),
            residence: refs.residence.value.trim(),
            zipCode: refs.zip.value.trim(),
            occupation: refs.occupation.value.trim(),
            height: refs.height.value.trim(),
            weight: refs.weight.value.trim(),
            skinTone: refs.skinTone.value.trim(),
            hairColor: refs.hair.value,
            eyeColor: refs.eye.value,
            emergencyContact: refs.emergencyContact.value.trim(),
            relationship: refs.relationship.value.trim(),
            contactNumber: refs.contactNumber.value.trim(),
            photo: draft.photo
        };
        if (!payload.firstName || !payload.lastName) {
            toast('First and last name are required', 'error');
            (payload.firstName ? refs.lastName : refs.firstName).focus();
            return;
        }
        if (saveBtn.disabled) { return; }
        saveBtn.disabled = true;
        const original = saveBtn.innerHTML;
        saveBtn.textContent = 'Saving…';
        try {
            const res = await api('character/save', { body: { id: isEdit ? character.id : undefined, character: payload } });
            state.characters = res.characters || state.characters;
            state.selectedId = (res.character && res.character.id) || state.selectedId;
            storeSet(SELECT_KEY, state.selectedId);
            resetLookup();
            ensureEmergencyDefaults(true);
            closeModal(true);
            toast(isEdit ? 'Citizen updated' : 'Citizen created');
            renderToolbar();
            renderActivePanel();
        } catch (err) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = original;
            toast(err.message || 'Could not save citizen', 'error');
        }
    }

    openModal({
        title: isEdit ? 'Edit citizen' : 'New citizen',
        subtitle: isEdit ? 'Update the profile for ' + fullName(character) + '.' : 'Fill in the details for your new civilian character.',
        body: form,
        footer: footSplit
    });
}

/* ---------- 移除市民 ---------- */
function openConfirmRemove(character) {
    const body = el('p', 'civ-modal-text', 'Remove ' + fullName(character) + '? This also deletes their submitted requests and 911 calls from this browser. This cannot be undone.');
    const footer = el('div', 'civ-modal-foot-right');
    const cancelBtn = el('button', 'civ-btn');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () { closeModal(); });
    const removeBtn = el('button', 'civ-btn civ-btn-danger');
    removeBtn.type = 'button';
    removeBtn.innerHTML = iconSvg('trash', 14) + ' Remove citizen';
    removeBtn.addEventListener('click', async function () {
        if (removeBtn.disabled) { return; }
        removeBtn.disabled = true;
        removeBtn.textContent = 'Removing…';
        try {
            const res = await api('character/remove', { body: { id: character.id } });
            state.characters = res.characters || [];
            if (state.selectedId === character.id) {
                const saved = storeGet(SELECT_KEY);
                const found = state.characters.find(function (c) { return c.id === saved; }) || state.characters[0];
                state.selectedId = found ? found.id : '';
            }
            if (state.selectedId) { storeSet(SELECT_KEY, state.selectedId); }
            state.submissions = state.submissions.filter(function (s) { return s.characterId !== character.id; });
            resetLookup();
            ensureEmergencyDefaults(true);
            closeModal(true);
            toast('Citizen removed');
            renderToolbar();
            renderActivePanel();
        } catch (err) {
            removeBtn.disabled = false;
            removeBtn.innerHTML = iconSvg('trash', 14) + ' Remove citizen';
            toast(err.message || 'Could not remove citizen', 'error');
        }
    });
    footer.appendChild(cancelBtn);
    footer.appendChild(removeBtn);
    openModal({ title: 'Remove citizen', subtitle: 'This action cannot be undone.', size: 'sm', body: body, footer: footer });
}

/* ---------- 服务申请（驾照 / 车辆 / 自定义报告） ---------- */
function openServiceModal(def) {
    const c = selectedCharacter();
    if (!c) { return; }
    const kind = def.kind;
    const template = kind === 'report' ? state.templates.find(function (t) { return t.id === def.templateId; }) : null;
    if (kind === 'report' && !template) { toast('Record type not available', 'error'); return; }

    let title = 'Driver License';
    let subtitle = 'Submit a driver license application for ' + fullName(c) + '.';
    if (kind === 'vehicle') { title = 'Vehicle Registration'; subtitle = 'Register a vehicle for ' + fullName(c) + '.'; }
    if (kind === 'report') { title = template.name; subtitle = 'File a ' + template.name + ' for ' + fullName(c) + '.'; }

    const form = el('form');
    form.noValidate = true;
    form.className = 'civ-char-form';
    form.id = 'civServiceForm';

    const summary = el('div', 'civ-record-summary');
    const sName = serverNameById(state.serverId);
    summary.innerHTML = '<strong>' + esc(fullName(c)) + '</strong>'
        + '<span class="mono-sep"></span><span>' + esc(shortId(c.id)) + '</span>'
        + (sName ? '<span class="mono-sep"></span><span>' + esc(sName) + '</span>' : '');
    form.appendChild(summary);

    const grid = el('div', 'civ-form-grid');
    form.appendChild(grid);
    const controls = {};

    if (kind === 'license') {
        const sc = selectControl(LICENSE_CLASSES.map(function (v) { return { value: v, label: v }; }), LICENSE_CLASSES[0]);
        controls.licenseClass = sc.sel;
        grid.appendChild(fieldWrap('License class *', sc.wrap));
        const endorsements = textInput('', { maxLength: 120, placeholder: 'e.g. None' });
        controls.endorsements = endorsements;
        grid.appendChild(fieldWrap('Endorsements', endorsements));
        const restrictions = textInput('', { maxLength: 120, placeholder: 'e.g. Corrective lenses' });
        controls.restrictions = restrictions;
        grid.appendChild(fieldWrap('Restrictions', restrictions));
        const notes = textArea('', { maxLength: 500, rows: 3, placeholder: 'Anything else the DMV should know?' });
        controls.notes = notes;
        grid.appendChild(fieldWrap('Notes', notes, { full: true }));
    } else if (kind === 'vehicle') {
        const plate = textInput('', { maxLength: 16, placeholder: 'e.g. 8ABC123' });
        controls.plate = plate;
        grid.appendChild(fieldWrap('License plate *', plate));
        const make = textInput('', { maxLength: 40, placeholder: 'e.g. Bravado' });
        controls.make = make;
        grid.appendChild(fieldWrap('Make *', make));
        const model = textInput('', { maxLength: 40, placeholder: 'e.g. Buffalo' });
        controls.model = model;
        grid.appendChild(fieldWrap('Model', model));
        const year = textInput('', { type: 'number', maxLength: 4, placeholder: 'e.g. 2024' });
        year.min = '1900';
        year.max = '2100';
        controls.year = year;
        grid.appendChild(fieldWrap('Year', year));
        const color = textInput('', { maxLength: 30, placeholder: 'e.g. Black' });
        controls.color = color;
        grid.appendChild(fieldWrap('Color', color));
        const vin = textInput('', { maxLength: 30, placeholder: 'Vehicle identification number' });
        controls.vin = vin;
        grid.appendChild(fieldWrap('VIN', vin));
        const notes = textArea('', { maxLength: 500, rows: 3, placeholder: 'Anything else the DMV should know?' });
        controls.notes = notes;
        grid.appendChild(fieldWrap('Notes', notes, { full: true }));
    } else {
        const defs = Array.isArray(template.fields) ? template.fields : [];
        if (!defs.length) {
            grid.appendChild(el('p', 'civ-hint', 'This report type has no fields configured.'));
        }
        defs.forEach(function (f) {
            const key = f.key;
            if (f.type === 'checkbox') {
                const row = el('label', 'civ-check-row');
                const cb = el('input');
                cb.type = 'checkbox';
                row.appendChild(cb);
                row.appendChild(el('span', null, f.label + (f.required ? ' *' : '')));
                controls[key] = cb;
                grid.appendChild(fieldWrap(f.label + (f.required ? ' *' : ''), row, { full: true }));
                const labels = grid.lastChild.querySelectorAll('label');
                if (labels.length > 1) { labels[0].style.display = 'none'; }
                return;
            }
            let control;
            if (f.type === 'textarea') { control = textArea('', { maxLength: 1000, rows: 3, placeholder: f.label }); }
            else if (f.type === 'number') { control = textInput('', { type: 'number', inputMode: 'decimal', placeholder: f.label }); }
            else if (f.type === 'date') { control = textInput('', { type: 'date' }); }
            else { control = textInput('', { maxLength: 200, placeholder: f.label }); }
            controls[key] = control;
            grid.appendChild(fieldWrap(f.label + (f.required ? ' *' : ''), control, { full: f.type === 'textarea' }));
        });
    }

    const footer = el('div', 'civ-modal-foot-right');
    const cancelBtn = el('button', 'civ-btn');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () { closeModal(); });
    const submitBtn = el('button', 'civ-btn civ-btn-primary');
    submitBtn.type = 'submit';
    submitBtn.setAttribute('form', 'civServiceForm');
    submitBtn.innerHTML = iconSvg('check', 15) + (kind === 'report' ? ' Submit report' : ' Submit request');
    footer.appendChild(cancelBtn);
    footer.appendChild(submitBtn);

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        submit();
    });

    async function submit() {
        if (submitBtn.disabled) { return; }
        const fields = {};
        if (kind === 'license') {
            fields.licenseClass = controls.licenseClass.value.trim();
            fields.endorsements = controls.endorsements.value.trim();
            fields.restrictions = controls.restrictions.value.trim();
            fields.notes = controls.notes.value.trim();
            if (!fields.licenseClass) { toast('License class is required', 'error'); return; }
        } else if (kind === 'vehicle') {
            fields.plate = controls.plate.value.trim();
            fields.make = controls.make.value.trim();
            fields.model = controls.model.value.trim();
            fields.year = controls.year.value.trim();
            fields.color = controls.color.value.trim();
            fields.vin = controls.vin.value.trim();
            fields.notes = controls.notes.value.trim();
            if (!fields.plate || !fields.make) { toast('License plate and make are required', 'error'); return; }
        } else {
            const missing = [];
            (template.fields || []).forEach(function (f) {
                const ctrl = controls[f.key];
                if (!ctrl) { return; }
                if (f.type === 'checkbox') {
                    fields[f.key] = !!ctrl.checked;
                    if (f.required && !ctrl.checked) { missing.push(f.label); }
                } else {
                    const val = ctrl.value.trim();
                    fields[f.key] = val;
                    if (f.required && !val) { missing.push(f.label); }
                }
            });
            if (missing.length) { toast('Required fields: ' + missing.join(', '), 'error'); return; }
        }
        submitBtn.disabled = true;
        const original = submitBtn.innerHTML;
        submitBtn.textContent = 'Submitting…';
        try {
            await api('report', { body: { characterId: c.id, serverId: state.serverId, kind: kind, templateId: template ? template.id : '', fields: fields } });
            closeModal(true);
            toast(title + ' submitted');
            resetLookup();
            state.tab = 'records';
            await loadData({ silent: true });
        } catch (err) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = original;
            toast(err.message || 'Could not submit request', 'error');
        }
    }

    openModal({ title: title, subtitle: subtitle, body: form, footer: footer });
}

/* ---------- 记录详情 ---------- */
function openRecordDetail(result) {
    const body = el('div');
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '16px';

    const summary = el('div', 'civ-record-summary');
    summary.innerHTML = '<span class="civ-result-label">' + esc(result.label) + '</span>'
        + (result.status ? '<span class="civ-result-status">' + esc(result.status) + '</span>' : '')
        + (result.createdAt ? '<span class="mono-sep"></span><span>' + esc(fmtDateTime(result.createdAt)) + '</span>' : '');
    body.appendChild(summary);

    const fields = Array.isArray(result.fields) ? result.fields : [];
    if (fields.length) {
        const list = el('div', 'civ-detail-list');
        fields.forEach(function (f) {
            const full = String(f.value || '').length > 46;
            list.insertAdjacentHTML('beforeend', detailHtml(f.label, f.value, full));
        });
        body.appendChild(list);
    } else {
        body.appendChild(el('p', 'civ-modal-text', 'No additional details were recorded.'));
    }

    const footer = el('div', 'civ-modal-foot-right');
    const closeBtn = el('button', 'civ-btn');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', function () { closeModal(); });
    footer.appendChild(closeBtn);

    openModal({ title: result.title || result.label, subtitle: result.label, body: body, footer: footer });
}

/* ---------- 标签切换与启动 ---------- */
function switchTab(tab) {
    if ((tab === 'records' || tab === 'emergency') && !selectedCharacter()) {
        toast('Select or create a citizen first', 'error');
        return;
    }
    state.tab = tab;
    renderActivePanel();
}

function bindEvents() {
    document.getElementById('refreshBtn').innerHTML = iconSvg('refresh', 17);
    document.getElementById('newCitizenIcon').innerHTML = iconSvg('plus', 16);
    document.getElementById('backIcon').innerHTML = iconSvg('arrow-left', 14);

    document.getElementById('serverSelect').addEventListener('change', function (e) {
        state.serverId = e.target.value;
        storeSet(SERVER_KEY, state.serverId);
        if (state.tab === 'emergency') { renderEmergencyPanel(); }
    });

    document.getElementById('citizenSelect').addEventListener('change', function (e) {
        state.selectedId = e.target.value;
        if (state.selectedId) { storeSet(SELECT_KEY, state.selectedId); }
        resetLookup();
        ensureEmergencyDefaults(true);
        renderToolbar();
        renderActivePanel();
    });

    document.getElementById('refreshBtn').addEventListener('click', function () {
        loadData({ toast: 'Data refreshed' });
    });

    document.getElementById('newCitizenBtn').addEventListener('click', function () {
        openCharacterModal(null);
    });

    document.querySelectorAll('.civ-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
            if (btn.disabled) { return; }
            switchTab(btn.dataset.tab);
        });
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { closeModal(); }
    });
}

async function init() {
    state.clientId = ensureClientId();
    bindEvents();
    try {
        const res = await fetch('/api/config');
        state.config = await res.json();
    } catch (err) {
        state.config = {};
    }
    applyBranding();
    await loadData({});
}

init();