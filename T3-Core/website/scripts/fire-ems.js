// T3 CAD Mobile — Fire & EMS MDT（PulseCAD Mobile Fire & EMS 风格，深色皮肤 + 浅色切换）
// /fire 与 /ems 共用本页，按路径区分所属机构（fire / ems）。
// 数据与 Dispatch 共用 t3_dispatch_events / t3_dispatch_units（2 秒轮询同步）。
// 结构：标题栏 / 菜单行 / 状态行(Station·Unit·Call·Status·PANIC) / 工具栏(9) / 动作栏(12)
//       / 工作区（呼叫主界面 · 地图 · Calls / New Call / Patient Lookup / Queries / Record Info / Unit Times） / 底栏

import { createTileMap } from './gtamap.js';

const $ = function (id) { return document.getElementById(id); };

const EVENTS_KEY = 't3_dispatch_events';
const UNITS_KEY = 't3_dispatch_units';
const pageAgency = /^\/ems/i.test(window.location.pathname) ? 'ems' : 'fire';
const SESSION_KEY = 't3_fe_session_' + pageAgency;
const THEME_KEY = 't3_fe_theme';
const PATIENTS_KEY = 't3_fe_patients';
const UNIT_TIMES_KEY = 't3_fe_unit_times';

const AGENCY_LABEL = { fire: 'Fire', ems: 'EMS' };
const DEPT_CODE = { fire: 'SAFD', ems: 'LSEMS' };

const APPARATUS = {
    fire: [
        { id: 'ENG-41', label: 'Engine 41' },
        { id: 'TRK-21', label: 'Truck 21' },
        { id: 'RES-3', label: 'Rescue 3' },
        { id: 'HAZ-9', label: 'Hazmat 9' },
        { id: 'BC-1', label: 'Battalion 1' },
        { id: 'SAFD-21', label: 'Engine 21' }
    ],
    ems: [
        { id: 'MED-7', label: 'Medic 7' },
        { id: 'MED-12', label: 'Medic 12' },
        { id: 'AMB-5', label: 'Ambulance 5' },
        { id: 'SUP-1', label: 'Supervisor 1' },
        { id: 'MED-3', label: 'Medic 3' }
    ]
};

const RANKS = {
    fire: ['Firefighter', 'Firefighter/Paramedic', 'Lieutenant', 'Captain', 'Battalion Chief', 'Division Chief'],
    ems: ['EMT', 'Paramedic', 'Senior Paramedic', 'Field Supervisor', 'Medical Director']
};

const CAPABILITIES = [
    { id: 'ALS', label: 'ALS — Advanced Life Support' },
    { id: 'BLS', label: 'BLS — Basic Life Support' },
    { id: 'FTO', label: 'FTO — Field Training Officer' },
    { id: 'HAZ', label: 'HAZ — Hazmat' },
    { id: 'SUP', label: 'SUP — Supervisor' }
];

const STATIONS = ['Station 1', 'Station 7', 'Station 21', 'Station 41', 'Rockford Station', 'Davis Station'];

const STATUS_META = {
    'AVAILABLE': { short: 'IN QUARTERS / AVL', cls: 'is-green' },
    'EN ROUTE': { short: 'EN ROUTE', cls: 'is-amber' },
    'STAGING': { short: 'STAGING', cls: 'is-blue' },
    'ON SCENE': { short: 'ON SCENE', cls: 'is-green' },
    'TRANSPORTING': { short: 'TRANSPORTING', cls: 'is-blue' },
    'AT HOSPITAL': { short: 'AT HOSPITAL', cls: 'is-blue' },
    'OUT OF SERVICE': { short: 'OUT OF SERVICE', cls: 'is-red' },
    'PANIC': { short: 'PANIC', cls: 'is-red' }
};

const VIEW_TITLES = {
    incident: 'Fire & EMS',
    map: 'Map',
    calls: 'Calls',
    newcall: 'New Call',
    patient: 'Patient Lookup',
    queries: 'Queries',
    recinfo: 'Record Info',
    unittimes: 'Unit Times'
};

const CALL_TYPES = ['STRUCTURE FIRE', 'VEHICLE FIRE', 'MEDICAL AID', 'FALL VICTIM', 'CHEST PAIN', 'UNCONSCIOUS', 'TRAFFIC COLLISION', 'HAZMAT', 'RESCUE', 'ALARM', 'WELFARE CHECK', 'CARBON MONOXIDE'];

const PATIENT_SEED = [
    { name: 'Zach Mcgowin Miller', dob: '12/05/1998', sex: 'Male', complaint: 'Chest pain', allergies: 'None known', meds: 'None', history: 'Asthma', bp: '128/84', hr: '88', rr: '18', spo2: '97%', gcs: '15', notes: '' },
    { name: 'Bill Hienz', dob: '02/17/1990', sex: 'Male', complaint: 'Laceration to left forearm', allergies: 'Penicillin', meds: 'Lisinopril', history: 'Hypertension', bp: '134/86', hr: '92', rr: '16', spo2: '98%', gcs: '15', notes: 'Fall from ladder' },
    { name: 'Abigail May Smith', dob: '04/22/1995', sex: 'Female', complaint: 'Difficulty breathing', allergies: 'None', meds: 'Albuterol PRN', history: 'Asthma', bp: '118/76', hr: '102', rr: '24', spo2: '93%', gcs: '15', notes: '' },
    { name: 'Raymond Holt', dob: '09/30/1981', sex: 'Male', complaint: 'Abdominal pain', allergies: 'None known', meds: 'Metformin', history: 'Type 2 diabetes', bp: '140/90', hr: '96', rr: '20', spo2: '96%', gcs: '15', notes: '' },
    { name: 'Elena Vasquez', dob: '03/09/1997', sex: 'Female', complaint: 'Motor vehicle collision — neck pain', allergies: 'None', meds: 'None', history: 'None', bp: '110/72', hr: '84', rr: '18', spo2: '99%', gcs: '15', notes: 'C-spine precautions' },
    { name: 'Marcus Cole', dob: '07/24/1993', sex: 'Male', complaint: 'Burn injury to right hand', allergies: 'None', meds: 'None', history: 'None', bp: '124/80', hr: '80', rr: '16', spo2: '98%', gcs: '15', notes: 'Second degree burn' }
];

const QUERY_TYPES = [
    { id: 'hydrant', label: 'Hydrant — nearest to address' },
    { id: 'preplan', label: 'Pre-Plan — occupancy' },
    { id: 'occupancy', label: 'Occupancy — hazards' },
    { id: 'hospital', label: 'Hospital — ER status' }
];

/* ============================================================
   基础工具
   ============================================================ */
function esc(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function pad(n) { return n < 10 ? '0' + n : '' + n; }

function clockOf(ts) {
    const d = new Date(ts || Date.now());
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function dateSlash(ts) {
    const d = new Date(ts || Date.now());
    return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + '/' + d.getFullYear();
}

function readJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : null;
        return parsed === null ? fallback : parsed;
    } catch (err) { return fallback; }
}

function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* 忽略 */ }
}

function hash01(text) {
    let h = 2166136261;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 100000) / 100000;
}

function toast(message, tone) {
    const root = $('toastRoot');
    if (!root) { return; }
    const node = document.createElement('div');
    node.className = 'fe-toast' + (tone === 'alert' ? ' is-alert' : '');
    node.textContent = message;
    root.appendChild(node);
    setTimeout(function () {
        node.style.opacity = '0';
        node.style.transition = 'opacity .2s';
        setTimeout(function () { node.remove(); }, 220);
    }, 2600);
}

/* ============================================================
   图标
   ============================================================ */
const ICONS = {
    back: '<svg viewBox="0 0 24 24"><path d="M20 12H5.5M11.5 5.5L5 12l6.5 6.5" fill="none" stroke="#5fce6d" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    map: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#2f6fb5"/><path d="M3.2 12h17.6M12 3a13 13 0 010 18M12 3a13 13 0 000 18" fill="none" stroke="#cfe4fb" stroke-width="1.3"/><path d="M5 7.2c3 2 11 2 14 0M5 16.8c3-2 11-2 14 0" fill="none" stroke="#cfe4fb" stroke-width="1.1"/></svg>',
    phoneRed: '<svg viewBox="0 0 24 24"><path d="M6.2 3.2c1 0 1.9.6 2.1 1.6l.8 2.7c.2.8-.1 1.7-.9 2.1l-1.2.9a11.6 11.6 0 005.4 5.4l.9-1.2c.4-.8 1.3-1.1 2.1-.9l2.7.8c1 .2 1.6 1.1 1.6 2.1v2.1c0 1.3-1 2.3-2.3 2.2C10.5 20.3 3.5 13.3 3.2 5.5 3.1 4.2 4.2 3.2 5.5 3.2z" fill="#e8534d"/></svg>',
    doc: '<svg viewBox="0 0 24 24"><path d="M6 2.8h8l4 4v14.4H6z" fill="#dfe6ee"/><path d="M14 2.8v4h4" fill="#aab6c4"/><path d="M8.6 11.4h6.8M8.6 14.4h6.8M8.6 17.4h4.4" stroke="#5c6672" stroke-width="1.5" stroke-linecap="round"/></svg>',
    patient: '<svg viewBox="0 0 24 24"><path d="M4 3.2h11l4 4v13.6H4z" fill="#dfe6ee"/><path d="M8 8h7M8 11h5" stroke="#5c6672" stroke-width="1.4" stroke-linecap="round"/><circle cx="15.4" cy="13.6" r="2.4" fill="#f0a03c"/><path d="M11 20c0-2.3 2-3.4 4.4-3.4s4.4 1.1 4.4 3.4z" fill="#f0a03c"/></svg>',
    queries: '<svg viewBox="0 0 24 24"><path d="M4 8h13M13.5 4.5L17 8l-3.5 3.5M20 16H7M10.5 12.5L7 16l3.5 3.5" fill="none" stroke="#5aa2f0" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    card: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="1.6" fill="#dfe6ee"/><rect x="5.5" y="8" width="5.5" height="5.5" fill="#aab6c4"/><path d="M13 9h5.4M13 11.5h5.4M6 16h12" stroke="#5c6672" stroke-width="1.3" stroke-linecap="round"/></svg>',
    calendar: '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="16" rx="1.6" fill="#dfe6ee"/><rect x="3" y="4.5" width="18" height="4.4" fill="#8a94a1"/><text x="12" y="18.4" text-anchor="middle" font-size="9.4" font-weight="700" fill="#2a3038" font-family="Arial">12</text><path d="M7 2.8v3.4M17 2.8v3.4" stroke="#8a94a1" stroke-width="1.8" stroke-linecap="round"/></svg>',
    more: '<svg viewBox="0 0 24 24"><path d="M12 3.5v14M6.5 12L12 17.5 17.5 12" fill="none" stroke="#f0a03c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 20.6h14" stroke="#f0a03c" stroke-width="3" stroke-linecap="round"/></svg>',
    truck: '<svg viewBox="0 0 24 24"><path d="M2.6 15.6h12.8V8.2H2.6z" fill="#e8534d"/><path d="M15.4 11h3.2l2.8 3v1.6h-6z" fill="#f08a84"/><circle cx="6.6" cy="16.8" r="1.9" fill="#2b2b2b"/><circle cx="17.4" cy="16.8" r="1.9" fill="#2b2b2b"/><path d="M2.6 11h8" stroke="#ffffff" stroke-width="1.4"/></svg>'
};

const TOOLS = [
    { id: 'back', key: 'F1', label: 'Back', icon: 'back' },
    { id: 'map', key: 'F8', label: 'Map', icon: 'map', view: 'map' },
    { id: 'call', key: 'F9', label: 'Display Call', icon: 'phoneRed', view: 'incident' },
    { id: 'calls', key: 'F4', label: 'Calls', icon: 'phoneRed', view: 'calls' },
    { id: 'newcall', key: 'F5', label: 'New Call', icon: 'doc', view: 'newcall' },
    { id: 'patient', key: 'F7', label: 'Patient<br>Lookup', icon: 'patient', view: 'patient' },
    { id: 'queries', key: 'F3', label: 'Queries', icon: 'queries', view: 'queries' },
    { id: 'recinfo', label: 'Record<br>Info', icon: 'card', view: 'recinfo' },
    { id: 'unittimes', key: 'F12', label: 'Unit Times', icon: 'calendar', view: 'unittimes' }
];

const ACTIONS = [
    { id: 'ava', key: 'Avl', label: 'In Quarters<br>/ Avl', cls: 'is-green', status: 'AVAILABLE', title: 'Available at the station or while roaming. Selecting this while assigned clears you from the call.' },
    { id: 'enroute', label: 'En Route', cls: 'is-amber', status: 'EN ROUTE', reqCall: true, title: 'Responding to your assigned call. Requires an active call.' },
    { id: 'staging', label: 'Staging', cls: 'is-blue', status: 'STAGING', reqCall: true, title: 'Staged near the scene, waiting for clearance to enter. Requires an active call.' },
    { id: 'onscene', label: 'On Scene', cls: 'is-green', status: 'ON SCENE', reqCall: true, title: 'Arrived at the incident. Requires an active call.' },
    { id: 'trans', label: 'Trans', cls: 'is-teal', act: 'trans', activeOn: 'TRANSPORTING', reqCall: true, title: 'Transporting a patient. Opens a destination form to record the receiving facility. Requires an active call.' },
    { id: 'athosp', label: 'At Hospital', cls: 'is-blue', status: 'AT HOSPITAL', reqCall: true, title: 'Arrived at the receiving hospital or facility. Requires an active call.' },
    { id: 'oos', label: 'OOS', cls: 'is-gray', act: 'oos', activeOn: 'OUT OF SERVICE', title: 'Out of service with a reason; not available for dispatch until you clear.' },
    { id: 'clear', key: 'F12', label: 'Clear<br>w/ Dispo', cls: 'is-orange', act: 'clear', title: 'Clear your call with a disposition' },
    { id: 'more', label: 'More', cls: 'is-more', icon: 'more', act: 'more', title: 'More actions' },
    { id: 'units', label: 'Units', cls: 'is-blue', icon: 'truck', act: 'units', title: 'Units on call' },
    { id: 'blackout', label: 'Blackout<br>Screen', cls: 'is-gray', act: 'blackout', title: 'Blackout the screen' },
    { id: 'panic', label: 'Panic', cls: 'is-red', act: 'panic', title: 'Raise a panic alert' }
];

const MENUS = {
    session: [
        { label: 'Log In / Modify Login', act: 'login' },
        { label: 'Log Out', act: 'logout' },
        { sep: true },
        { label: 'Exit to Hub', act: 'hub' }
    ],
    calls: [
        { label: 'Calls List', act: 'view:calls' },
        { label: 'Display Call', act: 'displaycall' },
        { label: 'New Call', act: 'view:newcall' },
        { sep: true },
        { label: 'Open Dispatch Console', act: 'dispatch' }
    ],
    reports: [
        { label: 'Patient Care Report', act: 'report:pcr' },
        { label: 'Incident Report', act: 'report:incident' },
        { label: 'Fire Investigation Note', act: 'report:fire' }
    ],
    info: [
        { label: 'Record Info', act: 'view:recinfo' },
        { label: 'Unit Times', act: 'view:unittimes' },
        { label: 'Station Info', act: 'station' }
    ],
    tools: [
        { label: 'Refresh Live Data', act: 'refresh' },
        { label: 'Map', act: 'view:map' },
        { label: 'Queries', act: 'view:queries' },
        { sep: true },
        { label: 'Toggle Light / Dark', act: 'theme' }
    ],
    help: [
        { label: 'Keyboard Shortcuts', act: 'shortcuts' },
        { label: 'About T3 CAD Mobile', act: 'about' }
    ]
};

/* ============================================================
   状态
   ============================================================ */
const state = {
    events: [],
    units: [],
    callId: '',
    unitId: '',
    tab: 'comments',
    view: 'incident',
    session: null,
    theme: 'dark',
    patients: [],
    selectedPatient: '',
    queryReturns: [],
    queryResult: '',
    unitTimes: {},
    map: null,
    mapReady: false,
    mapFirst: true,
    menuOpen: '',
    moreOpen: false,
    modalOpen: false,
    lastRawEvents: '',
    lastRawUnits: ''
};

/* ============================================================
   数据层
   ============================================================ */
function normalizeUnit(raw, i) {
    const u = raw || {};
    const out = Object.assign({}, u);
    out.unit = String(u.unit || u.id || ('U' + (i + 1)));
    out.agency = u.agency || 'fire';
    out.type = u.type || '';
    out.status = u.status || 'AVAILABLE';
    out.event = u.event && u.event !== '—' ? String(u.event) : '—';
    out.location = u.location || '';
    out.time = u.time || clockOf();
    return out;
}

function loadLiveData() {
    const events = readJson(EVENTS_KEY, []);
    const units = readJson(UNITS_KEY, []);
    state.events = (Array.isArray(events) ? events : []).filter(function (e) { return e && e.agency === pageAgency; });
    state.units = (Array.isArray(units) ? units : []).filter(function (u) {
        return u && (u.agency === 'fire' || u.agency === 'ems');
    }).map(normalizeUnit);
    state.lastRawEvents = localStorage.getItem(EVENTS_KEY) || '';
    state.lastRawUnits = localStorage.getItem(UNITS_KEY) || '';
    if (state.session && state.session.unitId && !state.session.agency) { state.session.agency = pageAgency; }
    if (state.session && state.session.unitId) { state.unitId = state.session.unitId; }
    if (state.callId && !state.events.some(function (e) { return e.id === state.callId; })) { state.callId = ''; }
    if (state.unitId && !state.units.some(function (u) { return u.unit === state.unitId; })) {
        // 会话单位可能尚未落盘，由 ensureSessionUnit 负责创建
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
    state.theme = readJson(THEME_KEY, 'dark') === 'light' ? 'light' : 'dark';
    let patients = readJson(PATIENTS_KEY, null);
    if (!Array.isArray(patients)) {
        patients = PATIENT_SEED.map(function (p, i) { return Object.assign({ id: 'p' + (i + 1) }, p); });
        writeJson(PATIENTS_KEY, patients);
    }
    state.patients = patients;
    state.unitTimes = readJson(UNIT_TIMES_KEY, {}) || {};
}

function ensureSessionUnit() {
    const s = state.session;
    if (!s || !s.unitId) { return; }
    const agency = s.agency || pageAgency;
    let unit = state.units.find(function (u) { return u.unit === s.unitId; });
    if (!unit) {
        unit = normalizeUnit({
            unit: s.unitId,
            agency: agency,
            type: s.apparatus || '',
            status: 'AVAILABLE',
            event: '—',
            location: '',
            time: clockOf(),
            name: s.name || '',
            rank: s.rank || '',
            badge: s.badge || '',
            caps: s.caps || [],
            station: s.station || STATIONS[0]
        }, state.units.length);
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
        if (s.apparatus && unit.type !== s.apparatus) { unit.type = s.apparatus; changed = true; }
        if (unit.agency !== agency) { unit.agency = agency; changed = true; }
        if (s.station && unit.station !== s.station) { unit.station = s.station; changed = true; }
        if (changed) { saveUnits(); }
    }
}

/* ============================================================
   业务辅助
   ============================================================ */
function myUnit() {
    return state.units.find(function (u) { return u.unit === state.unitId; }) || null;
}

function currentEvent() {
    return state.events.find(function (e) { return e.id === state.callId; }) || null;
}

function openEvents() {
    return state.events.filter(function (e) { return String(e.status || '').toUpperCase() !== 'CLOSED'; });
}

function unitsOnEvent(ev) {
    if (!ev) { return []; }
    return state.units.filter(function (u) { return u.event && u.event !== '—' && u.event === ev.number; });
}

function statusMeta(status) {
    const s = String(status || '').toUpperCase();
    return STATUS_META[s] || { short: s || '—', cls: '' };
}

function prioOf(ev) {
    const p = String((ev && ev.priority) || 'P2').toUpperCase();
    if (p === 'ALERT' || p === 'P1' || p === '1') { return '1'; }
    if (p === 'P3' || p === '3') { return '3'; }
    return '2';
}

function ageStr(ev) {
    const total = Math.max(0, Math.floor((Date.now() - (ev.createdAt || Date.now())) / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return (h ? h + ':' : '') + pad(m) + ':' + pad(s);
}

function parseComments(ev) {
    const lines = String(ev.remarks || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    return lines.map(function (line) {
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
    ev.remarks = (ev.remarks || '') + (ev.remarks ? '\n' : '') + '[' + clockOf() + '] ' + author + ': ' + clean;
}

function actorName() {
    return state.unitId || 'MDT';
}

function logUnitTime(unitId, status, call) {
    if (!unitId) { return; }
    if (!state.unitTimes[unitId]) { state.unitTimes[unitId] = []; }
    state.unitTimes[unitId].unshift({ time: clockOf(), status: status, call: call || '—', date: dateSlash() });
    if (state.unitTimes[unitId].length > 120) { state.unitTimes[unitId].length = 120; }
    writeJson(UNIT_TIMES_KEY, state.unitTimes);
}

function nextCallNumber() {
    let max = 2600009;
    const all = readJson(EVENTS_KEY, []) || [];
    all.forEach(function (e) {
        const m = /(\d{5,})/.exec(String(e && e.number || ''));
        if (m) { max = Math.max(max, Number(m[1])); }
    });
    return String(max + 1);
}

/* ============================================================
   顶部渲染：标题 / 状态行 / 工具栏 / 动作栏 / 底栏
   ============================================================ */
function renderChrome() {
    $('feTitle').textContent = 'T3 CAD Mobile - [' + (VIEW_TITLES[state.view] || 'Fire & EMS') + ']';
    document.body.classList.toggle('is-light', state.theme === 'light');
    document.body.classList.toggle('is-loggedout', !state.session);

    // 状态行
    const stationSel = $('feStation');
    const station = (state.session && state.session.station) || STATIONS[0];
    stationSel.innerHTML = STATIONS.map(function (s) { return '<option' + (s === station ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    const unit = myUnit();
    const sessUnit = state.session ? state.session.unitId : '';
    $('feUnit').textContent = sessUnit || '—';
    const ev = currentEvent();
    $('feCall').textContent = (ev && ev.number) || '—';
    const meta = unit ? statusMeta(unit.status) : { short: sessUnit ? 'IN QUARTERS / AVL' : '—', cls: sessUnit ? 'is-green' : '' };
    const stEl = $('feStatus');
    stEl.textContent = meta.short;
    stEl.className = meta.cls || '';

    // 工具栏
    $('feToolbar').innerHTML = TOOLS.map(function (t) {
        const active = t.id === 'call' ? state.view === 'incident' : (t.view && t.view === state.view);
        return '<button type="button" class="fe-tbtn' + (active ? ' is-active' : '') + '" data-tool="' + t.id + '" title="' + esc(t.label.replace(/<br>/g, ' ')) + '">'
            + (t.key ? '<span class="fe-tbtn-key">' + t.key + '</span>' : '')
            + '<span class="fe-tbtn-ico">' + ICONS[t.icon] + '</span>'
            + '<span class="fe-tbtn-lbl">' + t.label + '</span></button>';
    }).join('');
    $('feToolbar').querySelectorAll('.fe-tbtn').forEach(function (btn) {
        btn.addEventListener('click', function () { handleTool(btn.dataset.tool); });
    });

    // 动作栏
    const curStatus = unit ? String(unit.status || '').toUpperCase() : '';
    $('feActionBar').innerHTML = ACTIONS.map(function (a) {
        const active = (a.activeOn || a.status) && curStatus === (a.activeOn || a.status);
        return '<button type="button" class="fe-sbtn ' + a.cls + (active ? ' is-active' : '') + '" data-act="' + a.id + '" title="' + esc(a.title || a.label.replace(/<br>/g, ' ')) + '">'
            + (a.key ? '<span class="fe-sbtn-key">' + a.key + '</span>' : '')
            + (a.icon ? '<span class="fe-sbtn-ico">' + ICONS[a.icon] + '</span>' : '')
            + '<span>' + a.label + '</span></button>';
    }).join('');
    $('feActionBar').querySelectorAll('.fe-sbtn').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            handleAction(btn.dataset.act, btn);
        });
    });

    // 底栏
    $('feFootLeft').textContent = ev ? ([ev.postal, ev.location].filter(Boolean).join(' ') || 'No location') : 'No location';
    $('feFootRight').textContent = station + ' · ' + (sessUnit || 'No unit') + ' · ' + DEPT_CODE[pageAgency];
}

/* ============================================================
   呼叫主界面
   ============================================================ */
function renderIncident() {
    const ev = currentEvent();
    const has = !!ev;
    $('feEmpty').hidden = has;
    $('feIncWrap').hidden = !has;
    if (!has) { return; }

    $('feCallNum').textContent = ev.number || '—';
    const p = prioOf(ev);
    const prioEl = $('feCallPrio');
    prioEl.textContent = 'P' + p;
    prioEl.className = 'fe-prio is-' + p;
    $('feCallType').textContent = String(ev.title || ev.type || 'INCIDENT').toUpperCase();

    const st = String(ev.status || 'PENDING').toUpperCase();
    const stCls = st === 'ACTIVE' ? ' is-green' : (st === 'CLOSED' ? ' is-red' : (st === 'PENDING' ? ' is-amber' : ''));
    const statusEl = $('feCallStatus');
    statusEl.textContent = st;
    statusEl.className = 'fe-flag' + stCls;
    $('feCallAge').textContent = 'AGE ' + ageStr(ev);

    $('feFAddress').textContent = [ev.location, ev.cross].filter(Boolean).join(', ') || '—';
    $('feFCross').textContent = ev.cross || '—';
    $('feFPostal').textContent = ev.postal || '—';
    $('feFCaller').textContent = ev.signature || '—';
    $('feFPhone').textContent = ev.phone || '—';
    $('feFCase').textContent = ev.caseNumber || '—';
    const units = unitsOnEvent(ev);
    $('feFUnits').textContent = units.length ? units.map(function (u) { return u.unit; }).join(', ') : '—';
    $('feFStation').textContent = (state.session && state.session.station) || STATIONS[0];

    // self-assign 按钮状态
    const u = myUnit();
    const assigned = u && u.event === ev.number;
    const sa = $('feSelfAssign');
    sa.textContent = assigned ? 'ON THIS CALL' : 'SELF ASSIGN';
    sa.classList.toggle('is-primary', !assigned);
    sa.disabled = !!assigned;

    // 页签
    $('feTabs').querySelectorAll('.fe-tab').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.tab === state.tab);
    });
    ['comments', 'patient', 'units', 'info'].forEach(function (t) {
        const node = $('feTab' + t.charAt(0).toUpperCase() + t.slice(1));
        if (node) { node.hidden = t !== state.tab; }
    });

    renderComments(ev);
    renderPatientPane(ev);
    renderUnitsPane(ev, units);
    renderInfoPane(ev);
}

function renderComments(ev) {
    const list = parseComments(ev);
    const box = $('feCommentList');
    if (!list.length) {
        box.innerHTML = '<div class="fe-comments-empty">No comments logged on this incident yet.</div>';
        return;
    }
    box.innerHTML = list.map(function (c) {
        return '<div class="fe-comment">'
            + '<div class="fe-comment-meta"><b>' + esc(c.author) + '</b><span>' + esc(c.time) + '</span></div>'
            + '<div class="fe-comment-tx">' + esc(c.text) + '</div></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
}

function renderPatientPane(ev) {
    const pane = $('feTabPatient');
    const p = ev.patient || {};
    pane.innerHTML = '<div class="fe-patient-form">'
        + '<div class="fe-pgrid">'
        + '<label>Patient Name<input data-pf="name" type="text" value="' + esc(p.name || '') + '" placeholder="Last, First"></label>'
        + '<label>DOB<input data-pf="dob" type="text" value="' + esc(p.dob || '') + '" placeholder="MM/DD/YYYY"></label>'
        + '<label>Sex<select data-pf="sex">' + ['', 'Male', 'Female', 'Unknown'].map(function (s) { return '<option value="' + s + '"' + ((p.sex || '') === s ? ' selected' : '') + '>' + (s || '—') + '</option>'; }).join('') + '</select></label>'
        + '<label class="is-span2">Chief Complaint<input data-pf="complaint" type="text" value="' + esc(p.complaint || '') + '"></label>'
        + '<label>GCS<input data-pf="gcs" type="text" value="' + esc(p.gcs || '') + '"></label>'
        + '<label>BP<input data-pf="bp" type="text" value="' + esc(p.bp || '') + '" placeholder="120/80"></label>'
        + '<label>HR<input data-pf="hr" type="text" value="' + esc(p.hr || '') + '"></label>'
        + '<label>RR<input data-pf="rr" type="text" value="' + esc(p.rr || '') + '"></label>'
        + '<label>SpO2<input data-pf="spo2" type="text" value="' + esc(p.spo2 || '') + '" placeholder="98%"></label>'
        + '<label>Allergies<input data-pf="allergies" type="text" value="' + esc(p.allergies || '') + '"></label>'
        + '<label>Medications<input data-pf="meds" type="text" value="' + esc(p.meds || '') + '"></label>'
        + '<label class="is-span3">History / Notes<textarea data-pf="notes">' + esc(p.notes || '') + '</textarea></label>'
        + '</div>'
        + '<div class="fe-pbtn-row">'
        + '<button type="button" class="fe-chipbtn is-primary" data-pact="save">Save Patient</button>'
        + '<button type="button" class="fe-chipbtn" data-pact="lookup">Open Patient Lookup</button>'
        + '<button type="button" class="fe-chipbtn" data-pact="clear">Clear Patient</button>'
        + '</div></div>';
    pane.querySelectorAll('[data-pact]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            const act = btn.dataset.pact;
            if (act === 'lookup') { switchView('patient'); return; }
            if (act === 'clear') {
                delete ev.patient;
                addComment(ev, actorName(), 'PATIENT RECORD CLEARED');
                saveEvents();
                renderIncident();
                toast('Patient cleared');
                return;
            }
            const data = {};
            pane.querySelectorAll('[data-pf]').forEach(function (el) { data[el.dataset.pf] = el.value.trim(); });
            if (!data.name) { toast('Patient name is required', 'alert'); return; }
            ev.patient = data;
            addComment(ev, actorName(), 'PATIENT UPDATED: ' + data.name.toUpperCase() + (data.complaint ? ' · ' + data.complaint : ''));
            saveEvents();
            renderIncident();
            toast('Patient saved to call');
        });
    });
}

function renderUnitsPane(ev, units) {
    const pane = $('feTabUnits');
    const rows = units.length ? units.map(function (u) {
        const meta = statusMeta(u.status);
        return '<tr><td class="is-blue">' + esc(u.unit) + '</td><td class="' + (meta.cls === 'is-green' ? 'is-green' : meta.cls === 'is-amber' ? 'is-amber' : meta.cls === 'is-red' ? 'is-red' : 'is-dim') + '">' + esc(meta.short) + '</td>'
            + '<td class="is-dim">' + esc(u.type || '—') + '</td><td class="is-dim">' + esc(DEPT_CODE[u.agency] || u.agency || '—') + '</td><td>' + esc(u.time || '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="5" class="is-dim">No units attached to this call.</td></tr>';
    const me = myUnit();
    const mine = me && me.event === ev.number;
    pane.innerHTML = '<div class="fe-pane-pad">'
        + '<table class="fe-data-table"><thead><tr><th>Unit</th><th>Status</th><th>Apparatus</th><th>Agency</th><th>Time</th></tr></thead><tbody>' + rows + '</tbody></table>'
        + '<div class="fe-pbtn-row" style="margin-top:10px">'
        + (mine ? '' : '<button type="button" class="fe-chipbtn is-primary" data-upact="attach">Attach My Unit</button>')
        + '</div></div>';
    const btn = pane.querySelector('[data-upact="attach"]');
    if (btn) { btn.addEventListener('click', function () { attachMyUnit(ev); }); }
}

function renderInfoPane(ev) {
    const pane = $('feTabInfo');
    const comments = parseComments(ev);
    pane.innerHTML = '<div class="fe-pane-pad">'
        + '<div class="fe-kv"><label>Incident #</label><b>' + esc(ev.number || '—') + '</b></div>'
        + '<div class="fe-kv"><label>Status</label><b>' + esc(String(ev.status || 'PENDING').toUpperCase()) + '</b></div>'
        + '<div class="fe-kv"><label>Priority</label><b>P' + prioOf(ev) + '</b></div>'
        + '<div class="fe-kv"><label>Origin</label><b>' + esc(ev.origin || '911 Call') + '</b></div>'
        + '<div class="fe-kv"><label>Created</label><b>' + esc(ev.time || clockOf(ev.createdAt)) + ' · ' + dateSlash(ev.createdAt) + '</b></div>'
        + '<div class="fe-kv"><label>Age</label><b>' + ageStr(ev) + '</b></div>'
        + '<div class="fe-kv"><label>Caller</label><b>' + esc(ev.signature || 'Anonymous') + ' · ' + esc(ev.phone || 'no callback') + '</b></div>'
        + '<div class="fe-kv"><label>Notes</label><b>' + esc(ev.notes || '—') + '</b></div>'
        + '<div class="fe-kv"><label>Comments</label><b>' + comments.length + '</b></div>'
        + '<div class="fe-kv"><label>Case #</label><b>' + esc(ev.caseNumber || '—') + '</b></div>'
        + '</div>';
}

/* ============================================================
   内嵌面板：Calls / New Call / Patient Lookup / Queries / Record Info / Unit Times
   ============================================================ */
function renderPanel() {
    const panel = $('fePanel');
    panel.hidden = state.view === 'incident' || state.view === 'map';
    if (panel.hidden) { return; }
    if (state.view === 'calls') { renderCallsPanel(panel); }
    else if (state.view === 'newcall') { renderNewCallPanel(panel); }
    else if (state.view === 'patient') { renderPatientLookup(panel); }
    else if (state.view === 'queries') { renderQueriesPanel(panel); }
    else if (state.view === 'recinfo') { renderRecInfo(panel); }
    else if (state.view === 'unittimes') { renderUnitTimes(panel); }
}

function renderCallsPanel(panel) {
    const list = state.events.slice().filter(function (e) { return String(e.status || '').toUpperCase() !== 'CLOSED'; })
        .sort(function (a, b) {
            const sa = String(a.status || '').toUpperCase() === 'PENDING' ? 1 : 0;
            const sb = String(b.status || '').toUpperCase() === 'PENDING' ? 1 : 0;
            if (sa !== sb) { return sa - sb; }
            return (Number(prioOf(a)) - Number(prioOf(b))) || ((b.createdAt || 0) - (a.createdAt || 0));
        });
    const rows = list.length ? list.map(function (ev) {
        const units = unitsOnEvent(ev).map(function (u) { return u.unit; }).join(', ') || '—';
        const p = prioOf(ev);
        return '<tr data-call-row="' + esc(ev.id) + '"' + (ev.id === state.callId ? ' class="is-selected"' : '') + '>'
            + '<td class="is-amber">P' + p + '</td><td class="is-blue">' + esc(ev.number || '—') + '</td>'
            + '<td>' + esc(String(ev.title || ev.type || '—').toUpperCase()) + '</td>'
            + '<td class="is-dim">' + esc([ev.location, ev.cross].filter(Boolean).join(' / ') || '—') + '</td>'
            + '<td class="is-dim">' + esc(units) + '</td><td>' + esc(ageStr(ev)) + '</td>'
            + '<td>' + esc(String(ev.status || 'PENDING').toUpperCase()) + '</td></tr>';
    }).join('') : '<tr><td colspan="7" class="is-dim">No Fire / EMS calls. Use New Call to create one, or create a Fire/EMS incident in Dispatch.</td></tr>';
    panel.innerHTML = '<div class="fe-panel-head"><h2>Calls</h2><span class="fe-panel-sub">' + AGENCY_LABEL[pageAgency] + ' incidents shared with Dispatch</span>'
        + '<span class="fe-panel-actions"><button type="button" class="fe-chipbtn" data-pact-refresh>Refresh</button><button type="button" class="fe-chipbtn is-primary" data-pact-new>New Call</button></span></div>'
        + '<div class="fe-table-wrap"><table class="fe-data-table"><thead><tr><th>P</th><th>#</th><th>Type</th><th>Location</th><th>Units</th><th>Age</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    panel.querySelectorAll('[data-call-row]').forEach(function (row) {
        row.addEventListener('click', function () {
            state.callId = row.dataset.callRow;
            state.tab = 'comments';
            switchView('incident');
        });
    });
    panel.querySelector('[data-pact-refresh]').addEventListener('click', function () { loadLiveData(); renderAll(); toast('Calls refreshed'); });
    panel.querySelector('[data-pact-new]').addEventListener('click', function () { switchView('newcall'); });
}

function renderNewCallPanel(panel) {
    panel.innerHTML = '<div class="fe-panel-head"><h2>New Call</h2><span class="fe-panel-sub">' + DEPT_CODE[pageAgency] + ' · ' + AGENCY_LABEL[pageAgency] + '</span></div>'
        + '<form class="fe-call-form" id="feNewCallForm">'
        + '<label class="fe-form-col">Problem<select id="fnType">' + CALL_TYPES.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select></label>'
        + '<label class="fe-form-col">Priority<select id="fnPrio"><option value="1">P1 — Emergency</option><option value="2" selected>P2 — Urgent</option><option value="3">P3 — Routine</option></select></label>'
        + '<label class="fe-form-col">Postal<input id="fnPostal" type="text" maxlength="6" placeholder="e.g. 9001"></label>'
        + '<label class="fe-form-col is-span2">Location<input id="fnLocation" type="text" placeholder="Street address" required></label>'
        + '<label class="fe-form-col">Cross St.<input id="fnCross" type="text" placeholder="optional"></label>'
        + '<label class="fe-form-col">Caller<input id="fnCaller" type="text" placeholder="Caller name"></label>'
        + '<label class="fe-form-col">Phone<input id="fnPhone" type="text" placeholder="Callback number"></label>'
        + '<label class="fe-form-col is-span3">Notes<textarea id="fnNotes" placeholder="Patient condition, hazards, access…"></textarea></label>'
        + '<div class="fe-form-actions is-span3">'
        + '<label style="display:inline-flex;align-items:center;gap:6px;color:var(--ink-2);font-size:12px;font-weight:600"><input type="checkbox" id="fnSelf" checked style="accent-color:var(--accent)"> Attach my unit (EN ROUTE)</label>'
        + '<span style="flex:1"></span>'
        + '<button type="button" class="fe-chipbtn" id="fnCancel">Cancel</button>'
        + '<button type="submit" class="fe-chipbtn is-primary">Create Call</button>'
        + '</div></form>';
    $('fnCancel').addEventListener('click', function () { switchView('incident'); });
    $('fnLocation').focus();
    $('feNewCallForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const location = $('fnLocation').value.trim();
        if (!location) { toast('Location is required', 'alert'); $('fnLocation').focus(); return; }
        const type = $('fnType').value;
        const created = {
            id: 'e' + Date.now(),
            number: nextCallNumber(),
            agency: pageAgency,
            rrg: '1',
            type: type,
            title: type,
            priority: 'P' + $('fnPrio').value,
            status: 'PENDING',
            origin: 'MDT',
            location: location,
            cross: $('fnCross').value.trim(),
            postal: $('fnPostal').value.trim(),
            signature: $('fnCaller').value.trim(),
            phone: $('fnPhone').value.trim(),
            notes: $('fnNotes').value.trim(),
            remarks: '',
            division: DEPT_CODE[pageAgency],
            caseNumber: '',
            time: clockOf(),
            createdAt: Date.now()
        };
        addComment(created, 'CAD', AGENCY_LABEL[pageAgency].toUpperCase() + ' CALL — ' + type + (created.notes ? ' · ' + created.notes : ''));
        state.events.push(created);
        saveEvents();
        state.callId = created.id;
        state.tab = 'comments';
        if ($('fnSelf').checked) {
            const u = myUnit();
            if (u) {
                u.event = created.number;
                u.status = 'EN ROUTE';
                u.location = location;
                u.time = clockOf();
                created.status = 'ACTIVE';
                addComment(created, u.unit, 'EN ROUTE');
                addComment(created, 'CAD', 'UNIT ATTACHED TO CALL = ' + u.unit);
                saveUnits();
                logUnitTime(u.unit, 'EN ROUTE', created.number);
                saveEvents();
            }
        }
        toast('Call ' + created.number + ' created');
        switchView('incident');
    });
}

function renderPatientLookup(panel) {
    const q = state.patientQuery || '';
    const list = state.patients.filter(function (p) {
        if (!q) { return true; }
        return [p.name, p.dob].join(' ').toLowerCase().indexOf(q.toLowerCase()) >= 0;
    });
    const sel = state.patients.find(function (p) { return p.id === state.selectedPatient; }) || null;
    panel.innerHTML = '<div class="fe-panel-head"><h2>Patient Lookup</h2><span class="fe-panel-sub">' + state.patients.length + ' patient records</span></div>'
        + '<div class="fe-form-row" style="margin-bottom:8px"><label for="fePtSearch">Search</label>'
        + '<input id="fePtSearch" type="text" placeholder="Name or DOB" value="' + esc(q) + '" style="flex:1;height:28px;padding:0 8px;border:1px solid var(--input-border);border-radius:2px;background:var(--input);color:var(--ink);font-size:12.5px;outline:none"></div>'
        + '<div class="fe-pt-list" id="fePtList">'
        + (list.length ? list.map(function (p) {
            return '<button type="button" class="fe-pt-card' + (p.id === state.selectedPatient ? ' is-selected' : '') + '" data-pt="' + esc(p.id) + '">'
                + '<b>' + esc(p.name) + '</b><span>DOB ' + esc(p.dob) + ' · ' + esc(p.sex || '—') + '</span><em>' + esc(p.complaint || 'No complaint on file') + '</em></button>';
        }).join('') : '<div class="fe-comments-empty">No patients match your search.</div>')
        + '</div>'
        + (sel ? '<div class="fe-result-box">'
            + 'PATIENT: ' + esc(sel.name) + '   DOB: ' + esc(sel.dob) + '   SEX: ' + esc(sel.sex || '—') + '\n'
            + 'COMPLAINT: ' + esc(sel.complaint || '—') + '\n'
            + 'VITALS: BP ' + esc(sel.bp || '—') + ' · HR ' + esc(sel.hr || '—') + ' · RR ' + esc(sel.rr || '—') + ' · SpO2 ' + esc(sel.spo2 || '—') + ' · GCS ' + esc(sel.gcs || '—') + '\n'
            + 'ALLERGIES: ' + esc(sel.allergies || '—') + '   MEDS: ' + esc(sel.meds || '—') + '\n'
            + 'HISTORY: ' + esc(sel.history || '—') + '\n'
            + 'NOTES: ' + esc(sel.notes || '—')
            + '</div><div class="fe-pbtn-row" style="margin-top:8px"><button type="button" class="fe-chipbtn is-primary" id="fePtAttach">Attach to Current Call</button>'
            + '<button type="button" class="fe-chipbtn" id="fePtOpen">Back to Call</button></div>' : '');
    const search = $('fePtSearch');
    search.addEventListener('input', function () {
        state.patientQuery = search.value;
        renderPatientLookup(panel);
        const again = $('fePtSearch');
        if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    });
    panel.querySelectorAll('[data-pt]').forEach(function (card) {
        card.addEventListener('click', function () {
            state.selectedPatient = card.dataset.pt;
            renderPatientLookup(panel);
        });
    });
    const attach = $('fePtAttach');
    if (attach) {
        attach.addEventListener('click', function () {
            const ev = currentEvent();
            if (!ev) { toast('Open or select a call first', 'alert'); return; }
            if (!sel) { return; }
            ev.patient = {
                name: sel.name, dob: sel.dob, sex: sel.sex, complaint: sel.complaint, allergies: sel.allergies,
                meds: sel.meds, history: sel.history, bp: sel.bp, hr: sel.hr, rr: sel.rr, spo2: sel.spo2, gcs: sel.gcs, notes: sel.notes
            };
            addComment(ev, actorName(), 'PATIENT ATTACHED: ' + sel.name.toUpperCase() + ' · ' + (sel.complaint || 'no complaint'));
            saveEvents();
            state.tab = 'patient';
            switchView('incident');
            toast('Patient attached to call ' + (ev.number || ''));
        });
    }
    const back = $('fePtOpen');
    if (back) { back.addEventListener('click', function () { switchView('incident'); }); }
}

function renderQueriesPanel(panel) {
    const rows = state.queryReturns.length ? state.queryReturns.map(function (r, i) {
        return '<tr data-qr="' + i + '"' + (r.active ? ' class="is-selected"' : '') + '><td class="is-amber">' + esc(r.type) + '</td><td>' + esc(r.subject) + '</td><td class="is-dim">' + esc(r.time) + '</td></tr>';
    }).join('') : '<tr><td colspan="3" class="is-dim">No query returns this session.</td></tr>';
    panel.innerHTML = '<div class="fe-panel-head"><h2>Queries</h2><span class="fe-panel-sub">Hydrant · Pre-Plan · Occupancy · Hospital</span></div>'
        + '<form class="fe-form-row" id="feQueryForm" style="margin-bottom:8px">'
        + '<label for="feQType">Query</label><select id="feQType" style="flex:1;height:28px;padding:0 6px;border:1px solid var(--input-border);border-radius:2px;background:var(--input);color:var(--ink);font-size:12.5px">'
        + QUERY_TYPES.map(function (t) { return '<option value="' + t.id + '">' + esc(t.label) + '</option>'; }).join('')
        + '</select><label for="feQValue" style="width:60px">Value</label><input id="feQValue" type="text" placeholder="Address / name" style="flex:1.4;height:28px;padding:0 8px;border:1px solid var(--input-border);border-radius:2px;background:var(--input);color:var(--ink);font-size:12.5px;outline:none">'
        + '<button type="submit" class="fe-chipbtn is-primary">Run Query</button></form>'
        + '<div class="fe-result-box" id="feQueryResult">' + (state.queryResult ? esc(state.queryResult) : 'Enter a query to see results.') + '</div>'
        + '<div class="fe-table-wrap" style="margin-top:10px"><table class="fe-data-table"><thead><tr><th>Type</th><th>Subject</th><th>Time</th></tr></thead><tbody id="feQueryRows">' + rows + '</tbody></table></div>';
    $('feQueryForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const typeId = $('feQType').value;
        const value = $('feQValue').value.trim();
        if (!value) { toast('Enter a value to query', 'alert'); return; }
        const t = QUERY_TYPES.find(function (x) { return x.id === typeId; }) || QUERY_TYPES[0];
        const h = hash01(value.toLowerCase() + typeId);
        let detail = '';
        if (typeId === 'hydrant') {
            detail = 'HYDRANT QUERY — ' + value.toUpperCase() + '\nNearest hydrant: ' + (120 + Math.floor(h * 300)) + ' ft\nDistrict: ' + (1 + Math.floor(h * 9)) + ' · Flow: ' + (900 + Math.floor(h * 600)) + ' GPM\nLast inspected: ' + dateSlash(Date.now() - Math.floor(h * 90) * 86400000);
        } else if (typeId === 'preplan') {
            detail = 'PRE-PLAN — ' + value.toUpperCase() + '\nOccupancy: ' + (h > 0.5 ? 'Commercial' : 'Residential') + '\nStories: ' + (1 + Math.floor(h * 4)) + ' · Sprinklers: ' + (h > 0.4 ? 'Yes' : 'No') + '\nKnox box: ' + (h > 0.6 ? 'Yes — code on file' : 'None') + '\nHazards: ' + (h > 0.7 ? 'Flammable storage' : 'None listed');
        } else if (typeId === 'occupancy') {
            detail = 'OCCUPANCY — ' + value.toUpperCase() + '\nType: ' + (h > 0.5 ? 'Multi-family / Apartment' : 'Single family') + '\nPrior calls: ' + Math.floor(h * 7) + ' in 12 months\nOwner on file: ' + (h > 0.5 ? 'City Properties LLC' : 'Private owner') + '\nAccess note: front gate code 4412 (unverified)';
        } else {
            detail = 'HOSPITAL — ' + value.toUpperCase() + '\nER status: ' + (h > 0.6 ? 'Busy — 20 min wait' : 'Open — no wait') + '\nTrauma bay: ' + (h > 0.5 ? 'Available' : 'Occupied') + '\nDiversion: ' + (h > 0.8 ? 'Yes' : 'No');
        }
        state.queryReturns.forEach(function (r) { r.active = false; });
        state.queryReturns.unshift({ type: t.label.split(' — ')[0], subject: value, time: clockOf(), detail: detail, active: true });
        state.queryResult = detail;
        renderQueriesPanel(panel);
        toast('Query return received');
    });
    panel.querySelectorAll('[data-qr]').forEach(function (row) {
        row.addEventListener('click', function () {
            const r = state.queryReturns[Number(row.dataset.qr)];
            if (!r) { return; }
            state.queryReturns.forEach(function (x) { x.active = false; });
            r.active = true;
            state.queryResult = r.detail;
            renderQueriesPanel(panel);
        });
    });
}

function renderRecInfo(panel) {
    const s = state.session || {};
    const u = myUnit();
    const meta = statusMeta(u ? u.status : 'AVAILABLE');
    panel.innerHTML = '<div class="fe-panel-head"><h2>Record Info</h2><span class="fe-panel-sub">' + DEPT_CODE[pageAgency] + ' · ' + AGENCY_LABEL[pageAgency] + '</span></div>'
        + '<div class="fe-table-wrap" style="padding:4px 12px 8px">'
        + '<div class="fe-kv"><label>Station</label><b>' + esc(s.station || STATIONS[0]) + '</b></div>'
        + '<div class="fe-kv"><label>Unit</label><b>' + esc(s.unitId || '—') + '</b></div>'
        + '<div class="fe-kv"><label>Agency</label><b>' + esc(DEPT_CODE[s.agency || pageAgency]) + ' — ' + esc(AGENCY_LABEL[s.agency || pageAgency]) + '</b></div>'
        + '<div class="fe-kv"><label>Apparatus</label><b>' + esc(u && u.type || s.apparatus || '—') + '</b></div>'
        + '<div class="fe-kv"><label>Officer</label><b>' + esc(s.rank || '') + ' ' + esc(s.name || '—') + (s.badge ? ' · #' + esc(s.badge) : '') + '</b></div>'
        + '<div class="fe-kv"><label>Capabilities</label><b>' + ((s.caps && s.caps.length) ? s.caps.map(function (c) { return '<span class="fe-cap-chip">' + esc(c) + '</span>'; }).join('') : '—') + '</b></div>'
        + '<div class="fe-kv"><label>Status</label><b>' + esc(meta.short) + '</b></div>'
        + '<div class="fe-kv"><label>Current Call</label><b>' + esc(u && u.event !== '—' ? u.event : '—') + '</b></div>'
        + '</div>'
        + '<div class="fe-pbtn-row" style="margin-top:10px">'
        + '<button type="button" class="fe-chipbtn is-primary" id="feRecLogin">Modify Login</button>'
        + '<button type="button" class="fe-chipbtn" id="feRecLogout">Log Out</button>'
        + '<a class="fe-chipbtn" href="/dispatch">Open Dispatch</a>'
        + '</div>';
    $('feRecLogin').addEventListener('click', function () { openLogin(true); });
    $('feRecLogout').addEventListener('click', logout);
}

function renderUnitTimes(panel) {
    const uid = state.unitId || '';
    const list = (state.unitTimes[uid] || []);
    const u = myUnit();
    const rows = list.length ? list.map(function (it) {
        return '<tr><td>' + esc(it.time) + '</td><td class="is-green">' + esc(it.status) + '</td><td class="is-blue">' + esc(it.call || '—') + '</td><td class="is-dim">' + esc(it.date || '') + '</td></tr>';
    }).join('') : '<tr><td colspan="4" class="is-dim">No unit time entries yet — status changes are logged here.</td></tr>';
    panel.innerHTML = '<div class="fe-panel-head"><h2>Unit Times</h2><span class="fe-panel-sub">' + esc(uid || 'No unit logged in') + '</span></div>'
        + '<div class="fe-table-wrap"><table class="fe-data-table"><thead><tr><th>Time</th><th>Status</th><th>Call #</th><th>Date</th></tr></thead><tbody>'
        + (u ? '<tr class="is-selected"><td>' + esc(u.time || clockOf()) + '</td><td class="is-green">' + esc(statusMeta(u.status).short) + '</td><td class="is-blue">' + esc(u.event !== '—' ? u.event : '—') + '</td><td class="is-dim">CURRENT</td></tr>' : '')
        + rows + '</tbody></table></div>';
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
    const canvasX = (Number(x) - GEO.X_OFF) / GEO.X_SCALE;
    const canvasY = GEO.Y_TOP - (Number(y) + 5000) / GEO.Y_SCALE;
    return mapPoint((canvasX - GEO.PAD_X) / GEO.MAP_W, canvasY / GEO.WORLD);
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

const STATIONS_GEO = [
    { name: 'Mission Row', x: 441, y: -982 },
    { name: 'Vespucci', x: -1080, y: -840 },
    { name: 'La Mesa', x: 820, y: -1300 },
    { name: 'Vinewood', x: 215, y: -810 },
    { name: 'Del Perro', x: -1660, y: -950 },
    { name: 'Sandy Shores', x: 1850, y: 3680 },
    { name: 'Paleto Bay', x: -450, y: 6000 }
];

function mapEventPoint(ev) {
    if (typeof ev.lat === 'number' && typeof ev.lng === 'number') { return { lat: ev.lat, lng: ev.lng }; }
    const seed = String(ev.postal || ev.location || ev.number || 'call');
    return mapPoint(0.30 + hash01(seed + ':x') * 0.10, 0.62 + hash01(seed + ':y') * 0.10);
}

function mapUnitPoint(u, ev) {
    if (typeof u.lat === 'number' && typeof u.lng === 'number') { return { lat: u.lat, lng: u.lng }; }
    const call = ev ? mapEventPoint(ev) : null;
    if (call && u.event === ev.number) {
        const dx = (hash01(u.unit + ':dx') - 0.5) * 0.16;
        const dy = (hash01(u.unit + ':dy') - 0.5) * 0.14;
        return { lat: call.lat + dy, lng: call.lng + dx };
    }
    const seed = String(u.location || u.unit || 'unit');
    return mapPoint(0.29 + hash01(seed + ':ux') * 0.12, 0.61 + hash01(seed + ':uy') * 0.12);
}

function ensureMap() {
    if (state.mapReady) { return; }
    const stage = $('feMapStage');
    if (!stage || !stage.clientWidth) { return; }
    try {
        state.map = createTileMap(stage, MAP_VIEW);
        state.mapReady = true;
    } catch (err) {
        console.error('fire/ems map init failed', err);
        return;
    }
    drawMap(true);
    requestAnimationFrame(function () {
        if (state.map) { state.map.resize(); drawMap(true); }
    });
}

function drawMap(recenter) {
    const map = state.map;
    if (!map) { return; }
    map.clearMarkers();
    const cur = currentEvent();
    openEvents().forEach(function (ev) {
        const pt = mapEventPoint(ev);
        if (!pt) { return; }
        map.addMarker({
            lat: pt.lat, lng: pt.lng, className: 'is-call' + (cur && cur.id === ev.id ? ' is-current' : ''),
            html: '<i></i>' + esc(ev.number || 'CALL'),
            title: [ev.number, ev.title || ev.type, ev.location].filter(Boolean).join(' · '),
            onClick: function () {
                state.callId = ev.id;
                state.view = 'incident';
                state.tab = 'comments';
                renderAll();
                state.view = 'incident';
            }
        });
    });
    state.units.forEach(function (u) {
        const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
        const pt = mapUnitPoint(u, ev);
        if (!pt) { return; }
        const mine = u.unit === state.unitId;
        map.addMarker({
            lat: pt.lat, lng: pt.lng, className: 'is-unit' + (mine ? ' is-me' : ''),
            html: '<i></i>' + esc(u.unit),
            title: u.unit + ' · ' + statusMeta(u.status).short + (u.location ? ' · ' + u.location : ''),
            onClick: function () {
                if (ev) { state.callId = ev.id; state.view = 'incident'; state.tab = 'comments'; renderAll(); }
                else { toast(u.unit + ' · ' + statusMeta(u.status).short); }
            }
        });
    });
    STATIONS_GEO.forEach(function (s) {
        const pt = gameToWorld(s.x, s.y);
        map.addMarker({ lat: pt.lat, lng: pt.lng, className: 'is-station', html: '<i></i>', title: 'Station · ' + s.name });
    });
    if (recenter) { map.setView(MAP_VIEW.center.lat, MAP_VIEW.center.lng, MAP_VIEW.zoom); }
}

function mapSearch(raw) {
    const q = String(raw || '').trim().toLowerCase();
    const map = state.map;
    if (!q) { toast('Type a postal, unit, or @place'); return; }
    const ev = openEvents().find(function (e) {
        return [e.number, e.location, e.cross, e.postal, e.title, e.type].filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (ev) {
        const pt = mapEventPoint(ev);
        if (map) { map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.0)); }
        state.callId = ev.id;
        renderChrome();
        return;
    }
    const u = state.units.find(function (x) {
        return [x.unit, x.location, x.name].filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (u) {
        const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
        const pt = mapUnitPoint(u, ev);
        if (map) { map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.2)); }
        return;
    }
    if (/^\d{3,5}$/.test(q)) {
        const pt = mapPoint(0.31 + hash01('postal:' + q) * 0.10, 0.63 + hash01(q + ':py') * 0.09);
        if (map) { map.setView(pt.lat, pt.lng, 5.4); }
        toast('Postal ' + q);
        return;
    }
    toast('No location found for "' + raw + '"', 'alert');
}

/* ============================================================
   渲染总入口 / 视图切换
   ============================================================ */
function renderAll() {
    renderChrome();
    const isIncident = state.view === 'incident';
    const isMap = state.view === 'map';
    $('feIncident').hidden = !isIncident;
    $('feMapWrap').hidden = !isMap;
    $('fePanel').hidden = isIncident || isMap;
    if (isIncident) { renderIncident(); }
    else if (isMap) {
        ensureMap();
        drawMap(state.mapFirst);
        state.mapFirst = false;
        requestAnimationFrame(function () { if (state.map) { state.map.resize(); drawMap(false); } });
    } else {
        renderPanel();
    }
}

function switchView(view) {
    if (!VIEW_TITLES[view]) { return; }
    state.view = view;
    closeMenu();
    closeMore();
    renderAll();
}

function handleTool(id) {
    if (id !== 'back' && !state.session) {
        openLogin(false);
        toast('Log in to use the MDT', 'alert');
        return;
    }
    if (id === 'back') {
        if (state.view !== 'incident') { switchView('incident'); return; }
        if (document.referrer && document.referrer.indexOf(location.origin) === 0 && history.length > 1) { history.back(); }
        else { window.location.href = '/'; }
        return;
    }
    const tool = TOOLS.find(function (t) { return t.id === id; });
    if (!tool) { return; }
    if (id === 'call') {
        const u = myUnit();
        if (u && u.event && u.event !== '—') {
            const ev = state.events.find(function (e) { return e.number === u.event; });
            if (ev) { state.callId = ev.id; }
        }
        state.tab = 'comments';
        switchView('incident');
        return;
    }
    if (tool.view) { switchView(tool.view); }
}

/* ============================================================
   状态 / 动作
   ============================================================ */
function setMyStatus(status, opts) {
    const s = state.session;
    if (!s || !s.unitId) { openLogin(false); toast('Log in to change your status', 'alert'); return; }
    const u = myUnit();
    if (!u) { ensureSessionUnit(); }
    const unit = myUnit();
    if (!unit) { return; }
    unit.status = status;
    unit.time = clockOf();
    if (status === 'AVAILABLE') {
        const ev = unit.event && unit.event !== '—' ? state.events.find(function (e) { return e.number === unit.event; }) : null;
        if (ev) {
            if (!(opts && opts.keepCall)) { unit.event = '—'; unit.location = ''; }
        }
    }
    logUnitTime(unit.unit, statusMeta(status).short, unit.event !== '—' ? unit.event : '—');
    saveUnits();
    renderAll();
    toast(unit.unit + ' → ' + statusMeta(status).short);
}

function attachMyUnit(ev) {
    const s = state.session;
    if (!s || !s.unitId) { openLogin(false); toast('Log in to attach your unit', 'alert'); return; }
    let u = myUnit();
    if (!u) { ensureSessionUnit(); u = myUnit(); }
    if (!u) { return; }
    if (u.event === ev.number) { toast('Unit already on this call'); return; }
    u.event = ev.number;
    if (statusMeta(u.status).short === 'IN QUARTERS / AVL') { u.status = 'EN ROUTE'; }
    u.location = [ev.location, ev.cross].filter(Boolean).join(', ');
    u.time = clockOf();
    if (String(ev.status || '').toUpperCase() === 'PENDING') { ev.status = 'ACTIVE'; }
    addComment(ev, u.unit, statusMeta(u.status).short);
    addComment(ev, 'CAD', 'UNIT ATTACHED TO CALL = ' + u.unit);
    logUnitTime(u.unit, statusMeta(u.status).short, ev.number);
    saveUnits();
    saveEvents();
    renderAll();
    toast('Unit ' + u.unit + ' attached to ' + (ev.number || 'call'));
}

function handleAction(act) {
    const def = ACTIONS.find(function (a) { return a.id === act; });
    if (!def) { return; }
    if (!state.session) {
        openLogin(false);
        toast('Log in to use the MDT', 'alert');
        return;
    }
    if (def.reqCall && !hasActiveCall()) {
        toast('Requires an active call — attach your unit first', 'alert');
        return;
    }
    if (def.status) { setMyStatus(def.status); return; }
    if (act === 'trans') { openTransportModal(); return; }
    if (act === 'oos') { openOosModal(); return; }
    if (act === 'clear') { openDispositionModal(); return; }
    if (act === 'more') { toggleMore(); return; }
    if (act === 'units') { openUnitsModal(); return; }
    if (act === 'blackout') { $('feBlackout').hidden = false; return; }
    if (act === 'panic') { openPanicModal(); return; }
}

function hasActiveCall() {
    const u = myUnit();
    return !!(u && u.event && u.event !== '—');
}

function activeCallOfUnit() {
    const u = myUnit();
    if (!u || !u.event || u.event === '—') { return null; }
    return state.events.find(function (e) { return e.number === u.event; }) || null;
}

/* Trans — 运送病人：选择接收医院并记录为第二地点/备注 */
function openTransportModal() {
    const ev = activeCallOfUnit();
    if (!ev) { toast('Requires an active call — attach your unit first', 'alert'); return; }
    const facilities = ['Pillbox Medical Center', 'Mount Zonah Medical Center', 'St. Fiacre Hospital', 'Sandy Shores Medical', 'Paleto Bay Care Center'];
    openModal('Trans — Transport Destination',
        '<form id="feTransForm">'
        + '<p class="fe-modal-note">Transporting a patient on call <b>' + esc(ev.number) + '</b> (' + esc(String(ev.title || ev.type || '').toUpperCase()) + '). Record the receiving facility.</p>'
        + '<div class="fe-form-row"><label for="feTransDest">Facility</label><select id="feTransDest">' + facilities.map(function (f) { return '<option>' + esc(f) + '</option>'; }).join('') + '</select></div>'
        + '<div class="fe-form-row"><label for="feTransNote">Patient</label><input id="feTransNote" type="text" maxlength="80" placeholder="Patient name / condition (optional)"></div>'
        + '<div class="fe-modal-foot"><button type="button" class="fe-chipbtn" id="feTransCancel">Cancel</button><button type="submit" class="fe-chipbtn is-primary">Start Transport</button></div>'
        + '</form>');
    $('feTransCancel').addEventListener('click', closeModal);
    $('feTransDest').focus();
    $('feTransForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const dest = $('feTransDest').value;
        const note = $('feTransNote').value.trim();
        addComment(ev, actorName(), 'TRANSPORTING TO ' + dest.toUpperCase() + (note ? ' — ' + note : ''));
        saveEvents();
        closeModal();
        setMyStatus('TRANSPORTING');
        toast('Transporting to ' + dest);
    });
}

/* OOS — 需填写原因 */
function openOosModal() {
    if (!state.session || !state.unitId) { openLogin(false); toast('Log in first', 'alert'); return; }
    const reasons = ['Meal break', 'Fuel', 'Paperwork', 'Restock supplies', 'Vehicle maintenance', 'Training', 'Other'];
    openModal('OOS — Out of Service',
        '<form id="feOosForm">'
        + '<p class="fe-modal-note">Set <b>' + esc(state.unitId) + '</b> out of service with a reason. Unavailable for dispatch until cleared.</p>'
        + '<div class="fe-form-row"><label for="feOosReason">Reason</label><select id="feOosReason">' + reasons.map(function (r) { return '<option>' + esc(r) + '</option>'; }).join('') + '</select></div>'
        + '<div class="fe-form-row"><label for="feOosNote">Note</label><input id="feOosNote" type="text" maxlength="100" placeholder="Optional"></div>'
        + '<div class="fe-modal-foot"><button type="button" class="fe-chipbtn" id="feOosCancel">Cancel</button><button type="submit" class="fe-chipbtn is-primary">Go Out of Service</button></div>'
        + '</form>');
    $('feOosCancel').addEventListener('click', closeModal);
    $('feOosReason').focus();
    $('feOosForm').addEventListener('submit', function (e) {
        e.preventDefault();
        let u = myUnit();
        if (!u) { ensureSessionUnit(); u = myUnit(); }
        if (!u) { return; }
        const call = activeCallOfUnit();
        const reason = $('feOosReason').value;
        const note = $('feOosNote').value.trim();
        if (call) { addComment(call, u.unit, 'OUT OF SERVICE — ' + reason + (note ? ' (' + note + ')' : '')); saveEvents(); }
        u.status = 'OUT OF SERVICE';
        u.time = clockOf();
        u.oosReason = reason + (note ? ' — ' + note : '');
        u.event = '—';
        u.location = '';
        logUnitTime(u.unit, 'OUT OF SERVICE', call ? 'CLR ' + call.number : 'OOS');
        saveUnits();
        closeModal();
        renderAll();
        toast(u.unit + ' → OUT OF SERVICE · ' + reason);
    });
}

function openDispositionModal() {
    if (!state.session || !state.unitId) { openLogin(false); toast('Log in first', 'alert'); return; }
    const disp = ['Treated & Released', 'Transported', 'Refused Care', 'No Patient Found', 'Fire Contained', 'Cancelled', 'Handed Over to PD'];
    openModal('Clear with Disposition',
        '<form id="feDispForm">'
        + '<p class="fe-modal-note">Clear <b>' + esc(state.unitId) + '</b> from ' + (currentEvent() ? 'call <b>' + esc(currentEvent().number) + '</b>' : 'duty') + ' with a disposition.</p>'
        + '<div class="fe-form-row"><label for="feDispSel">Disposition</label><select id="feDispSel">' + disp.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('') + '</select></div>'
        + '<div class="fe-form-row"><label for="feDispNote">Note</label><input id="feDispNote" type="text" maxlength="120" placeholder="Optional"></div>'
        + '<div class="fe-modal-foot"><button type="button" class="fe-chipbtn" id="feDispCancel">Cancel</button><button type="submit" class="fe-chipbtn is-primary">Clear</button></div>'
        + '</form>');
    $('feDispCancel').addEventListener('click', closeModal);
    $('feDispSel').focus();
    $('feDispForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const sel = $('feDispSel').value;
        const note = $('feDispNote').value.trim();
        const text = sel + (note ? ' — ' + note : '');
        const u = myUnit();
        const ev = currentEvent() || (u && u.event !== '—' ? state.events.find(function (x) { return x.number === u.event; }) : null);
        if (ev) { addComment(ev, u ? u.unit : actorName(), 'CLEAR: ' + text); saveEvents(); }
        if (u) {
            u.event = '—';
            u.status = 'AVAILABLE';
            u.location = '';
            u.time = clockOf();
            saveUnits();
            logUnitTime(u.unit, 'IN QUARTERS / AVL', 'CLR ' + (ev ? ev.number : ''));
        }
        closeModal();
        renderAll();
        toast('Cleared — ' + sel);
    });
}

function openUnitsModal() {
    const ev = currentEvent();
    const u = myUnit();
    const rows = state.units.slice().sort(function (a, b) { return String(a.unit).localeCompare(String(b.unit)); }).map(function (x) {
        const meta = statusMeta(x.status);
        const onCall = ev && x.event === ev.number;
        return '<div class="fe-kv"><label>' + esc(x.unit) + '</label><b style="flex:1">' + esc(meta.short) + ' · ' + esc(DEPT_CODE[x.agency] || '') + (x.location ? ' · ' + esc(x.location) : '') + '</b>'
            + (ev ? (onCall ? '<button type="button" class="fe-chipbtn" data-um-detach="' + esc(x.unit) + '">Detach</button>' : '<button type="button" class="fe-chipbtn is-primary" data-um-attach="' + esc(x.unit) + '">Attach</button>') : '')
            + '</div>';
    }).join('');
    openModal('Units — ' + (ev ? 'Call ' + (ev.number || '') : 'Fire / EMS'),
        '<div class="fe-modal-body" style="padding:0">'
        + (rows || '<p class="fe-modal-note">No Fire / EMS units available.</p>')
        + '<p class="fe-modal-note">' + (u ? 'Your unit: ' + esc(u.unit) : 'Log in to attach your own unit.') + '</p></div>', { wide: true });
    $('feModalBody').querySelectorAll('[data-um-attach]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            const target = state.units.find(function (x) { return x.unit === btn.dataset.umAttach; });
            if (!target || !ev) { return; }
            target.event = ev.number;
            if (statusMeta(target.status).short === 'IN QUARTERS / AVL') { target.status = 'EN ROUTE'; }
            target.location = [ev.location, ev.cross].filter(Boolean).join(', ');
            target.time = clockOf();
            if (String(ev.status || '').toUpperCase() === 'PENDING') { ev.status = 'ACTIVE'; }
            addComment(ev, target.unit, statusMeta(target.status).short);
            addComment(ev, 'CAD', 'UNIT ATTACHED TO CALL = ' + target.unit);
            logUnitTime(target.unit, statusMeta(target.status).short, ev.number);
            saveUnits();
            saveEvents();
            closeModal();
            renderAll();
            toast(target.unit + ' attached to ' + (ev.number || 'call'));
        });
    });
    $('feModalBody').querySelectorAll('[data-um-detach]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            const target = state.units.find(function (x) { return x.unit === btn.dataset.umDetach; });
            if (!target || !ev) { return; }
            target.event = '—';
            if (target.status !== 'OUT OF SERVICE') { target.status = 'AVAILABLE'; }
            target.location = '';
            target.time = clockOf();
            addComment(ev, 'CAD', 'UNIT REMOVED FROM CALL = ' + target.unit);
            logUnitTime(target.unit, 'IN QUARTERS / AVL', 'REMOVED ' + ev.number);
            saveUnits();
            saveEvents();
            closeModal();
            renderAll();
            toast(target.unit + ' detached');
        });
    });
}

function openPanicModal() {
    openModal('PANIC',
        '<div class="fe-modal-body" style="padding:0">'
        + '<p class="fe-modal-note">Raise a <b>PANIC</b> alert? Dispatch and all Fire / EMS units will be notified that you need immediate help.</p>'
        + '<div class="fe-modal-foot"><button type="button" class="fe-chipbtn" id="fePanicCancel">Cancel</button><button type="button" class="fe-chipbtn is-primary" id="fePanicGo" style="background:#cf3a30;border-color:#b5322a">Raise Panic</button></div></div>');
    $('fePanicCancel').addEventListener('click', function () { closeModal(); closePanicMenu(); });
    $('fePanicGo').addEventListener('click', function () {
        closeModal();
        const u = myUnit();
        const ev = currentEvent() || (u && u.event !== '—' ? state.events.find(function (x) { return x.number === u.event; }) : null);
        if (!u) { toast('Log in first to raise PANIC', 'alert'); return; }
        u.status = 'PANIC';
        u.time = clockOf();
        logUnitTime(u.unit, 'PANIC', ev ? ev.number : '—');
        saveUnits();
        if (ev) {
            ev.priority = 'ALERT';
            addComment(ev, u.unit, 'PANIC BUTTON ACTIVATED');
            addComment(ev, 'CAD', 'PANIC ALERT — ALL UNITS RESPOND TO ' + u.unit + (u.location ? ' AT ' + u.location.toUpperCase() : ''));
            saveEvents();
        }
        renderAll();
        toast('PANIC raised for ' + u.unit + ' — all units notified', 'alert');
    });
}

function closePanicMenu() {
    if ($('feModalOverlay').hidden && !state.modalOpen) { /* noop */ }
}

/* ---------- More 下拉 ---------- */
function toggleMore() {
    if (state.moreOpen) { closeMore(); return; }
    closeMore();
    const drop = document.createElement('div');
    drop.className = 'fe-more-drop';
    drop.id = 'feMoreDrop';
    drop.innerHTML = ''
        + '<button type="button" data-more="backinq">Back in Quarters (Avl)</button>'
        + '<button type="button" data-more="comment">Add Comment on Current Call</button>'
        + '<button type="button" data-more="patient">Add / Edit Patient</button>'
        + '<button type="button" data-more="police">Request Police Backup</button>'
        + '<button type="button" data-more="newcall">New Call</button>'
        + '<hr>'
        + '<button type="button" data-more="theme">Toggle Light / Dark</button>'
        + '<button type="button" data-more="logout">Log Out</button>';
    document.body.appendChild(drop);
    const btn = document.querySelector('.fe-sbtn[data-act="more"]');
    const rect = btn ? btn.getBoundingClientRect() : { left: 200, top: 200, right: 280 };
    const w = drop.offsetWidth;
    const h = drop.offsetHeight;
    let left = rect.right - w;
    if (left < 8) { left = 8; }
    let top = rect.bottom + 4;
    if (top + h > window.innerHeight - 8) { top = Math.max(8, rect.top - h - 4); }
    drop.style.left = left + 'px';
    drop.style.top = top + 'px';
    state.moreOpen = true;
    drop.addEventListener('click', function (e) {
        e.stopPropagation();
        const item = e.target.closest('[data-more]');
        if (!item) { return; }
        closeMore();
        handleMore(item.dataset.more);
    });
}

function closeMore() {
    const drop = $('feMoreDrop');
    if (drop) { drop.remove(); }
    state.moreOpen = false;
}

function handleMore(act) {
    if (act === 'backinq') { setMyStatus('AVAILABLE'); return; }
    if (act === 'comment') {
        switchView('incident');
        state.tab = 'comments';
        renderAll();
        const input = $('feCommentInput');
        if (input) { input.focus(); }
        return;
    }
    if (act === 'patient') {
        switchView('incident');
        state.tab = 'patient';
        renderAll();
        return;
    }
    if (act === 'police') {
        const ev = currentEvent();
        if (!ev) { toast('No active call', 'alert'); return; }
        addComment(ev, actorName(), 'REQUESTING POLICE BACKUP');
        saveEvents();
        renderAll();
        toast('Police backup requested on ' + (ev.number || ''));
        return;
    }
    if (act === 'newcall') { switchView('newcall'); return; }
    if (act === 'theme') { toggleTheme(); return; }
    if (act === 'logout') { logout(); }
}

function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    writeJson(THEME_KEY, state.theme);
    renderChrome();
    toast(state.theme === 'light' ? 'Light theme' : 'Dark theme');
}

/* ============================================================
   菜单 / 登录 / 弹窗
   ============================================================ */
function toggleMenu(name) {
    const drop = $('feMenuDrop');
    if (state.menuOpen === name) { closeMenu(); return; }
    state.menuOpen = name;
    const btn = document.querySelector('.fe-menus > button[data-menu="' + name + '"]');
    const items = MENUS[name] || [];
    drop.innerHTML = items.map(function (it) {
        if (it.sep) { return '<hr>'; }
        return '<button type="button" data-menu-act="' + esc(it.act) + '">' + esc(it.label) + '</button>';
    }).join('');
    drop.style.left = (btn ? btn.offsetLeft : 0) + 'px';
    drop.hidden = false;
    document.querySelectorAll('.fe-menus > button').forEach(function (b) {
        b.classList.toggle('is-open', b.dataset.menu === name);
    });
    drop.querySelectorAll('[data-menu-act]').forEach(function (item) {
        item.addEventListener('click', function () {
            const act = item.dataset.menuAct;
            closeMenu();
            handleMenuAct(act);
        });
    });
}

function closeMenu() {
    state.menuOpen = '';
    $('feMenuDrop').hidden = true;
    document.querySelectorAll('.fe-menus > button').forEach(function (b) { b.classList.remove('is-open'); });
}

function handleMenuAct(act) {
    if (act.indexOf('view:') === 0) { switchView(act.slice(5)); return; }
    if (act === 'login') { openLogin(true); return; }
    if (act === 'logout') { logout(); return; }
    if (act === 'hub') { window.location.href = '/'; return; }
    if (act === 'dispatch') { window.location.href = '/dispatch'; return; }
    if (act === 'displaycall') {
        const u = myUnit();
        if (u && u.event && u.event !== '—') {
            const ev = state.events.find(function (e) { return e.number === u.event; });
            if (ev) { state.callId = ev.id; }
        }
        state.tab = 'comments';
        switchView('incident');
        return;
    }
    if (act === 'refresh') { loadLiveData(); renderAll(); toast('Live data refreshed'); return; }
    if (act === 'station') {
        const s = state.session;
        toast(s ? 'Station: ' + (s.station || STATIONS[0]) + ' · Unit ' + (s.unitId || '—') : 'Not logged in');
        return;
    }
    if (act === 'theme') { toggleTheme(); return; }
    if (act === 'report:pcr' || act === 'report:incident' || act === 'report:fire') { openReportModal(act.slice(7)); return; }
    if (act === 'shortcuts') {
        openModal('Keyboard Shortcuts',
            '<div class="fe-modal-body" style="padding:0">'
            + '<div class="fe-kv"><label>F1</label><b>Back — return to call view / hub</b></div>'
            + '<div class="fe-kv"><label>F3</label><b>Queries</b></div>'
            + '<div class="fe-kv"><label>F4</label><b>Calls</b></div>'
            + '<div class="fe-kv"><label>F5</label><b>New Call</b></div>'
            + '<div class="fe-kv"><label>F7</label><b>Patient Lookup</b></div>'
            + '<div class="fe-kv"><label>F8</label><b>Map</b></div>'
            + '<div class="fe-kv"><label>F9</label><b>Display Call</b></div>'
            + '<div class="fe-kv"><label>F12</label><b>Clear w/ Dispo</b></div>'
            + '<div class="fe-kv"><label>Esc</label><b>Close dialog / menu</b></div>'
            + '</div>');
        return;
    }
    if (act === 'about') {
        openModal('About T3 CAD Mobile',
            '<div class="fe-modal-body" style="padding:0">'
            + '<p class="fe-modal-note">T3 CAD Mobile — Fire &amp; EMS MDT. Calls and units are shared live with the Dispatch console and the portal in this browser.</p>'
            + '<div class="fe-kv"><label>Build</label><b>T3 CAD Mobile · Fire &amp; EMS</b></div>'
            + '<div class="fe-kv"><label>Agency</label><b>' + esc(DEPT_CODE[pageAgency]) + ' — ' + esc(AGENCY_LABEL[pageAgency]) + '</b></div>'
            + '<div class="fe-kv"><label>Map</label><b>GTA V satellite tile pyramid · gtamap.js</b></div>'
            + '</div>');
    }
}

function openModal(title, html, opts) {
    $('feModalTitle').textContent = title;
    $('feModalBody').innerHTML = html;
    $('feModal').classList.toggle('is-wide', !!(opts && opts.wide));
    $('feModalOverlay').hidden = false;
    state.modalOpen = true;
}

function closeModal() {
    $('feModalOverlay').hidden = true;
    state.modalOpen = false;
}

function openReportModal(kind) {
    const titles = { pcr: 'Patient Care Report', incident: 'Incident Report', fire: 'Fire Investigation Note' };
    const ev = currentEvent();
    openModal(titles[kind] || 'Report',
        '<form id="feReportForm">'
        + (ev ? '<p class="fe-modal-note">Call <b>' + esc(ev.number) + '</b> · ' + esc(ev.title || ev.type || '') + '</p>' : '<p class="fe-modal-note">No call selected — report will be filed standalone.</p>')
        + '<div class="fe-form-row"><label for="feRpSubject">Subject</label><input id="feRpSubject" type="text" maxlength="80" placeholder="Report subject" required></div>'
        + '<div class="fe-form-col"><label for="feRpText">Narrative</label><textarea id="feRpText" rows="4" placeholder="Narrative…" style="min-height:90px"></textarea></div>'
        + '<div class="fe-modal-foot"><button type="button" class="fe-chipbtn" id="feRpCancel">Cancel</button><button type="submit" class="fe-chipbtn is-primary">Submit Report</button></div>'
        + '</form>', { wide: true });
    $('feRpCancel').addEventListener('click', closeModal);
    $('feRpText').focus();
    $('feReportForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const subject = $('feRpSubject').value.trim();
        if (!subject) { toast('Subject is required', 'alert'); return; }
        const text = $('feRpText').value.trim();
        if (ev) {
            addComment(ev, actorName(), (titles[kind] || 'REPORT').toUpperCase() + ' FILED: ' + subject + (text ? ' — ' + text.slice(0, 140) : ''));
            saveEvents();
        }
        closeModal();
        renderAll();
        toast((titles[kind] || 'Report') + ' submitted');
    });
}

/* ---------- 登录 / 注销 ---------- */
function fillLoginSelects(dept, selApp, selUnit) {
    const apps = APPARATUS[dept] || APPARATUS.fire;
    $('feLgApp').innerHTML = apps.map(function (a) { return '<option value="' + a.id + '">' + esc(a.label) + ' (' + a.id + ')</option>'; }).join('');
    const app = selApp || (apps[0] ? apps[0].id : '');
    $('feLgApp').value = app;
    $('feLgUnit').value = selUnit || app;
    const ranks = RANKS[dept] || RANKS.fire;
    $('feLgRank').innerHTML = ranks.map(function (r) { return '<option>' + esc(r) + '</option>'; }).join('');
    fillCapLists([]);
    updatePreview();
}

function fillCapLists(selected) {
    const avail = CAPABILITIES.filter(function (c) { return selected.indexOf(c.id) < 0; });
    $('feLgCapAvail').innerHTML = avail.map(function (c) { return '<option value="' + c.id + '">' + esc(c.label) + '</option>'; }).join('');
    $('feLgCapSel').innerHTML = CAPABILITIES.filter(function (c) { return selected.indexOf(c.id) >= 0; }).map(function (c) { return '<option value="' + c.id + '">' + esc(c.label) + '</option>'; }).join('');
}

function selectedCaps() {
    return Array.prototype.map.call($('feLgCapSel').options, function (o) { return o.value; });
}

function updatePreview() {
    const dept = $('feLgDept').value;
    const unit = ($('feLgUnit').value.trim() || $('feLgApp').value || '').toUpperCase();
    $('feLgPreview').textContent = (DEPT_CODE[dept] || dept) + ' ' + unit + ' responds as IN QUARTERS / AVL';
}

function openLogin(isModify) {
    const s = state.session;
    const dept = (s && s.agency) || (isModify ? $('feLgDept').value : pageAgency);
    $('feLgDept').value = dept;
    if (s) {
        fillLoginSelects(dept, s.apparatus, s.unitId);
        $('feLgRank').value = s.rank && (RANKS[dept] || []).indexOf(s.rank) >= 0 ? s.rank : $('feLgRank').value;
        $('feLgName').value = s.name || '';
        $('feLgBadge').value = s.badge || '';
        fillCapLists(s.caps || []);
    } else {
        // 预填：优先使用该机构当前已在线的单位
        const online = state.units.find(function (u) { return u.agency === dept; });
        const apps = APPARATUS[dept] || APPARATUS.fire;
        let app = apps[0] ? apps[0].id : '';
        let unit = app;
        if (online) { unit = online.unit; const found = apps.find(function (a) { return a.id === online.unit; }); if (found) { app = found.id; } }
        fillLoginSelects(dept, app, unit);
    }
    document.querySelector('.fe-login-brand b').textContent = 'T3 CAD';
    $('feLoginOverlay').hidden = false;
    if (!s) { $('feLgName').focus(); }
}

function closeLogin() {
    $('feLoginOverlay').hidden = true;
}

function submitLogin() {
    const dept = $('feLgDept').value;
    const unitId = ($('feLgUnit').value.trim() || $('feLgApp').value || '').toUpperCase();
    const name = $('feLgName').value.trim();
    const rank = $('feLgRank').value;
    if (!unitId) { toast('Pick an apparatus or enter a unit number', 'alert'); $('feLgUnit').focus(); return; }
    if (!name) { toast('Enter your name for the MDT profile', 'alert'); $('feLgName').focus(); return; }
    const station = (state.session && state.session.station) || $('feStation').value || STATIONS[0];
    state.session = {
        agency: dept,
        station: station,
        apparatus: $('feLgApp').value,
        unitId: unitId,
        rank: rank,
        name: name,
        badge: $('feLgBadge').value.trim(),
        caps: selectedCaps()
    };
    state.unitId = unitId;
    writeJson(SESSION_KEY, state.session);
    ensureSessionUnit();
    logUnitTime(unitId, 'IN QUARTERS / AVL', 'LOGON');
    closeLogin();
    toast('Logged in as ' + unitId + ' · ' + DEPT_CODE[dept]);
    // 若我的单位当前已有呼叫，直接显示该呼叫
    const u = myUnit();
    if (u && u.event && u.event !== '—') {
        const ev = state.events.find(function (e) { return e.number === u.event; });
        if (ev) { state.callId = ev.id; }
    }
    renderAll();
}

function logout() {
    state.session = null;
    state.unitId = '';
    try { localStorage.removeItem(SESSION_KEY); } catch (err) { /* 忽略 */ }
    renderAll();
    openLogin(false);
    toast('Logged out');
}

/* ============================================================
   事件绑定 / 启动
   ============================================================ */
function bindEvents() {
    // 菜单
    document.querySelectorAll('.fe-menus > button').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            toggleMenu(btn.dataset.menu);
        });
    });
    document.addEventListener('mousedown', function (e) {
        if (state.menuOpen && !e.target.closest('#feMenuDrop') && !e.target.closest('.fe-menus')) { closeMenu(); }
        if (state.moreOpen && !e.target.closest('#feMoreDrop') && !e.target.closest('.fe-sbtn[data-act="more"]')) { closeMore(); }
    });

    // 标题栏
    $('feThemeBtn').addEventListener('click', toggleTheme);
    $('feFullBtn').addEventListener('click', function () {
        if (document.fullscreenElement) { document.exitFullscreen(); }
        else if (document.documentElement.requestFullscreen) { document.documentElement.requestFullscreen().catch(function () { /* 忽略 */ }); }
    });
    $('feHubBtn').addEventListener('click', function () { window.location.href = '/'; });

    // 状态行
    $('feStation').addEventListener('change', function (e) {
        const val = e.target.value;
        if (state.session) { state.session.station = val; writeJson(SESSION_KEY, state.session); }
        const u = myUnit();
        if (u) { u.station = val; saveUnits(); }
        renderChrome();
        toast('Station set to ' + val);
    });
    $('fePanicTop').addEventListener('click', openPanicModal);

    // 呼叫主界面
    $('feTabs').addEventListener('click', function (e) {
        const btn = e.target.closest('.fe-tab');
        if (!btn) { return; }
        state.tab = btn.dataset.tab;
        renderIncident();
    });
    $('feCommentForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const ev = currentEvent();
        if (!ev) { return; }
        const input = $('feCommentInput');
        const text = input.value.trim();
        if (!text) { toast('Enter a comment first', 'alert'); return; }
        addComment(ev, actorName(), text);
        saveEvents();
        input.value = '';
        renderIncident();
    });
    $('feSelfAssign').addEventListener('click', function () {
        const ev = currentEvent();
        if (!ev) { return; }
        attachMyUnit(ev);
    });
    $('feEmptyNew').addEventListener('click', function () { switchView('newcall'); });
    $('feEmptyCalls').addEventListener('click', function () { switchView('calls'); });

    // 地图
    $('feMapSearch').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); mapSearch(e.target.value); }
    });
    document.querySelectorAll('[data-fezoom]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            if (state.map) { state.map.zoomBy(btn.dataset.fezoom === 'in' ? 0.5 : -0.5); }
        });
    });

    // 登录弹窗
    $('feLgDept').addEventListener('change', function () {
        const dept = $('feLgDept').value;
        const online = state.units.find(function (u) { return u.agency === dept; });
        const apps = APPARATUS[dept] || APPARATUS.fire;
        let app = apps[0] ? apps[0].id : '';
        let unit = app;
        if (online) { unit = online.unit; const f = apps.find(function (a) { return a.id === online.unit; }); if (f) { app = f.id; } }
        fillLoginSelects(dept, app, unit);
    });
    $('feLgApp').addEventListener('change', function () {
        $('feLgUnit').value = $('feLgApp').value;
        updatePreview();
    });
    $('feLgUnit').addEventListener('input', updatePreview);
    $('feCapAdd').addEventListener('click', function () {
        const sel = Array.prototype.map.call($('feLgCapAvail').selectedOptions, function (o) { return o.value; });
        if (!sel.length) { return; }
        fillCapLists(selectedCaps().concat(sel));
    });
    $('feCapRemove').addEventListener('click', function () {
        const rem = Array.prototype.map.call($('feLgCapSel').selectedOptions, function (o) { return o.value; });
        if (!rem.length) { return; }
        fillCapLists(selectedCaps().filter(function (c) { return rem.indexOf(c) < 0; }));
    });
    $('feLoginForm').addEventListener('submit', function (e) { e.preventDefault(); submitLogin(); });
    $('feLoginClose').addEventListener('click', closeLogin);
    $('feLoginHub').addEventListener('click', function () { window.location.href = '/'; });

    // 通用弹窗 / 黑屏
    $('feModalClose').addEventListener('click', closeModal);
    $('feModalOverlay').addEventListener('mousedown', function (e) { if (e.target === $('feModalOverlay')) { closeModal(); } });
    $('feBlackoutExit').addEventListener('click', function () { $('feBlackout').hidden = true; });
    $('feBlackout').addEventListener('click', function () { $('feBlackout').hidden = true; });

    // 键盘
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            if ($('feMoreDrop')) { closeMore(); return; }
            if (state.menuOpen) { closeMenu(); return; }
            if (state.modalOpen) { closeModal(); return; }
            if (!$('feLoginOverlay').hidden) { closeLogin(); return; }
            return;
        }
        if (!$('feModalOverlay').hidden || !$('feLoginOverlay').hidden) { return; }
        const map = { F1: 'back', F3: 'queries', F4: 'calls', F5: 'newcall', F7: 'patient', F8: 'map', F9: 'call', F12: 'clear' };
        if (map[e.key]) {
            e.preventDefault();
            if (e.key === 'F12') { handleAction('clear'); return; }
            if (e.key === 'F1') { handleTool('back'); return; }
            handleTool(map[e.key]);
        }
    });

    window.addEventListener('resize', function () { if (state.map) { state.map.resize(); } });
}

function startClock() {
    setInterval(function () {
        const ev = currentEvent();
        if (ev && state.view === 'incident') {
            const age = $('feCallAge');
            if (age) { age.textContent = 'AGE ' + ageStr(ev); }
        }
    }, 1000);
}

function init() {
    loadLocalData();
    loadLiveData();
    if (state.session && state.session.unitId) {
        state.unitId = state.session.unitId;
        ensureSessionUnit();
    }
    // 默认选中：我的单位所在的呼叫 → 否则第一条未关闭呼叫
    const u = myUnit();
    let def = null;
    if (u && u.event && u.event !== '—') { def = state.events.find(function (e) { return e.number === u.event; }); }
    if (!def) { def = openEvents()[0] || state.events[0] || null; }
    state.callId = def ? def.id : '';
    bindEvents();
    renderAll();
    startClock();
    if (!state.session) { openLogin(false); }

    // 与 Dispatch 实时同步
    setInterval(function () {
        const ae = document.activeElement;
        if (state.modalOpen || !$('feLoginOverlay').hidden || state.menuOpen || state.moreOpen) { return; }
        if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) { return; }
        const rawE = localStorage.getItem(EVENTS_KEY) || '';
        const rawU = localStorage.getItem(UNITS_KEY) || '';
        if (rawE !== state.lastRawEvents || rawU !== state.lastRawUnits) {
            loadLiveData();
            if (!state.callId) {
                const open = openEvents();
                state.callId = open[0] ? open[0].id : '';
            }
            renderAll();
        }
    }, 1800);
}

init();
