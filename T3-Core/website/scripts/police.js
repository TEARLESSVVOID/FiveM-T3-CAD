// T3 CAD — Police MDT（自研现实极简风格）
// 顶栏 · 左侧导航（Calls / Units / Map / Records / Reports / Alerts / Laws / Log）· 主区 · 底栏
// 数据：与 Dispatch 共用 t3_dispatch_events / t3_dispatch_units（1.8 秒轮询同步）

import { createTileMap } from './gtamap.js';

const $ = function (id) { return document.getElementById(id); };

const EVENTS_KEY = 't3_dispatch_events';
const UNITS_KEY = 't3_dispatch_units';
const SESSION_KEY = 't3_police_session';
const ALERTS_KEY = 't3_police_alerts';
const QRETURNS_KEY = 't3_police_qreturns';
const TXLOG_KEY = 't3_police_txlog';
const INBOX_KEY = 't3_police_inbox';
const REPORTS_KEY = 't3_police_reports';

/* ============================================================
   基础工具
   ============================================================ */
function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function clockOf(ts) { const d = new Date(ts || Date.now()); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
function dateOf(ts) { const d = new Date(ts || Date.now()); return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + '/' + d.getFullYear(); }
function readJson(key, fb) { try { const r = localStorage.getItem(key); const p = r ? JSON.parse(r) : null; return p === null ? fb : p; } catch (e) { return fb; } }
function writeJson(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 忽略 */ } }

function hash01(text) {
    let h = 2166136261;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 100000) / 100000;
}

function toast(msg, tone) {
    const root = $('toastRoot');
    if (!root) { return; }
    const n = document.createElement('div');
    n.className = 'md-toast' + (tone === 'alert' ? ' is-alert' : '');
    n.textContent = msg;
    root.appendChild(n);
    setTimeout(function () { n.style.opacity = '0'; n.style.transition = 'opacity .2s'; setTimeout(function () { n.remove(); }, 220); }, 2600);
}

/* ============================================================
   图标（线性 1.6 描边）
   ============================================================ */
function svg(paths) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>'; }
const NAV_ICONS = {
    calls: svg('<path d="M5 4.5h14a1 1 0 011 1v9a1 1 0 01-1 1H9l-4 3.5v-3.5H5a1 1 0 01-1-1v-9a1 1 0 011-1z"/><path d="M8 8.5h8M8 11.5h5"/>'),
    units: svg('<path d="M3 15.5l1.4-4a2 2 0 011.9-1.3h11.4a2 2 0 011.9 1.3l1.4 4v3.2h-2.8v-1.4H5.8v1.4H3z"/><circle cx="7.5" cy="15.6" r="1.4"/><circle cx="16.5" cy="15.6" r="1.4"/><path d="M9 7V4.5h6V7"/>'),
    map: svg('<path d="M12 21s6.5-5.6 6.5-10.5a6.5 6.5 0 10-13 0C5.5 15.4 12 21 12 21z"/><circle cx="12" cy="10.3" r="2.3"/>'),
    records: svg('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
    reports: svg('<path d="M7 3.5h7l4 4V20a.5.5 0 01-.5.5h-10A.5.5 0 017 20V4a.5.5 0 01.5-.5z"/><path d="M14 3.5V8h4M9.5 12.5h5M9.5 16h5"/>'),
    alerts: svg('<path d="M12 4l9 15.5H3z"/><path d="M12 10v4"/><circle cx="12" cy="16.6" r=".6" fill="currentColor"/>'),
    laws: svg('<path d="M12 4v16M5 7.5h14M7 7.5v4.2a2.5 2.5 0 005 0V7.5M12 7.5v4.2a2.5 2.5 0 005 0V7.5M5 7.5l-1.5 3M19 7.5l1.5 3M8.5 20h7"/>'),
    log: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
    history: svg('<path d="M4 5v4h4"/><path d="M4.6 9A8.2 8.2 0 1112 20"/><path d="M12 8v4.2l2.8 1.8"/>'),
    messages: svg('<rect x="3.5" y="5.5" width="17" height="13" rx="1"/><path d="M4 6.5l8 6 8-6"/>')
};

/* ============================================================
   状态
   ============================================================ */
const state = {
    section: 'calls',
    events: [],
    units: [],
    session: null,
    unitId: '',
    selectedCallId: '',
    selectedUnit: '',
    alerts: [],
    qreturns: [],
    txlog: [],
    recordTab: 'person',
    recordResult: null,
    inbox: [],
    msgSel: '',
    reports: [],
    map: null,
    mapReady: false,
    mapOverlays: { postals: false, stations: true, traffic: true },
    mapFoot: '',
    lastRawEvents: '',
    lastRawUnits: '',
    modalOpen: false
};

/* ============================================================
   种子数据（用于 Records 查询）
   ============================================================ */
const PEOPLE = [
    { name: 'Zach Mcgowin Miller', dl: 'M582109881457', dob: '12/05/1998', sex: 'Male', race: 'White', h: "6'", w: '154', hair: 'Brown', eyes: 'Brown', addr: '467 467 2888 N Sheldon Ave', city: 'Miami', county: 'Miami-dade County' },
    { name: 'Bill Hienz', dl: 'H336290119024', dob: '02/17/1990', sex: 'Male', race: 'White', h: "5'11\"", w: '182', hair: 'Black', eyes: 'Green', addr: '1225 Mirror Park Blvd', city: 'Los Santos', county: 'Los Santos County' },
    { name: 'Bill Taylor', dl: 'T771048533301', dob: '11/02/1986', sex: 'Male', race: 'White', h: "6'1\"", w: '196', hair: 'Blonde', eyes: 'Blue', addr: '410 Alta St', city: 'Los Santos', county: 'Los Santos County' },
    { name: 'Marcus Cole', dl: 'C210774602019', dob: '07/24/1993', sex: 'Male', race: 'Black', h: "5'9\"", w: '170', hair: 'Brown', eyes: 'Brown', addr: '88 Procopio Dr', city: 'Los Santos', county: 'Los Santos County' },
    { name: 'Elena Vasquez', dl: 'V409552184452', dob: '03/09/1997', sex: 'Female', race: 'Hispanic', h: "5'5\"", w: '128', hair: 'Black', eyes: 'Brown', addr: '1602 Vinewood Blvd', city: 'Los Santos', county: 'Los Santos County' },
    { name: 'Raymond Holt', dl: 'H908314770156', dob: '09/30/1981', sex: 'Male', race: 'White', h: "5'10\"", w: '205', hair: 'Gray', eyes: 'Hazel', addr: '4501 Rub St', city: 'Sandy Shores', county: 'Blaine County' },
    { name: 'Abigail May Smith', dl: 'S662179340021', dob: '04/22/1995', sex: 'Female', race: 'White', h: "5'6\"", w: '132', hair: 'Blonde', eyes: 'Blue', addr: '311 Prosperity St', city: 'Los Santos', county: 'Los Santos County' }
];
const VEH = { makes: ['DeClasse', 'Karin', 'Bravado', 'Vapid', 'Ocelot', 'Annis'], models: ['Buffalo S', 'Sultan', 'Premier', 'Stanier', 'Gauntlet', 'Elegy RH8'], colors: ['Black', 'White', 'Silver', 'Blue', 'Red', 'Gray'] };

const LAWS = [
    { sec: '§ 3.328', title: 'Burglary', cls: 'Felony — 3rd Degree', fine: '$810.02', desc: 'Entering or remaining in a dwelling, structure or conveyance with intent to commit an offense therein.' },
    { sec: '§ 3.330', title: 'Grand Theft', cls: 'Felony — 2nd/3rd Degree', fine: '$812.014', desc: 'Unlawful taking of property valued at $750 or more, or a motor vehicle, firearm or controlled substance.' },
    { sec: '§ 3.327', title: 'Criminal Mischief', cls: 'Misdemeanor / Felony', fine: '$806.013', desc: 'Willfully and maliciously injuring or damaging property belonging to another.' },
    { sec: '§ 3.310', title: 'Robbery', cls: 'Felony — 1st Degree', fine: '$812.13', desc: 'Taking of money or property from a person by force, violence, assault or fear.' },
    { sec: '§ 3.410', title: 'Assault', cls: 'Misdemeanor — 2nd Degree', fine: '$784.011', desc: 'Intentional, unlawful threat by word or act to do violence to another with apparent ability to do so.' },
    { sec: '§ 3.420', title: 'Battery', cls: 'Misdemeanor — 1st Degree', fine: '$784.03', desc: 'Actual and intentional touching or striking of another person against their will.' },
    { sec: '§ 3.500', title: 'Resisting Arrest', cls: 'Misdemeanor', fine: '$843.02', desc: 'Obstructing, resisting or opposing an officer in the lawful execution of a legal duty.' },
    { sec: '§ 3.600', title: 'Fleeing / Eluding', cls: 'Felony — 3rd Degree', fine: '$316.1935', desc: 'Failing to stop or eluding a law enforcement officer after being signaled to stop.' },
    { sec: '§ 3.700', title: 'Driving Under the Influence', cls: 'Misdemeanor / Felony', fine: '$316.193', desc: 'Operating a vehicle with a blood-alcohol level of 0.08 or higher, or while under the influence.' },
    { sec: '§ 3.800', title: 'Reckless Driving', cls: 'Misdemeanor — 2nd Degree', fine: '$316.192', desc: 'Operating a vehicle with willful or wanton disregard for the safety of persons or property.' },
    { sec: '§ 3.900', title: 'Possession of Controlled Substance', cls: 'Felony — 3rd Degree', fine: '$893.13', desc: 'Actual or constructive possession of a controlled substance without lawful authority.' }
];

const REPORTS = [
    { id: 'citation', title: 'Traffic Citation', desc: 'Issue a citation to a driver or vehicle.', fields: [
        { key: 'subject', label: 'Subject', placeholder: 'Last, First' },
        { key: 'plate', label: 'DL / Plate', placeholder: 'License # or plate' },
        { key: 'violation', label: 'Violation', type: 'select', options: ['Speeding', 'Reckless Driving', 'Failure to Yield', 'Signal Violation', 'Equipment', 'Registration / Insurance', 'Other'] },
        { key: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Details…' }
    ] },
    { id: 'crash', title: 'Crash Report', desc: 'Motor vehicle collision report.', fields: [
        { key: 'location', label: 'Location', placeholder: 'Street / cross street' },
        { key: 'vehicles', label: 'Vehicles', placeholder: 'e.g. 2 vehicles involved' },
        { key: 'injuries', label: 'Injuries', type: 'select', options: ['None', 'Minor', 'Serious', 'Unknown'] },
        { key: 'narrative', label: 'Narrative', type: 'textarea', placeholder: 'What happened…' }
    ] },
    { id: 'incident', title: 'Incident Report', desc: 'Narrative report for the selected call.', fields: [
        { key: 'subject', label: 'Subject', placeholder: 'Last, First / N/A' },
        { key: 'narrative', label: 'Narrative', type: 'textarea', placeholder: 'What happened…' }
    ] },
    { id: 'field', title: 'Field Interview', desc: 'Contact card for a field interview.', fields: [
        { key: 'name', label: 'Name', placeholder: 'Last, First' },
        { key: 'dob', label: 'DOB', placeholder: 'MM/DD/YYYY' },
        { key: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Observations…' }
    ] },
    { id: 'arrest', title: 'Arrest Report', desc: 'Arrestee details and charges.', fields: [
        { key: 'subject', label: 'Subject', placeholder: 'Last, First' },
        { key: 'charges', label: 'Charges', placeholder: 'e.g. § 3.330 Grand Theft' },
        { key: 'narrative', label: 'Narrative', type: 'textarea', placeholder: 'Probable cause…' }
    ] },
    { id: 'tow', title: 'Tow / Impound Request', desc: 'Request a tow for a vehicle.', fields: [
        { key: 'plate', label: 'Plate', placeholder: 'Plate' },
        { key: 'location', label: 'Location', placeholder: 'Pickup location' },
        { key: 'reason', label: 'Reason', placeholder: 'e.g. Abandoned vehicle' }
    ] }
];

/* ============================================================
   数据层
   ============================================================ */
function normalizeUnit(raw, i) {
    const u = raw || {};
    const out = Object.assign({}, u);
    out.unit = String(u.unit || u.id || ('U' + (i + 1)));
    out.agency = u.agency || 'police';
    out.status = u.status || 'AVAILABLE';
    out.event = u.event && u.event !== '—' ? String(u.event) : '—';
    out.location = u.location || '';
    out.time = u.time || clockOf();
    return out;
}

function loadLiveData() {
    const events = readJson(EVENTS_KEY, []);
    const units = readJson(UNITS_KEY, []);
    state.events = (Array.isArray(events) ? events : []).filter(function (e) { return e && (!e.agency || e.agency === 'police'); });
    state.units = (Array.isArray(units) ? units : []).filter(function (u) { return u && u.unit && (!u.agency || u.agency === 'police' || u.agency === 'sheriff' || u.agency === 'hp'); }).map(normalizeUnit);
    state.lastRawEvents = localStorage.getItem(EVENTS_KEY) || '';
    state.lastRawUnits = localStorage.getItem(UNITS_KEY) || '';
    if (state.session && state.session.unitId) { state.unitId = state.session.unitId; }
    if (state.selectedCallId && !state.events.some(function (e) { return e.id === state.selectedCallId; })) { state.selectedCallId = ''; }
    if (!state.selectedCallId) {
        const a = activeCall() || state.events.find(function (e) { return String(e.status || '').toUpperCase() !== 'CLOSED'; });
        if (a) { state.selectedCallId = a.id; }
    }
}

function saveEvents() {
    const all = readJson(EVENTS_KEY, []);
    writeJson(EVENTS_KEY, (Array.isArray(all) ? all : []).map(function (e) {
        const mine = state.events.find(function (x) { return x.id === e.id; });
        return mine ? Object.assign({}, e, mine) : e;
    }));
    state.lastRawEvents = localStorage.getItem(EVENTS_KEY) || '';
}

function saveUnits() {
    const all = readJson(UNITS_KEY, []);
    writeJson(UNITS_KEY, (Array.isArray(all) ? all : []).map(function (u) {
        const mine = state.units.find(function (x) { return x.unit === u.unit; });
        return mine ? Object.assign({}, u, mine) : u;
    }));
    state.lastRawUnits = localStorage.getItem(UNITS_KEY) || '';
}

function loadLocalData() {
    state.session = readJson(SESSION_KEY, null);
    let alerts = readJson(ALERTS_KEY, null);
    if (!Array.isArray(alerts)) {
        alerts = [];
        writeJson(ALERTS_KEY, alerts);
    }
    state.alerts = alerts;
    state.qreturns = readJson(QRETURNS_KEY, []) || [];
    state.txlog = readJson(TXLOG_KEY, []) || [];
    state.inbox = readJson(INBOX_KEY, []) || [];
    state.reports = readJson(REPORTS_KEY, []) || [];
}

function ensureSessionUnit() {
    const s = state.session;
    if (!s || !s.unitId) { return; }
    let unit = state.units.find(function (u) { return u.unit === s.unitId; });
    if (!unit) {
        unit = normalizeUnit({ unit: s.unitId, agency: 'police', type: 'PATROL', status: 'AVAILABLE', event: '—', location: '', time: clockOf(), name: s.name || '', rank: s.rank || '', badge: s.badge || '' }, state.units.length);
        state.units.push(unit);
        const all = readJson(UNITS_KEY, []);
        (Array.isArray(all) ? all : []).push(unit);
        writeJson(UNITS_KEY, all);
        state.lastRawUnits = localStorage.getItem(UNITS_KEY) || '';
    } else {
        let changed = false;
        if (s.name && unit.name !== s.name) { unit.name = s.name; changed = true; }
        if (s.rank && unit.rank !== s.rank) { unit.rank = s.rank; changed = true; }
        if (s.badge && unit.badge !== s.badge) { unit.badge = s.badge; changed = true; }
        if (changed) { saveUnits(); }
    }
}

function logTx(text) {
    state.txlog.unshift({ time: clockOf(), text: text });
    if (state.txlog.length > 300) { state.txlog.length = 300; }
    writeJson(TXLOG_KEY, state.txlog);
    if (state.section === 'log') { renderView(); }
}

/* ============================================================
   业务辅助
   ============================================================ */
function myUnit() { return state.units.find(function (u) { return u.unit === state.unitId; }) || null; }
function activeCall() {
    const u = myUnit();
    if (!u || !u.event || u.event === '—') { return null; }
    return state.events.find(function (e) { return e.number === u.event; }) || null;
}
function selectedCall() { return state.events.find(function (e) { return e.id === state.selectedCallId; }) || null; }
function openCalls() { return state.events.filter(function (e) { return String(e.status || '').toUpperCase() !== 'CLOSED'; }); }
function unitsOnEvent(ev) { return ev ? state.units.filter(function (u) { return u.event && u.event === ev.number; }) : []; }

function prioOf(ev) {
    const p = String((ev && ev.priority) || 'P3').toUpperCase();
    if (p === 'ALERT' || p === 'P1' || p === '1') { return '1'; }
    if (p === 'P2' || p === '2') { return '2'; }
    return '3';
}
function ageStr(ev) {
    const total = Math.max(0, Math.floor((Date.now() - (ev.createdAt || Date.now())) / 1000));
    const h = Math.floor(total / 3600);
    return (h ? h + ':' : '') + pad(Math.floor((total % 3600) / 60)) + ':' + pad(total % 60);
}
function callType(ev) { return String(ev.title || ev.type || 'INCIDENT').toUpperCase(); }
function callAddr(ev) {
    const parts = [ev.location, ev.cross].filter(Boolean).join(' / ');
    return (parts || '—') + (ev.postal ? ' · ' + ev.postal : '');
}
function callStatusText(ev) {
    const s = String(ev.status || 'PENDING').toUpperCase();
    if (s === 'CLOSED') { return { label: 'Closed', cls: '' }; }
    if (s === 'ON HOLD') { return { label: 'On hold', cls: 'is-amber' }; }
    const us = unitsOnEvent(ev);
    if (!us.length) { return { label: s === 'ACTIVE' ? 'Active' : 'Pending', cls: s === 'ACTIVE' ? 'is-blue' : '' }; }
    if (us.some(function (u) { return /ON SCENE/i.test(String(u.status || '')); })) { return { label: 'On scene', cls: 'is-green' }; }
    return { label: 'Active', cls: 'is-blue' };
}

const STATUS_META = {
    'AVAILABLE': { label: 'Available', short: 'AVAIL', cls: 'is-avail', navCls: 'is-avail' },
    'EN ROUTE': { label: 'En route', short: 'ENRT', cls: 'is-amber', navCls: 'is-amber' },
    'ON SCENE': { label: 'On scene', short: 'ON SCENE', cls: 'is-amber', navCls: 'is-amber' },
    'STAGING': { label: 'Staging', short: 'STAGE', cls: 'is-amber', navCls: 'is-amber' },
    'OUT OF SERVICE': { label: 'Out of service', short: 'OOS', cls: 'is-red', navCls: 'is-red' },
    'PANIC': { label: 'PANIC', short: 'PANIC', cls: 'is-red', navCls: 'is-red' }
};
function statusMeta(status) {
    const s = String(status || '').toUpperCase();
    return STATUS_META[s] || { label: s || 'Unknown', short: s || '—', cls: '', navCls: '' };
}
function agencyCode(u) {
    const a = String((u && u.agency) || 'police').toLowerCase();
    if (a === 'fire') { return 'SAFD'; }
    if (a === 'ems') { return 'LSEMS'; }
    if (a === 'sheriff') { return 'LSSD'; }
    if (a === 'hp') { return 'SAHP'; }
    if (state.session && state.session.department) { return state.session.department; }
    return 'LSPD';
}
function unitOfficer(u) {
    let name = u.name || ((u.rank || '') + ' ' + (u.badge || '')).trim();
    return name || '—';
}

function parseComments(ev) {
    return String(ev.remarks || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (line) {
        const m = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^:]{1,28}):\s*(.*)$/.exec(line);
        if (m) { return { time: m[1], author: m[2].trim(), text: m[3] }; }
        const t = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/.exec(line);
        if (t) { return { time: t[1], author: 'CAD', text: t[2] }; }
        return { time: clockOf(ev.createdAt), author: 'CAD', text: line };
    });
}
function addComment(ev, author, text) {
    const clean = String(text || '').replace(/\s*\r?\n\s*/g, ' ').trim();
    if (!ev || !clean) { return; }
    ev.remarks = (ev.remarks ? ev.remarks + '\n' : '') + '[' + clockOf() + '] ' + author + ': ' + clean;
}
function actor() { return state.unitId || 'MDT'; }

/* ============================================================
   顶栏 / 导航 / 底栏
   ============================================================ */
const SECTION_TITLES = { calls: 'Calls', units: 'Units', history: 'Call History', map: 'Map', records: 'Records', reports: 'Reports', alerts: 'Alerts', messages: 'Messages', laws: 'Laws', log: 'Log' };

const MENU_DEFS = {
    file: [
        { label: 'Sign in / My unit…', act: 'login' },
        { label: 'Sign out', act: 'logout' },
        { sep: true },
        { label: 'Refresh live data', act: 'refresh' },
        { sep: true },
        { label: 'Exit to hub', act: 'hub' }
    ],
    view: [
        { label: 'Calls', act: 'go:calls' },
        { label: 'Units', act: 'go:units' },
        { label: 'Call History', act: 'go:history' },
        { label: 'Map', act: 'go:map' },
        { sep: true },
        { label: 'Records', act: 'go:records' },
        { label: 'Reports', act: 'go:reports' },
        { label: 'Alerts', act: 'go:alerts' },
        { label: 'Messages', act: 'go:messages' },
        { label: 'Laws', act: 'go:laws' },
        { label: 'Log', act: 'go:log' }
    ],
    records: [
        { label: 'Person check…', act: 'rec:person' },
        { label: 'Vehicle check…', act: 'rec:vehicle' },
        { label: 'Traffic stop…', act: 'rec:trs' },
        { sep: true },
        { label: 'Recent returns', act: 'rec:recent' }
    ],
    tools: [
        { label: 'New call…', act: 'newcall' },
        { label: 'Edit call…', act: 'editcall' },
        { label: 'Generate case number', act: 'casenum' },
        { label: 'Raise PANIC…', act: 'panic' },
        { sep: true },
        { label: 'Display my call', act: 'mycall' },
        { label: 'Clear my unit (10-8)', act: 'clear' }
    ],
    help: [
        { label: 'About T3-CAD MDT…', act: 'about' }
    ]
};

const NAV = [
    { id: 'calls', label: 'Calls', icon: 'calls' },
    { id: 'units', label: 'Units', icon: 'units' },
    { id: 'history', label: 'History', icon: 'history' },
    { id: 'map', label: 'Map', icon: 'map' },
    { id: 'records', label: 'Records', icon: 'records' },
    { id: 'reports', label: 'Reports', icon: 'reports' },
    { id: 'alerts', label: 'Alerts', icon: 'alerts' },
    { id: 'messages', label: 'Msgs', icon: 'messages' },
    { id: 'laws', label: 'Laws', icon: 'laws' },
    { id: 'log', label: 'Log', icon: 'log' }
];

function renderNav() {
    const openCount = openCalls().length;
    $('navBar').innerHTML = NAV.map(function (n) {
        let badge = '';
        if (n.id === 'calls' && openCount) { badge = '<span class="md-nav-count">' + openCount + '</span>'; }
        if (n.id === 'messages' && state.inbox.length) { badge = '<span class="md-nav-count is-msg">' + state.inbox.length + '</span>'; }
        return '<button type="button" class="' + (state.section === n.id ? 'is-active' : '') + '" data-nav="' + n.id + '" title="' + n.label + '">'
            + NAV_ICONS[n.icon] + '<span>' + n.label + '</span>' + badge + '</button>';
    }).join('');
    $('navBar').querySelectorAll('[data-nav]').forEach(function (b) {
        b.addEventListener('click', function () {
            state.section = b.dataset.nav;
            if (state.section === 'messages') { state.inbox = readJson(INBOX_KEY, []) || []; }
            renderAll();
        });
    });
}

function renderTop() {
    const u = myUnit();
    const meta = u ? statusMeta(u.status) : null;
    const chip = $('topStatus');
    chip.className = 'md-statuschip' + (meta && meta.navCls ? ' ' + meta.navCls : '');
    chip.querySelector('span').textContent = u ? meta.label : (state.session ? 'Not on duty' : 'Off duty');
    $('topUnit').textContent = state.session ? (state.unitId + ' · ' + state.session.rank + ' ' + state.session.name) : 'Not signed in';
    $('signBtn').textContent = state.session ? 'My unit' : 'Sign in';
    $('panicBtn').classList.toggle('is-on', !!(u && String(u.status).toUpperCase() === 'PANIC'));

    const active = activeCall();
    const mid = $('topCall');
    if (active) {
        mid.innerHTML = '<span>Active call</span><b>' + esc(active.number || '') + '</b><span class="md-sep"></span><span>' + esc(callType(active)) + '</span><span class="md-sep"></span><span>' + esc(evAddrShort(active)) + '</span>';
    } else {
        mid.innerHTML = '<span>No active call</span>';
    }
    $('footCall').textContent = active ? ('Active call ' + (active.number || '') + ' · ' + callType(active)) : 'No active call';
    $('footJur').textContent = (state.session && state.session.department) || 'LSPD';
}

function evAddrShort(ev) { return [ev.location, ev.cross].filter(Boolean).join(' / ') || '—'; }

/* ============================================================
   总渲染
   ============================================================ */
function renderAll() {
    renderNav();
    renderTop();
    const title = 'T3-CAD Mobile Data Terminal — [' + (SECTION_TITLES[state.section] || 'Calls') + ']';
    const winTitle = $('winTitle');
    if (winTitle) { winTitle.textContent = title; }
    document.title = 'T3-CAD MDT — [' + (SECTION_TITLES[state.section] || 'Calls') + ']';
    const isMap = state.section === 'map';
    $('viewRoot').hidden = isMap;
    $('mapView').hidden = !isMap;
    if (isMap) { showMap(); }
    else { renderView(); }
}

function renderView() {
    const root = $('viewRoot');
    if (state.section === 'calls') { renderCallsView(root); }
    else if (state.section === 'units') { renderUnitsView(root); }
    else if (state.section === 'history') { renderHistoryView(root); }
    else if (state.section === 'records') { renderRecordsView(root); }
    else if (state.section === 'reports') { renderReportsView(root); }
    else if (state.section === 'alerts') { renderAlertsView(root); }
    else if (state.section === 'messages') { renderMessagesView(root); }
    else if (state.section === 'laws') { renderLawsView(root); }
    else if (state.section === 'log') { renderLogView(root); }
}

/* ============================================================
   Calls 视图（左列表 + 右详情）
   ============================================================ */
function renderCallsView(root) {
    const calls = openCalls().slice().sort(function (a, b) {
        return (Number(prioOf(a)) - Number(prioOf(b))) || ((b.createdAt || 0) - (a.createdAt || 0));
    });
    const sel = selectedCall();

    const rows = calls.length ? calls.map(function (ev) {
        const p = prioOf(ev);
        const us = unitsOnEvent(ev).map(function (u) { return u.unit; }).join(', ');
        return '<div class="md-callrow' + (sel && sel.id === ev.id ? ' is-selected' : '') + '" data-call="' + esc(ev.id) + '">'
            + '<div>'
            + '<div class="md-callrow-top"><span class="md-callrow-num">' + esc(ev.number || '—') + '</span><span class="md-prio is-' + p + '">P' + p + '</span></div>'
            + '<div class="md-callrow-type">' + esc(callType(ev)) + '</div>'
            + '<div class="md-callrow-addr">' + esc(evAddrShort(ev)) + (ev.postal ? ' · ' + esc(ev.postal) : '') + '</div>'
            + '</div>'
            + '<div class="md-callrow-side">' + esc(ageStr(ev)) + '<br>' + esc(us || 'No units') + '</div>'
            + '</div>';
    }).join('') : '<div class="md-empty"><b>No open calls</b>Create a call to get started.</div>';

    root.innerHTML = '<div class="md-calls">'
        + '<section class="md-card md-list">'
        + '<div class="md-list-head"><h2>Open calls<span class="md-sub">' + calls.length + '</span></h2>'
        + '<button type="button" class="md-btn is-primary is-sm" id="newCallBtn">+ New call</button></div>'
        + '<div class="md-list-body">' + rows + '</div>'
        + '</section>'
        + '<section class="md-card md-detail" id="callDetail">' + detailHtml(sel) + '</section>'
        + '</div>';

    root.querySelectorAll('[data-call]').forEach(function (row) {
        row.addEventListener('click', function () {
            state.selectedCallId = row.dataset.call;
            renderAll();
        });
    });
    $('newCallBtn').addEventListener('click', openNewCallModal);
    bindDetail(root, sel);
}

function detailHtml(ev) {
    if (!ev) {
        return '<div class="md-empty" style="margin:auto"><b>No call selected</b>Select a call from the list to view its details.</div>';
    }
    const p = prioOf(ev);
    const st = callStatusText(ev);
    const u = myUnit();
    const mine = u && u.event === ev.number;
    const units = unitsOnEvent(ev);
    const comments = parseComments(ev);
    const canAct = !!mine;

    const tl = comments.length ? comments.map(function (c) {
        return '<div class="md-tl-item"><div class="md-tl-time">' + esc(c.time) + '</div>'
            + '<div><div class="md-tl-author">' + esc(c.author) + '</div><div class="md-tl-text">' + esc(c.text) + '</div></div></div>';
    }).join('') : '<div class="md-empty" style="padding:14px 0">No comments yet.</div>';

    const person = ev.person;
    const vehicle = ev.vehicle;
    const linked = (person || vehicle)
        ? '<div class="md-linked">'
          + (person ? '<div class="md-linked-card"><h4>' + esc(person.name) + '<em>Person</em></h4><p><b>DL</b> ' + esc(person.dl || '—') + ' · <b>DOB</b> ' + esc(person.dob || '—') + ' · ' + esc(person.sex || '—') + ' / ' + esc(person.race || '—') + '<br><b>Address</b> ' + esc([person.addr, person.city].filter(Boolean).join(', ') || '—') + '</p></div>' : '')
          + (vehicle ? '<div class="md-linked-card"><h4>' + esc(vehicle.plate) + '<em>Vehicle</em></h4><p><b>' + esc([vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ')) + '</b> · ' + esc(vehicle.color || '—') + ' · ' + esc(vehicle.state || 'SAN ANDREAS') + '<br><b>Owner</b> ' + esc(vehicle.owner || '—') + '</p></div>' : '')
          + '</div>'
        : '<p class="md-modal-note" style="margin:0">No person or vehicle attached. Use <b>Records</b> to run a check and attach it to this call.</p>';

    return '<div class="md-detail-scroll">'
        + '<div class="md-detail-head">'
        + '<div class="md-detail-title"><h1>' + esc(ev.number || '—') + '</h1><span class="md-prio is-' + p + '">P' + p + '</span>'
        + '<span class="md-pill ' + st.cls + '">' + esc(st.label) + '</span>'
        + (ev.caseNumber ? '<span class="md-pill is-blue">' + esc(ev.caseNumber) + '</span>' : '') + '</div>'
        + '<div class="md-detail-type">' + esc(callType(ev)) + '</div>'
        + '<div class="md-detail-addr">' + esc(callAddr(ev)) + ' · open ' + esc(ageStr(ev)) + '</div>'
        + (ev.notes ? '<div class="md-detail-note">NOTES: ' + esc(ev.notes) + '</div>' : '')
        + '</div>'
        + '<div class="md-actions">'
        + (mine ? '<button type="button" class="md-btn is-primary" disabled>On this call</button>' : '<button type="button" class="md-btn is-primary" data-dact="assign">Assign self</button>')
        + '<button type="button" class="md-btn" data-dact="enroute"' + (canAct ? '' : ' disabled') + '>En route</button>'
        + '<button type="button" class="md-btn" data-dact="onscene"' + (canAct ? '' : ' disabled') + '>On scene</button>'
        + '<button type="button" class="md-btn" data-dact="clear"' + (canAct ? '' : ' disabled') + '>Clear (10-8)</button>'
        + '<button type="button" class="md-btn" data-dact="dispo">Disposition…</button>'
        + '<button type="button" class="md-btn" data-dact="case">' + (ev.caseNumber ? 'Case #' : 'Generate case #') + '</button>'
        + '<button type="button" class="md-btn" data-dact="edit">Edit…</button>'
        + '<button type="button" class="md-btn is-quiet" data-dact="primary">Make primary unit</button>'
        + '</div>'
        + '<div class="md-facts">'
        + fact('Caller', ev.signature || '—') + fact('Phone', ev.phone || '—') + fact('Cross street', ev.cross || '—') + fact('Postal', ev.postal || '—')
        + fact('Created', (ev.time || clockOf(ev.createdAt)) + ' · ' + dateOf(ev.createdAt)) + fact('Origin', ev.origin || '911 Call')
        + fact('Primary unit', ev.primary || '—') + fact('Units on call', units.map(function (x) { return x.unit; }).join(', ') || '—')
        + '</div>'
        + '<div class="md-section"><div class="md-section-title"><span>Linked records</span><button type="button" class="md-linkbtn" data-dact="openrecords">Open Records</button></div>' + linked + '</div>'
        + '<div class="md-section" style="padding-bottom:14px"><div class="md-section-title"><span>Comments</span><span>' + comments.length + '</span></div><div class="md-timeline">' + tl + '</div></div>'
        + '</div>'
        + '<form class="md-composer" id="commentForm"><input class="md-input" id="commentInput" type="text" maxlength="220" placeholder="Add a comment…" autocomplete="off"><button type="submit" class="md-btn is-primary">Add</button></form>';
}

function fact(label, value) {
    return '<div class="md-fact"><span>' + esc(label) + '</span><b title="' + esc(value) + '">' + esc(value) + '</b></div>';
}

function bindDetail(root, ev) {
    const form = $('commentForm');
    if (form) {
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            const input = $('commentInput');
            const text = input.value.trim();
            if (!text) { toast('Write a comment first', 'alert'); return; }
            addComment(ev, actor(), text);
            saveEvents();
            renderAll();
        });
    }
    root.querySelectorAll('[data-dact]').forEach(function (btn) {
        btn.addEventListener('click', function () { handleDetailAction(btn.dataset.dact, ev); });
    });
}

function handleDetailAction(act, ev) {
    if (!ev) { return; }
    if (act === 'openrecords') { state.section = 'records'; renderAll(); return; }
    if (act === 'assign') { assignSelf(ev); return; }
    if (act === 'primary') { makePrimary(ev); return; }
    if (act === 'dispo') { openDispositionModal(ev); return; }
    if (act === 'case') { generateCaseNumber(ev); return; }
    if (act === 'edit') { openEditCallModal(ev); return; }
    if (act === 'enroute' || act === 'onscene' || act === 'clear') {
        const u = myUnit();
        if (!u || u.event !== ev.number) { toast('Assign yourself to this call first', 'alert'); return; }
        if (act === 'enroute') { setUnitStatus(ev, 'EN ROUTE', '10-76 — RESPONDING'); }
        else if (act === 'onscene') { setUnitStatus(ev, 'ON SCENE', '10-23 — ARRIVED ON SCENE'); }
        else { clearUnit(ev); }
    }
}

function assignSelf(ev) {
    if (!ev) { return; }
    if (!state.session) { openLogin(); toast('Sign in to assign your unit', 'alert'); return; }
    if (String(ev.status || '').toUpperCase() === 'CLOSED') { toast('Call is closed', 'alert'); return; }
    let u = myUnit();
    if (!u) { ensureSessionUnit(); u = myUnit(); }
    if (!u) { return; }
    if (u.event === ev.number) { toast('You are already on this call'); return; }
    if (u.event && u.event !== '—') {
        const old = state.events.find(function (x) { return x.number === u.event; });
        if (old) { addComment(old, 'CAD', 'UNIT ' + u.unit + ' REASSIGNED TO CALL ' + (ev.number || '')); }
    }
    u.event = ev.number;
    u.status = 'EN ROUTE';
    u.location = [ev.location, ev.cross].filter(Boolean).join(', ');
    u.time = clockOf();
    if (String(ev.status || '').toUpperCase() === 'PENDING') { ev.status = 'ACTIVE'; }
    addComment(ev, u.unit, '10-76 — RESPONDING');
    addComment(ev, 'CAD', 'UNIT ATTACHED TO CALL = ' + u.unit);
    saveUnits();
    saveEvents();
    logTx('ASSIGN — ' + u.unit + ' ATTACHED TO CALL ' + (ev.number || ''));
    renderAll();
    toast('Unit ' + u.unit + ' assigned to ' + (ev.number || 'call'));
}

function setUnitStatus(ev, status, note) {
    const u = myUnit();
    if (!u) { return; }
    u.status = status;
    u.time = clockOf();
    if (ev && note) { addComment(ev, u.unit, note); saveEvents(); }
    saveUnits();
    logTx('STATUS — ' + u.unit + ' ' + status);
    renderAll();
    toast(u.unit + ' → ' + statusMeta(status).label);
}

function clearUnit(ev) {
    const u = myUnit();
    if (!u) { return; }
    addComment(ev, u.unit, '10-8 — AVAILABLE / CLEARED');
    const left = state.units.filter(function (x) { return x.event === ev.number && x.unit !== u.unit; });
    if (!left.length) {
        ev.status = 'CLOSED';
        addComment(ev, 'CAD', 'CALL CLOSED — LAST UNIT CLEARED');
    }
    u.event = '—';
    u.status = 'AVAILABLE';
    u.location = '';
    u.time = clockOf();
    saveUnits();
    saveEvents();
    logTx('CLEAR — ' + u.unit + ' 10-8 from ' + (ev.number || ''));
    renderAll();
    toast('Unit ' + u.unit + ' → Available' + (ev.status === 'CLOSED' ? ' · call closed' : ''));
}

function makePrimary(ev) {
    if (!state.session) { openLogin(); toast('Sign in first', 'alert'); return; }
    const u = myUnit();
    if (!u) { return; }
    ev.primary = u.unit;
    addComment(ev, 'CAD', 'PRIMARY UNIT: ' + u.unit);
    saveEvents();
    logTx('PRIMARY — ' + u.unit + ' on ' + (ev.number || ''));
    renderAll();
    toast('Unit ' + u.unit + ' marked primary');
}

/* ============================================================
   Units 视图
   ============================================================ */
function renderUnitsView(root) {
    const units = state.units.slice().sort(function (a, b) { return String(a.unit).localeCompare(String(b.unit)); });
    const opts = ['AVAILABLE', 'EN ROUTE', 'ON SCENE', 'STAGING', 'OUT OF SERVICE'];
    const rows = units.length ? units.map(function (u) {
        const meta = statusMeta(u.status);
        const mine = u.unit === state.unitId;
        const sel = opts.map(function (o) { return '<option value="' + o + '"' + (o === String(u.status || '').toUpperCase() ? ' selected' : '') + '>' + statusMeta(o).label + '</option>'; }).join('');
        return '<tr' + (mine ? ' class="is-me"' : '') + '>'
            + '<td class="is-mono is-strong">' + esc(u.unit) + '</td>'
            + '<td>' + esc(unitOfficer(u)) + '</td>'
            + '<td><select class="md-statusel ' + meta.cls + '" data-unit-status="' + esc(u.unit) + '" aria-label="Status for ' + esc(u.unit) + '">' + sel + '</select></td>'
            + '<td class="is-mono">' + esc(u.event !== '—' ? u.event : '—') + '</td>'
            + '<td class="is-muted">' + esc(agencyCode(u)) + '</td>'
            + '<td class="is-trunc">' + esc(u.location || '—') + '</td>'
            + '<td class="is-mono is-muted">' + esc(u.time || '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="7" class="md-empty">No units on shift.</td></tr>';
    root.innerHTML = '<div class="md-ulist-head"><div><h2>Units</h2><p>' + units.length + ' on shift · ' + units.filter(function (u) { return String(u.status).toUpperCase() === 'AVAILABLE'; }).length + ' available</p></div></div>'
        + '<section class="md-card"><table class="md-table"><thead><tr><th>Unit</th><th>Officer</th><th>Status</th><th>Call</th><th>Agency</th><th>Location</th><th>Since</th></tr></thead><tbody>' + rows + '</tbody></table></section>';
    root.querySelectorAll('[data-unit-status]').forEach(function (sel) {
        sel.addEventListener('change', function () {
            const uid = sel.dataset.unitStatus;
            const u = state.units.find(function (x) { return x.unit === uid; });
            if (!u) { return; }
            const prev = u.status;
            u.status = sel.value;
            u.time = clockOf();
            if (u.unit === state.unitId) {
                if (sel.value === 'AVAILABLE' && u.event !== '—') {
                    const ev = state.events.find(function (e) { return e.number === u.event; });
                    if (ev) { addComment(ev, u.unit, '10-8 — AVAILABLE / CLEARED'); saveEvents(); }
                    u.event = '—';
                    u.location = '';
                }
                logTx('STATUS — ' + u.unit + ' ' + sel.value);
            }
            saveUnits();
            renderAll();
            toast(uid + ' → ' + statusMeta(sel.value).label + (prev ? '' : ''));
        });
    });
}

/* ============================================================
   Records 视图
   ============================================================ */
function renderRecordsView(root) {
    const tab = state.recordTab;
    const seg = [['person', 'Person'], ['vehicle', 'Vehicle'], ['trs', 'Traffic Stop'], ['recent', 'Recent']]
        .map(function (t) { return '<button type="button" class="' + (tab === t[0] ? 'is-active' : '') + '" data-rtab="' + t[0] + '">' + t[1] + '</button>'; }).join('');

    let formHtml = '';
    if (tab === 'person') {
        formHtml = '<form class="md-form-row" id="recForm">'
            + '<label class="md-field"><span>Driver license</span><input class="md-input" id="recDl" type="text" placeholder="e.g. M582109881457" autocomplete="off"></label>'
            + '<label class="md-field"><span>Last name</span><input class="md-input" id="recLast" type="text" placeholder="Last" autocomplete="off"></label>'
            + '<label class="md-field"><span>First name</span><input class="md-input" id="recFirst" type="text" placeholder="First" autocomplete="off"></label>'
            + '<label class="md-field"><span>DOB</span><input class="md-input" id="recDob" type="text" placeholder="MM/DD/YYYY" maxlength="10" autocomplete="off"></label>'
            + '<button type="submit" class="md-btn is-primary">Run check</button></form>';
    } else if (tab === 'vehicle') {
        formHtml = '<form class="md-form-row" id="recForm">'
            + '<label class="md-field" style="flex:1 1 220px"><span>License plate</span><input class="md-input" id="recPlate" type="text" placeholder="e.g. 46ABC123" maxlength="12" autocomplete="off" required></label>'
            + '<button type="submit" class="md-btn is-primary">Run check</button></form>';
    } else if (tab === 'trs') {
        formHtml = '<form class="md-form-row" id="recForm">'
            + '<label class="md-field"><span>Plate</span><input class="md-input" id="trsPlate" type="text" placeholder="ABC123" maxlength="12" autocomplete="off" required></label>'
            + '<label class="md-field"><span>State</span><select class="md-select" id="trsState"><option>California</option><option>San Andreas</option><option>Nevada</option><option>Oregon</option><option>Arizona</option></select></label>'
            + '<label class="md-field" style="flex:2 1 260px"><span>Location / note</span><input class="md-input" id="trsLoc" type="text" placeholder="Street, postal or @place" autocomplete="off"></label>'
            + '<button type="submit" class="md-btn is-primary">Submit stop</button></form>';
    }

    let resultHtml = '';
    if (tab === 'recent') {
        const list = state.qreturns.slice(0, 14);
        resultHtml = list.length ? list.map(function (r) {
            return '<div class="md-return-row' + (state.recordResult && state.recordResult.id === r.id ? ' is-selected' : '') + '" data-ret="' + esc(r.id) + '">'
                + '<span class="md-src">' + esc(r.source || 'Q') + '</span><b>' + esc(r.subject) + '</b><span>' + esc(r.time) + '</span></div>';
        }).join('') : '<div class="md-empty"><b>No recent returns</b>Run a person or vehicle check to see it here.</div>';
        if (state.recordResult && state.recordResult.id) { resultHtml += resultBox(state.recordResult); }
        root.innerHTML = '<div class="md-record"><div class="md-seg">' + seg + '</div>'
            + '<section class="md-card"><div class="md-card-head"><h2>Recent returns</h2><span class="md-sub">' + state.qreturns.length + ' this session</span></div><div class="md-returns">' + resultHtml + '</div></section></div>';
    } else {
        const res = state.recordResult;
        resultHtml = res ? resultBox(res) : '<div class="md-empty" style="padding:16px 0">Run a check to see results here.</div>';
        root.innerHTML = '<div class="md-record"><div class="md-seg">' + seg + '</div>'
            + '<section class="md-card"><div class="md-card-body">' + formHtml + '</div></section>'
            + '<section class="md-card" id="recResult">' + resultHtml + '</section></div>';
    }

    root.querySelectorAll('[data-rtab]').forEach(function (b) {
        b.addEventListener('click', function () { state.recordTab = b.dataset.rtab; state.recordResult = null; renderAll(); });
    });
    const form = $('recForm');
    if (form) {
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            if (tab === 'person') { runPersonCheck(); }
            else if (tab === 'vehicle') { runPlateCheck(); }
            else if (tab === 'trs') { submitTrs(); }
        });
    }
    root.querySelectorAll('[data-ret]').forEach(function (row) {
        row.addEventListener('click', function () {
            const r = state.qreturns.find(function (x) { return x.id === row.dataset.ret; });
            if (!r) { return; }
            state.recordResult = Object.assign({ id: r.id }, r.data || { type: 'text', body: r.detail });
            renderAll();
        });
    });
    bindResultActions(root);
}

function resultBox(res) {
    const canAttach = res.type === 'person' || res.type === 'vehicle';
    let body = '';
    if (res.type === 'person') {
        const p = res.person;
        body = '<div class="md-result">'
            + fact('Name', p.name) + fact('Driver license', p.dl || '—') + fact('Date of birth', p.dob || '—')
            + fact('Sex / Race', (p.sex || '—') + ' / ' + (p.race || '—')) + fact('Height / Weight', (p.h || '—') + ' / ' + (p.w || '—')) + fact('Hair / Eyes', (p.hair || '—') + ' / ' + (p.eyes || '—'))
            + fact('Address', [p.addr, p.city, p.county].filter(Boolean).join(', ') || '—') + fact('Flags', (p.flags || []).join(', ') || 'None')
            + '</div>';
    } else if (res.type === 'vehicle') {
        const v = res.vehicle;
        body = '<div class="md-result">'
            + fact('Plate', v.plate) + fact('State', v.state || 'SAN ANDREAS') + fact('Vehicle', [v.year, v.make, v.model].filter(Boolean).join(' '))
            + fact('Color', v.color || '—') + fact('Registered owner', v.owner || '—') + fact('Insurance', v.insurance || '—')
            + fact('Registration', v.reg || 'VALID') + fact('Flags', (v.flags || []).join(', ') || 'None')
            + '</div>';
    } else {
        body = '<div class="md-record-body">' + esc(res.body || '') + '</div>';
    }
    return '<div class="md-card-head"><div><h2>' + esc(res.title || (res.person && res.person.name) || (res.vehicle && res.vehicle.plate) || 'Result') + '</h2>'
        + '<span class="md-sub">' + (res.type === 'person' ? 'Driver record' : res.type === 'vehicle' ? 'Vehicle registration' : 'Query result') + '</span></div>'
        + (canAttach ? '<div style="display:flex;gap:6px"><button type="button" class="md-btn is-primary is-sm" data-res-attach>Attach to call</button></div>' : '')
        + '</div>'
        + '<div class="md-card-body">' + body + '</div>';
}

function bindResultActions(root) {
    const btn = root.querySelector('[data-res-attach]');
    if (!btn) { return; }
    btn.addEventListener('click', function () {
        const ev = selectedCall() || activeCall();
        if (!ev) { toast('Select a call in Calls first', 'alert'); return; }
        if (String(ev.status || '').toUpperCase() === 'CLOSED') { toast('Call is closed', 'alert'); return; }
        const res = state.recordResult;
        if (!res) { return; }
        if (res.type === 'person') {
            ev.person = Object.assign({}, res.person);
            addComment(ev, actor(), 'PERSON ATTACHED: ' + String(res.person.name || '').toUpperCase());
            saveEvents();
            logTx('RECORD — person ' + res.person.name + ' attached to ' + (ev.number || ''));
            state.section = 'calls';
            renderAll();
            toast('Person attached to call ' + (ev.number || ''));
        } else if (res.type === 'vehicle') {
            ev.vehicle = Object.assign({}, res.vehicle);
            addComment(ev, actor(), 'VEHICLE ATTACHED: ' + String(res.vehicle.plate || '').toUpperCase());
            saveEvents();
            logTx('RECORD — vehicle ' + res.vehicle.plate + ' attached to ' + (ev.number || ''));
            state.section = 'calls';
            renderAll();
            toast('Vehicle attached to call ' + (ev.number || ''));
        }
    });
}

function buildPerson(name, dl, dob) {
    const clean = String(name || '').trim().replace(/,/g, ' ');
    const found = PEOPLE.find(function (p) {
        if (dl && p.dl.toUpperCase() === dl.toUpperCase()) { return true; }
        const n = clean.toLowerCase();
        if (!n) { return false; }
        const parts = p.name.toLowerCase().split(' ');
        return p.name.toLowerCase() === n || p.name.toLowerCase().indexOf(n) >= 0 || (n.split(' ').slice(-1)[0] === parts.slice(-1)[0] && n.split(' ')[0] === parts[0]);
    });
    const base = found || PEOPLE[Math.floor(hash01((dl || clean) + ':p') * PEOPLE.length)];
    const h = hash01((dl || clean) + ':flags');
    const flags = [];
    if (h > 0.82) { flags.push('WANTED — ' + (h > 0.92 ? 'FELONY WARRANT' : 'MISDEMEANOR WARRANT')); }
    if (h > 0.64 && h <= 0.82) { flags.push('DL SUSPENDED'); }
    return {
        name: found ? found.name : (clean || 'Unknown Subject'),
        dl: dl || base.dl, dob: dob || base.dob, sex: base.sex, race: base.race, h: base.h, w: base.w,
        hair: base.hair, eyes: base.eyes, addr: base.addr, city: base.city, county: base.county, flags: flags
    };
}

function buildVehicle(plate, stateName) {
    const h = hash01(plate + ':veh');
    const owner = PEOPLE[Math.floor(hash01(plate + ':owner') * PEOPLE.length)];
    const flags = [];
    if (h > 0.86) { flags.push('STOLEN'); }
    if (h > 0.68) { flags.push('REG EXPIRED'); }
    return {
        plate: plate, state: stateName || 'SAN ANDREAS',
        make: VEH.makes[Math.floor(h * VEH.makes.length)],
        model: VEH.models[Math.floor(hash01(plate + ':m') * VEH.models.length)],
        color: VEH.colors[Math.floor(hash01(plate + ':c') * VEH.colors.length)],
        year: String(2004 + Math.floor(hash01(plate + ':y') * 20)),
        owner: owner.name,
        insurance: flags.indexOf('STOLEN') >= 0 ? 'LAPSED' : 'Valid',
        reg: flags.indexOf('STOLEN') >= 0 ? 'SUSPENDED' : 'VALID',
        flags: flags
    };
}

function pushReturn(res) {
    const subject = res.type === 'person' ? ('DL ' + (res.person.dl || res.person.name)) : res.type === 'vehicle' ? res.vehicle.plate : (res.subject || 'Query');
    const item = {
        id: 'r' + Date.now() + Math.floor(Math.random() * 99),
        source: res.type === 'vehicle' ? 'DMV' : 'NCIC',
        subject: subject,
        time: clockOf(),
        detail: res.type === 'person' ? JSON.stringify(res.person) : res.type === 'vehicle' ? JSON.stringify(res.vehicle) : (res.body || ''),
        data: res
    };
    state.qreturns.unshift(item);
    if (state.qreturns.length > 60) { state.qreturns.length = 60; }
    writeJson(QRETURNS_KEY, state.qreturns);
    state.recordResult = Object.assign({ id: item.id }, res);
}

function runPersonCheck() {
    const dl = $('recDl').value.trim().toUpperCase();
    const last = $('recLast').value.trim();
    const first = $('recFirst').value.trim();
    const dob = $('recDob').value.trim();
    if (!dl && !last && !first) { toast('Enter a driver license or name', 'alert'); $('recDl').focus(); return; }
    const p = buildPerson([first, last].filter(Boolean).join(' '), dl, dob);
    pushReturn({ type: 'person', person: p, title: p.name });
    logTx('QUERY — person ' + p.name);
    renderAll();
}

function runPlateCheck() {
    const plate = $('recPlate').value.trim().toUpperCase();
    if (!plate) { toast('Enter a license plate', 'alert'); return; }
    const v = buildVehicle(plate, 'SAN ANDREAS');
    pushReturn({ type: 'vehicle', vehicle: v, title: plate });
    logTx('QUERY — vehicle ' + plate);
    renderAll();
}

function submitTrs() {
    const plate = $('trsPlate').value.trim().toUpperCase();
    if (!plate) { toast('Enter the plate', 'alert'); return; }
    const st = $('trsState').value;
    const loc = $('trsLoc').value.trim();
    const v = buildVehicle(plate, st.toUpperCase());
    const ev = selectedCall() || activeCall();
    if (ev) {
        ev.vehicle = v;
        addComment(ev, actor(), 'TRS — TRAFFIC STOP ' + plate + ' [' + st + ']' + (loc ? ' · ' + loc : ''));
        saveEvents();
    }
    pushReturn({ type: 'vehicle', vehicle: v, title: plate });
    logTx('TRS — ' + plate + ' [' + st + ']' + (loc ? ' @ ' + loc : ''));
    toast('Traffic stop submitted' + (ev ? ' on ' + (ev.number || 'call') : ''));
    renderAll();
}

/* ============================================================
   History / Messages 视图
   ============================================================ */
function renderHistoryView(root) {
    const all = state.events.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    const rows = all.length ? all.map(function (ev) {
        const st = callStatusText(ev);
        const units = unitsOnEvent(ev).map(function (u) { return u.unit; }).join(', ');
        return '<tr data-hist="' + esc(ev.id) + '" style="cursor:pointer">'
            + '<td class="is-mono is-strong">' + esc(ev.number || '—') + '</td>'
            + '<td>' + esc(callType(ev)) + '</td>'
            + '<td class="is-trunc">' + esc(callAddr(ev)) + '</td>'
            + '<td><span class="md-prio is-' + prioOf(ev) + '">P' + prioOf(ev) + '</span></td>'
            + '<td><span class="md-pill ' + st.cls + '">' + esc(st.label) + '</span></td>'
            + '<td class="is-muted">' + esc(units || '—') + '</td>'
            + '<td class="is-mono is-muted">' + esc(ev.caseNumber || '—') + '</td>'
            + '<td class="is-mono is-muted">' + esc((ev.time || clockOf(ev.createdAt)) + ' ' + dateOf(ev.createdAt)) + '</td></tr>';
    }).join('') : '<tr><td colspan="8" class="md-empty">No calls recorded.</td></tr>';
    const closed = all.filter(function (e) { return String(e.status || '').toUpperCase() === 'CLOSED'; }).length;
    root.innerHTML = '<div class="md-ulist-head"><div><h2>Call History</h2><p>' + all.length + ' calls · ' + closed + ' closed · click a row to open the call</p></div></div>'
        + '<section class="md-card"><table class="md-table"><thead><tr><th>Call#</th><th>Nature</th><th>Location</th><th>Pr.</th><th>Status</th><th>Units</th><th>Case #</th><th>Created</th></tr></thead><tbody>' + rows + '</tbody></table></section>';
    root.querySelectorAll('[data-hist]').forEach(function (row) {
        row.addEventListener('click', function () {
            state.selectedCallId = row.dataset.hist;
            state.section = 'calls';
            renderAll();
        });
    });
}

function renderMessagesView(root) {
    state.inbox = readJson(INBOX_KEY, []) || [];
    const inbox = state.inbox;
    if (state.msgSel && !inbox.some(function (m) { return m.id === state.msgSel; })) { state.msgSel = ''; }
    const sel = inbox.find(function (m) { return m.id === state.msgSel; }) || null;
    const rows = inbox.length ? inbox.map(function (m) {
        return '<div class="md-return-row' + (m.id === state.msgSel ? ' is-selected' : '') + '" data-msg="' + esc(m.id) + '">'
            + '<span class="md-src">' + esc(String(m.from || 'CAD').split('·')[0].trim().slice(0, 12)) + '</span>'
            + '<b>' + esc(m.subject || '(no subject)') + '</b>'
            + '<em>' + esc(m.received || '') + '</em></div>';
    }).join('') : '<div class="md-empty"><b>Inbox empty</b>Messages sent from Dispatch appear here.</div>';
    const reader = sel
        ? '<div class="md-card-head"><div><h2>' + esc(sel.subject || '(no subject)') + '</h2><span class="md-sub">From ' + esc(sel.from || 'CAD') + ' · ' + esc(sel.received || '') + '</span></div>'
          + '<button type="button" class="md-linkbtn is-danger" data-msg-del="' + esc(sel.id) + '">Dismiss</button></div>'
          + '<div class="md-admin-msg"><p class="md-modal-note">' + esc(sel.subject || '') + '</p></div>'
        : '<div class="md-empty"><b>No message selected</b>Select a message to read it.</div>';
    root.innerHTML = '<div class="md-record" style="max-width:1000px">'
        + '<div class="md-ulist-head"><div><h2>Messages</h2><p>' + inbox.length + ' in inbox · shared with Dispatch and other MDTs</p></div>'
        + '<button type="button" class="md-btn is-primary is-sm" id="msgNewBtn">+ New message</button></div>'
        + '<div class="md-split">'
        + '<section class="md-card md-split-list"><div class="md-returns">' + rows + '</div></section>'
        + '<section class="md-card md-split-main" id="msgReader">' + reader + '</section>'
        + '</div>'
        + '<section class="md-card" id="msgComposer" hidden>'
        + '<div class="md-card-head"><h2>New message</h2><span class="md-sub" id="msgFromLbl">From ' + esc('UNIT ' + (state.unitId || 'MDT')) + '</span></div>'
        + '<form class="md-form-row" id="msgForm" style="flex-wrap:wrap">'
        + '<label class="md-field" style="flex:0 0 110px"><span>To</span><input class="md-input" id="msgTo" type="text" value="CAD" maxlength="24" autocomplete="off"></label>'
        + '<label class="md-field" style="flex:1 1 200px"><span>Subject</span><input class="md-input" id="msgSubject" type="text" maxlength="60" placeholder="Subject" autocomplete="off" required></label>'
        + '<label class="md-field" style="flex:2 1 280px"><span>Message</span><input class="md-input" id="msgBody" type="text" maxlength="160" placeholder="Message" autocomplete="off"></label>'
        + '<button type="submit" class="md-btn is-primary">Send</button>'
        + '</form></section>'
        + '</div>';
    root.querySelectorAll('[data-msg]').forEach(function (row) {
        row.addEventListener('click', function () { state.msgSel = row.dataset.msg; renderAll(); });
    });
    root.querySelectorAll('[data-msg-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            state.inbox = state.inbox.filter(function (m) { return m.id !== btn.dataset.msgDel; });
            writeJson(INBOX_KEY, state.inbox);
            state.msgSel = '';
            toast('Message dismissed');
            renderAll();
        });
    });
    $('msgNewBtn').addEventListener('click', function () {
        $('msgComposer').hidden = false;
        $('msgFromLbl').textContent = 'From ' + 'UNIT ' + (state.unitId || 'MDT');
        $('msgSubject').focus();
    });
    $('msgForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const subject = $('msgSubject').value.trim();
        if (!subject) { toast('Subject is required', 'alert'); return; }
        const body = $('msgBody').value.trim();
        const to = $('msgTo').value.trim() || 'CAD';
        const list = readJson(INBOX_KEY, []) || [];
        const item = {
            id: 'm' + Date.now(),
            from: 'UNIT ' + (state.unitId || 'MDT') + (state.session ? ' · ' + state.session.name : ''),
            subject: subject + (body ? ' — ' + body : ''),
            received: dateOf() + ', ' + clockOf()
        };
        list.unshift(item);
        writeJson(INBOX_KEY, list);
        state.inbox = list;
        logTx('MESSAGE → ' + to + ' · ' + subject + (body ? ' — ' + body : ''));
        toast('Message sent to ' + to);
        renderAll();
    });
}

/* ============================================================
   Reports 视图
   ============================================================ */
function renderReportsView(root) {
    const ev = selectedCall() || activeCall();
    const cards = REPORTS.map(function (f) {
        return '<button type="button" class="md-formcard" data-report="' + f.id + '"><b>' + esc(f.title) + '</b><span>' + esc(f.desc) + '</span></button>';
    }).join('');
    const list = state.reports.slice(0, 30);
    const rows = list.length ? list.map(function (r) {
        return '<tr data-rpt="' + esc(r.id) + '" style="cursor:pointer">'
            + '<td class="is-mono is-strong">' + esc(r.number) + '</td>'
            + '<td>' + esc(r.type) + '</td>'
            + '<td class="is-mono">' + esc(r.callNumber || '—') + '</td>'
            + '<td class="is-muted">' + esc(r.by || '—') + '</td>'
            + '<td class="is-mono is-muted">' + esc(r.time) + '</td>'
            + '<td class="is-trunc is-muted">' + esc(r.summary.length > 90 ? r.summary.slice(0, 90) + '…' : r.summary) + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="md-empty">No reports filed yet — pick a form above.</td></tr>';
    root.innerHTML = '<div class="md-record" style="max-width:1040px">'
        + '<div class="md-ulist-head"><div><h2>Reports</h2><p>' + (ev ? 'Filing on call ' + esc(ev.number) + ' · ' + esc(callType(ev)) : 'No call selected — reports are filed to the log') + '</p></div></div>'
        + '<div class="md-grid-cards">' + cards + '</div>'
        + '<div class="md-ulist-head" style="margin-top:6px"><div><h2 style="font-size:11.5px">Recent reports</h2></div></div>'
        + '<section class="md-card"><table class="md-table"><thead><tr><th>Report #</th><th>Type</th><th>Call#</th><th>Filed by</th><th>Time</th><th>Summary</th></tr></thead><tbody>' + rows + '</tbody></table></section>'
        + '</div>';
    root.querySelectorAll('[data-report]').forEach(function (b) {
        b.addEventListener('click', function () { openReportForm(b.dataset.report); });
    });
    root.querySelectorAll('[data-rpt]').forEach(function (row) {
        row.addEventListener('click', function () {
            const r = state.reports.find(function (x) { return x.id === row.dataset.rpt; });
            if (r) { openReportDetail(r); }
        });
    });
}

function nextReportNumber() {
    let max = 0;
    state.reports.forEach(function (r) {
        const m = /(\d+)/.exec(String(r.number || ''));
        if (m) { max = Math.max(max, Number(m[1])); }
    });
    return 'RPT-' + String(max + 1).padStart(4, '0');
}

function openReportDetail(r) {
    const lines = (r.fields || []).map(function (f) {
        return '<div class="md-fact"><span>' + esc(f.label) + '</span><b>' + esc(f.value || '—') + '</b></div>';
    }).join('');
    openModal(r.number + ' — ' + r.type,
        '<div class="md-fact" style="padding:4px 6px"><span>Call / filed by</span><b>' + esc((r.callNumber || '—') + ' · ' + (r.by || '—') + ' · ' + r.time) + '</b></div>'
        + '<div class="md-result" style="margin-top:6px">' + lines + '</div>'
        + '<div class="md-modal-foot"><button type="button" class="md-btn" id="rptClose">Close</button></div>', { wide: true });
    $('rptClose').addEventListener('click', closeModal);
}

function openReportForm(id) {
    const def = REPORTS.find(function (f) { return f.id === id; });
    if (!def) { return; }
    const ev = selectedCall() || activeCall();
    openModal(def.title,
        '<form id="reportForm">'
        + (ev ? '<p class="md-modal-note">Filing on call <b>' + esc(ev.number) + '</b> · ' + esc(callType(ev)) + '</p>' : '')
        + def.fields.map(function (f) {
            if (f.type === 'select') {
                return '<label class="md-field"><span>' + esc(f.label) + '</span><select class="md-select" id="rf_' + f.key + '">' + f.options.map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select></label>';
            }
            if (f.type === 'textarea') {
                return '<label class="md-field"><span>' + esc(f.label) + '</span><textarea class="md-textarea" id="rf_' + f.key + '" placeholder="' + esc(f.placeholder || '') + '"></textarea></label>';
            }
            return '<label class="md-field"><span>' + esc(f.label) + '</span><input class="md-input" id="rf_' + f.key + '" type="text" placeholder="' + esc(f.placeholder || '') + '"></label>';
        }).join('')
        + '<div class="md-modal-foot"><button type="button" class="md-btn" id="rfCancel">Cancel</button><button type="submit" class="md-btn is-primary">Submit report</button></div></form>', { wide: true });
    $('rfCancel').addEventListener('click', closeModal);
    $('reportForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const fields = def.fields.map(function (f) {
            const el = $('rf_' + f.key);
            return { label: f.label, value: el ? el.value.trim() : '' };
        });
        const summary = def.title.toUpperCase() + ' — ' + fields.filter(function (f) { return f.value; }).map(function (f) { return f.label + ': ' + f.value; }).join(' · ');
        const report = {
            id: 'rp' + Date.now(),
            number: nextReportNumber(),
            type: def.title,
            callNumber: ev ? (ev.number || '') : '',
            by: state.session ? (state.unitId + ' · ' + state.session.rank + ' ' + state.session.name) : actor(),
            time: dateOf() + ' ' + clockOf(),
            summary: summary,
            fields: fields
        };
        state.reports.unshift(report);
        if (state.reports.length > 100) { state.reports.length = 100; }
        writeJson(REPORTS_KEY, state.reports);
        if (ev) { addComment(ev, actor(), summary + ' [' + report.number + ']'); saveEvents(); }
        logTx('REPORT ' + report.number + ' — ' + summary);
        closeModal();
        renderAll();
        toast(def.title + ' ' + report.number + ' submitted' + (ev ? ' on ' + (ev.number || '') : ''));
    });
}

/* ============================================================
   Alerts / Laws / Log
   ============================================================ */
function renderAlertsView(root) {
    const alerts = state.alerts;
    const rows = alerts.length ? alerts.map(function (a, i) {
        return '<div class="md-alert-row">'
            + '<h4>' + esc(a.subject || 'ALERT') + '</h4>'
            + '<div>' + (a.lines || []).map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>'
            + '<div class="md-pill">' + (a.vehicles ? esc(a.vehicles) : '—') + '</div>'
            + '<div class="md-alert-actions"><button type="button" class="md-linkbtn" data-alert-edit="' + i + '">Edit</button><button type="button" class="md-linkbtn is-danger" data-alert-del="' + i + '">Delete</button></div>'
            + '</div>';
    }).join('') : '<div class="md-empty"><b>No active alerts</b>Create a BOLO or warrant alert to share it with Dispatch.</div>';
    root.innerHTML = '<div class="md-record" style="max-width:1080px">'
        + '<div class="md-ulist-head"><div><h2>Alerts</h2><p>' + alerts.length + ' active · shared with Dispatch</p></div><button type="button" class="md-btn is-primary" id="addAlert">+ New alert</button></div>'
        + '<section class="md-card">' + rows + '</section></div>';
    $('addAlert').addEventListener('click', function () { openAlertEditor(-1); });
    root.querySelectorAll('[data-alert-edit]').forEach(function (b) { b.addEventListener('click', function () { openAlertEditor(Number(b.dataset.alertEdit)); }); });
    root.querySelectorAll('[data-alert-del]').forEach(function (b) {
        b.addEventListener('click', function () {
            const i = Number(b.dataset.alertDel);
            if (isNaN(i) || !state.alerts[i]) { return; }
            const removed = state.alerts.splice(i, 1)[0];
            writeJson(ALERTS_KEY, state.alerts);
            logTx('ALERT DELETED — ' + (removed.subject || ''));
            renderAll();
            toast('Alert deleted');
        });
    });
}

function openAlertEditor(index) {
    const editing = index >= 0 ? state.alerts[index] : null;
    const a = editing || { subject: '', lines: [], vehicles: '' };
    openModal(editing ? 'Edit alert' : 'New alert',
        '<form id="alertForm">'
        + '<label class="md-field"><span>Subject</span><input class="md-input" id="alSubject" type="text" maxlength="48" placeholder="ARREST WARRANT / BOLO" required value="' + esc(a.subject) + '"></label>'
        + '<label class="md-field"><span>Alert text (one paragraph per line)</span><textarea class="md-textarea" id="alLines" placeholder="Describe the alert…">' + esc((a.lines || []).join('\n')) + '</textarea></label>'
        + '<label class="md-field"><span>Linked vehicle / plate</span><input class="md-input" id="alVeh" type="text" maxlength="40" placeholder="optional" value="' + esc(a.vehicles || '') + '"></label>'
        + '<div class="md-modal-foot"><button type="button" class="md-btn" id="alCancel">Cancel</button><button type="submit" class="md-btn is-primary">' + (editing ? 'Save changes' : 'Create alert') + '</button></div></form>');
    $('alCancel').addEventListener('click', closeModal);
    $('alSubject').focus();
    $('alertForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const subject = $('alSubject').value.trim();
        const lines = $('alLines').value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
        if (!subject) { toast('Subject is required', 'alert'); return; }
        if (!lines.length) { toast('Enter the alert text', 'alert'); return; }
        if (editing) {
            editing.subject = subject; editing.lines = lines; editing.vehicles = $('alVeh').value.trim();
            logTx('ALERT UPDATED — ' + subject);
        } else {
            state.alerts.unshift({ id: 'a' + Date.now(), subject: subject, lines: lines, civilians: '', vehicles: $('alVeh').value.trim() });
            logTx('ALERT ADDED — ' + subject);
        }
        writeJson(ALERTS_KEY, state.alerts);
        closeModal();
        renderAll();
        toast(editing ? 'Alert updated' : 'Alert created');
    });
}

function renderLawsView(root) {
    const rows = LAWS.map(function (l) {
        return '<tr><td class="is-mono is-strong">' + esc(l.sec) + '</td><td class="is-strong">' + esc(l.title) + '</td><td class="is-muted">' + esc(l.cls) + '</td><td class="is-mono is-muted">' + esc(l.fine) + '</td><td class="md-law-desc">' + esc(l.desc) + '</td></tr>';
    }).join('');
    root.innerHTML = '<div class="md-ulist-head"><div><h2>Laws</h2><p>San Andreas Penal Code — quick reference</p></div></div>'
        + '<section class="md-card"><table class="md-table"><thead><tr><th>Statute</th><th>Offense</th><th>Classification</th><th>Fine code</th><th>Description</th></tr></thead><tbody>' + rows + '</tbody></table></section>';
}

function renderLogView(root) {
    const lines = state.txlog.length ? state.txlog.map(function (l) {
        return '<div class="md-log-line"><time>' + esc(l.time) + '</time><span>' + esc(l.text) + '</span></div>';
    }).join('') : '<div class="md-empty"><b>No activity yet</b>Sign-ins, assignments, records queries and reports are logged here.</div>';
    root.innerHTML = '<div class="md-record" style="max-width:980px"><div class="md-ulist-head"><div><h2>Log</h2><p>MDC transmissions this session</p></div></div>'
        + '<section class="md-card"><div class="md-log">' + lines + '</div></section></div>';
}

/* ============================================================
   地图
   ============================================================ */
function mapPoint(fx, fy) {
    const lng = (1 / 6 + fx * 2 / 3) * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI;
    return { lat: lat, lng: lng };
}
function gameToWorld(x, y) {
    const GEO = { X_SCALE: 1.096731, X_OFF: -6370.4, Y_SCALE: 1.097695, Y_TOP: 12190.45, PAD_X: 2048, MAP_W: 8192, WORLD: 12288 };
    return mapPoint(((Number(x) - GEO.X_OFF) / GEO.X_SCALE - GEO.PAD_X) / GEO.MAP_W, (GEO.Y_TOP - (Number(y) + 5000) / GEO.Y_SCALE) / GEO.WORLD);
}

const MAP_VIEW = {
    tileUrl: '/media/tiles/minimap/{z}/{x}/{y}.png',
    center: mapPoint(0.51, 0.468),
    zoom: 1.48,
    minZoom: 1.2,
    maxZoom: 7,
    minNativeZoom: 3,
    maxNativeZoom: 6,
    tileBounds: { 3: [1, 6, 0, 7], 4: [2, 13, 0, 15], 5: [5, 26, 0, 31], 6: [10, 53, 0, 63] }
};
const STATIONS = [
    { name: 'Mission Row', x: 441, y: -982 }, { name: 'Vespucci', x: -1080, y: -840 }, { name: 'La Mesa', x: 820, y: -1300 },
    { name: 'Vinewood', x: 215, y: -810 }, { name: 'Del Perro', x: -1660, y: -950 }, { name: 'Sandy Shores', x: 1850, y: 3680 }, { name: 'Paleto Bay', x: -450, y: 6000 }
];
const OVERLAYS = [{ id: 'traffic', label: 'Calls' }, { id: 'stations', label: 'Stations' }, { id: 'postals', label: 'Postal codes' }];

function eventPoint(ev) {
    if (!ev) { return null; }
    if (typeof ev.lat === 'number' && typeof ev.lng === 'number') { return { lat: ev.lat, lng: ev.lng }; }
    const seed = String(ev.postal || ev.location || ev.number || 'call');
    return mapPoint(0.30 + hash01(seed + ':x') * 0.10, 0.62 + hash01(seed + ':y') * 0.10);
}
function unitPoint(u, ev) {
    if (typeof u.lat === 'number' && typeof u.lng === 'number') { return { lat: u.lat, lng: u.lng }; }
    const call = eventPoint(ev);
    if (call && ev && u.event === ev.number) {
        return { lat: call.lat + (hash01(u.unit + ':dy') - 0.5) * 0.12, lng: call.lng + (hash01(u.unit + ':dx') - 0.5) * 0.14 };
    }
    const seed = String(u.location || u.unit || 'unit');
    return mapPoint(0.29 + hash01(seed + ':ux') * 0.12, 0.61 + hash01(seed + ':uy') * 0.12);
}

function renderOverlayOptions() {
    $('mapOverlayList').innerHTML = OVERLAYS.map(function (o) {
        return '<label><input type="checkbox" data-overlay="' + o.id + '"' + (state.mapOverlays[o.id] ? ' checked' : '') + '><span>' + esc(o.label) + '</span></label>';
    }).join('');
    $('mapOverlayList').querySelectorAll('[data-overlay]').forEach(function (box) {
        box.addEventListener('change', function () {
            state.mapOverlays[box.dataset.overlay] = box.checked;
            drawMapMarkers(false);
        });
    });
}

function ensureMap() {
    if (state.mapReady) { return; }
    const stage = $('mapStage');
    if (!stage || !stage.clientWidth) { return; }
    try {
        state.map = createTileMap(stage, MAP_VIEW);
        state.mapReady = true;
    } catch (err) {
        console.error('map init failed', err);
        toast('Map could not be initialized', 'alert');
        return;
    }
    renderOverlayOptions();
    drawMapMarkers(true);
}

function showMap() {
    ensureMap();
    if (!state.map) { return; }
    requestAnimationFrame(function () {
        if (!state.map) { return; }
        state.map.resize();
        drawMapMarkers(false);
    });
}

function setMapFoot(text) {
    state.mapFoot = text || '';
    $('mapFoot').textContent = state.mapFoot || 'No location';
}

function drawMapMarkers(recenter) {
    const map = state.map;
    if (!map) { return; }
    map.clearMarkers();
    const ov = state.mapOverlays;
    const sel = selectedCall();
    if (ov.traffic) {
        openCalls().forEach(function (ev) {
            const pt = eventPoint(ev);
            if (!pt) { return; }
            const isSel = sel && sel.id === ev.id;
            map.addMarker({
                lat: pt.lat, lng: pt.lng, className: 'is-call' + (isSel ? ' is-selected' : ''),
                html: '<i></i>' + esc(ev.number || 'CALL'),
                title: [ev.number, callType(ev), ev.location].filter(Boolean).join(' · '),
                onClick: function () {
                    state.selectedCallId = ev.id;
                    setMapFoot([ev.number, ev.location].filter(Boolean).join(' · '));
                    state.section = 'calls';
                    renderAll();
                }
            });
        });
    }
    state.units.forEach(function (u) {
        const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
        const pt = unitPoint(u, ev);
        if (!pt) { return; }
        const mine = u.unit === state.unitId;
        const assigned = !!(u.event && u.event !== '—');
        map.addMarker({
            lat: pt.lat, lng: pt.lng, className: 'is-unit' + (mine ? ' is-me' : '') + (assigned ? ' is-assigned' : ''),
            html: '<i></i>' + esc(u.unit),
            title: u.unit + ' · ' + statusMeta(u.status).label + (u.location ? ' · ' + u.location : ''),
            onClick: function () {
                state.selectedUnit = u.unit;
                if (ev) { state.selectedCallId = ev.id; state.section = 'calls'; renderAll(); }
                else { setMapFoot(u.unit + (u.location ? ' · ' + u.location : '')); }
            }
        });
    });
    if (ov.stations) {
        STATIONS.forEach(function (s) {
            const pt = gameToWorld(s.x, s.y);
            map.addMarker({ lat: pt.lat, lng: pt.lng, className: 'is-station', html: '<i></i>', title: 'Station · ' + s.name, onClick: function () { setMapFoot(s.name + ' Station'); map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.4)); } });
        });
    }
    if (ov.postals) {
        ['9001', '9085', '9108', '9150', '9201', '9301', '9401', '9501', '9601', '9701'].forEach(function (code) {
            const pt = mapPoint(0.31 + hash01('postal:' + code) * 0.10, 0.63 + hash01(code + ':py') * 0.09);
            map.addMarker({ lat: pt.lat, lng: pt.lng, className: 'is-postal', html: esc(code), title: 'Postal ' + code, onClick: function () { setMapFoot('Postal ' + code); map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.4)); } });
        });
    }
    if (recenter) { map.setView(MAP_VIEW.center.lat, MAP_VIEW.center.lng, MAP_VIEW.zoom); }
}

function searchMap() {
    const raw = $('mapSearch').value.trim();
    const q = raw.toLowerCase();
    const map = state.map;
    if (!q) { toast('Search a call, unit, postal or place'); return; }
    const ev = openCalls().find(function (e) { return [e.number, e.location, e.cross, e.postal, e.type, e.title].filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0; });
    if (ev) {
        const pt = eventPoint(ev);
        if (map) { map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.0)); }
        state.selectedCallId = ev.id;
        setMapFoot([ev.number, ev.location].filter(Boolean).join(' · '));
        return;
    }
    const u = state.units.find(function (x) { return [x.unit, x.location, x.name].filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0; });
    if (u) {
        const pt = unitPoint(u, activeCall() || null);
        if (map) { map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.2)); }
        setMapFoot(u.unit + (u.location ? ' · ' + u.location : ''));
        return;
    }
    const st = STATIONS.find(function (s) { return s.name.toLowerCase().indexOf(q) >= 0; });
    if (st) {
        const pt = gameToWorld(st.x, st.y);
        if (map) { map.setView(pt.lat, pt.lng, 5.4); }
        setMapFoot(st.name + ' Station');
        return;
    }
    if (/^\d{3,5}$/.test(q)) {
        const pt = mapPoint(0.31 + hash01('postal:' + q) * 0.10, 0.63 + hash01(q + ':py') * 0.09);
        if (map) { map.setView(pt.lat, pt.lng, 5.4); }
        setMapFoot('Postal ' + q);
        return;
    }
    toast('No location found for "' + raw + '"', 'alert');
}

function locateMyUnit() {
    const map = state.map;
    if (!map) { return; }
    const u = myUnit();
    if (!u) { toast('Sign in and select a unit first', 'alert'); return; }
    const pt = unitPoint(u, activeCall());
    map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.2));
    setMapFoot(u.unit + (u.location ? ' · ' + u.location : ''));
}

/* ============================================================
   弹窗：新建呼叫 / 处置 / PANIC / 登录
   ============================================================ */
function openModal(title, html, opts) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = html;
    $('modalBox').classList.toggle('is-wide', !!(opts && opts.wide));
    $('modalOverlay').hidden = false;
    state.modalOpen = true;
}
function closeModal() { $('modalOverlay').hidden = true; state.modalOpen = false; }

const CALL_TYPES = ['TRAFFIC STOP', 'BURGLARY', 'ROBBERY', 'ASSAULT', 'DISTURBANCE', 'SUSPICIOUS PERSON', 'WELFARE CHECK', 'TRAFFIC COLLISION', 'ALARM', 'SHOTS FIRED', 'PURSUIT', 'DOMESTIC DISPUTE'];

function nextCallNumber() {
    let max = 2600009;
    state.events.forEach(function (e) { const m = /(\d{5,})/.exec(String(e.number || '')); if (m) { max = Math.max(max, Number(m[1])); } });
    return String(max + 1);
}

function openNewCallModal() {
    openModal('New call',
        '<form id="newCallForm">'
        + '<div class="md-field-row"><label class="md-field"><span>Nature</span><select class="md-select" id="ncType">' + CALL_TYPES.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select></label>'
        + '<label class="md-field" style="flex:0 0 150px"><span>Priority</span><select class="md-select" id="ncPrio"><option value="1">P1 — Emergency</option><option value="2" selected>P2 — Urgent</option><option value="3">P3 — Routine</option></select></label></div>'
        + '<label class="md-field"><span>Location</span><input class="md-input" id="ncLocation" type="text" placeholder="Street address" required autocomplete="off"></label>'
        + '<div class="md-field-row"><label class="md-field"><span>Cross street</span><input class="md-input" id="ncCross" type="text" placeholder="optional" autocomplete="off"></label>'
        + '<label class="md-field" style="flex:0 0 120px"><span>Postal</span><input class="md-input" id="ncPostal" type="text" maxlength="6" placeholder="optional"></label></div>'
        + '<div class="md-field-row"><label class="md-field"><span>Caller</span><input class="md-input" id="ncCaller" type="text" placeholder="Caller name"></label>'
        + '<label class="md-field"><span>Phone</span><input class="md-input" id="ncPhone" type="text" placeholder="Callback number"></label></div>'
        + '<label class="md-field"><span>Notes</span><textarea class="md-textarea" id="ncNotes" placeholder="Caller information, hazards, suspect description…"></textarea></label>'
        + '<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;color:var(--ink-2)"><input type="checkbox" id="ncSelf" checked style="accent-color:var(--accent);width:15px;height:15px;margin:0"> Assign my unit (en route)</label>'
        + '<div class="md-modal-foot"><button type="button" class="md-btn" id="ncCancel">Cancel</button><button type="submit" class="md-btn is-primary">Create call</button></div></form>', { wide: true });
    $('ncCancel').addEventListener('click', closeModal);
    $('ncLocation').focus();
    $('newCallForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const location = $('ncLocation').value.trim();
        if (!location) { toast('Location is required', 'alert'); $('ncLocation').focus(); return; }
        const type = $('ncType').value;
        const all = readJson(EVENTS_KEY, []);
        const list = Array.isArray(all) ? all : [];
        const created = {
            id: 'e' + Date.now(), number: nextCallNumber(), agency: 'police', rrg: String(list.length + 1),
            type: type, title: type, priority: 'P' + $('ncPrio').value, status: 'PENDING', origin: 'MDT',
            location: location, cross: $('ncCross').value.trim(), postal: $('ncPostal').value.trim(),
            signature: $('ncCaller').value.trim(), phone: $('ncPhone').value.trim(), notes: $('ncNotes').value.trim(),
            remarks: '', division: (state.session && state.session.department) || 'LSPD', caseNumber: '',
            time: clockOf(), createdAt: Date.now()
        };
        addComment(created, 'CAD', 'MDT CALL — ' + type + (created.notes ? ' · ' + created.notes : ''));
        list.push(created);
        writeJson(EVENTS_KEY, list);
        loadLiveData();
        state.selectedCallId = created.id;
        if ($('ncSelf').checked) {
            const u = myUnit();
            if (u) {
                u.event = created.number;
                u.status = 'EN ROUTE';
                u.location = location;
                u.time = clockOf();
                created.status = 'ACTIVE';
                addComment(created, u.unit, '10-76 — RESPONDING');
                addComment(created, 'CAD', 'UNIT ATTACHED TO CALL = ' + u.unit);
                saveUnits();
            }
        }
        saveEvents();
        logTx('NEW CALL — ' + created.number + ' · ' + type + ' · ' + location);
        closeModal();
        state.section = 'calls';
        renderAll();
        toast('Call ' + created.number + ' created');
    });
}

function generateCaseNumber(ev) {
    if (!ev) { return; }
    if (ev.caseNumber) { toast('Case number: ' + ev.caseNumber); return; }
    if (String(ev.status || '').toUpperCase() === 'CLOSED') { toast('Call is closed — case number still available', 'alert'); }
    const digits = String(ev.number || '').replace(/\D/g, '') || String(Date.now()).slice(-7);
    ev.caseNumber = 'CASE-' + (state.session && state.session.department ? state.session.department : 'PD') + '-' + digits;
    addComment(ev, 'CAD', 'CASE NUMBER GENERATED: ' + ev.caseNumber);
    saveEvents();
    logTx('CASE # — ' + (ev.number || '') + ' → ' + ev.caseNumber);
    renderAll();
    toast('Case number ' + ev.caseNumber + ' generated');
}

function openEditCallModal(ev) {
    if (!ev) { return; }
    if (String(ev.status || '').toUpperCase() === 'CLOSED') { toast('Call is closed — cannot edit', 'alert'); return; }
    openModal('Edit call — ' + (ev.number || ''),
        '<form id="editCallForm">'
        + '<div class="md-field-row"><label class="md-field"><span>Nature</span><input class="md-input" id="ecType" type="text" maxlength="48" value="' + esc(ev.type || ev.title || '') + '"></label>'
        + '<label class="md-field" style="flex:0 0 140px"><span>Priority</span><select class="md-select" id="ecPrio"><option value="1"' + (prioOf(ev) === '1' ? ' selected' : '') + '>P1 — Emergency</option><option value="2"' + (prioOf(ev) === '2' ? ' selected' : '') + '>P2 — Urgent</option><option value="3"' + (prioOf(ev) === '3' ? ' selected' : '') + '>P3 — Routine</option></select></label></div>'
        + '<label class="md-field"><span>Location</span><input class="md-input" id="ecLoc" type="text" value="' + esc(ev.location || '') + '"></label>'
        + '<div class="md-field-row"><label class="md-field"><span>Cross street</span><input class="md-input" id="ecCross" type="text" value="' + esc(ev.cross || '') + '"></label>'
        + '<label class="md-field" style="flex:0 0 120px"><span>Postal</span><input class="md-input" id="ecPostal" type="text" maxlength="6" value="' + esc(ev.postal || '') + '"></label></div>'
        + '<label class="md-field"><span>Caller / notes</span><textarea class="md-textarea" id="ecNotes" placeholder="Caller information, hazards, suspect description…">' + esc(ev.notes || '') + '</textarea></label>'
        + '<div class="md-modal-foot"><button type="button" class="md-btn" id="ecCancel">Cancel</button><button type="submit" class="md-btn is-primary">Save changes</button></div></form>', { wide: true });
    $('ecCancel').addEventListener('click', closeModal);
    $('editCallForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const oldPrio = prioOf(ev);
        const changes = [];
        const newType = $('ecType').value.trim().toUpperCase();
        if (newType && newType !== callType(ev)) { ev.type = newType; ev.title = newType; changes.push('nature → ' + newType); }
        if ($('ecPrio').value !== oldPrio) { ev.priority = 'P' + $('ecPrio').value; changes.push('priority → P' + $('ecPrio').value); }
        const newLoc = $('ecLoc').value.trim();
        if (newLoc !== String(ev.location || '')) { ev.location = newLoc; changes.push('location → ' + (newLoc || '—')); }
        if ($('ecCross').value.trim() !== String(ev.cross || '')) { ev.cross = $('ecCross').value.trim(); changes.push('cross street updated'); }
        if ($('ecPostal').value.trim() !== String(ev.postal || '')) { ev.postal = $('ecPostal').value.trim(); changes.push('postal → ' + ($('ecPostal').value.trim() || '—')); }
        if ($('ecNotes').value.trim() !== String(ev.notes || '')) { ev.notes = $('ecNotes').value.trim(); changes.push('notes updated'); }
        if (changes.length) {
            addComment(ev, actor(), 'CALL UPDATED — ' + changes.join(' · '));
            saveEvents();
            logTx('EDIT CALL — ' + (ev.number || '') + ': ' + changes.join('; '));
            toast('Call updated');
        }
        closeModal();
        renderAll();
    });
}

function openDispositionModal(ev) {
    if (!ev) { return; }
    if (String(ev.status || '').toUpperCase() === 'CLOSED') { toast('Call is already closed', 'alert'); return; }
    const list = ['Report Written', 'Citation Issued', 'Warning Issued', 'Arrest Made', 'No Action Necessary', 'Unfounded', 'False Alarm', 'Cancelled'];
    openModal('Clear with disposition — ' + (ev.number || ''),
        '<form id="dispoForm">'
        + '<p class="md-modal-note">Closing <b>' + esc(ev.number || '') + '</b> (' + esc(callType(ev)) + ') releases all units on the call.</p>'
        + '<label class="md-field"><span>Disposition</span><select class="md-select" id="dispoSel">' + list.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('') + '</select></label>'
        + '<label class="md-field"><span>Note</span><input class="md-input" id="dispoNote" type="text" maxlength="120" placeholder="Optional"></label>'
        + '<div class="md-modal-foot"><button type="button" class="md-btn" id="dispoCancel">Cancel</button><button type="submit" class="md-btn is-primary">Close call</button></div></form>');
    $('dispoCancel').addEventListener('click', closeModal);
    $('dispoSel').focus();
    $('dispoForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const sel = $('dispoSel').value;
        const note = $('dispoNote').value.trim();
        const text = sel + (note ? ' — ' + note : '');
        addComment(ev, actor(), 'CLEARED: ' + text);
        ev.status = 'CLOSED';
        addComment(ev, 'CAD', 'CALL CLOSED — DISPOSITION: ' + text);
        state.units.forEach(function (u) {
            if (u.event !== ev.number) { return; }
            u.event = '—';
            u.status = 'AVAILABLE';
            u.location = '';
            u.time = clockOf();
        });
        saveUnits();
        saveEvents();
        logTx('DISPOSITION — ' + (ev.number || '') + ' ' + text);
        closeModal();
        renderAll();
        toast('Call closed — ' + sel);
    });
}

function openPanicModal() {
    openModal('PANIC',
        '<p class="md-modal-note">Raise a <b>PANIC</b> alert? Dispatch and all on-duty units will be notified that you need immediate help.</p>'
        + '<div class="md-modal-foot"><button type="button" class="md-btn" id="panicCancel">Cancel</button><button type="button" class="md-btn is-danger" id="panicGo" style="background:var(--red);color:#fff;border-color:var(--red)">Raise panic</button></div>');
    $('panicCancel').addEventListener('click', closeModal);
    $('panicGo').addEventListener('click', function () {
        closeModal();
        if (!state.session) { openLogin(); toast('Sign in first', 'alert'); return; }
        let u = myUnit();
        if (!u) { ensureSessionUnit(); u = myUnit(); }
        if (!u) { return; }
        const ev = activeCall() || selectedCall();
        u.status = 'PANIC';
        u.time = clockOf();
        saveUnits();
        if (ev) {
            ev.priority = 'ALERT';
            addComment(ev, u.unit, 'PANIC BUTTON ACTIVATED');
            addComment(ev, 'CAD', 'PANIC ALERT — ALL UNITS RESPOND TO ' + u.unit + (u.location ? ' AT ' + u.location.toUpperCase() : ''));
            saveEvents();
        }
        logTx('PANIC — ' + u.unit);
        renderAll();
        toast('PANIC raised for ' + u.unit, 'alert');
    });
}

function openLogin() {
    const s = state.session;
    if (s) {
        $('loginDept').value = s.department || 'LSPD';
        $('loginUnit').value = s.unitId || '';
        $('loginRank').value = s.rank || 'Officer';
        $('loginName').value = s.name || '';
        $('loginBadge').value = s.badge || '';
    }
    $('loginSkip').textContent = s ? 'Sign out' : 'Browse without signing in';
    $('loginOverlay').hidden = false;
    if (!s) { $('loginUnit').focus(); }
}
function closeLogin() { $('loginOverlay').hidden = true; }

function submitLogin() {
    const unitId = $('loginUnit').value.trim().toUpperCase();
    const name = $('loginName').value.trim();
    if (!unitId) { toast('Enter a unit ID', 'alert'); $('loginUnit').focus(); return; }
    if (!name) { toast('Enter the name you go by on duty', 'alert'); $('loginName').focus(); return; }
    state.session = { department: $('loginDept').value, unitId: unitId, rank: $('loginRank').value, name: name, badge: $('loginBadge').value.trim(), capabilities: [] };
    state.unitId = unitId;
    writeJson(SESSION_KEY, state.session);
    ensureSessionUnit();
    closeLogin();
    logTx('SIGN IN — ' + unitId + ' (' + state.session.rank + ' ' + name + ')');
    renderAll();
    toast('Signed in as ' + unitId);
}

function logout() {
    state.session = null;
    state.unitId = '';
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* 忽略 */ }
    loadLiveData();
    logTx('SIGN OUT');
    closeLogin();
    renderAll();
    toast('Signed out');
}

/* ============================================================
   菜单栏
   ============================================================ */
let openMenuName = '';

function closeMenu() {
    openMenuName = '';
    $('menuDrop').hidden = true;
    document.querySelectorAll('.md-menubar > button').forEach(function (b) { b.classList.remove('is-open'); });
}

function toggleMenu(name) {
    if (openMenuName === name) { closeMenu(); return; }
    openMenuName = name;
    const btn = document.querySelector('.md-menubar > button[data-menu="' + name + '"]');
    const items = MENU_DEFS[name] || [];
    const drop = $('menuDrop');
    drop.innerHTML = items.map(function (it) {
        if (it.sep) { return '<hr>'; }
        return '<button type="button" data-mact="' + esc(it.act) + '">' + esc(it.label) + '</button>';
    }).join('');
    drop.style.left = (btn ? btn.offsetLeft : 0) + 'px';
    drop.hidden = false;
    document.querySelectorAll('.md-menubar > button').forEach(function (b) { b.classList.toggle('is-open', b === btn); });
    drop.querySelectorAll('[data-mact]').forEach(function (item) {
        item.addEventListener('click', function () {
            closeMenu();
            handleMenuAct(item.dataset.mact);
        });
    });
}

function handleMenuAct(act) {
    if (act.indexOf('go:') === 0) { state.section = act.slice(3); renderAll(); return; }
    if (act.indexOf('rec:') === 0) { state.recordTab = act.slice(4); state.recordResult = null; state.section = 'records'; renderAll(); return; }
    if (act === 'login') { openLogin(); return; }
    if (act === 'logout') { logout(); return; }
    if (act === 'refresh') { loadLiveData(); renderAll(); toast('Live data refreshed'); return; }
    if (act === 'hub') { window.location.href = '/'; return; }
    if (act === 'newcall') { openNewCallModal(); return; }
    if (act === 'editcall') {
        const ev = selectedCall() || activeCall();
        if (!ev) { toast('Select a call first', 'alert'); return; }
        openEditCallModal(ev);
        return;
    }
    if (act === 'casenum') {
        const ev = selectedCall() || activeCall();
        if (!ev) { toast('Select a call first', 'alert'); return; }
        generateCaseNumber(ev);
        return;
    }
    if (act === 'panic') { openPanicModal(); return; }
    if (act === 'mycall') {
        const ev = activeCall();
        if (!ev) { toast('No active call', 'alert'); return; }
        state.selectedCallId = ev.id;
        state.section = 'calls';
        renderAll();
        return;
    }
    if (act === 'clear') {
        const ev = activeCall();
        if (!ev) { toast('You are not on a call', 'alert'); return; }
        clearUnit(ev);
        return;
    }
    if (act === 'about') {
        openModal('About T3-CAD MDT',
            '<p class="md-modal-note"><b>T3-CAD Mobile Data Terminal</b> — self-built legacy-style police MDT.</p>'
            + '<p class="md-modal-note">Calls, units, alerts and records are shared live with the Dispatch console in this browser. Map tiles: GTA V local tile pyramid (gtamap.js).</p>'
            + '<div class="md-modal-foot"><button type="button" class="md-btn is-primary" id="aboutOk">OK</button></div>');
        $('aboutOk').addEventListener('click', closeModal);
    }
}

/* ============================================================
   事件绑定 / 启动
   ============================================================ */
function bindEvents() {
    document.querySelectorAll('.md-menubar > button').forEach(function (btn) {
        btn.addEventListener('click', function (e) { e.stopPropagation(); toggleMenu(btn.dataset.menu); });
    });
    document.addEventListener('mousedown', function (e) {
        if (openMenuName && !e.target.closest('#menuDrop') && !e.target.closest('.md-menubar')) { closeMenu(); }
    });
    $('signBtn').addEventListener('click', openLogin);
    $('panicBtn').addEventListener('click', openPanicModal);
    $('loginClose').addEventListener('click', closeLogin);
    $('loginOverlay').addEventListener('mousedown', function (e) { if (e.target === $('loginOverlay')) { closeLogin(); } });
    $('loginSkip').addEventListener('click', function () {
        if (state.session) { logout(); } else { closeLogin(); }
    });
    $('loginForm').addEventListener('submit', function (e) { e.preventDefault(); submitLogin(); });

    $('modalClose').addEventListener('click', closeModal);
    $('modalOverlay').addEventListener('mousedown', function (e) { if (e.target === $('modalOverlay')) { closeModal(); } });

    // 地图
    $('mapSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); searchMap(); } });
    $('mapLayersBtn').addEventListener('click', function (e) {
        e.stopPropagation();
        $('mapLayersPop').hidden = !$('mapLayersPop').hidden;
    });
    document.addEventListener('click', function (e) {
        if (!$('mapLayersPop').hidden && !e.target.closest('#mapLayersPop') && !e.target.closest('#mapLayersBtn')) { $('mapLayersPop').hidden = true; }
    });
    $('mapLocate').addEventListener('click', locateMyUnit);
    document.querySelectorAll('[data-mapzoom]').forEach(function (b) {
        b.addEventListener('click', function () {
            if (state.map) { state.map.zoomBy(b.dataset.mapzoom === 'in' ? 0.5 : -0.5); }
        });
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            if (openMenuName) { closeMenu(); return; }
            if (!$('modalOverlay').hidden) { closeModal(); return; }
            if (!$('loginOverlay').hidden) { closeLogin(); return; }
            if (!$('mapLayersPop').hidden) { $('mapLayersPop').hidden = true; }
        }
    });

    window.addEventListener('resize', function () { if (state.map) { state.map.resize(); } });
}

function startClock() {
    const tick = function () { $('topClock').textContent = clockOf(); };
    tick();
    setInterval(tick, 1000);
}

function init() {
    bindEvents();
    loadLocalData();
    loadLiveData();
    startClock();
    if (state.session && state.session.unitId) {
        state.unitId = state.session.unitId;
        ensureSessionUnit();
    }
    renderAll();
    if (!state.session) { openLogin(); }
    // 每秒刷新年龄
    setInterval(function () {
        if (state.section === 'calls' && !state.modalOpen) {
            const rows = document.querySelectorAll('.md-callrow-side');
            rows.forEach(function (el) {
                const row = el.closest('[data-call]');
                const ev = state.events.find(function (x) { return x.id === (row && row.dataset.call); });
                if (ev) { el.innerHTML = esc(ageStr(ev)) + '<br>' + esc(unitsOnEvent(ev).map(function (u) { return u.unit; }).join(', ') || 'No units'); }
            });
        }
    }, 1000);
    // 与 Dispatch / 其它 MDT 同步
    setInterval(function () {
        const ae = document.activeElement;
        if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) { return; }
        if (state.modalOpen || !$('loginOverlay').hidden) { return; }
        const rawE = localStorage.getItem(EVENTS_KEY) || '';
        const rawU = localStorage.getItem(UNITS_KEY) || '';
        if (rawE !== state.lastRawEvents || rawU !== state.lastRawUnits) {
            loadLiveData();
            renderAll();
        }
    }, 1800);
}

init();
