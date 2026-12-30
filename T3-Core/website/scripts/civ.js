// 民事门户（Online Services）：浅色州政府在线服务风格
// 角色档案 / 驾照与车辆服务 / 记录查询 / 911 呼叫；数据走 /api/civilian/*，按浏览器客户端 ID 隔离
import { iconSvg } from './admin/icons.js';

const CLIENT_KEY = 't3_civ_client';
const SELECT_KEY = 't3_civ_selected';
const SERVER_KEY = 't3_civ_server';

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
    tab: 'summary',
    filter: '',
    lookup: { characterId: '', query: '', results: [], searched: false, loading: false, error: '' },
    busy: false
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
        node.style.transition = 'opacity .2s';
        setTimeout(function () { node.remove(); }, 220);
    }, 3000);
}

function fmtDate(ts) {
    if (!ts) { return ''; }
    const d = new Date(ts);
    if (isNaN(d.getTime())) { return ''; }
    return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
}

function fmtDateTime(ts) {
    if (!ts) { return ''; }
    const d = new Date(ts);
    if (isNaN(d.getTime())) { return ''; }
    return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
        + ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function fullName(c) {
    if (!c) { return ''; }
    const mi = c.middleInitial ? c.middleInitial.replace(/\.$/, '') + '.' : '';
    return [c.firstName, mi, c.lastName].filter(Boolean).join(' ');
}

// 参考版式：姓, 名 中名缩写（NOVAK, EMILY K）
function cardName(c) {
    if (!c) { return ''; }
    const mi = c.middleInitial ? c.middleInitial.replace(/\.$/, '').toUpperCase() : '';
    return [String(c.lastName || '').toUpperCase(), [String(c.firstName || '').toUpperCase(), mi].filter(Boolean).join(' ')].filter(Boolean).join(', ');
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

function serverNameById(id) {
    const found = state.servers.find(function (s) { return s.id === id; });
    return found ? found.name : '';
}

// 由市民 ID 稳定派生驾照号（D + 7 位数字），与参考版式一致
function licenseNumber(c) {
    if (!c) { return ''; }
    let h = 2166136261;
    String(c.id).split('').forEach(function (ch) {
        h ^= ch.charCodeAt(0);
        h = Math.imul(h, 16777619) >>> 0;
    });
    return 'D' + String(h % 9000000 + 1000000);
}

function addYears(ts, years) {
    const d = new Date(ts || Date.now());
    if (isNaN(d.getTime())) { return ''; }
    d.setFullYear(d.getFullYear() + years);
    return d.toISOString().slice(0, 10);
}

function fmtUsDate(iso) {
    if (!iso) { return ''; }
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
    return m ? m[2] + '/' + m[3] + '/' + m[1] : String(iso);
}

function charSubmissions(c, kind) {
    if (!c) { return []; }
    return state.submissions.filter(function (s) {
        return s.characterId === c.id && (!kind || s.kind === kind);
    });
}

// 驾照信息：优先取最近一次驾照申请，否则按角色档案生成有效驾照
function licenseInfo(c) {
    const subs = charSubmissions(c, 'license');
    const latest = subs[0] || null;
    const fields = (latest && latest.fields) || {};
    const rawClass = String(fields.licenseClass || 'Class C — Standard');
    const cls = (rawClass.match(/^Class\s+([A-Z])/i) || [null, 'C'])[1].toUpperCase();
    const pending = !!(latest && /pending/i.test(latest.status || ''));
    return {
        number: licenseNumber(c),
        cls: cls,
        classLabel: rawClass,
        issued: fmtUsDate(new Date(c.createdAt || Date.now()).toISOString().slice(0, 10)),
        expires: fmtUsDate(addYears(c.createdAt || Date.now(), 5)),
        status: pending ? 'Pending review' : 'Valid',
        pending: pending,
        endorsements: fields.endorsements || 'None',
        restrictions: fields.restrictions || 'None',
        latest: latest
    };
}

// 车辆登记：每条车辆提交视为一辆已登记车辆（同车牌取最新）
function vehicleList(c) {
    const subs = charSubmissions(c, 'vehicle');
    const seen = {};
    const out = [];
    subs.forEach(function (s) {
        const f = s.fields || {};
        const key = String(f.plate || s.id).toUpperCase();
        if (seen[key]) { return; }
        seen[key] = true;
        const pending = /pending/i.test(s.status || '');
        out.push({
            id: s.id,
            plate: f.plate || '—',
            make: f.make || '',
            model: f.model || '',
            year: f.year || '',
            color: f.color || '',
            vin: f.vin || '—',
            status: pending ? 'Pending review' : 'Valid',
            pending: pending,
            expires: fmtUsDate(addYears(s.createdAt || Date.now(), 1)),
            createdAt: s.createdAt,
            submission: s
        });
    });
    return out;
}

/* ---------- 品牌 ---------- */
function applyBranding() {
    const cfg = state.config || {};
    const community = cfg.community || {};
    const name = community.name || 'T3 CAD';
    document.title = 'Online Services — ' + name;
    const hub = document.getElementById('hubLink');
    if (hub) { hub.textContent = 'Return to ' + name + ' Hub'; }
    const user = document.getElementById('headUser');
    if (user) { user.textContent = name; }
    const seal = document.getElementById('stateSeal');
    if (seal && community.logo) {
        seal.src = community.logo;
        seal.onerror = function () { seal.onerror = null; seal.src = '/media/images/server-logo.webp'; };
    }
}

/* ---------- 数据 ---------- */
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

        renderAll();
        if (opts.toast) { toast(opts.toast); }
    } catch (err) {
        toast(err.message || 'Could not load online services', 'error');
        renderAll();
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

/* ---------- 头部与页签 ---------- */
function renderAll() {
    renderHeader();
    renderTabs();
    renderActivePanel();
}

function renderHeader() {
    const c = selectedCharacter();
    const name = document.getElementById('personName');
    const meta = document.getElementById('personMeta');
    const avatar = document.getElementById('personAvatar');
    const services = document.getElementById('personServices');
    const viewing = document.getElementById('personViewing');

    if (name) { name.textContent = c ? cardName(c) : 'No citizen selected'; }
    if (meta) {
        if (!c) {
            meta.innerHTML = '<span>Create or switch to a citizen to manage licenses, vehicles and notices.</span>';
        } else {
            const idDigits = String(parseInt(shortId(c.id).slice(0, 6) || '0', 16) || 0).padStart(4, '0');
            const lines = [
                'SSN: •••-••-' + idDigits.slice(-4),
                c.residence || 'No address on file',
                [c.zipCode ? 'ZIP ' + c.zipCode : '', c.sex || ''].filter(Boolean).join(' · ')
            ].filter(Boolean);
            meta.innerHTML = lines.map(function (l) { return '<span>' + esc(l) + '</span>'; }).join('');
        }
    }
    if (avatar) {
        avatar.innerHTML = '';
        if (c && c.photo) {
            const img = el('img');
            img.src = c.photo;
            img.alt = '';
            avatar.appendChild(img);
        } else {
            avatar.innerHTML = iconSvg('user', 22);
        }
    }
    if (services) {
        services.textContent = c ? shortName(c) + "'s services" : 'Online services';
    }
    if (viewing) {
        const community = (state.config.community && state.config.community.name) || 'T3 CAD';
        viewing.textContent = c
            ? 'Viewing records for ' + shortName(c) + ' in ' + community + ' (' + (serverNameById(state.serverId) || 'Roleplay') + ')'
            : 'No account required — data is stored per browser';
    }
    const callLabel = document.getElementById('call911Label');
    if (callLabel) { callLabel.textContent = 'Call ' + state.emergencyNumber; }
}

function renderTabs() {
    document.querySelectorAll('.civ-tab').forEach(function (btn) {
        const active = btn.dataset.tab === state.tab;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    ['summary', 'notices', 'more'].forEach(function (tab) {
        const panel = document.getElementById('panel' + tab.charAt(0).toUpperCase() + tab.slice(1));
        if (panel) { panel.hidden = state.tab !== tab; }
    });
}

function renderActivePanel() {
    renderTabs();
    if (state.tab === 'summary') { renderSummary(); }
    else if (state.tab === 'notices') { renderNotices(); }
    else { renderMore(); }
    applyFilter();
}

function switchTab(tab) {
    state.tab = tab;
    renderActivePanel();
}

/* ---------- Summary：驾照与车辆服务卡片 ---------- */
function linkBtn(label, act, data) {
    const attrs = Object.keys(data || {}).map(function (k) { return ' data-' + k + '="' + esc(data[k]) + '"'; }).join('');
    return '<button class="civ-svc-link" type="button" data-act="' + esc(act) + '"' + attrs + '>' + esc(label) + '</button>';
}

function summaryEmpty() {
    return ''
        + '<div class="civ-empty">'
        + '  <div class="civ-empty-icon">' + iconSvg('user', 26) + '</div>'
        + '  <h2>No citizens yet</h2>'
        + '  <p>Create your first civilian character to unlock driver and vehicle services, notices and 911 calling.</p>'
        + '  <button class="civ-btn civ-btn-primary" id="emptyNewBtn" type="button">' + iconSvg('plus', 15) + ' New citizen</button>'
        + '</div>';
}

function renderSummary() {
    const panel = document.getElementById('panelSummary');
    if (!panel) { return; }
    const c = selectedCharacter();
    if (!c) {
        panel.innerHTML = summaryEmpty();
        const btn = panel.querySelector('#emptyNewBtn');
        if (btn) { btn.addEventListener('click', function () { openCharacterModal(null); }); }
        return;
    }
    const lic = licenseInfo(c);
    const vehicles = vehicleList(c);

    let html = '';

    // 驾照卡片
    html += ''
        + '<article class="civ-card" data-search="driver license license number renew driving record driver services">'
        + '  <div class="civ-card-left">'
        + '    <h3 class="civ-card-title">Driver license</h3>'
        + '    <p class="civ-card-sub">License number: ' + esc(lic.number) + '</p>'
        + '    <p class="civ-card-sub">Holder: ' + esc(fullName(c)) + '</p>'
        + '  </div>'
        + '  <div class="civ-card-right">'
        + '    <div class="civ-svc-sec ' + (lic.pending ? 'is-amber' : 'is-green') + '" data-search="driver license license details renew driving record driver services">'
        + '      <div>'
        + '        <h4 class="civ-svc-title">Driver license</h4>'
        + '        <div class="civ-svc-field"><span class="civ-svc-label">Expires</span><span class="civ-svc-value">' + esc(lic.expires) + '</span></div>'
        + '        <div class="civ-svc-field"><span class="civ-svc-label">Class</span><span class="civ-svc-small">' + esc(lic.cls) + '</span></div>'
        + '        <div class="civ-svc-field"><span class="civ-svc-label">Status</span><span class="civ-svc-status">Status: ' + esc(lic.status) + '</span></div>'
        + '      </div>'
        + '      <div class="civ-svc-links">'
        + linkBtn('License details', 'licenseDetails')
        + linkBtn('Renew driver license', 'licenseRequest', { title: 'Renew driver license' })
        + linkBtn('Driving record', 'drivingRecord')
        + linkBtn('Driver services', 'driverServices')
        + '      </div>'
        + '    </div>'
        + '    <div class="civ-svc-sec is-blue" data-search="other driver services apply for a license or permit register vehicle update character details change license photo">'
        + '      <div>'
        + '        <h4 class="civ-svc-title">Other driver services</h4>'
        + '        <p class="civ-svc-small">Apply for a new license, register a vehicle or keep your details current.</p>'
        + '      </div>'
        + '      <div class="civ-svc-links">'
        + linkBtn('Apply for a license or permit', 'licenseRequest', { title: 'Driver license application' })
        + linkBtn('Register vehicle', 'vehicleRequest')
        + linkBtn('Update character details', 'editCharacter')
        + linkBtn('Change license photo', 'editCharacter')
        + '      </div>'
        + '    </div>'
        + '  </div>'
        + '</article>';

    // 车辆卡片
    if (vehicles.length) {
        vehicles.forEach(function (v, idx) {
            const title = [v.year, v.make, v.model].filter(Boolean).join(' ') || 'Vehicle';
            const plate = String(v.plate).toUpperCase();
            html += ''
                + '<article class="civ-card" data-search="vehicle registration ' + esc((title + ' ' + plate + ' ' + v.vin).toLowerCase()) + '">'
                + '  <div class="civ-card-left">'
                + '    <h3 class="civ-card-title">' + esc(title) + '</h3>'
                + '    <p class="civ-card-sub">VIN: ' + esc(v.vin) + '</p>'
                + '    <p class="civ-card-sub">Plate: ' + esc(plate) + '</p>'
                + '  </div>'
                + '  <div class="civ-card-right">'
                + '    <div class="civ-svc-sec ' + (v.pending ? 'is-amber' : 'is-green') + '" data-search="vehicle registration renew registration edit vehicle report vehicle stolen vehicle details">'
                + '      <div>'
                + '        <h4 class="civ-svc-title">Vehicle registration</h4>'
                + '        <div class="civ-svc-field"><span class="civ-svc-label">Registration expires</span><span class="civ-svc-value">' + esc(v.expires) + '</span></div>'
                + '        <div class="civ-svc-field"><span class="civ-svc-label">Status</span><span class="civ-svc-status">Status: ' + esc(v.status) + '</span></div>'
                + '      </div>'
                + '      <div class="civ-svc-links">'
                + linkBtn('Renew registration', 'vehicleRequest', { title: 'Renew registration' })
                + linkBtn('Edit vehicle', 'editVehicle', { idx: idx })
                + linkBtn('Report vehicle stolen', 'reportStolen', { plate: plate })
                + linkBtn('Vehicle details', 'vehicleDetails', { idx: idx })
                + '      </div>'
                + '    </div>'
                + '  </div>'
                + '</article>';
        });
    } else {
        html += ''
            + '<article class="civ-card" data-search="vehicle registration register vehicle other vehicle services">'
            + '  <div class="civ-card-left">'
            + '    <h3 class="civ-card-title">Vehicle registration</h3>'
            + '    <p class="civ-card-sub">No vehicles on file for ' + esc(shortName(c)) + '.</p>'
            + '  </div>'
            + '  <div class="civ-card-right">'
            + '    <div class="civ-svc-sec is-blue" data-search="other vehicle services register vehicle report vehicle stolen">'
            + '      <div>'
            + '        <h4 class="civ-svc-title">Other vehicle services</h4>'
            + '        <p class="civ-svc-small">Register a vehicle to keep plate, VIN and registration status on record.</p>'
            + '      </div>'
            + '      <div class="civ-svc-links">'
            + linkBtn('Register vehicle', 'vehicleRequest')
            + linkBtn('Report vehicle stolen', 'reportStolen', { plate: '' })
            + '      </div>'
            + '    </div>'
            + '  </div>'
            + '</article>';
    }

    panel.innerHTML = html;

    panel.querySelectorAll('[data-act]').forEach(function (btn) {
        btn.addEventListener('click', function () { handleAction(btn.dataset.act, btn.dataset); });
    });
}

function handleAction(act, data) {
    const c = selectedCharacter();
    if (!c) { return; }
    if (act === 'licenseDetails') { openLicenseDetails(c); return; }
    if (act === 'licenseRequest') { openServiceModal({ kind: 'license', title: data.title || 'Driver license' }); return; }
    if (act === 'drivingRecord') { openLookupModal('Driver License'); return; }
    if (act === 'driverServices') { switchTab('more'); return; }
    if (act === 'vehicleRequest') { openServiceModal({ kind: 'vehicle', title: data.title || 'Vehicle Registration' }); return; }
    if (act === 'vehicleDetails') { openVehicleDetails(c, Number(data.idx) || 0); return; }
    if (act === 'editVehicle') { openVehicleEdit(c, Number(data.idx) || 0); return; }
    if (act === 'editCharacter') { openCharacterModal(c); return; }
    if (act === 'reportStolen') { openStolenReport(c, data.plate || ''); return; }
}

/* ---------- Notices：提交与记录通知 ---------- */
function renderNotices() {
    const panel = document.getElementById('panelNotices');
    if (!panel) { return; }
    const c = selectedCharacter();
    if (!c) {
        panel.innerHTML = '<div class="civ-results-note">Select a citizen to view notices.</div>';
        return;
    }
    const subs = charSubmissions(c);
    if (!subs.length) {
        panel.innerHTML = '<div class="civ-results-note">No notices yet. Requests you submit from Online Services appear here.</div>';
        return;
    }
    const items = subs.map(function (s) {
        const cls = /pending/i.test(s.status || '') ? 'is-pending' : 'is-done';
        return ''
            + '<div class="civ-notice ' + cls + '" data-search="' + esc((s.label + ' ' + s.title + ' ' + s.status).toLowerCase()) + '">'
            + '  <div class="civ-notice-body">'
            + '    <span class="civ-notice-label">' + esc(s.label) + '</span>'
            + '    <span class="civ-notice-title">' + esc(s.title) + '</span>'
            + '  </div>'
            + '  <span class="civ-notice-status">' + esc(s.status) + '</span>'
            + '  <span class="civ-notice-date">' + esc(fmtDateTime(s.createdAt)) + '</span>'
            + '</div>';
    }).join('');
    panel.innerHTML = ''
        + '<div class="civ-section-head"><h2>Notices</h2><p>Status updates for ' + esc(fullName(c)) + '</p></div>'
        + '<div class="civ-notice-list">' + items + '</div>';
}

/* ---------- More services：报告模板 / 记录查询 / 911 ---------- */
function serviceDefs() {
    const defs = [];
    state.templates.forEach(function (t) {
        defs.push({ kind: 'report', templateId: t.id, icon: 'clipboard', title: t.name, desc: 'Submit a ' + t.name + ' to the records system.' });
    });
    return defs;
}

function renderMore() {
    const panel = document.getElementById('panelMore');
    if (!panel) { return; }
    const c = selectedCharacter();
    if (!c) {
        panel.innerHTML = '<div class="civ-results-note">Select or create a citizen to open more services.</div>';
        return;
    }
    const templates = serviceDefs();
    const servicesHtml = templates.length
        ? templates.map(function (s) {
            return '<button class="civ-service" type="button" data-template="' + esc(s.templateId) + '" data-search="' + esc((s.title + ' ' + s.desc).toLowerCase()) + '">'
                + '<span class="civ-service-icon">' + iconSvg(s.icon, 17) + '</span>'
                + '<span><span class="civ-service-title">' + esc(s.title) + '</span><span class="civ-service-desc">' + esc(s.desc) + '</span></span>'
                + '</button>';
        }).join('')
        : '<div class="civ-results-note">No report types are configured on this server yet.</div>';

    panel.innerHTML = ''
        + '<div class="civ-section-head"><h2>Report types</h2><p>File a report directly into the records system</p></div>'
        + '<div class="civ-more-grid">' + servicesHtml + '</div>'
        + '<section class="civ-lookup" data-search="records lookup search records history">'
        + '  <div class="civ-section-head"><h2>Records lookup</h2><p>Records linked to ' + esc(fullName(c)) + '</p></div>'
        + '  <form class="civ-lookup-form" id="lookupForm" role="search">'
        + '    <input id="lookupInput" type="search" placeholder="Search by name, plate or keyword" value="' + esc(state.lookup.query) + '" autocomplete="off" maxlength="80" aria-label="Search records">'
        + '    <button class="civ-btn civ-btn-primary" type="submit">Search records</button>'
        + '  </form>'
        + '  <div class="civ-results" id="lookupResults"></div>'
        + '</section>';

    panel.querySelectorAll('.civ-service').forEach(function (btn) {
        btn.addEventListener('click', function () {
            openServiceModal({ kind: 'report', templateId: btn.dataset.template || '' });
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
    if (!state.lookup.searched) { performLookup(); }
    else { renderLookupResults(); }
}

/* ---------- 服务过滤 ---------- */
function applyFilter() {
    const q = state.filter.trim().toLowerCase();
    const panel = document.getElementById('panel' + state.tab.charAt(0).toUpperCase() + state.tab.slice(1));
    if (!panel) { return; }
    panel.querySelectorAll('[data-search]').forEach(function (node) {
        const hay = node.getAttribute('data-search') || '';
        node.hidden = !!q && hay.indexOf(q) < 0;
    });
    // 卡片：右栏所有服务块都隐藏时整张卡片隐藏
    panel.querySelectorAll('.civ-card').forEach(function (card) {
        const secs = Array.from(card.querySelectorAll('.civ-svc-sec'));
        if (!secs.length) { return; }
        card.hidden = !!q && secs.every(function (s) { return s.hidden; });
    });
}

/* ---------- 记录查询 ---------- */
function resultIcon(kind) {
    if (kind === 'license') { return 'idcard'; }
    if (kind === 'vehicle') { return 'car'; }
    if (kind === 'report') { return 'clipboard'; }
    if (kind === 'emergency') { return 'phone'; }
    return 'file-text';
}

function resetLookup() {
    lookupSeq++;
    state.lookup = { characterId: '', query: '', results: [], searched: false, loading: false, error: '' };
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
            + '<span class="civ-result-icon">' + iconSvg(resultIcon(r.kind), 15) + '</span>'
            + '<span class="civ-result-body">'
            + '  <span class="civ-result-label">' + esc(r.label) + '</span>'
            + '  <span class="civ-result-title">' + esc(r.title) + '</span>'
            + (r.subtitle ? '<span class="civ-result-sub">' + esc(r.subtitle) + '</span>' : '')
            + '</span>'
            + (r.status ? '<span class="civ-result-status">' + esc(r.status) + '</span>' : '')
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

/* ---------- 弹层框架 ---------- */
function closeModal() {
    const root = document.getElementById('modalRoot');
    if (!root) { return; }
    root.hidden = true;
    root.innerHTML = '';
    modalCloser = null;
    if (lastFocus && typeof lastFocus.focus === 'function') { lastFocus.focus(); }
    lastFocus = null;
}

function openModal(opts) {
    const root = document.getElementById('modalRoot');
    if (!root) { return; }
    lastFocus = document.activeElement;
    modalCloser = opts.onClose || null;
    root.innerHTML = '';
    root.hidden = false;

    const modal = el('div', 'civ-modal' + (opts.size === 'sm' ? ' civ-modal-sm' : ''));
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const head = el('div', 'civ-modal-head');
    const titleWrap = el('div');
    titleWrap.appendChild(el('h2', null, opts.title || ''));
    if (opts.subtitle) { titleWrap.appendChild(el('p', null, opts.subtitle)); }
    head.appendChild(titleWrap);
    const closeBtn = el('button', 'civ-modal-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.innerHTML = iconSvg('x', 16);
    closeBtn.addEventListener('click', closeModal);
    head.appendChild(closeBtn);
    modal.appendChild(head);

    const body = el('div', 'civ-modal-body');
    body.appendChild(opts.body);
    modal.appendChild(body);

    if (opts.footer) {
        const foot = el('div', 'civ-modal-foot');
        foot.appendChild(opts.footer);
        modal.appendChild(foot);
    }

    root.appendChild(modal);
    const focusable = modal.querySelector('input:not([readonly]), textarea, select, button.civ-btn-primary');
    if (focusable) { setTimeout(function () { focusable.focus(); }, 30); }
}

function closeButton(label, act) {
    const btn = el('button', 'civ-btn', label);
    btn.type = 'button';
    btn.addEventListener('click', act || closeModal);
    return btn;
}

function footSplit(leftNodes, rightNodes) {
    const wrap = el('div', 'civ-modal-foot-split');
    const left = el('div');
    left.style.display = 'flex';
    left.style.gap = '8px';
    left.style.flexWrap = 'wrap';
    (leftNodes || []).forEach(function (n) { left.appendChild(n); });
    const right = el('div', 'civ-modal-foot-right');
    (rightNodes || []).forEach(function (n) { right.appendChild(n); });
    wrap.appendChild(left);
    wrap.appendChild(right);
    return wrap;
}

/* ---------- 表单控件 ---------- */
function makeField(label, control, opts) {
    const field = el('label', 'civ-field' + (opts && opts.full ? ' is-full' : ''));
    if (label) { field.appendChild(el('span', null, label)); }
    field.appendChild(control);
    return field;
}

function textControl(tag, name, value, opts) {
    const node = el(tag);
    node.name = name;
    if (opts && opts.placeholder) { node.placeholder = opts.placeholder; }
    if (opts && opts.maxlength) { node.maxLength = opts.maxlength; }
    if (opts && opts.readonly) { node.readOnly = true; }
    if (opts && opts.required) { node.required = true; }
    if (opts && opts.rows) { node.rows = opts.rows; }
    node.value = value === undefined || value === null ? '' : value;
    return node;
}

function selectControl(name, options, value) {
    const node = el('select');
    node.name = name;
    options.forEach(function (opt) {
        const o = el('option', null, opt);
        o.value = opt;
        if (opt === value) { o.selected = true; }
        node.appendChild(o);
    });
    return node;
}

function checkControl(name, label, checked) {
    const wrap = el('label', 'civ-field');
    wrap.style.flexDirection = 'row';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '8px';
    const input = el('input');
    input.type = 'checkbox';
    input.name = name;
    input.checked = !!checked;
    input.style.width = '16px';
    input.style.height = '16px';
    wrap.appendChild(input);
    wrap.appendChild(el('span', null, label));
    return wrap;
}

function sectionTitle(text) {
    return el('div', 'civ-form-section-title', text);
}

/* ---------- 角色编辑 / 新建 ---------- */
function openCharacterModal(character) {
    const isEdit = !!character;
    const c = character || {};
    const form = el('form', 'civ-char-form');
    form.noValidate = true;

    // 照片
    const photoSec = el('div', 'civ-form-section');
    photoSec.appendChild(sectionTitle('Character photo'));
    const photoRow = el('div', 'civ-photo-row');
    const preview = el('div', 'civ-photo-preview');
    let photoData = c.photo || '';
    const paintPhoto = function () {
        preview.innerHTML = '';
        if (photoData) {
            const img = el('img');
            img.src = photoData;
            img.alt = '';
            preview.appendChild(img);
        } else {
            preview.innerHTML = iconSvg('user', 30);
        }
    };
    paintPhoto();
    const photoInfo = el('div', 'civ-photo-info');
    const photoActions = el('div', 'civ-photo-actions');
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp';
    fileInput.hidden = true;
    const uploadBtn = el('button', 'civ-btn civ-btn-sm', 'Upload photo');
    uploadBtn.type = 'button';
    uploadBtn.innerHTML = iconSvg('upload', 14) + ' Upload photo';
    uploadBtn.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) { return; }
        if (file.size > 300 * 1024) { toast('Photo is too large (max 300 KB)', 'error'); fileInput.value = ''; return; }
        const reader = new FileReader();
        reader.onload = function () { photoData = String(reader.result || ''); paintPhoto(); };
        reader.readAsDataURL(file);
    });
    photoActions.appendChild(uploadBtn);
    if (photoData) {
        const clearBtn = el('button', 'civ-btn civ-btn-sm', 'Remove');
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', function () { photoData = ''; fileInput.value = ''; paintPhoto(); });
        photoActions.appendChild(clearBtn);
    }
    photoInfo.appendChild(photoActions);
    photoInfo.appendChild(el('p', null, 'Shown on your citizen profile. Stored with your character record.'));
    photoRow.appendChild(preview);
    photoRow.appendChild(photoInfo);
    photoSec.appendChild(photoRow);
    photoSec.appendChild(fileInput);
    form.appendChild(photoSec);

    // 身份信息
    const idSec = el('div', 'civ-form-section');
    idSec.appendChild(sectionTitle('Identity'));
    const idGrid = el('div', 'civ-form-grid civ-form-grid-3');
    const inputs = {
        firstName: textControl('input', 'firstName', c.firstName, { placeholder: 'First name', maxlength: 40, required: true }),
        lastName: textControl('input', 'lastName', c.lastName, { placeholder: 'Last name', maxlength: 40, required: true }),
        middleInitial: textControl('input', 'middleInitial', c.middleInitial, { placeholder: 'K', maxlength: 3 }),
        dob: textControl('input', 'dob', c.dob, { placeholder: 'YYYY-MM-DD', maxlength: 10 }),
        sex: selectControl('sex', SEX_OPTIONS, c.sex || 'Unspecified'),
        hair: selectControl('hairColor', HAIR_OPTIONS, c.hairColor || 'Brown'),
        eyes: selectControl('eyeColor', EYE_OPTIONS, c.eyeColor || 'Brown'),
        height: textControl('input', 'height', c.height, { placeholder: 'e.g. 5\' 9"', maxlength: 20 }),
        weight: textControl('input', 'weight', c.weight, { placeholder: 'e.g. 165 lbs', maxlength: 20 })
    };
    idGrid.appendChild(makeField('First name', inputs.firstName));
    idGrid.appendChild(makeField('Last name', inputs.lastName));
    idGrid.appendChild(makeField('Middle initial', inputs.middleInitial));
    idGrid.appendChild(makeField('Date of birth', inputs.dob));
    idGrid.appendChild(makeField('Sex', inputs.sex));
    idGrid.appendChild(makeField('Hair', inputs.hair));
    idGrid.appendChild(makeField('Eyes', inputs.eyes));
    idGrid.appendChild(makeField('Height', inputs.height));
    idGrid.appendChild(makeField('Weight', inputs.weight));
    idSec.appendChild(idGrid);
    form.appendChild(idSec);

    // 住址
    const addrSec = el('div', 'civ-form-section');
    addrSec.appendChild(sectionTitle('Residence'));
    const addrGrid = el('div', 'civ-form-grid');
    inputs.residence = textControl('input', 'residence', c.residence, { placeholder: 'Street address', maxlength: 120 });
    inputs.zipCode = textControl('input', 'zipCode', c.zipCode, { placeholder: 'Postal code', maxlength: 12 });
    const residenceField = makeField('Street address', inputs.residence);
    residenceField.classList.add('is-full');
    addrGrid.appendChild(residenceField);
    addrGrid.appendChild(makeField('Postal code', inputs.zipCode));
    addrSec.appendChild(addrGrid);
    form.appendChild(addrSec);

    const errorLine = el('div', 'civ-results-note');
    errorLine.hidden = true;
    form.appendChild(errorLine);

    const actions = el('div', 'civ-modal-foot-right');
    if (isEdit) {
        const removeBtn = el('button', 'civ-btn civ-btn-ghost-danger', 'Remove');
        removeBtn.type = 'button';
        removeBtn.addEventListener('click', function () { openConfirmRemove(c); });
        actions.appendChild(removeBtn);
    }
    const cancelBtn = closeButton('Cancel');
    const saveBtn = el('button', 'civ-btn civ-btn-primary', isEdit ? 'Save changes' : 'Create citizen');
    saveBtn.type = 'submit';
    actions.appendChild(cancelBtn);
    actions.appendChild(saveBtn);

    form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (saveBtn.disabled) { return; }
        const payload = {
            firstName: inputs.firstName.value.trim(),
            lastName: inputs.lastName.value.trim(),
            middleInitial: inputs.middleInitial.value.trim(),
            dob: inputs.dob.value.trim(),
            sex: inputs.sex.value,
            hairColor: inputs.hair.value,
            eyeColor: inputs.eyes.value,
            height: inputs.height.value.trim(),
            weight: inputs.weight.value.trim(),
            residence: inputs.residence.value.trim(),
            zipCode: inputs.zipCode.value.trim(),
            photo: photoData || ''
        };
        if (!payload.firstName || !payload.lastName) {
            errorLine.hidden = false;
            errorLine.textContent = 'First name and last name are required.';
            inputs.firstName.focus();
            return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = isEdit ? 'Saving…' : 'Creating…';
        try {
            const data = await api('character/save', {
                body: isEdit ? { id: c.id, character: payload } : { character: payload }
            });
            if (data.character && !isEdit) {
                state.selectedId = data.character.id;
                storeSet(SELECT_KEY, state.selectedId);
                resetLookup();
            }
            closeModal();
            await loadData({ toast: isEdit ? 'Character updated' : 'Citizen created' });
        } catch (err) {
            errorLine.hidden = false;
            errorLine.textContent = err.message || 'Could not save character';
            saveBtn.disabled = false;
            saveBtn.textContent = isEdit ? 'Save changes' : 'Create citizen';
        }
    });

    openModal({
        title: isEdit ? 'Manage character' : 'New citizen',
        subtitle: isEdit ? 'Update identity and residence details for ' + fullName(c) : 'Create a civilian character to use Online Services',
        body: form,
        footer: footSplit([], [actions])
    });
}

function openConfirmRemove(character) {
    const body = el('div', 'civ-char-form');
    const p = el('p', 'civ-modal-text');
    p.textContent = 'Remove ' + fullName(character) + ' and all linked requests from this browser? This cannot be undone.';
    body.appendChild(p);
    const actions = el('div', 'civ-modal-foot-right');
    const cancelBtn = closeButton('Cancel', function () { openCharacterModal(character); });
    const removeBtn = el('button', 'civ-btn civ-btn-danger', 'Remove citizen');
    removeBtn.type = 'button';
    removeBtn.addEventListener('click', async function () {
        removeBtn.disabled = true;
        try {
            await api('character/remove', { body: { id: character.id } });
            if (state.selectedId === character.id) { state.selectedId = ''; }
            resetLookup();
            closeModal();
            await loadData({ toast: 'Citizen removed' });
        } catch (err) {
            toast(err.message || 'Could not remove citizen', 'error');
            removeBtn.disabled = false;
        }
    });
    actions.appendChild(cancelBtn);
    actions.appendChild(removeBtn);
    openModal({
        title: 'Remove character',
        subtitle: fullName(character),
        size: 'sm',
        body: body,
        footer: actions
    });
}

function openSwitchModal() {
    const body = el('div', 'civ-char-list');
    if (!state.characters.length) {
        body.innerHTML = '<div class="civ-results-note">No citizens yet. Create one to get started.</div>';
    } else {
        state.characters.forEach(function (c) {
            const item = el('button', 'civ-char-item' + (c.id === state.selectedId ? ' is-active' : ''));
            item.type = 'button';
            const avatar = el('span', 'civ-char-item-avatar');
            if (c.photo) {
                const img = el('img');
                img.src = c.photo;
                img.alt = '';
                avatar.appendChild(img);
            } else {
                avatar.innerHTML = iconSvg('user', 17);
            }
            item.appendChild(avatar);
            const name = el('span', 'civ-char-item-name', fullName(c));
            item.appendChild(name);
            item.appendChild(el('span', 'civ-char-item-meta', c.residence || shortId(c.id)));
            item.addEventListener('click', function () {
                state.selectedId = c.id;
                storeSet(SELECT_KEY, c.id);
                resetLookup();
                closeModal();
                renderAll();
            });
            body.appendChild(item);
        });
    }
    const actions = el('div', 'civ-modal-foot-right');
    const newBtn = el('button', 'civ-btn civ-btn-primary', 'New citizen');
    newBtn.type = 'button';
    newBtn.innerHTML = iconSvg('plus', 15) + ' New citizen';
    newBtn.addEventListener('click', function () { openCharacterModal(null); });
    actions.appendChild(newBtn);
    openModal({
        title: 'Switch character',
        subtitle: 'Choose which citizen to manage in Online Services',
        size: 'sm',
        body: body,
        footer: actions
    });
}

/* ---------- 服务申请（驾照 / 车辆 / 报告） ---------- */
function openServiceModal(opts) {
    const c = selectedCharacter();
    if (!c) { return; }
    const kind = opts.kind;
    const form = el('form', 'civ-char-form');
    form.noValidate = true;
    const inputs = {};
    const errorLine = el('div', 'civ-results-note');
    errorLine.hidden = true;
    let title = opts.title || '';
    let subtitle = '';

    if (kind === 'license') {
        title = title || 'Driver license';
        subtitle = 'Submit a driver license request for ' + fullName(c);
        form.appendChild(sectionTitle('Driver license'));
        const grid = el('div', 'civ-form-grid');
        inputs.licenseClass = selectControl('licenseClass', LICENSE_CLASSES, 'Class C — Standard');
        inputs.endorsements = textControl('input', 'endorsements', '', { placeholder: 'None', maxlength: 120 });
        inputs.restrictions = textControl('input', 'restrictions', '', { placeholder: 'None', maxlength: 120 });
        inputs.notes = textControl('textarea', 'notes', '', { placeholder: 'Anything the reviewer should know', maxlength: 500, rows: 4 });
        grid.appendChild(makeField('License class', inputs.licenseClass));
        grid.appendChild(makeField('Endorsements', inputs.endorsements));
        grid.appendChild(makeField('Restrictions', inputs.restrictions));
        const notesField = makeField('Notes', inputs.notes);
        notesField.classList.add('is-full');
        grid.appendChild(notesField);
        form.appendChild(grid);
    } else if (kind === 'vehicle') {
        title = title || 'Vehicle registration';
        subtitle = 'Register or renew a vehicle for ' + fullName(c);
        form.appendChild(sectionTitle('Vehicle'));
        const grid = el('div', 'civ-form-grid civ-form-grid-3');
        inputs.plate = textControl('input', 'plate', '', { placeholder: 'ABC1234', maxlength: 16, required: true });
        inputs.make = textControl('input', 'make', '', { placeholder: 'Karin', maxlength: 40, required: true });
        inputs.model = textControl('input', 'model', '', { placeholder: 'Dilettante', maxlength: 40 });
        inputs.year = textControl('input', 'year', '', { placeholder: '2024', maxlength: 4 });
        inputs.color = textControl('input', 'color', '', { placeholder: 'Silver', maxlength: 30 });
        inputs.vin = textControl('input', 'vin', '', { placeholder: '17-character VIN', maxlength: 30 });
        grid.appendChild(makeField('Plate', inputs.plate));
        grid.appendChild(makeField('Make', inputs.make));
        grid.appendChild(makeField('Model', inputs.model));
        grid.appendChild(makeField('Year', inputs.year));
        grid.appendChild(makeField('Color', inputs.color));
        grid.appendChild(makeField('VIN', inputs.vin));
        form.appendChild(grid);
        form.appendChild(makeField('Notes', textControl('textarea', 'notes', '', { placeholder: 'Optional', maxlength: 500, rows: 3 }), { full: true }));
    } else if (kind === 'report') {
        const tpl = state.templates.find(function (t) { return t.id === opts.templateId; }) || state.templates[0];
        if (!tpl) { toast('No report types configured', 'error'); return; }
        opts.templateId = tpl.id;
        title = tpl.name || 'Report';
        subtitle = 'File a report for ' + fullName(c);
        form.appendChild(sectionTitle('Report details'));
        const grid = el('div', 'civ-form-grid');
        (tpl.fields || []).forEach(function (def) {
            let control;
            if (def.type === 'textarea') {
                control = textControl('textarea', def.key, '', { placeholder: def.label, maxlength: 1000, rows: 4, required: def.required });
            } else if (def.type === 'checkbox') {
                control = checkControl(def.key, def.label, false);
            } else {
                const type = def.type === 'number' ? 'number' : (def.type === 'date' ? 'date' : 'text');
                control = textControl('input', def.key, '', { placeholder: def.label, maxlength: 200, required: def.required });
                control.type = type;
            }
            inputs[def.key] = control;
            if (def.type === 'textarea' || def.type === 'checkbox') {
                grid.appendChild(control);
            } else {
                grid.appendChild(makeField(def.label + (def.required ? ' *' : ''), control));
            }
        });
        form.appendChild(grid);
    }

    form.appendChild(errorLine);

    const actions = el('div', 'civ-modal-foot-right');
    const cancelBtn = closeButton('Cancel');
    const submitBtn = el('button', 'civ-btn civ-btn-primary', kind === 'report' ? 'Submit report' : 'Submit request');
    submitBtn.type = 'submit';
    actions.appendChild(cancelBtn);
    actions.appendChild(submitBtn);

    form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (submitBtn.disabled) { return; }
        const fields = {};
        Object.keys(inputs).forEach(function (key) {
            const node = inputs[key];
            if (node.type === 'checkbox') { fields[key] = node.checked; }
            else { fields[key] = node.value.trim(); }
        });
        if (kind === 'license' && !fields.licenseClass) {
            errorLine.hidden = false;
            errorLine.textContent = 'Please choose a license class.';
            return;
        }
        if (kind === 'vehicle' && (!fields.plate || !fields.make)) {
            errorLine.hidden = false;
            errorLine.textContent = 'Plate and make are required.';
            return;
        }
        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting…';
        try {
            const payload = { characterId: c.id, serverId: state.serverId, kind: kind, fields: fields };
            if (kind === 'report') { payload.templateId = opts.templateId; }
            await api('report', { body: payload });
            closeModal();
            resetLookup();
            await loadData({ toast: kind === 'report' ? 'Report submitted' : 'Request submitted' });
        } catch (err) {
            errorLine.hidden = false;
            errorLine.textContent = err.message || 'Could not submit request';
            submitBtn.disabled = false;
            submitBtn.textContent = kind === 'report' ? 'Submit report' : 'Submit request';
        }
    });

    openModal({ title: title, subtitle: subtitle, body: form, footer: footSplit([], [actions]) });
}

/* ---------- 详情弹层 ---------- */
function detailList(items) {
    const list = el('div', 'civ-detail-list');
    items.forEach(function (item) {
        const cell = el('div', 'civ-detail' + (item.full ? ' is-full' : ''));
        cell.appendChild(el('span', null, item.label));
        const strong = el('strong', item.value ? '' : 'is-empty', item.value || '—');
        cell.appendChild(strong);
        list.appendChild(cell);
    });
    return list;
}

function openLicenseDetails(c) {
    const lic = licenseInfo(c);
    const body = el('div', 'civ-char-form');
    body.appendChild(detailList([
        { label: 'Name', value: fullName(c) },
        { label: 'License number', value: lic.number },
        { label: 'Class', value: lic.classLabel },
        { label: 'Status', value: lic.status },
        { label: 'Issued', value: lic.issued },
        { label: 'Expires', value: lic.expires },
        { label: 'Endorsements', value: lic.endorsements },
        { label: 'Restrictions', value: lic.restrictions },
        { label: 'Date of birth', value: c.dob || '' },
        { label: 'Address', value: [c.residence, c.zipCode].filter(Boolean).join(', ') }
    ]));
    if (lic.latest) {
        body.appendChild(el('p', 'civ-modal-text', 'Latest application submitted ' + fmtDateTime(lic.latest.createdAt) + ' · ' + lic.latest.status));
    }
    const actions = el('div', 'civ-modal-foot-right');
    const closeBtn = closeButton('Close');
    const renewBtn = el('button', 'civ-btn civ-btn-primary', 'Renew license');
    renewBtn.type = 'button';
    renewBtn.addEventListener('click', function () { openServiceModal({ kind: 'license', title: 'Renew driver license' }); });
    actions.appendChild(closeBtn);
    actions.appendChild(renewBtn);
    openModal({ title: 'Driver license details', subtitle: 'License number ' + lic.number, body: body, footer: footSplit([], [actions]) });
}

function openVehicleDetails(c, idx) {
    const v = vehicleList(c)[idx];
    if (!v) { return; }
    const body = el('div', 'civ-char-form');
    body.appendChild(detailList([
        { label: 'Vehicle', value: [v.year, v.make, v.model].filter(Boolean).join(' ') },
        { label: 'Plate', value: v.plate },
        { label: 'VIN', value: v.vin },
        { label: 'Color', value: v.color },
        { label: 'Registration expires', value: v.expires },
        { label: 'Status', value: v.status },
        { label: 'Registered', value: fmtDateTime(v.createdAt) },
        { label: 'Registered to', value: fullName(c) }
    ]));
    const actions = el('div', 'civ-modal-foot-right');
    actions.appendChild(closeButton('Close'));
    openModal({ title: 'Vehicle details', subtitle: v.plate, body: body, footer: footSplit([], [actions]) });
}

function openVehicleEdit(c, idx) {
    const v = vehicleList(c)[idx];
    if (!v) { return; }
    openServiceModal({ kind: 'vehicle', title: 'Edit vehicle · ' + v.plate });
    // 预填最近一次车辆提交的数据
    setTimeout(function () {
        const modal = document.querySelector('#modalRoot .civ-modal form');
        if (!modal) { return; }
        const f = v.submission.fields || {};
        ['plate', 'make', 'model', 'year', 'color', 'vin', 'notes'].forEach(function (key) {
            const input = modal.querySelector('[name="' + key + '"]');
            if (input && f[key] !== undefined) { input.value = f[key]; }
        });
    }, 50);
}

function openStolenReport(c, plate) {
    openEmergencyModal({
        emergencyType: 'Police',
        caller: fullName(c),
        location: c.residence || '',
        description: 'Vehicle stolen' + (plate ? ' — plate ' + plate : '') + '. Please file a report and BOLO.'
    });
}

function openRecordDetail(r) {
    const body = el('div', 'civ-char-form');
    const summary = el('div', 'civ-record-summary');
    summary.innerHTML = '<strong>' + esc(r.label || 'Record') + '</strong><span>' + esc(r.status || '') + '</span><span>' + esc(fmtDateTime(r.createdAt)) + '</span>';
    body.appendChild(summary);
    const items = Array.isArray(r.fields) && r.fields.length
        ? r.fields.map(function (f) { return { label: f.label, value: f.value }; })
        : [{ label: 'Details', value: r.subtitle || r.title, full: true }];
    body.appendChild(detailList(items));
    const actions = el('div', 'civ-modal-foot-right');
    actions.appendChild(closeButton('Close'));
    openModal({ title: r.title || r.label || 'Record', subtitle: r.label || '', body: body, footer: footSplit([], [actions]) });
}

function openLookupModal(query) {
    const c = selectedCharacter();
    if (!c) { return; }
    state.lookup.characterId = c.id;
    state.lookup.query = query || fullName(c);
    state.lookup.searched = false;
    state.tab = 'more';
    renderActivePanel();
    const input = document.getElementById('lookupInput');
    if (input) { input.value = state.lookup.query; }
    performLookup();
}

/* ---------- 911 呼叫 ---------- */
function openEmergencyModal(prefill) {
    const c = selectedCharacter();
    if (!c) { toast('Select or create a citizen first', 'error'); return; }
    const p = prefill || {};
    const form = el('form', 'civ-char-form');
    form.noValidate = true;
    form.appendChild(sectionTitle('Call ' + state.emergencyNumber));
    const grid = el('div', 'civ-form-grid');
    const typeInput = selectControl('emergencyType', EMERGENCY_TYPES, p.emergencyType || 'Police');
    const callerInput = textControl('input', 'caller', p.caller || fullName(c), { placeholder: 'Caller name', maxlength: 80, required: true });
    const locationInput = textControl('input', 'location', p.location || c.residence || '', { placeholder: 'Where is the emergency?', maxlength: 120, required: true });
    const descInput = textControl('textarea', 'description', p.description || '', { placeholder: 'What is happening?', maxlength: 500, rows: 4, required: true });
    grid.appendChild(makeField('Emergency type', typeInput));
    grid.appendChild(makeField('Caller name', callerInput));
    const locField = makeField('Location', locationInput);
    locField.classList.add('is-full');
    grid.appendChild(locField);
    const descField = makeField('Description', descInput);
    descField.classList.add('is-full');
    grid.appendChild(descField);
    form.appendChild(grid);
    const errorLine = el('div', 'civ-results-note');
    errorLine.hidden = true;
    form.appendChild(errorLine);

    const actions = el('div', 'civ-modal-foot-right');
    const cancelBtn = closeButton('Cancel');
    const sendBtn = el('button', 'civ-btn civ-btn-danger', 'Call ' + state.emergencyNumber + ' now');
    sendBtn.type = 'submit';
    sendBtn.innerHTML = iconSvg('phone', 15) + ' Call ' + state.emergencyNumber + ' now';
    actions.appendChild(cancelBtn);
    actions.appendChild(sendBtn);

    form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (sendBtn.disabled) { return; }
        const payload = {
            characterId: c.id,
            serverId: state.serverId,
            emergencyType: typeInput.value,
            caller: callerInput.value.trim(),
            location: locationInput.value.trim(),
            description: descInput.value.trim()
        };
        if (!payload.caller || !payload.location || !payload.description) {
            errorLine.hidden = false;
            errorLine.textContent = 'Caller, location and description are required.';
            return;
        }
        sendBtn.disabled = true;
        sendBtn.textContent = 'Connecting…';
        try {
            await api('emergency', { body: payload });
            closeModal();
            resetLookup();
            await loadData({ toast: state.emergencyNumber + ' call received by dispatch' });
        } catch (err) {
            errorLine.hidden = false;
            errorLine.textContent = err.message || 'Could not place the call';
            sendBtn.disabled = false;
            sendBtn.innerHTML = iconSvg('phone', 15) + ' Call ' + state.emergencyNumber + ' now';
        }
    });

    openModal({
        title: 'Call ' + state.emergencyNumber,
        subtitle: 'Your call is routed to dispatch as an emergency record',
        body: form,
        footer: footSplit([], [actions])
    });
}

function openFeedbackModal() {
    const body = el('div', 'civ-char-form');
    body.appendChild(el('p', 'civ-modal-text', 'Online Services is a community portal. For account, license or registration questions, contact a member of the Department of Motor Vehicles or dispatch through the T3 CAD admin panel.'));
    body.appendChild(detailList([
        { label: 'Community', value: (state.config.community && state.config.community.name) || 'T3 CAD' },
        { label: 'Emergency number', value: state.emergencyNumber },
        { label: 'Character limit', value: String(state.limits.maxCivilianCharacters || '—') }
    ]));
    const actions = el('div', 'civ-modal-foot-right');
    actions.appendChild(closeButton('Close'));
    openModal({ title: 'Feedback', subtitle: 'Help us improve Online Services', size: 'sm', body: body, footer: footSplit([], [actions]) });
}

/* ---------- 初始化 ---------- */
function bindGlobalEvents() {
    document.querySelectorAll('.civ-tab').forEach(function (btn) {
        btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
    });

    const filter = document.getElementById('serviceFilter');
    filter.addEventListener('input', function () {
        state.filter = filter.value || '';
        applyFilter();
    });

    const on = function (id, handler) {
        const node = document.getElementById(id);
        if (node) { node.addEventListener('click', handler); }
    };
    on('call911Btn', function () { openEmergencyModal(null); });
    on('portalLookBtn', function () { window.location.href = '/'; });
    on('manageCharBtn', function () {
        const c = selectedCharacter();
        if (c) { openCharacterModal(c); } else { openCharacterModal(null); }
    });
    on('switchCharBtn', openSwitchModal);
    on('newCharBtn', function () { openCharacterModal(null); });
    on('refreshBtn', function () { resetLookup(); loadData({ toast: 'Online services refreshed' }); });
    on('feedbackBtn', openFeedbackModal);

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modalCloser !== undefined) {
            const root = document.getElementById('modalRoot');
            if (root && !root.hidden) {
                if (modalCloser) { modalCloser(); } else { closeModal(); }
            }
        }
    });

    const root = document.getElementById('modalRoot');
    root.addEventListener('mousedown', function (e) {
        if (e.target === root) {
            if (modalCloser) { modalCloser(); } else { closeModal(); }
        }
    });

    // 其它标签页变更角色后同步刷新
    window.addEventListener('storage', function (e) {
        if (e.key === SELECT_KEY && e.newValue && e.newValue !== state.selectedId) {
            state.selectedId = e.newValue;
            resetLookup();
            renderAll();
        }
    });
}

function paintStaticIcons() {
    const map = {
        call911Icon: ['phone', 14],
        crumbIcon: ['map-pin', 14],
        refreshBtn: ['refresh', 14],
        feedbackIcon: ['message', 15]
    };
    Object.keys(map).forEach(function (id) {
        const node = document.getElementById(id);
        if (node) { node.innerHTML = iconSvg(map[id][0], map[id][1]); }
    });
}

async function init() {
    state.clientId = ensureClientId();
    paintStaticIcons();
    bindGlobalEvents();
    try {
        const cfg = await fetch('/api/config').then(function (r) { return r.json(); });
        state.config = cfg || {};
    } catch (err) {
        state.config = {};
    }
    applyBranding();
    await loadData();
}

init();
