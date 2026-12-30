// T3 CAD — Dispatch Console（PulseCAD Desktop 风格）
// 结构：标题栏 / 工具栏 / 状态行 / 终端标签 / 三栏工作区（单位+地图 | 进行中+待处理 | 事件详情）/ CMD 命令栏 / 底栏
// 数据：t3_dispatch_events 与 t3_dispatch_units（与 Police / Fire / EMS MDT 及门户共享），
//       其余（操作员、静音、布局折叠）为本页本地偏好。
//
// 实时单位接入（游戏侧）API 保持兼容：window.T3Dispatch
//   setUnits(list) / updateUnit(raw) / clearUnits() / focusUnit(unit) / gameToWorld(x, y)
//   setUnitStatus(unit, status) / dispatchUnitToEvent(unit, eventNumber) / unassignUnit(unit) / removeUnit(unit)
//   on(type, fn) / units / selectedEvent

import { createTileMap } from './gtamap.js';

const $ = function (id) { return document.getElementById(id); };

const EVENTS_KEY = 't3_dispatch_events';
const UNITS_KEY = 't3_dispatch_units';
const ALERTS_KEY = 't3_police_alerts';
const INBOX_KEY = 't3_police_inbox';
const OPERATOR_KEY = 't3_dispatch_operator';
const MUTED_KEY = 't3_dispatch_muted';
const GROUPS_KEY = 't3_dispatch_groups';

/* ============================================================
   工具函数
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

function toast(message, tone) {
    const root = $('dspToast');
    if (!root) { return; }
    const node = document.createElement('div');
    node.className = 'dp-toast' + (tone === 'alert' ? ' is-alert' : '');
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
    newCall: '<svg viewBox="0 0 24 24"><path d="M6 3.4c.9 0 1.7.5 1.9 1.4l.8 2.6c.2.8-.1 1.6-.9 2l-1.1.9a11 11 0 004.8 4.8l.9-1.1c.4-.8 1.2-1.1 2-.9l2.6.8c.9.2 1.4 1 1.4 1.9v1.9c0 1.2-1 2.1-2.1 2C9.2 19.1 4.9 14.8 4.1 6.5c-.1-1.1.8-2.1 1.9-2.1z" fill="#2f74d0"/><path d="M18 2.6v5M15.5 5.1h5" stroke="#2f74d0" stroke-width="2.2" stroke-linecap="round"/></svg>',
    board: '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.2" fill="#dbe8fa"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.2" fill="#dbe8fa"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.2" fill="#dbe8fa"/><rect x="13" y="13" width="7.5" height="7.5" rx="1.2" fill="#f0a03c"/></svg>',
    phone911: '<svg viewBox="0 0 24 24"><path d="M6 3.4c.9 0 1.7.5 1.9 1.4l.8 2.6c.2.8-.1 1.6-.9 2l-1.1.9a11 11 0 004.8 4.8l.9-1.1c.4-.8 1.2-1.1 2-.9l2.6.8c.9.2 1.4 1 1.4 1.9v1.9c0 1.2-1 2.1-2.1 2C9.2 19.1 4.9 14.8 4.1 6.5c-.1-1.1.8-2.1 1.9-2.1z" fill="#ffffff"/></svg>',
    mapPin: '<svg viewBox="0 0 24 24"><path d="M12 2.2c-4.2 0-7.5 3.2-7.5 7.3 0 5.4 7.5 12.3 7.5 12.3s7.5-6.9 7.5-12.3c0-4.1-3.3-7.3-7.5-7.3z" fill="#e2691f"/><circle cx="12" cy="9.4" r="2.7" fill="#ffffff"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="10.4" cy="10.4" r="6.2" fill="none" stroke="#2f74d0" stroke-width="2.4"/><path d="M15.2 15.2L21 21" stroke="#2f74d0" stroke-width="2.6" stroke-linecap="round"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.6 10-6.6S22 12 22 12s-3.6 6.6-10 6.6S2 12 2 12z" fill="none" stroke="#1c4f87" stroke-width="1.9"/><circle cx="12" cy="12" r="3" fill="#1c4f87"/></svg>',
    mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5.2" width="18" height="13.6" rx="1.4" fill="#2f74d0"/><path d="M3.5 6.2L12 13l8.5-6.8" fill="none" stroke="#ffffff" stroke-width="1.7"/></svg>',
    headset: '<svg viewBox="0 0 24 24"><path d="M4 13v-1a8 8 0 0116 0v1" fill="none" stroke="#1c4f87" stroke-width="2"/><rect x="2.8" y="12.6" width="4.2" height="6.4" rx="1.6" fill="#1c4f87"/><rect x="17" y="12.6" width="4.2" height="6.4" rx="1.6" fill="#1c4f87"/><path d="M19 19.2c0 1.5-1.6 2.6-3.6 2.6H13" fill="none" stroke="#1c4f87" stroke-width="1.7" stroke-linecap="round"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><rect x="2.6" y="6.6" width="13" height="10.8" rx="1.8" fill="#5c6673"/><path d="M16 10l5.4-3.2v10.4L16 14z" fill="#8a94a1"/><circle cx="9" cy="12" r="2.8" fill="#1f2c3d"/></svg>',
    more: '<svg viewBox="0 0 24 24"><path d="M5.5 9l6.5 6.5L18.5 9" fill="none" stroke="#2a3038" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    phoneMini: '<svg viewBox="0 0 24 24"><path d="M6 3.6c.9 0 1.6.5 1.8 1.4l.7 2.3c.2.7-.1 1.4-.8 1.8l-.9.8a10 10 0 004.3 4.3l.8-.9c.4-.7 1.1-1 1.8-.8l2.3.7c.9.2 1.4.9 1.4 1.8v1.6c0 1.1-.9 2-2 1.9C9.4 18.9 5.1 14.6 4.1 6.5c-.1-1.1.9-2.9 1.9-2.9z" fill="currentColor"/></svg>',
    gearMini: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="3"/><path d="M12 2.6v3M12 18.4v3M2.6 12h3M18.4 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'
};

/* ============================================================
   常量 / 种子数据
   ============================================================ */
const CALL_TYPES = ['SHOTS FIRED/SHOTS HEARD', 'ROBBERY', 'BURGLARY', 'ASSAULT', 'DISTURBANCE', 'TRAFFIC STOP', 'TRAFFIC COLLISION', 'FALL VICTIM', 'VEHICLE FIRE', 'ALARM', 'WELFARE CHECK', 'SUSPICIOUS PERSON', 'TRESPASSING', 'PROPERTY DAMAGE ACCIDENT', 'MEDICAL AID', 'PURSUIT', 'OFFICER DOWN'];

const UNIT_STATUSES = [
    { v: 'AVAILABLE', l: 'OK / CODE 4', cls: '' },
    { v: 'EN ROUTE', l: 'ENROUTE', cls: 'is-enroute' },
    { v: 'ON SCENE', l: 'ON SCENE', cls: '' },
    { v: 'STAGING', l: 'STAGING', cls: 'is-staging' },
    { v: 'OUT OF SERVICE', l: 'OUT OF SERV', cls: 'is-off' },
    { v: 'OFF DUTY', l: 'OFF DUTY', cls: 'is-off' }
];

const DEPT_LABELS = { police: 'LSPD', fire: 'SAFD', ems: 'LSEMS', sheriff: 'LSSD', hp: 'SAHP' };

const AGENCY_CLASS = { police: '', fire: 'is-fire', ems: 'is-ems', sheriff: 'is-sheriff', hp: 'is-hwp' };

const TOOLBAR = [
    { id: 'newcall', key: 'F3', label: 'New Call', icon: 'newCall', act: 'newcall' },
    { id: 'board', key: 'F1', label: 'Board', icon: 'board', act: 'board' },
    { id: '911', key: 'F2', label: '911', icon: 'phone911', act: '911', cls: 'is-911', badge: 'pending' },
    { id: 'map', key: 'F4', label: 'Map', icon: 'mapPin', act: 'map' },
    { id: 'lookup', key: 'F5', label: 'Lookup', icon: 'search', act: 'lookup' },
    { id: 'bolos', key: 'F7', label: 'BOLOs', icon: 'eye', act: 'bolos', badge: 'bolos' },
    { id: 'messages', key: 'F6', label: 'Messages', icon: 'mail', act: 'messages', badge: 'inbox', badgeBlue: true },
    { id: 'dispatchers', key: 'F10', label: 'Dispatchers', icon: 'headset', act: 'dispatchers' },
    { id: 'hits', label: 'Hits', icon: '', act: 'hits', hits: true },
    { id: 'cams', label: 'Unit Cams', icon: 'cam', act: 'cams' },
    { id: 'more', label: 'More', icon: 'more', act: 'more' }
];

const DETAIL_TABS = [
    { id: 'comments', label: 'Comments' },
    { id: 'units', label: 'Units' },
    { id: 'caller', label: 'Caller' },
    { id: 'prem', label: 'Prem' },
    { id: 'prearrival', label: 'Pre-Arrival' }
];

const LOOKS = ['PulseSquare', 'PulseEnterprise', 'PulseField', 'PulseMin'];

// 首次进入时的示例数据（与参考图风格一致的 GTA V 场景）
function sampleEvents() {
    const now = Date.now();
    const mk = function (o) {
        return Object.assign({
            id: 'e' + (o.number || '') + 'seed',
            agency: 'police',
            rrg: '1',
            number: '',
            type: '',
            title: '',
            origin: '911 Call',
            priority: 'P3',
            status: 'PENDING',
            location: '',
            cross: '',
            postal: '',
            division: 'LSPD',
            signature: '',
            remarks: '',
            notes: '',
            caseNumber: '',
            time: clockOf(now),
            createdAt: now
        }, o);
    };
    return [
        mk({
            number: '2600009', priority: 'P1', status: 'ACTIVE', agency: 'police', type: 'SHOTS',
            title: 'SHOTS FIRED/SHOTS HEARD', location: 'Grove St', cross: 'Davis Ave', postal: '9108',
            signature: 'Anonymous', origin: '911 Call', createdAt: now - (18 * 60 + 54) * 1000,
            remarks: [
                '[18:54:02] CAD: 911 CALL — CALLER REPORTS MULTIPLE SHOTS HEARD NEAR GROVE ST / DAVIS',
                '[18:54:40] CAD: 3 CALLERS REPORT SAME AREA, POSSIBLE SHOTS FROM A VEHICLE',
                '[18:55:10] 5401: EN ROUTE FROM MISSION ROW',
                '[18:55:36] 5402: EN ROUTE — APPROACHING FROM DAVIS AVE',
                '[18:58:22] 5401: ON SCENE — REQUESTING ADDITIONAL UNITS FOR PERIMETER',
                '[18:59:05] CAD: FIRE/EMS REQUESTED VIA PROTOCOL'
            ].join('\n'),
            notes: 'Shots heard near Grove St. Caller disconnected.'
        }),
        mk({
            number: '2600010', priority: 'P2', status: 'ACTIVE', agency: 'ems', type: 'FALL VICTIM',
            title: 'FALL VICTIM', location: 'Portola Dr', cross: 'Rockford Dr', postal: '9201',
            signature: 'Miller, J.', origin: '911 Call', createdAt: now - (11 * 60 + 20) * 1000,
            remarks: '[19:07:30] CAD: 911 CALL — FALL VICTIM AT PORTOLA DR\n[19:08:02] MED-7: EN ROUTE'
        }),
        mk({
            number: '2600011', priority: 'P2', status: 'ACTIVE', agency: 'fire', type: 'VEHICLE FIRE',
            title: 'VEHICLE FIRE', location: 'Senora Fwy', cross: 'Route 68', postal: '9301',
            signature: 'Passerby', origin: '911 Call', createdAt: now - (9 * 60 + 12) * 1000,
            remarks: '[19:09:40] CAD: 911 CALL — VEHICLE FIRE ON SENORA FWY\n[19:09:55] SAFD-21: EN ROUTE'
        }),
        mk({
            number: '2600012', priority: '3', status: 'ACTIVE', agency: 'police', type: 'TRAFFIC STOP',
            title: 'TRAFFIC STOP', location: 'Senora Fwy', cross: 'Elgin Ave', postal: '9301',
            origin: 'Officer Initiated', createdAt: now - (7 * 60 + 44) * 1000,
            remarks: '[19:11:08] 1202: AOC LSPD (MDC) LOGGED IN\n[19:11:40] CAD: UNIT ATTACHED TO CALL = 2600012'
        }),
        mk({
            number: '2600013', priority: 'P2', status: 'ACTIVE', agency: 'police', type: 'DISTURBANCE',
            title: 'DISTURBANCE', location: 'Alta St', cross: 'NW Alta St', postal: '9001',
            signature: 'Store clerk', origin: '911 Call', createdAt: now - (4 * 60 + 5) * 1000,
            remarks: '[19:14:30] CAD: 911 CALL — CUSTOMER REFUSING TO LEAVE\n[19:15:02] 1203: EN ROUTE\n[19:16:10] 1203: ON SCENE'
        }),
        // pending
        mk({ number: '2600014', priority: 'P1', status: 'PENDING', agency: 'police', type: 'ROBBERY', title: 'ROBBERY', location: 'San Andreas Ave', cross: 'Vinewood Blvd', postal: '9001', createdAt: now - (11 * 60 + 54) * 1000 }),
        mk({ number: '2600015', priority: 'P2', status: 'PENDING', agency: 'police', type: 'BURGLARY', title: 'BURGLARY', location: 'Palomino Ave', cross: 'Alta St', postal: '9001', createdAt: now - (10 * 60 + 54) * 1000 }),
        mk({ number: '2600016', priority: 'P2', status: 'PENDING', agency: 'police', type: 'SUSPICIOUS PERSON', title: 'SUSPICIOUS PERSON', location: 'Vespucci Blvd', cross: 'Palomino Ave', postal: '9085', createdAt: now - (9 * 60 + 41) * 1000 }),
        mk({ number: '2600017', priority: 'P3', status: 'PENDING', agency: 'police', type: 'DISTURBANCE', title: 'DISTURBANCE', location: 'Innocence Blvd', cross: 'Davis Ave', postal: '9001', createdAt: now - (7 * 60 + 54) * 1000 }),
        mk({ number: '2600018', priority: 'P2', status: 'PENDING', agency: 'police', type: 'TRESPASSING', title: 'TRESPASSING', location: 'Portola Dr', cross: 'Rockford Dr', postal: '9201', createdAt: now - (6 * 60 + 12) * 1000 }),
        mk({ number: '2600019', priority: 'P3', status: 'PENDING', agency: 'police', type: 'ALARM', title: 'ALARM', location: 'Ginger St', cross: 'Little Seoul', postal: '9001', createdAt: now - (5 * 60 + 20) * 1000 }),
        mk({ number: '2600020', priority: 'P2', status: 'PENDING', agency: 'police', type: 'WELFARE CHECK', title: 'WELFARE CHECK', location: 'Paleto Blvd', cross: 'Pyrite Ave', postal: '9701', createdAt: now - (4 * 60 + 10) * 1000 }),
        mk({ number: '2600021', priority: 'P3', status: 'PENDING', agency: 'police', type: 'PROPERTY DAMAGE ACCIDENT', title: 'PROPERTY DAMAGE ACCIDENT', location: 'Murrieta Heights', cross: 'Palomino Ave', postal: '9001', createdAt: now - (2 * 60 + 30) * 1000 })
    ];
}

function sampleUnits() {
    const now = clockOf();
    return [
        { unit: '5401', agency: 'police', status: 'ON SCENE', event: '2600009', location: 'Grove St, Davis', time: '18:58', name: 'Alex Mathieu', rank: 'Officer', badge: '5401' },
        { unit: '5402', agency: 'police', status: 'EN ROUTE', event: '2600009', location: 'Davis Ave', time: '18:55', name: 'Jordan Dunn', rank: 'Officer', badge: '5402' },
        { unit: '1201', agency: 'police', status: 'AVAILABLE', event: '—', location: '', time: now.slice(0, 5), name: 'Zane Mills', rank: 'Officer', badge: '1201' },
        { unit: '1202', agency: 'police', status: 'EN ROUTE', event: '2600012', location: 'Senora Fwy', time: '19:11', name: 'Xavier Rivera', rank: 'Officer', badge: '1202' },
        { unit: '1203', agency: 'police', status: 'ON SCENE', event: '2600013', location: 'Alta St', time: '19:16', name: 'Brad Brandon', rank: 'Officer', badge: '1203' },
        { unit: '1204', agency: 'police', status: 'EN ROUTE', event: '2600013', location: 'Alta St', time: '19:15', name: 'Jake Davis', rank: 'Officer', badge: '1204' },
        { unit: '1205', agency: 'police', status: 'ON SCENE', event: '2600012', location: 'Senora Fwy', time: '19:12', name: 'Elena Vasquez', rank: 'Officer', badge: '1205' },
        { unit: '1206', agency: 'police', status: 'AVAILABLE', event: '—', location: '', time: now.slice(0, 5), name: 'Raymond Holt', rank: 'Officer', badge: '1206' },
        { unit: '1207', agency: 'police', status: 'AVAILABLE', event: '—', location: '', time: now.slice(0, 5), name: 'Marcus Cole', rank: 'Officer', badge: '1207' },
        { unit: '1208', agency: 'police', status: 'OUT OF SERVICE', event: '—', location: '', time: now.slice(0, 5), name: 'Bill Hienz', rank: 'Officer', badge: '1208' },
        { unit: '1209', agency: 'police', status: 'STAGING', event: '—', location: 'Mission Row', time: '19:10', name: 'Percy West', rank: 'Sergeant', badge: '1209' },
        { unit: 'SAFD-21', agency: 'fire', status: 'EN ROUTE', event: '2600011', location: 'Senora Fwy', time: '19:09', name: 'Station 21', rank: '', badge: '' },
        { unit: 'ENG-41', agency: 'fire', status: 'ON SCENE', event: '2600011', location: 'Senora Fwy', time: '19:12', name: 'Engine 41', rank: '', badge: '' },
        { unit: 'MED-7', agency: 'ems', status: 'EN ROUTE', event: '2600010', location: 'Portola Dr', time: '19:08', name: 'Medic 7', rank: '', badge: '' }
    ];
}

/* ============================================================
   状态
   ============================================================ */
const state = {
    events: [],
    units: [],
    selectedId: '',
    selectedUnit: '',
    tab: 'comments',
    consoleMode: 'busy',
    operator: 'SAJOSM001',
    muted: false,
    look: 0,
    oos: false,
    groups: { police: true, fire: true, other: true },
    timers: {},
    ticker: [],
    map: null,
    mapReady: false,
    modalOpen: false,
    menuOpen: false,
    lastRawEvents: '',
    lastRawUnits: '',
    listeners: new Map()
};

/* ============================================================
   数据层
   ============================================================ */
function normalizeEvent(ev, i) {
    const e = Object.assign({}, ev);
    e.id = String(e.id || ('e' + i + '-' + (e.number || Date.now())));
    e.number = String(e.number || '');
    e.agency = e.agency || 'police';
    e.title = e.title || e.type || 'INCIDENT';
    e.type = e.type || e.title;
    e.location = e.location || '';
    e.cross = e.cross || '';
    e.postal = e.postal || '';
    e.priority = e.priority || 'P3';
    e.status = e.status || 'PENDING';
    e.remarks = e.remarks || '';
    e.createdAt = e.createdAt || Date.now();
    e.time = e.time || clockOf(e.createdAt);
    return e;
}

function normalizeUnit(raw, i) {
    const u = raw || {};
    const out = Object.assign({}, u);
    out.unit = String(u.unit || u.id || ('U' + (i + 1)));
    out.agency = u.agency || 'police';
    out.type = u.type || '';
    out.speed = u.speed != null ? u.speed : '';
    out.status = u.status || 'AVAILABLE';
    out.event = u.event && u.event !== '—' ? String(u.event) : '—';
    out.location = u.location || '';
    out.time = u.time || clockOf();
    return out;
}

function loadData() {
    state.events = (readJson(EVENTS_KEY, []) || []).map(normalizeEvent);
    state.units = (readJson(UNITS_KEY, []) || []).map(normalizeUnit);
    state.lastRawEvents = localStorage.getItem(EVENTS_KEY) || '';
    state.lastRawUnits = localStorage.getItem(UNITS_KEY) || '';
    if (!state.selectedId || !state.events.some(function (e) { return e.id === state.selectedId; })) {
        state.selectedId = '';
    }
}

function saveEvents() {
    writeJson(EVENTS_KEY, state.events);
    state.lastRawEvents = localStorage.getItem(EVENTS_KEY) || '';
}

function saveUnits() {
    writeJson(UNITS_KEY, state.units);
    state.lastRawUnits = localStorage.getItem(UNITS_KEY) || '';
}

function seedIfEmpty() {
    const hasEvents = localStorage.getItem(EVENTS_KEY);
    const hasUnits = localStorage.getItem(UNITS_KEY);
    if (hasEvents === null) {
        state.events = sampleEvents().map(normalizeEvent);
        saveEvents();
    }
    if (hasUnits === null) {
        state.units = sampleUnits().map(normalizeUnit);
        saveUnits();
    }
}

/* ============================================================
   事件 / 单位辅助
   ============================================================ */
function selectedEvent() {
    return state.events.find(function (e) { return e.id === state.selectedId; }) || null;
}

function findUnit(unitId) {
    return state.units.find(function (u) { return u.unit === unitId; }) || null;
}

function unitsOnEvent(ev) {
    if (!ev) { return []; }
    return state.units.filter(function (u) { return u.event && u.event !== '—' && u.event === ev.number; });
}

function openEvents() {
    return state.events.filter(function (e) { return String(e.status || '').toUpperCase() !== 'CLOSED'; });
}

function isPending(ev) {
    const s = String(ev.status || '').toUpperCase();
    if (s === 'ACTIVE' || s === 'ON HOLD') { return false; }
    if (unitsOnEvent(ev).length) { return false; }
    return true;
}

function activeEvents() {
    return openEvents().filter(function (e) { return !isPending(e); });
}

function pendingEvents() {
    return openEvents().filter(function (e) { return isPending(e); });
}

function prioNum(ev) {
    const p = String((ev && ev.priority) || 'P3').toUpperCase();
    if (p === 'ALERT' || p === 'P1' || p === '1') { return '1'; }
    if (p === 'P2' || p === '2') { return '2'; }
    return '3';
}

function problemText(ev) {
    return String(ev.title || ev.type || 'INCIDENT').toUpperCase();
}

function problemShort(ev) {
    return String(ev.type || ev.title || 'INCIDENT').toUpperCase();
}

function deptOf(ev) {
    return DEPT_LABELS[String(ev.agency || 'police')] || 'LSPD';
}

function ageStr(ev) {
    const diff = Math.max(0, Date.now() - (ev.createdAt || Date.now()));
    const total = Math.floor(diff / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) { return h + ':' + pad(m) + ':' + pad(s); }
    return pad(m) + ':' + pad(s);
}

function statusOpt(status) {
    const s = String(status || '').toUpperCase();
    return UNIT_STATUSES.find(function (o) { return o.v === s; }) || UNIT_STATUSES[0];
}

function unitCls(status) {
    return statusOpt(status).cls;
}

function unitLabel(status) {
    return statusOpt(status).l;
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
    const line = '[' + clockOf() + '] ' + author + ': ' + clean;
    ev.remarks = (ev.remarks ? ev.remarks + '\n' : '') + line;
}

function currentAuthor() {
    return state.operator || 'CAD';
}

function pushTicker(entry) {
    state.ticker.unshift(entry);
    if (state.ticker.length > 16) { state.ticker.length = 16; }
    $('dpTicker').textContent = state.ticker.join('  ·  ');
}

/* ============================================================
   工具栏 / 状态行
   ============================================================ */
function renderToolbar() {
    const bar = $('dpToolbar');
    const alerts = readJson(ALERTS_KEY, []) || [];
    const inbox = readJson(INBOX_KEY, []) || [];
    const counts = { pending: pendingEvents().length, bolos: alerts.length, inbox: inbox.length };
    bar.innerHTML = TOOLBAR.map(function (t) {
        const badge = t.badge && counts[t.badge] ? '<span class="dp-tbtn-badge' + (t.badgeBlue ? ' is-blue' : '') + '">' + counts[t.badge] + '</span>' : '';
        const ico = t.hits ? '<span class="dp-hits">!</span>' : (ICONS[t.icon] || '');
        const active = t.id === 'board' ? ' is-active' : '';
        const lbl = t.id === 'more' ? 'More ▾' : t.label;
        return '<button type="button" class="dp-tbtn' + active + (t.cls ? ' ' + t.cls : '') + '" data-tool="' + t.id + '" title="' + esc(t.label) + (t.key ? ' (' + t.key + ')' : '') + '">'
            + (t.key ? '<span class="dp-tbtn-key">' + t.key + '</span>' : '')
            + '<span class="dp-tbtn-ico">' + ico + '</span>'
            + '<span class="dp-tbtn-lbl">' + esc(lbl) + '</span>'
            + badge + '</button>';
    }).join('') + '<div class="dp-logo"><b>T3 CAD</b><span>DISPATCH CONSOLE</span></div>';
    bar.querySelectorAll('.dp-tbtn').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            if (btn.dataset.tool === 'more') { toggleToolMenu(btn); return; }
            closeToolMenu();
            handleTool(btn.dataset.tool);
        });
    });
}

function renderStatusRow() {
    // 高亮：busy 主按钮 / standby 按钮；第三个为次要 BUSY 样式
    const modes = document.querySelectorAll('#dpModes .dp-mode');
    if (modes[0]) { modes[0].classList.toggle('is-active', state.consoleMode === 'busy'); }
    if (modes[1]) { modes[1].classList.toggle('is-active', state.consoleMode === 'standby'); }
    if (modes[2]) { modes[2].classList.remove('is-active'); }
    $('dpOperator').textContent = state.operator;
    $('dpLookName').textContent = LOOKS[state.look] + ' ▾';
    $('dpSoundIco').textContent = state.muted ? '▯' : '▮▮';
    $('dpOos').classList.toggle('is-on', state.oos);
}

/* ============================================================
   单位表
   ============================================================ */
function unitGroupOf(u) {
    const a = String(u.agency || 'police').toLowerCase();
    if (a === 'police' || a === 'sheriff' || a === 'hp') { return 'police'; }
    if (a === 'fire' || a === 'ems') { return 'fire'; }
    return 'other';
}

const GROUP_NAMES = { police: 'LAW ENFORCEMENT', fire: 'FIRE / EMS', other: 'OTHER' };

function renderUnits() {
    const body = $('dpUnitRows');
    $('dpUnitCount').textContent = String(state.units.length);
    if (!state.units.length) {
        body.innerHTML = '<div class="dp-uempty">No units on shift — use Log On to add a unit or push positions with window.T3Dispatch.setUnits().</div>';
        return;
    }
    const groups = { police: [], fire: [], other: [] };
    state.units.forEach(function (u) { groups[unitGroupOf(u)].push(u); });
    const order = { police: 0, fire: 1, other: 2 };
    Object.keys(groups).forEach(function (g) {
        groups[g].sort(function (a, b) {
            const sa = unitCls(a.status) === 'is-off' ? 1 : 0;
            const sb = unitCls(b.status) === 'is-off' ? 1 : 0;
            if (sa !== sb) { return sa - sb; }
            return String(a.unit).localeCompare(String(b.unit));
        });
    });

    let html = '';
    ['police', 'fire', 'other'].forEach(function (g) {
        const list = groups[g];
        if (!list.length) { return; }
        const open = state.groups[g] !== false;
        html += '<div class="dp-ugroup" data-group="' + g + '" data-order="' + order[g] + '"><span class="dp-ugroup-caret">' + (open ? '▾' : '▸') + '</span><span>' + GROUP_NAMES[g] + ' · ' + list.length + '</span></div>';
        if (!open) { return; }
        list.forEach(function (u) {
            const cls = unitCls(u.status) + (u.unit === state.selectedUnit ? ' is-selected' : '');
            const bound = u.event && u.event !== '—';
            const opts = UNIT_STATUSES.map(function (o) {
                return '<option value="' + o.v + '"' + (o.v === statusOpt(u.status).v ? ' selected' : '') + '>' + o.l + '</option>';
            }).join('');
            html += '<div class="dp-urow ' + cls + '" data-unit="' + esc(u.unit) + '">'
                + '<span class="dp-ucell dp-uunit">' + esc(u.unit) + '<span class="dp-uico">' + ICONS.phoneMini + '</span><span class="dp-uico">' + ICONS.gearMini + '</span></span>'
                + '<span class="dp-ucell dp-ustatus"><select data-unit-status="' + esc(u.unit) + '" aria-label="Status for ' + esc(u.unit) + '">' + opts + '</select></span>'
                + '<span class="dp-utime">' + esc(u.time || '--:--') + '</span>'
                + '<button type="button" class="dp-ucfs ' + (bound ? 'is-bound' : 'is-empty') + '" data-unit-cfs="' + esc(u.unit) + '" title="' + (bound ? 'Open call ' + esc(u.event) : 'Assign selected call to this unit') + '">' + (bound ? esc(u.event) : 'call ▾') + '</button>'
                + '<span class="dp-uloc" title="' + esc(u.location || '') + '">' + esc(u.location || '') + '</span>'
                + '</div>';
        });
    });
    body.innerHTML = html;
}

/* ============================================================
   呼叫列表
   ============================================================ */
function incidentRowHtml(ev, mode) {
    const p = prioNum(ev);
    const sel = ev.id === state.selectedId ? ' is-selected' : '';
    const loc = (String(ev.location || '—') + (ev.postal ? ' · ' + ev.postal : '')).toUpperCase();
    const age = ageStr(ev);
    if (mode === 'pending') {
        return '<div class="dp-irow is-pending' + sel + '" data-event="' + esc(ev.id) + '">'
            + '<span class="dp-pri is-' + p + '">' + p + '</span>'
            + '<span class="dp-inum">' + esc(ev.number || '—') + '</span>'
            + '<span class="dp-iprob">' + esc(problemText(ev)) + '</span>'
            + '<span class="dp-itxt">' + esc(deptOf(ev)) + '</span>'
            + '<span class="dp-iloc" title="' + esc(loc) + '">' + esc(loc) + '</span>'
            + '<span class="dp-iage"><span class="dp-iage-chip" data-age="' + esc(ev.id) + '">' + age + '</span></span>'
            + '</div>';
    }
    const units = unitsOnEvent(ev);
    const badges = units.length ? units.map(function (u) {
        return '<span class="dp-ubadge ' + (AGENCY_CLASS[String(u.agency || 'police')] || '') + '">' + esc(u.unit) + '</span>';
    }).join('') : '<span class="dp-itxt" style="color:#8a94a1">—</span>';
    return '<div class="dp-irow is-active' + sel + '" data-event="' + esc(ev.id) + '">'
        + '<span class="dp-pri is-' + p + '">' + p + '</span>'
        + '<span class="dp-inum">' + esc(ev.number || '—') + '</span>'
        + '<span class="dp-iprob" title="' + esc(problemText(ev)) + '">' + esc(problemText(ev)) + '</span>'
        + '<span class="dp-iunits">' + badges + '</span>'
        + '<span class="dp-itxt">' + esc(deptOf(ev)) + '</span>'
        + '<span class="dp-iloc" title="' + esc(loc) + '">' + esc(loc) + '</span>'
        + '<span class="dp-iage" data-age="' + esc(ev.id) + '">' + age + '</span>'
        + '</div>';
}

function renderIncidents() {
    const active = activeEvents().sort(function (a, b) {
        return (Number(prioNum(a)) - Number(prioNum(b))) || ((b.createdAt || 0) - (a.createdAt || 0));
    });
    const pending = pendingEvents().sort(function (a, b) {
        return (Number(prioNum(a)) - Number(prioNum(b))) || ((b.createdAt || 0) - (a.createdAt || 0));
    });
    $('dpActiveCount').textContent = String(active.length);
    $('dpPendingCount').textContent = String(pending.length);
    $('dpActiveRows').innerHTML = active.length
        ? active.map(function (ev) { return incidentRowHtml(ev, 'active'); }).join('')
        : '<div class="dp-iempty">No active incidents — assign a unit to a pending call or create a new one.</div>';
    $('dpPendingRows').innerHTML = pending.length
        ? pending.map(function (ev) { return incidentRowHtml(ev, 'pending'); }).join('')
        : '<div class="dp-iempty">No pending calls.</div>';
    $('dpFootActive').textContent = String(active.length);
    $('dpFootPending').textContent = String(pending.length);
    const avail = state.units.filter(function (u) { return statusOpt(u.status).v === 'AVAILABLE'; }).length;
    $('dpFootAvail').textContent = String(avail);
}

/* ============================================================
   事件详情面板
   ============================================================ */
function timerHtml(ev) {
    const t = state.timers[ev.id];
    let label = 'not running';
    let running = false;
    if (t && t.start) {
        running = true;
        label = fmtElapsed(Date.now() - t.start) + (t.label ? ' · ' + t.label : '');
    }
    return '<div class="dp-timer">'
        + '<span>⏱ SCENE TIMER</span>'
        + '<span class="dp-timer-state' + (running ? ' is-running' : '') + '" id="dpTimerState">' + esc(label) + '</span>'
        + '<span class="dp-timer-ctrl">Reset:'
        + '<button type="button" class="dp-tbtn-sm" data-timer="5" title="Restart timer (5 minutes)">5m</button>'
        + '<button type="button" class="dp-tbtn-sm" data-timer="10" title="Restart timer (10 minutes)">10m</button>'
        + '<button type="button" class="dp-tbtn-sm" data-timer="20" title="Restart timer (20 minutes)">20m</button>'
        + '<input class="dp-timer-min" id="dpTimerMin" placeholder="min" maxlength="3" inputmode="numeric" aria-label="Custom minutes">'
        + '<button type="button" class="dp-tbtn-sm" data-timer="set">Set</button>'
        + '</span></div>';
}

function fmtElapsed(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return (h ? h + ':' : '') + pad(m) + ':' + pad(s);
}

function detailTabBody(ev, units, comments) {
    const tab = state.tab;
    if (tab === 'comments') {
        if (!comments.length) { return '<div class="dp-tab-empty">No comments logged on this incident yet.</div>'; }
        return comments.map(function (c, i) {
            return '<div class="dp-comment"><div class="dp-comment-hd"><span><b>#' + (i + 1) + ' · ' + esc(c.author) + '</b></span>'
                + '<time>' + esc(c.time) + ' ' + dateSlash(ev.createdAt) + '</time></div>'
                + '<div class="dp-comment-tx">' + esc(c.text) + '</div></div>';
        }).join('');
    }
    if (tab === 'units') {
        if (!units.length) { return '<div class="dp-tab-empty">No units assigned. Use Enroute / add a unit from the units table.</div>'; }
        return units.map(function (u) {
            return '<div class="dp-kv"><label>' + esc(u.unit) + '</label>'
                + '<select data-detail-unit-status="' + esc(u.unit) + '">'
                + UNIT_STATUSES.map(function (o) { return '<option value="' + o.v + '"' + (o.v === statusOpt(u.status).v ? ' selected' : '') + '>' + o.l + '</option>'; }).join('')
                + '</select>'
                + '<button type="button" class="dp-abtn is-sm" data-dact="unassign" data-unit="' + esc(u.unit) + '">Remove</button></div>';
        }).join('');
    }
    if (tab === 'caller') {
        return '<div class="dp-kv"><label>Caller</label><input data-field="signature" value="' + esc(ev.signature || '') + '" placeholder="Caller name"></div>'
            + '<div class="dp-kv"><label>Phone</label><input data-field="phone" value="' + esc(ev.phone || '') + '" placeholder="Callback number"></div>'
            + '<div class="dp-kv"><label>Origin</label><select data-field="origin">'
            + ['911 Call', 'Radio', 'Officer Initiated', 'Walk-in', 'Panic Alarm', 'CAD Manual'].map(function (o) { return '<option' + (o === (ev.origin || '911 Call') ? ' selected' : '') + '>' + o + '</option>'; }).join('')
            + '</select></div>'
            + '<div class="dp-kv"><label>Notes</label><input data-field="notes" value="' + esc(ev.notes || '') + '" placeholder="Caller information"></div>'
            + '<div style="padding-top:8px"><button type="button" class="dp-abtn is-primary is-sm" data-dact="savefields">Save Caller Info</button></div>';
    }
    if (tab === 'prem') {
        return '<div class="dp-kv"><label>Address</label><input data-field="location" value="' + esc(ev.location || '') + '"></div>'
            + '<div class="dp-kv"><label>Cross street</label><input data-field="cross" value="' + esc(ev.cross || '') + '"></div>'
            + '<div class="dp-kv"><label>Postal</label><input data-field="postal" value="' + esc(ev.postal || '') + '"></div>'
            + '<div class="dp-kv"><label>Premise note</label><input data-field="notes" value="' + esc(ev.notes || '') + '" placeholder="Gate code, hazards, prior calls…"></div>'
            + '<div style="padding-top:8px"><button type="button" class="dp-abtn is-primary is-sm" data-dact="savefields">Save Premise Info</button></div>';
    }
    if (tab === 'prearrival') {
        return '<div class="dp-kv"><label>Protocol</label><b>' + esc(problemShort(ev)) + ' — ' + esc(problemText(ev)) + '</b></div>'
            + '<div class="dp-kv"><label>Caller</label><b>' + esc(ev.signature || 'Anonymous') + '</b></div>'
            + '<div class="dp-kv"><label>Instructions</label><b>Advise caller to stay on the line, keep away from windows and wait for responding units.</b></div>'
            + '<div class="dp-kv"><label>Additional</label><b>Also dispatch Fire/EMS for shots fired, vehicle fire and fall victim protocols.</b></div>';
    }
    return '';
}

function renderDetail() {
    const el = $('dpDetail');
    const ev = selectedEvent();
    if (!ev) {
        el.innerHTML = '<div class="dp-dempty"><b>No incident selected</b><span>Select a call from Active Incidents or Pending / Unassigned to view its details.</span></div>';
        return;
    }
    const p = prioNum(ev);
    const units = unitsOnEvent(ev);
    const comments = parseComments(ev);
    const status = String(ev.status || 'PENDING').toUpperCase();
    const loc = [ev.location, ev.cross].filter(Boolean).join(', ') || '—';
    const tabBtn = DETAIL_TABS.map(function (t) {
        let badge = '';
        if (t.id === 'prearrival' && !ev.signature) { badge = '<span class="dp-dtab-badge">UNACK</span>'; }
        return '<button type="button" class="dp-dtab' + (state.tab === t.id ? ' is-active' : '') + '" data-dtab="' + t.id + '">' + t.label + badge + '</button>';
    }).join('');

    el.innerHTML = '<div class="dp-dcall">'
        + '<div class="dp-dcall-num"><span>' + esc(ev.number || '—') + '</span><span class="dp-dcall-p">P' + p + '</span></div>'
        + '<div class="dp-dcall-sub">' + esc(problemShort(ev)) + ' - ' + esc(problemText(ev)) + '</div>'
        + '<div class="dp-dcall-ico"><button type="button" data-dact="edit" title="Edit incident">✎</button><button type="button" data-dact="closecall" title="Close call">×</button></div>'
        + '</div>'
        + timerHtml(ev)
        + '<div class="dp-addr">'
        + '<div class="dp-addr-line"><span class="dp-addr-label">ADDR</span><span class="dp-addr-val">' + esc(loc) + '</span></div>'
        + '<div class="dp-addr-line">'
        + '<span><span class="dp-addr-label">POSTAL</span><span class="dp-addr-val is-sm">' + esc(ev.postal || '-') + '</span></span>'
        + '<span><span class="dp-addr-label">STATUS</span><span class="dp-addr-val is-sm">' + esc(status) + '</span></span>'
        + '<span><span class="dp-addr-label">AGE</span><span class="dp-addr-val is-sm dp-dage">' + ageStr(ev) + '</span></span>'
        + '</div>'
        + '<div class="dp-addr-line">'
        + '<span><span class="dp-addr-label">INC #</span><span class="dp-addr-val is-sm">' + esc(ev.number || '-') + '</span></span>'
        + '<span><span class="dp-addr-label">CASE #</span><span class="dp-addr-val is-sm">' + esc(ev.caseNumber || '-') + '</span></span>'
        + '</div>'
        + '</div>'
        + '<div class="dp-actions">'
        + '<button type="button" class="dp-abtn is-primary" data-dact="enroute">Enroute</button>'
        + '<button type="button" class="dp-abtn" data-dact="onscene">On Scene</button>'
        + '<button type="button" class="dp-abtn" data-dact="code4">Code 4 All</button>'
        + '<button type="button" class="dp-abtn" data-dact="assign">👥 Assign Units</button>'
        + '<button type="button" class="dp-abtn" data-dact="edit">✎ Edit</button>'
        + '<button type="button" class="dp-abtn" data-dact="secondloc">+ 2nd Loc</button>'
        + '<button type="button" class="dp-abtn" data-dact="transport">Transport</button>'
        + '<button type="button" class="dp-abtn" data-dact="agency">🔗 Add Agency</button>'
        + '<button type="button" class="dp-abtn" data-dact="merge">⤺ Merge</button>'
        + '<button type="button" class="dp-abtn" data-dact="gencase">Generate Case #</button>'
        + '<button type="button" class="dp-abtn" data-dact="pending">Return to Pending</button>'
        + '<button type="button" class="dp-abtn is-danger" data-dact="closecall">Close Call</button>'
        + '</div>'
        + '<div class="dp-protocol">Protocol for <b>' + esc(problemShort(ev)) + ' - ' + esc(problemText(ev)) + '</b>: also send'
        + ' <button type="button" class="dp-abtn is-sm" data-dact="fireems">🔗 Fire/EMS</button></div>'
        + '<div class="dp-tabs">' + tabBtn + '</div>'
        + '<div class="dp-tabbody" id="dpTabBody">' + detailTabBody(ev, units, comments) + '</div>'
        + (state.tab === 'comments'
            ? '<div class="dp-comment-form"><input id="dpCommentInput" type="text" placeholder="Add comment..." autocomplete="off" aria-label="Add comment">'
              + '<button type="button" class="dp-abtn is-sm" data-dact="correct">Correct Text</button>'
              + '<button type="button" class="dp-abtn is-sm is-primary" data-dact="addcomment">Add</button></div>'
            : '');
}

/* ============================================================
   地图
   ============================================================ */
function mapPoint(fx, fy) {
    const lng = (1 / 6 + fx * 2 / 3) * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI;
    return { lat: lat, lng: lng };
}

function hash01(text) {
    let h = 2166136261;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 100000) / 100000;
}

const GEO = { X_SCALE: 1.096731, X_OFF: -6370.4, Y_SCALE: 1.097695, Y_TOP: 12190.45, PAD_X: 2048, MAP_W: 8192, WORLD: 12288 };

function gameToWorld(x, y) {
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

const STATIONS = [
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

function initMap() {
    if (state.mapReady) { return; }
    const stage = $('dpMapStage');
    if (!stage || !stage.clientWidth) { return; }
    try {
        state.map = createTileMap(stage, MAP_VIEW);
        state.mapReady = true;
    } catch (err) {
        console.error('dispatch map init failed', err);
        return;
    }
    mapMarkers();
    requestAnimationFrame(function () {
        if (state.map) { state.map.resize(); mapMarkers(); }
    });
}

function mapMarkers(recenter) {
    const map = state.map;
    if (!map) { return; }
    map.clearMarkers();
    const selEv = selectedEvent();
    openEvents().forEach(function (ev) {
        const pt = mapEventPoint(ev);
        if (!pt) { return; }
        const isSel = selEv && selEv.id === ev.id;
        map.addMarker({
            lat: pt.lat, lng: pt.lng, className: 'is-call' + (isSel ? ' is-selected' : ''),
            html: '<i></i>' + esc(ev.number || 'CALL'),
            title: [ev.number, problemText(ev), ev.location].filter(Boolean).join(' · '),
            onClick: function () {
                selectEvent(ev.id);
                map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.0));
            }
        });
    });
    state.units.forEach(function (u) {
        const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
        const pt = mapUnitPoint(u, ev);
        if (!pt) { return; }
        map.addMarker({
            lat: pt.lat, lng: pt.lng, className: 'is-unit ' + unitCls(u.status) + (u.unit === state.selectedUnit ? ' is-selected' : ''),
            html: '<i></i>' + esc(u.unit),
            title: u.unit + ' · ' + unitLabel(u.status) + (u.location ? ' · ' + u.location : ''),
            onClick: function () {
                state.selectedUnit = u.unit;
                if (ev) { state.selectedId = ev.id; }
                renderAll();
                map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.2));
            }
        });
    });
    STATIONS.forEach(function (s) {
        const pt = gameToWorld(s.x, s.y);
        map.addMarker({
            lat: pt.lat, lng: pt.lng, className: 'is-station', html: '<i></i>', title: 'Station · ' + s.name,
            onClick: function () { map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.4)); }
        });
    });
    if (recenter) {
        map.setView(MAP_VIEW.center.lat, MAP_VIEW.center.lng, MAP_VIEW.zoom);
    }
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
        selectEvent(ev.id);
        return;
    }
    const u = state.units.find(function (x) {
        return [x.unit, x.location, x.name].filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (u) {
        const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
        const pt = mapUnitPoint(u, ev);
        if (map) { map.setView(pt.lat, pt.lng, Math.max(map.view.zoom, 5.2)); }
        state.selectedUnit = u.unit;
        renderAll();
        return;
    }
    const station = STATIONS.find(function (s) { return s.name.toLowerCase().indexOf(q) >= 0; });
    if (station) {
        const pt = gameToWorld(station.x, station.y);
        if (map) { map.setView(pt.lat, pt.lng, 5.4); }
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
   渲染总入口
   ============================================================ */
function renderAll() {
    renderToolbar();
    renderStatusRow();
    renderUnits();
    renderIncidents();
    renderDetail();
    $('dpFootActive').textContent = String(activeEvents().length);
    $('dpFootPending').textContent = String(pendingEvents().length);
    mapMarkers();
    if (state.screen === undefined) { state.screen = 'board'; }
}

function selectEvent(id) {
    state.selectedId = id;
    state.tab = 'comments';
    renderAll();
}

/* ============================================================
   事件操作
   ============================================================ */
function setEventUnitsStatus(ev, status) {
    const units = unitsOnEvent(ev);
    if (!units.length) { toast('No units assigned to this call', 'alert'); return false; }
    units.forEach(function (u) { u.status = status; u.time = clockOf(); });
    if (status !== 'AVAILABLE') { ev.status = 'ACTIVE'; }
    saveUnits();
    return true;
}

function actEnroute(ev) {
    if (setEventUnitsStatus(ev, 'EN ROUTE')) {
        addComment(ev, 'CAD', 'ALL UNITS ENROUTE');
        pushTicker((ev.number || '') + ' ER');
        saveEvents();
        renderAll();
        toast('Units enroute · ' + (ev.number || ''));
    }
}

function actOnScene(ev) {
    if (setEventUnitsStatus(ev, 'ON SCENE')) {
        addComment(ev, 'CAD', 'UNITS ON SCENE');
        pushTicker((ev.number || '') + ' OS');
        saveEvents();
        renderAll();
        toast('Units on scene · ' + (ev.number || ''));
    }
}

function closeCall(ev, label) {
    const units = unitsOnEvent(ev);
    units.forEach(function (u) {
        u.status = 'AVAILABLE';
        u.event = '—';
        u.location = '';
        u.time = clockOf();
    });
    ev.status = 'CLOSED';
    addComment(ev, 'CAD', label || 'CODE 4 — CALL CLEARED, ALL UNITS AVAILABLE');
    saveUnits();
    saveEvents();
    pushTicker('CLR ' + (ev.number || ''));
    // 自动选中下一条进行中呼叫
    const next = activeEvents()[0] || pendingEvents()[0] || null;
    state.selectedId = next ? next.id : '';
    renderAll();
    toast('Call closed · ' + (ev.number || ''));
}

function returnToPending(ev) {
    const units = unitsOnEvent(ev);
    units.forEach(function (u) {
        u.status = 'AVAILABLE';
        u.event = '—';
        u.time = clockOf();
    });
    ev.status = 'PENDING';
    addComment(ev, 'CAD', 'RETURNED TO PENDING');
    saveUnits();
    saveEvents();
    renderAll();
    toast('Call returned to pending');
}

function assignUnitToEvent(unitId, ev) {
    const u = findUnit(unitId);
    if (!u || !ev) { return; }
    u.event = ev.number;
    u.status = 'EN ROUTE';
    u.time = clockOf();
    if (ev.status === 'PENDING') { ev.status = 'ACTIVE'; }
    addComment(ev, 'CAD', 'UNIT ATTACHED TO CALL = ' + (u.unit || ''));
    addComment(ev, u.unit, 'EN ROUTE');
    saveUnits();
    saveEvents();
    pushTicker(u.unit + ' ER ' + (ev.number || ''));
    renderAll();
    toast('Unit ' + u.unit + ' attached to ' + (ev.number || 'call'));
}

function unassignUnit(unitId) {
    const u = findUnit(unitId);
    if (!u) { return; }
    const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
    u.event = '—';
    u.status = 'AVAILABLE';
    u.location = '';
    u.time = clockOf();
    if (ev) { addComment(ev, 'CAD', 'UNIT REMOVED FROM CALL = ' + u.unit); }
    saveUnits();
    if (ev) { saveEvents(); }
    renderAll();
    toast('Unit ' + u.unit + ' removed from call');
}

function setUnitStatusById(unitId, status) {
    const u = findUnit(unitId);
    if (!u) { return; }
    u.status = status;
    u.time = clockOf();
    if (status === 'AVAILABLE') {
        const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
        if (ev) {
            addComment(ev, 'CAD', u.unit + ' CODE 4 — CLEAR');
            const left = state.units.filter(function (x) { return x.event === ev.number && x.unit !== u.unit; });
            if (!left.length && String(ev.status || '').toUpperCase() === 'ACTIVE') { ev.status = 'PENDING'; addComment(ev, 'CAD', 'NO UNITS LEFT ON CALL — RETURNED TO PENDING'); }
            saveEvents();
        }
        u.event = '—';
        u.location = '';
    }
    saveUnits();
    pushTicker(u.unit + ' ' + status.split(' ')[0]);
    renderAll();
}

function addCommentAction(ev, text) {
    if (!text) { toast('Enter a comment first', 'alert'); return; }
    addComment(ev, currentAuthor(), text);
    saveEvents();
    renderAll();
}

/* ============================================================
   弹窗基础设施
   ============================================================ */
function openModal(title, html, opts) {
    $('dpModalTitle').textContent = title;
    $('dpModalBody').innerHTML = html;
    $('dpModal').classList.toggle('is-wide', !!(opts && opts.wide));
    $('dpOverlay').hidden = false;
    state.modalOpen = true;
}

function closeModal() {
    $('dpOverlay').hidden = true;
    state.modalOpen = false;
}

/* ---------- 新建 / 编辑呼叫 ---------- */
function openCallModal(ev) {
    const isEdit = !!ev;
    const e = ev || {};
    const typeVal = e.title || e.type || '';
    const typeOptions = CALL_TYPES.indexOf(typeVal) >= 0 ? CALL_TYPES : [typeVal].concat(CALL_TYPES).filter(Boolean);
    const agency = e.agency || 'police';
    const prio = prioNum(e);
    const origin = e.origin || '911 Call';
    openModal(isEdit ? 'Edit Incident' : 'New Call',
        '<form id="dpCallForm" class="dp-modal-body" style="padding:0">'
        + '<div class="dp-form-row"><label for="ncType">Problem</label><select id="ncType">'
        + typeOptions.map(function (t) { return '<option' + (t === typeVal ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('')
        + '</select></div>'
        + '<div class="dp-form-row"><label for="ncTitle">Title</label><input id="ncTitle" type="text" value="' + esc(e.title || '') + '" placeholder="Shown on the board (defaults to problem)"></div>'
        + '<div class="dp-form-row"><label for="ncAgency">Agency</label><select id="ncAgency">'
        + '<option value="police"' + (agency === 'police' ? ' selected' : '') + '>LSPD — Police</option>'
        + '<option value="fire"' + (agency === 'fire' ? ' selected' : '') + '>SAFD — Fire</option>'
        + '<option value="ems"' + (agency === 'ems' ? ' selected' : '') + '>LSEMS — EMS</option>'
        + '</select></div>'
        + '<div class="dp-form-row"><label for="ncPriority">Priority</label><select id="ncPriority">'
        + '<option value="1"' + (prio === '1' ? ' selected' : '') + '>P1 — Emergency</option>'
        + '<option value="2"' + (prio === '2' ? ' selected' : '') + '>P2 — Urgent</option>'
        + '<option value="3"' + (prio === '3' ? ' selected' : '') + '>P3 — Routine</option>'
        + '</select></div>'
        + '<div class="dp-form-row"><label for="ncOrigin">Origin</label><select id="ncOrigin">'
        + ['911 Call', 'Radio', 'Officer Initiated', 'Walk-in', 'Panic Alarm', 'CAD Manual'].map(function (o) { return '<option' + (o === origin ? ' selected' : '') + '>' + o + '</option>'; }).join('')
        + '</select></div>'
        + '<div class="dp-form-row"><label for="ncLocation">Location</label><input id="ncLocation" type="text" value="' + esc(e.location || '') + '" placeholder="Street address" required></div>'
        + '<div class="dp-form-row"><label for="ncCross">Cross street</label><input id="ncCross" type="text" value="' + esc(e.cross || '') + '" placeholder="optional"></div>'
        + '<div class="dp-form-row"><label for="ncPostal">Postal</label><input id="ncPostal" type="text" maxlength="6" value="' + esc(e.postal || '') + '" placeholder="optional"></div>'
        + '<div class="dp-form-row"><label for="ncCaller">Caller</label><input id="ncCaller" type="text" value="' + esc(e.signature || '') + '" placeholder="Caller name"></div>'
        + '<div class="dp-form-row"><label for="ncPhone">Phone</label><input id="ncPhone" type="text" value="' + esc(e.phone || '') + '" placeholder="Callback number"></div>'
        + '<div class="dp-form-col"><label for="ncNotes">Notes</label><textarea id="ncNotes" placeholder="Caller information, remarks…">' + esc(e.notes || '') + '</textarea></div>'
        + (isEdit ? '' : '<div class="dp-form-row" style="align-items:flex-start"><label for="ncUnits" style="padding-top:4px">Assign units</label>'
            + '<select id="ncUnits" class="dp-select" multiple size="4" style="flex:1;min-width:0;padding:2px;border:1px solid #c3c9d2;border-radius:3px;font-size:12px">'
            + state.units.slice().sort(function (a, b) { return String(a.unit).localeCompare(String(b.unit)); }).map(function (u) {
                return '<option value="' + esc(u.unit) + '">' + esc(u.unit) + ' · ' + esc(agencyLabelShort(u.agency)) + ' · ' + esc(unitLabel(u.status)) + '</option>';
            }).join('')
            + '</select></div>')
        + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="ncCancel">Cancel</button><button type="submit" class="dp-abtn is-primary">' + (isEdit ? 'Save Changes' : 'Create Call') + '</button></div>'
        + '</form>', { wide: true });
    $('ncCancel').addEventListener('click', closeModal);
    $('ncLocation').focus();
    $('dpCallForm').addEventListener('submit', function (evt) {
        evt.preventDefault();
        const location = $('ncLocation').value.trim();
        if (!location) { toast('Location is required', 'alert'); $('ncLocation').focus(); return; }
        const type = $('ncType').value;
        const title = $('ncTitle').value.trim() || type;
        const payload = {
            agency: $('ncAgency').value,
            title: title,
            type: type,
            priority: 'P' + $('ncPriority').value,
            origin: $('ncOrigin').value,
            location: location,
            cross: $('ncCross').value.trim(),
            postal: $('ncPostal').value.trim(),
            signature: $('ncCaller').value.trim(),
            phone: $('ncPhone').value.trim(),
            notes: $('ncNotes').value.trim()
        };
        if (isEdit) {
            Object.assign(ev, payload);
            addComment(ev, currentAuthor(), 'INCIDENT UPDATED');
            saveEvents();
            closeModal();
            renderAll();
            toast('Incident ' + (ev.number || '') + ' updated');
            return;
        }
        const created = Object.assign({
            id: 'e' + Date.now(),
            number: nextEventNumber(),
            rrg: String(state.events.length + 1),
            division: DEPT_LABELS[payload.agency] || 'LSPD',
            status: 'PENDING',
            remarks: '',
            caseNumber: '',
            time: clockOf(),
            createdAt: Date.now()
        }, payload);
        addComment(created, 'CAD', payload.origin + ' — ' + payload.title + (payload.notes ? ' · ' + payload.notes : ''));
        // 可选：创建时直接指派单位
        const unitSel = $('ncUnits');
        const picked = unitSel ? Array.prototype.map.call(unitSel.selectedOptions, function (o) { return o.value; }) : [];
        picked.forEach(function (uid) {
            const u = findUnit(uid);
            if (!u) { return; }
            u.event = created.number;
            u.status = 'EN ROUTE';
            u.time = clockOf();
            created.status = 'ACTIVE';
            addComment(created, uid, 'EN ROUTE');
            addComment(created, 'CAD', 'UNIT ATTACHED TO CALL = ' + uid);
            pushTicker(uid + ' ER ' + created.number);
        });
        state.events.push(created);
        saveEvents();
        saveUnits();
        closeModal();
        state.selectedId = created.id;
        state.tab = 'comments';
        pushTicker('NEW ' + created.number);
        beep('alert');
        renderAll();
        toast('Call ' + created.number + ' created · Priority ' + payload.priority.replace('P', '') + (picked.length ? ' · ' + picked.join(', ') + ' attached' : ''));
    });
}

function nextEventNumber() {
    let max = 2600009;
    state.events.forEach(function (e) {
        const m = /(\d{5,})/.exec(String(e.number || ''));
        if (m) { max = Math.max(max, Number(m[1])); }
    });
    return String(max + 1);
}

/* ---------- 指派单位弹窗 ---------- */
function openAssignModal(ev) {
    const attached = unitsOnEvent(ev).map(function (u) { return u.unit; });
    const sorted = state.units.slice().sort(function (a, b) {
        const sa = statusOpt(a.status).v === 'AVAILABLE' ? 0 : 1;
        const sb = statusOpt(b.status).v === 'AVAILABLE' ? 0 : 1;
        if (sa !== sb) { return sa - sb; }
        return String(a.unit).localeCompare(String(b.unit));
    });
    const opts = sorted.map(function (u) {
        const checked = attached.indexOf(u.unit) >= 0;
        const busy = u.event && u.event !== '—' && u.event !== ev.number;
        return '<label class="dp-assign-opt"><input type="checkbox" data-assign-unit="' + esc(u.unit) + '"' + (checked ? ' checked' : '') + '>'
            + '<b>' + esc(u.unit) + '</b><span>' + esc(agencyLabelShort(u.agency)) + '</span>'
            + '<em>' + esc(unitLabel(u.status)) + (busy ? ' · ' + esc(u.event) : '') + '</em></label>';
    }).join('');
    openModal('Assign Units — ' + (ev.number || ''),
        '<form id="dpAssignForm" class="dp-modal-body" style="padding:0">'
        + '<p class="dp-hint">' + esc(problemText(ev)) + ' · ' + esc([ev.location, ev.cross].filter(Boolean).join(', ') || '—') + '</p>'
        + (sorted.length ? '<div class="dp-assign-grid">' + opts + '</div>' : '<div class="dp-iempty">No units logged on.</div>')
        + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="dpAssignCancel">Cancel</button><button type="submit" class="dp-abtn is-primary">Apply Assignment</button></div>'
        + '</form>', { wide: true });
    $('dpAssignCancel').addEventListener('click', closeModal);
    $('dpAssignForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const chosen = Array.prototype.map.call(document.querySelectorAll('[data-assign-unit]:checked'), function (i) { return i.dataset.assignUnit; });
        const added = [];
        const removed = [];
        state.units.forEach(function (u) {
            const was = u.event === ev.number;
            const want = chosen.indexOf(u.unit) >= 0;
            if (want && !was) {
                u.event = ev.number;
                u.status = 'EN ROUTE';
                u.time = clockOf();
                added.push(u.unit);
            } else if (!want && was) {
                u.event = '—';
                u.status = 'AVAILABLE';
                u.location = '';
                u.time = clockOf();
                removed.push(u.unit);
            }
        });
        if (!added.length && !removed.length) { closeModal(); return; }
        if (added.length) {
            if (ev.status === 'PENDING') { ev.status = 'ACTIVE'; }
            addComment(ev, 'CAD', 'UNITS ASSIGNED: ' + added.join(', '));
            added.forEach(function (id) {
                addComment(ev, id, 'EN ROUTE');
                pushTicker(id + ' ER ' + (ev.number || ''));
            });
        }
        if (removed.length) { addComment(ev, 'CAD', 'UNITS REMOVED: ' + removed.join(', ')); }
        saveUnits();
        saveEvents();
        closeModal();
        renderAll();
        toast('Units updated on call ' + (ev.number || ''));
    });
}

/* ---------- 右键菜单 ---------- */
function openCtxMenu(x, y, items) {
    closeCtxMenu();
    const menu = document.createElement('div');
    menu.className = 'dp-ctx';
    menu.id = 'dpCtxMenu';
    menu.innerHTML = items.map(function (it) {
        if (it.sep) { return '<hr>'; }
        return '<button type="button" data-ctx="' + esc(it.id) + '"' + (it.danger ? ' class="is-danger"' : '') + '>' + esc(it.label) + '</button>';
    }).join('');
    document.body.appendChild(menu);
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    menu.style.left = Math.max(4, Math.min(x, window.innerWidth - w - 8)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, window.innerHeight - h - 8)) + 'px';
    menu.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-ctx]');
        if (!btn) { return; }
        const def = items.find(function (i) { return i.id === btn.dataset.ctx; });
        closeCtxMenu();
        if (def && def.fn) { def.fn(); }
    });
}

function closeCtxMenu() {
    const m = $('dpCtxMenu');
    if (m) { m.remove(); }
}

function unitCtxItems(u) {
    const items = [
        { id: 'focus', label: 'Focus on map', fn: function () { state.selectedUnit = u.unit; renderAll(); focusUnit(u.unit); } },
        { id: 'assign', label: 'Assign to selected call', fn: function () {
            const ev = selectedEvent();
            if (ev) { assignUnitToEvent(u.unit, ev); } else { toast('Select a call first', 'alert'); }
        } },
        { sep: true }
    ];
    UNIT_STATUSES.forEach(function (o) {
        items.push({ id: 'st:' + o.v, label: 'Status: ' + o.l, fn: function () { setUnitStatusById(u.unit, o.v); } });
    });
    items.push({ sep: true });
    items.push({ id: 'unassign', label: 'Remove from call', fn: function () {
        if (u.event && u.event !== '—') { unassignUnit(u.unit); } else { toast('Unit is not attached to a call'); }
    } });
    items.push({ id: 'remove', label: 'Remove unit', danger: true, fn: function () {
        removeUnitById(u.unit);
    } });
    return items;
}

function eventCtxItems(ev) {
    return [
        { id: 'open', label: 'Open incident', fn: function () { selectEvent(ev.id); } },
        { id: 'assign', label: 'Assign units…', fn: function () { selectEvent(ev.id); openAssignModal(ev); } },
        { sep: true },
        { id: 'enroute', label: 'Enroute all units', fn: function () { selectEvent(ev.id); actEnroute(ev); } },
        { id: 'onscene', label: 'On scene all units', fn: function () { selectEvent(ev.id); actOnScene(ev); } },
        { id: 'code4', label: 'Code 4 all / close call', fn: function () { selectEvent(ev.id); closeCall(ev); } },
        { id: 'pending', label: 'Return to pending', fn: function () { selectEvent(ev.id); returnToPending(ev); } },
        { sep: true },
        { id: 'copy', label: 'Copy call number', fn: function () { copyText(ev.number || ''); } }
    ];
}

/* ---------- 其他小工具 ---------- */
function agencyLabelShort(agency) {
    return DEPT_LABELS[String(agency || 'police')] || 'LSPD';
}

function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(String(text)).then(function () { toast('Copied: ' + text); }, function () { toast('Copy failed', 'alert'); });
    } else { toast('Clipboard unavailable', 'alert'); }
}

function removeUnitById(unitId) {
    const u = findUnit(unitId);
    if (!u) { return; }
    if (u.event && u.event !== '—') {
        const ev = state.events.find(function (e) { return e.number === u.event; });
        if (ev) { addComment(ev, 'CAD', 'UNIT REMOVED FROM CALL = ' + u.unit); saveEvents(); }
    }
    state.units = state.units.filter(function (x) { return x.unit !== unitId; });
    if (state.selectedUnit === unitId) { state.selectedUnit = ''; }
    saveUnits();
    renderAll();
    pushTicker('REMOVE ' + unitId);
    toast('Unit ' + unitId + ' removed');
}

let audioCtx = null;

function beep(kind) {
    if (state.muted) { return; }
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) { return; }
        audioCtx = audioCtx || new Ctx();
        if (audioCtx.state === 'suspended') { audioCtx.resume(); }
        const now = audioCtx.currentTime;
        const freqs = kind === 'alert' ? [880, 660, 880] : [740, 980];
        freqs.forEach(function (f, i) {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.value = f;
            const t0 = now + i * 0.17;
            gain.gain.setValueAtTime(0.0001, t0);
            gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(t0);
            osc.stop(t0 + 0.16);
        });
    } catch (err) { /* 音频不可用时忽略 */ }
}

/* ---------- 已关闭呼叫历史 ---------- */
function openHistoryModal() {
    const closed = state.events.filter(function (e) { return String(e.status || '').toUpperCase() === 'CLOSED'; })
        .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    openModal('Call History — Closed Calls (' + closed.length + ')',
        '<div class="dp-modal-body" style="padding:0">'
        + '<p class="dp-hint">Closed calls stay available for review. Open one and use “Return to Pending” to reopen it.</p>'
        + '<div class="dp-list">'
        + (closed.length ? closed.map(function (ev) {
            const comments = parseComments(ev);
            const last = comments.length ? comments[comments.length - 1].text : '—';
            return '<div class="dp-list-row" data-pick-event="' + esc(ev.id) + '"><b>' + esc(ev.number) + '</b><span>' + esc(problemText(ev)) + ' · ' + esc(ev.location || '') + '</span><em>' + esc(last.slice(0, 48)) + '</em></div>';
        }).join('') : '<div class="dp-iempty">No closed calls yet.</div>')
        + '</div></div>', { wide: true });
    $('dpModalBody').querySelectorAll('[data-pick-event]').forEach(function (row) {
        row.addEventListener('click', function () {
            closeModal();
            state.selectedId = row.dataset.pickEvent;
            state.tab = 'comments';
            renderAll();
        });
    });
}

/* ---------- 详情动作 ---------- */
function handleDetailAct(act, btn) {
    const ev = selectedEvent();
    if (!ev) { return; }
    if (act === 'enroute') { actEnroute(ev); return; }
    if (act === 'onscene') { actOnScene(ev); return; }
    if (act === 'code4' || act === 'closecall') { closeCall(ev); return; }
    if (act === 'edit') { openCallModal(ev); return; }
    if (act === 'assign') { openAssignModal(ev); return; }
    if (act === 'secondloc') {
        openModal('Add Second Location',
            '<form id="dpSecondForm" class="dp-modal-body" style="padding:0">'
            + '<p class="dp-hint">Add a second location to <b>' + esc(ev.number) + '</b> (' + esc(ev.location || '—') + ').</p>'
            + '<div class="dp-form-row"><label for="dpSecondInput">2nd Loc</label><input id="dpSecondInput" type="text" placeholder="e.g. rear alley / cross street" required></div>'
            + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="dpSecondCancel">Cancel</button><button type="submit" class="dp-abtn is-primary">Add Location</button></div>'
            + '</form>');
        $('dpSecondCancel').addEventListener('click', closeModal);
        $('dpSecondInput').focus();
        $('dpSecondForm').addEventListener('submit', function (e) {
            e.preventDefault();
            const val = $('dpSecondInput').value.trim();
            if (!val) { return; }
            ev.location = (ev.location ? ev.location + ' / ' + val : val);
            addComment(ev, currentAuthor(), '2ND LOCATION ADDED: ' + val);
            saveEvents();
            closeModal();
            renderAll();
            toast('Second location added');
        });
        return;
    }
    if (act === 'transport') {
        addComment(ev, currentAuthor(), 'TRANSPORT REQUESTED');
        saveEvents();
        renderAll();
        toast('Transport requested for ' + (ev.number || ''));
        return;
    }
    if (act === 'agency') {
        openModal('Add Agency',
            '<form id="dpAgencyForm" class="dp-modal-body" style="padding:0">'
            + '<p class="dp-hint">Request an additional agency on <b>' + esc(ev.number) + '</b> — ' + esc(problemText(ev)) + '.</p>'
            + '<div class="dp-form-row"><label for="dpAgencySel">Agency</label><select id="dpAgencySel"><option>Fire (SAFD)</option><option>EMS (LSEMS)</option><option>Sheriff (LSSD)</option><option>Highway Patrol (SAHP)</option></select></div>'
            + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="dpAgencyCancel">Cancel</button><button type="submit" class="dp-abtn is-primary">Request Agency</button></div>'
            + '</form>');
        $('dpAgencyCancel').addEventListener('click', closeModal);
        $('dpAgencyForm').addEventListener('submit', function (e) {
            e.preventDefault();
            const name = $('dpAgencySel').value;
            addComment(ev, currentAuthor(), 'AGENCY REQUESTED: ' + name.toUpperCase());
            saveEvents();
            closeModal();
            renderAll();
            pushTicker('AGENCY ' + name.slice(0, 4).toUpperCase());
            toast(name + ' requested on ' + (ev.number || ''));
        });
        return;
    }
    if (act === 'merge') {
        const others = openEvents().filter(function (e) { return e.id !== ev.id; });
        openModal('Merge Incident ' + (ev.number || ''),
            '<div class="dp-modal-body" style="padding:0">'
            + '<p class="dp-hint">Move units and notes from <b>' + esc(ev.number) + '</b> into another call and close this one.</p>'
            + '<div class="dp-list">'
            + (others.length ? others.map(function (o) {
                return '<div class="dp-list-row" data-merge="' + esc(o.id) + '"><b>' + esc(o.number) + '</b><span>' + esc(problemText(o)) + '</span><em>' + esc(o.location || '') + '</em></div>';
            }).join('') : '<div class="dp-iempty">No other calls to merge into.</div>')
            + '</div></div>', { wide: true });
        $('dpModalBody').querySelectorAll('[data-merge]').forEach(function (row) {
            row.addEventListener('click', function () {
                const target = state.events.find(function (x) { return x.id === row.dataset.merge; });
                if (!target) { return; }
                unitsOnEvent(ev).forEach(function (u) {
                    u.event = target.number;
                    u.time = clockOf();
                });
                addComment(target, currentAuthor(), 'MERGED CALL ' + (ev.number || '') + ' INTO THIS CALL');
                addComment(ev, currentAuthor(), 'MERGED INTO ' + (target.number || ''));
                ev.status = 'CLOSED';
                saveUnits();
                saveEvents();
                closeModal();
                state.selectedId = target.id;
                renderAll();
                toast('Merged ' + (ev.number || '') + ' → ' + (target.number || ''));
            });
        });
        return;
    }
    if (act === 'gencase') {
        if (ev.caseNumber) { toast('Case already generated: ' + ev.caseNumber); return; }
        const digits = String(ev.number || '').replace(/\D/g, '') || String(Date.now()).slice(-7);
        ev.caseNumber = 'CASE-' + digits;
        addComment(ev, currentAuthor(), 'CASE # GENERATED: ' + ev.caseNumber);
        saveEvents();
        renderAll();
        toast('Case # ' + ev.caseNumber + ' generated');
        return;
    }
    if (act === 'pending') { returnToPending(ev); return; }
    if (act === 'fireems') {
        addComment(ev, currentAuthor(), 'FIRE/EMS REQUESTED VIA PROTOCOL');
        saveEvents();
        renderAll();
        toast('Fire/EMS requested on ' + (ev.number || ''));
        return;
    }
    if (act === 'addcomment') {
        const input = $('dpCommentInput');
        addCommentAction(ev, input ? input.value.trim() : '');
        return;
    }
    if (act === 'correct') {
        const comments = parseComments(ev);
        if (!comments.length) { toast('No comments to correct', 'alert'); return; }
        const last = comments[comments.length - 1];
        openModal('Correct Text',
            '<form id="dpCorrectForm" class="dp-modal-body" style="padding:0">'
            + '<p class="dp-hint">Edit the last comment on <b>' + esc(ev.number) + '</b> (' + esc(last.author) + ' · ' + esc(last.time) + ').</p>'
            + '<div class="dp-form-col"><label for="dpCorrectInput">Comment</label><textarea id="dpCorrectInput">' + esc(last.text) + '</textarea></div>'
            + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="dpCorrectCancel">Cancel</button><button type="submit" class="dp-abtn is-primary">Save</button></div>'
            + '</form>');
        $('dpCorrectCancel').addEventListener('click', closeModal);
        $('dpCorrectInput').focus();
        $('dpCorrectForm').addEventListener('submit', function (e) {
            e.preventDefault();
            const text = $('dpCorrectInput').value.replace(/\s*\r?\n\s*/g, ' ').trim();
            if (!text) { toast('Comment cannot be empty', 'alert'); return; }
            const lines = String(ev.remarks || '').split(/\r?\n/);
            lines[lines.length - 1] = '[' + last.time + '] ' + last.author + ': ' + text;
            ev.remarks = lines.join('\n');
            saveEvents();
            closeModal();
            renderAll();
            toast('Comment corrected');
        });
        return;
    }
    if (act === 'savefields') {
        const body = $('dpTabBody');
        if (!body) { return; }
        body.querySelectorAll('[data-field]').forEach(function (el) {
            ev[el.dataset.field] = el.value.trim();
        });
        addComment(ev, currentAuthor(), 'INCIDENT INFO UPDATED');
        saveEvents();
        renderAll();
        toast('Incident updated');
        return;
    }
    if (act === 'unassign') {
        unassignUnit(btn.dataset.unit);
    }
}

/* ---------- 计时器 ---------- */
function startTimer(ev, minutes, label) {
    const mins = Math.max(0.1, Number(minutes) || 5);
    state.timers[ev.id] = { start: Date.now(), label: label || (mins + 'm') };
    renderDetail();
    toast('Scene timer restarted · ' + (label || mins + 'm'));
}

/* ============================================================
   工具栏动作与弹窗
   ============================================================ */
function handleTool(tool) {
    if (tool === 'newcall') { openCallModal(null); return; }
    if (tool === 'board') {
        state.selectedUnit = '';
        renderAll();
        toast('Board refreshed');
        return;
    }
    if (tool === '911') { openPendingModal(); return; }
    if (tool === 'map') {
        const ev = selectedEvent();
        if (ev && state.map) {
            const pt = mapEventPoint(ev);
            state.map.setView(pt.lat, pt.lng, 5.0);
            toast('Map focused on call ' + (ev.number || ''));
        } else {
            toast('Map — select a call or use the map search');
        }
        return;
    }
    if (tool === 'lookup') { openLookupModal(); return; }
    if (tool === 'bolos') { openBolosModal(); return; }
    if (tool === 'messages') { openMessagesModal(); return; }
    if (tool === 'dispatchers') { openDispatchersModal(); return; }
    if (tool === 'hits') { openHitsModal(); return; }
    if (tool === 'cams') {
        openModal('Unit Cams',
            '<div class="dp-modal-body" style="padding:0">'
            + '<p class="dp-hint">Live unit camera feeds require the in-game capture module. No cameras are connected right now.</p>'
            + '<div class="dp-list">' + state.units.filter(function (u) { return u.agency === 'police'; }).slice(0, 12).map(function (u) {
                return '<div class="dp-list-row"><b>' + esc(u.unit) + '</b><span>' + esc(unitLabel(u.status)) + '</span><em>' + esc(u.location || '—') + '</em></div>';
            }).join('') + '</div></div>', { wide: true });
        return;
    }
}

function openPendingModal() {
    const pending = pendingEvents();
    openModal('911 Calls — Pending / Unassigned (' + pending.length + ')',
        '<div class="dp-modal-body" style="padding:0">'
        + '<p class="dp-hint">Calls waiting for dispatch. Click a call to open its incident detail.</p>'
        + '<div class="dp-list">'
        + (pending.length ? pending.map(function (ev) {
            return '<div class="dp-list-row" data-pick-event="' + esc(ev.id) + '"><b>' + esc(ev.number) + '</b><span>' + esc(problemText(ev)) + '</span><em>' + esc(ev.location || '') + ' · ' + esc(ageStr(ev)) + '</em></div>';
        }).join('') : '<div class="dp-iempty">No pending calls.</div>')
        + '</div></div>', { wide: true });
    $('dpModalBody').querySelectorAll('[data-pick-event]').forEach(function (row) {
        row.addEventListener('click', function () {
            closeModal();
            selectEvent(row.dataset.pickEvent);
        });
    });
}

function openLookupModal() {
    openModal('Lookup',
        '<div class="dp-modal-body" style="padding:0">'
        + '<div class="dp-form-row"><label for="dpLookupInput">Search</label><input id="dpLookupInput" type="text" placeholder="Call #, problem, address, postal or unit" autocomplete="off"></div>'
        + '<div class="dp-list" id="dpLookupList"></div></div>', { wide: true });
    const input = $('dpLookupInput');
    const list = $('dpLookupList');
    const run = function () {
        const q = input.value.trim().toLowerCase();
        if (!q) { list.innerHTML = '<div class="dp-iempty">Start typing to search calls and units.</div>'; return; }
        const calls = state.events.filter(function (e) {
            return [e.number, e.title, e.type, e.location, e.cross, e.postal].filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0;
        }).slice(0, 8);
        const units = state.units.filter(function (u) {
            return [u.unit, u.location, u.name].filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0;
        }).slice(0, 6);
        let html = '';
        calls.forEach(function (e) {
            html += '<div class="dp-list-row" data-pick-event="' + esc(e.id) + '"><b>' + esc(e.number) + '</b><span>' + esc(problemText(e)) + '</span><em>' + esc(e.location || '') + '</em></div>';
        });
        units.forEach(function (u) {
            html += '<div class="dp-list-row" data-pick-unit="' + esc(u.unit) + '"><b>' + esc(u.unit) + '</b><span>' + esc(unitLabel(u.status)) + '</span><em>' + esc(u.location || 'agent') + '</em></div>';
        });
        list.innerHTML = html || '<div class="dp-iempty">No matches.</div>';
        list.querySelectorAll('[data-pick-event]').forEach(function (row) {
            row.addEventListener('click', function () { closeModal(); selectEvent(row.dataset.pickEvent); });
        });
        list.querySelectorAll('[data-pick-unit]').forEach(function (row) {
            row.addEventListener('click', function () {
                state.selectedUnit = row.dataset.pickUnit;
                const u = findUnit(row.dataset.pickUnit);
                const ev = u && u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
                if (ev) { state.selectedId = ev.id; }
                closeModal();
                renderAll();
                focusUnit(row.dataset.pickUnit);
            });
        });
    };
    input.addEventListener('input', run);
    run();
    input.focus();
}

function openBolosModal() {
    const alerts = readJson(ALERTS_KEY, []) || [];
    openModal('BOLOs (' + alerts.length + ')',
        '<div class="dp-modal-body" style="padding:0">'
        + '<p class="dp-hint">Active BOLOs shared with the Police / Fire / EMS MDT Alerts screen. Add or remove BOLOs here.</p>'
        + '<form id="dpBoloForm" class="dp-form-row" style="gap:6px;flex-wrap:wrap">'
        + '<input id="dpBoloSubject" class="dp-input" type="text" maxlength="40" placeholder="Subject — e.g. BOLO / WARRANT" style="flex:1 1 170px" required>'
        + '<input id="dpBoloText" class="dp-input" type="text" maxlength="200" placeholder="Alert text" style="flex:2 1 220px" required>'
        + '<input id="dpBoloVeh" class="dp-input" type="text" maxlength="24" placeholder="Vehicle / plate" style="flex:0 1 120px">'
        + '<button type="submit" class="dp-abtn is-primary is-sm">+ Add BOLO</button>'
        + '</form>'
        + '<div class="dp-list">'
        + (alerts.length ? alerts.map(function (a, i) {
            return '<div class="dp-list-row"><b>' + esc(a.subject || 'BOLO') + '</b><span>' + esc((a.lines || []).join(' ').slice(0, 160)) + '</span><em>' + esc(a.vehicles || '') + '</em>'
                + '<button type="button" class="dp-abtn is-sm" data-bolo-del="' + i + '">Remove</button></div>';
        }).join('') : '<div class="dp-iempty">No active BOLOs.</div>')
        + '</div></div>', { wide: true });
    $('dpBoloForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const subject = $('dpBoloSubject').value.trim();
        const text = $('dpBoloText').value.trim();
        if (!subject || !text) { toast('Subject and alert text are required', 'alert'); return; }
        const list = readJson(ALERTS_KEY, []) || [];
        list.unshift({
            id: 'b' + Date.now(),
            subject: subject,
            lines: text.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean),
            civilians: '',
            vehicles: $('dpBoloVeh').value.trim()
        });
        writeJson(ALERTS_KEY, list);
        renderToolbar();
        toast('BOLO added — visible on all MDTs');
        openBolosModal();
    });
    $('dpModalBody').querySelectorAll('[data-bolo-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            const list = readJson(ALERTS_KEY, []) || [];
            const idx = Number(btn.dataset.boloDel);
            if (isNaN(idx) || !list[idx]) { return; }
            const removed = list.splice(idx, 1)[0];
            writeJson(ALERTS_KEY, list);
            renderToolbar();
            toast('BOLO removed: ' + (removed.subject || ''));
            openBolosModal();
        });
    });
}

function openMessagesModal() {
    const inbox = readJson(INBOX_KEY, []) || [];
    openModal('Messages (' + inbox.length + ')',
        '<div class="dp-modal-body" style="padding:0">'
        + '<p class="dp-hint">Unit messages shared with the MDT inbox. Send a message from dispatch to a unit or CAD.</p>'
        + '<div class="dp-list">'
        + (inbox.length ? inbox.map(function (m) {
            return '<div class="dp-list-row"><b>' + esc(m.from || 'CAD') + '</b><span>' + esc(m.subject || '') + '</span><em>' + esc(m.received || '') + '</em></div>';
        }).join('') : '<div class="dp-iempty">No messages.</div>')
        + '</div>'
        + '<form id="dpMsgForm" class="dp-form-row" style="gap:6px;flex-wrap:wrap">'
        + '<input id="dpMsgTo" class="dp-input" type="text" maxlength="16" placeholder="To (unit / CAD)" value="CAD" style="flex:0 1 116px">'
        + '<input id="dpMsgSubject" class="dp-input" type="text" maxlength="60" placeholder="Subject" style="flex:1 1 140px" required>'
        + '<input id="dpMsgBody" class="dp-input" type="text" maxlength="160" placeholder="Message" style="flex:2 1 200px">'
        + '<button type="submit" class="dp-abtn is-primary is-sm">Send</button>'
        + '</form></div>', { wide: true });
    $('dpMsgForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const subject = $('dpMsgSubject').value.trim();
        if (!subject) { toast('Subject is required', 'alert'); return; }
        const body = $('dpMsgBody').value.trim();
        const list = readJson(INBOX_KEY, []) || [];
        list.unshift({
            id: 'm' + Date.now(),
            from: 'DISPATCH · ' + state.operator,
            subject: subject + (body ? ' — ' + body : ''),
            received: dateSlash() + ', ' + clockOf()
        });
        const to = $('dpMsgTo').value.trim() || 'CAD';
        writeJson(INBOX_KEY, list);
        renderToolbar();
        closeModal();
        toast('Message sent to ' + to);
    });
}

function openDispatchersModal() {
    openModal('Dispatchers',
        '<div class="dp-modal-body" style="padding:0">'
        + '<div class="dp-form-row"><label for="dpOpInput">Operator ID</label><input id="dpOpInput" type="text" maxlength="12" value="' + esc(state.operator) + '"></div>'
        + '<p class="dp-hint">On-duty dispatchers for this workstation.</p>'
        + '<div class="dp-list">'
        + '<div class="dp-list-row"><b>' + esc(state.operator) + '</b><span>Primary Dispatch · Coverage CW</span><em>On duty</em></div>'
        + '<div class="dp-list-row"><b>Desk 2</b><span>Secondary Dispatch</span><em>Offline</em></div>'
        + '</div>'
        + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="dpOpCancel">Cancel</button><button type="button" class="dp-abtn is-primary" id="dpOpSave">Save Operator</button></div>'
        + '</div>');
    $('dpOpCancel').addEventListener('click', closeModal);
    $('dpOpSave').addEventListener('click', function () {
        const v = $('dpOpInput').value.trim().toUpperCase();
        if (!v) { toast('Enter an operator ID', 'alert'); return; }
        state.operator = v;
        writeJson(OPERATOR_KEY, v);
        closeModal();
        renderStatusRow();
        toast('Operator set to ' + v);
    });
}

function openHitsModal() {
    const alerts = readJson(ALERTS_KEY, []) || [];
    const hits = [];
    alerts.forEach(function (a) {
        const keys = [a.vehicles].concat(a.lines || []).join(' ').match(/[A-Z0-9]{4,}/g) || [];
        openEvents().forEach(function (ev) {
            const hay = [ev.number, ev.title, ev.location, ev.notes, ev.remarks].join(' ').toUpperCase();
            const matched = keys.find(function (k) { return k.length >= 5 && hay.indexOf(k) >= 0; });
            if (matched) { hits.push({ a: a, ev: ev, k: matched }); }
        });
    });
    openModal('Hits (' + hits.length + ')',
        '<div class="dp-modal-body" style="padding:0">'
        + '<p class="dp-hint">Possible matches between active BOLOs and current calls.</p>'
        + '<div class="dp-list">'
        + (hits.length ? hits.map(function (h) {
            return '<div class="dp-list-row" data-pick-event="' + esc(h.ev.id) + '"><b>' + esc(h.ev.number) + '</b><span>' + esc(h.a.subject || 'BOLO') + ' — ' + esc(h.k) + '</span><em>' + esc(problemText(h.ev)) + '</em></div>';
        }).join('') : '<div class="dp-iempty">No hits this session.</div>')
        + '</div></div>', { wide: true });
    $('dpModalBody').querySelectorAll('[data-pick-event]').forEach(function (row) {
        row.addEventListener('click', function () { closeModal(); selectEvent(row.dataset.pickEvent); });
    });
}

function openLogonModal() {
    openModal('Log On Unit',
        '<form id="dpLogonForm" class="dp-modal-body" style="padding:0">'
        + '<div class="dp-form-row"><label for="loUnit">Unit</label><input id="loUnit" type="text" maxlength="10" placeholder="e.g. 1210" required></div>'
        + '<div class="dp-form-row"><label for="loAgency">Agency</label><select id="loAgency"><option value="police">LSPD — Police</option><option value="fire">SAFD — Fire</option><option value="ems">LSEMS — EMS</option></select></div>'
        + '<div class="dp-form-row"><label for="loName">Officer</label><input id="loName" type="text" maxlength="32" placeholder="First Last (optional)"></div>'
        + '<div class="dp-form-row"><label for="loStatus">Status</label><select id="loStatus">' + UNIT_STATUSES.map(function (o) { return '<option value="' + o.v + '">' + o.l + '</option>'; }).join('') + '</select></div>'
        + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="loCancel">Cancel</button><button type="submit" class="dp-abtn is-primary">Log On</button></div>'
        + '</form>');
    $('loCancel').addEventListener('click', closeModal);
    $('loUnit').focus();
    $('dpLogonForm').addEventListener('submit', function (e) {
        e.preventDefault();
        const unit = $('loUnit').value.trim().toUpperCase();
        if (!unit) { toast('Unit ID is required', 'alert'); return; }
        if (findUnit(unit)) { toast('Unit ' + unit + ' already logged on', 'alert'); return; }
        state.units.push(normalizeUnit({
            unit: unit,
            agency: $('loAgency').value,
            status: $('loStatus').value,
            event: '—',
            location: '',
            time: clockOf(),
            name: $('loName').value.trim()
        }, state.units.length));
        saveUnits();
        closeModal();
        state.selectedUnit = unit;
        renderAll();
        pushTicker('LOGON ' + unit);
        toast('Unit ' + unit + ' logged on');
    });
}

/* ============================================================
   工具栏 More 下拉
   ============================================================ */
function toggleToolMenu(btn) {
    if (state.menuOpen) { closeToolMenu(); return; }
    const drop = document.createElement('div');
    drop.className = 'dp-tool-drop';
    drop.id = 'dpToolDrop';
    drop.innerHTML = ''
        + '<button type="button" data-more="reset">Reset Layout</button>'
        + '<button type="button" data-more="refresh">Refresh Live Data</button>'
        + '<button type="button" data-more="history">Call History (Closed)</button>'
        + '<button type="button" data-more="reseed">Load Sample Data</button>'
        + '<button type="button" data-more="clearevents">Clear All Events</button>'
        + '<button type="button" data-more="roster">Copy Roster JSON</button>'
        + '<hr>'
        + '<button type="button" data-more="shortcuts">Keyboard Shortcuts</button>'
        + '<button type="button" data-more="about">About T3 CAD</button>';
    document.body.appendChild(drop);
    const rect = btn.getBoundingClientRect();
    const w = drop.offsetWidth;
    let left = rect.left;
    if (left + w > window.innerWidth - 8) { left = window.innerWidth - w - 8; }
    let top = rect.bottom + 4;
    if (top + drop.offsetHeight > window.innerHeight - 8) { top = Math.max(8, rect.top - drop.offsetHeight - 4); }
    drop.style.left = left + 'px';
    drop.style.top = top + 'px';
    state.menuOpen = true;
    drop.addEventListener('click', function (e) {
        e.stopPropagation();
        const item = e.target.closest('[data-more]');
        if (!item) { return; }
        closeToolMenu();
        handleMore(item.dataset.more);
    });
}

function closeToolMenu() {
    const drop = $('dpToolDrop');
    if (drop) { drop.remove(); }
    state.menuOpen = false;
}

function handleMore(act) {
    if (act === 'reset') {
        state.groups = { police: true, fire: true, other: true };
        state.selectedUnit = '';
        writeJson(GROUPS_KEY, state.groups);
        renderAll();
        toast('Layout reset');
        return;
    }
    if (act === 'refresh') { loadData(); renderAll(); toast('Live data refreshed'); return; }
    if (act === 'history') { openHistoryModal(); return; }
    if (act === 'reseed') {
        state.events = sampleEvents().map(normalizeEvent);
        state.units = sampleUnits().map(normalizeUnit);
        saveEvents();
        saveUnits();
        state.selectedId = state.events[0] ? state.events[0].id : '';
        renderAll();
        toast('Sample data loaded');
        return;
    }
    if (act === 'clearevents') {
        openModal('Clear All Events',
            '<div class="dp-modal-body" style="padding:0">'
            + '<p class="dp-hint">Remove all calls from the board? Units stay logged on and are set available.</p>'
            + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="ceCancel">Cancel</button><button type="button" class="dp-abtn is-danger" id="ceOk">Clear All</button></div>'
            + '</div>');
        $('ceCancel').addEventListener('click', closeModal);
        $('ceOk').addEventListener('click', function () {
            state.events = [];
            state.units.forEach(function (u) { if (u.event && u.event !== '—') { u.event = '—'; u.status = 'AVAILABLE'; } });
            saveEvents();
            saveUnits();
            state.selectedId = '';
            closeModal();
            renderAll();
            toast('All events cleared');
        });
        return;
    }
    if (act === 'roster') {
        copyText(JSON.stringify(state.units));
        return;
    }
    if (act === 'shortcuts') {
        openModal('Keyboard Shortcuts',
            '<div class="dp-modal-body" style="padding:0">'
            + '<div class="dp-kv"><label>F1</label><b>Board — refresh console board</b></div>'
            + '<div class="dp-kv"><label>F2</label><b>911 — pending / unassigned calls</b></div>'
            + '<div class="dp-kv"><label>F3</label><b>New Call</b></div>'
            + '<div class="dp-kv"><label>F4</label><b>Map — focus selected call</b></div>'
            + '<div class="dp-kv"><label>F5</label><b>Lookup — calls and units</b></div>'
            + '<div class="dp-kv"><label>F6</label><b>Messages</b></div>'
            + '<div class="dp-kv"><label>F7</label><b>BOLOs</b></div>'
            + '<div class="dp-kv"><label>F10</label><b>Dispatchers / operator</b></div>'
            + '<div class="dp-kv"><label>Esc</label><b>Close dialog / menu</b></div>'
            + '</div>');
        return;
    }
    if (act === 'about') {
        openModal('About T3 CAD',
            '<div class="dp-modal-body" style="padding:0">'
            + '<p class="dp-hint">T3 CAD — Dispatch Console. Calls and units are shared live with the Police / Fire / EMS MDTs and the portal in this browser.</p>'
            + '<div class="dp-kv"><label>Build</label><b>T3 CAD · Dispatch Console v1.0</b></div>'
            + '<div class="dp-kv"><label>Map</label><b>GTA V satellite tile pyramid · gtamap.js</b></div>'
            + '<div class="dp-kv"><label>Units API</label><b>window.T3Dispatch.setUnits([…])</b></div>'
            + '</div>');
    }
}

/* ============================================================
   CMD 命令栏
   ============================================================ */
function runCmd(raw) {
    const text = String(raw || '').trim();
    if (!text) { return false; }
    const tokens = text.split(/\s+/);
    const first = tokens[0];
    const unit = findUnit(first) || state.units.find(function (u) { return u.unit.toLowerCase() === first.toLowerCase(); });
    const rest = tokens.slice(1).join(' ');
    const sel = selectedEvent();

    if (unit) {
        if (/^(er|enroute|en route|responding)$/i.test(rest)) {
            if (sel && unit.event !== sel.number) { unit.event = sel.number; if (sel.status === 'PENDING') { sel.status = 'ACTIVE'; } addComment(sel, 'CAD', 'UNIT ATTACHED TO CALL = ' + unit.unit); }
            unit.status = 'EN ROUTE';
            unit.time = clockOf();
            saveUnits();
            if (sel) { addComment(sel, unit.unit, 'EN ROUTE'); saveEvents(); }
            pushTicker(unit.unit + ' ER ' + (unit.event !== '—' ? unit.event : ''));
            renderAll();
            toast(unit.unit + ' enroute' + (sel ? ' to ' + (sel.number || '') : ''));
            return true;
        }
        if (/^(os|onscene|on scene)$/i.test(rest)) {
            unit.status = 'ON SCENE';
            unit.time = clockOf();
            if (unit.event !== '—') {
                const ev = state.events.find(function (e) { return e.number === unit.event; });
                if (ev) { ev.status = 'ACTIVE'; addComment(ev, unit.unit, 'ON SCENE'); saveEvents(); }
            }
            saveUnits();
            pushTicker(unit.unit + ' OS');
            renderAll();
            toast(unit.unit + ' on scene');
            return true;
        }
        if (/^(av|available|code ?4)$/i.test(rest)) {
            setUnitStatusById(unit.unit, 'AVAILABLE');
            return true;
        }
        if (/^(clr|clear)$/i.test(rest)) {
            setUnitStatusById(unit.unit, 'AVAILABLE');
            return true;
        }
        // 例：1864 traffic senora rd black bmw NMP305 → 新建 TRAFFIC STOP 并把该单位指派过去
        if (/^traffic\b/i.test(rest)) {
            const body = rest.replace(/^traffic\s*/i, '').trim();
            const loc = body.split(/\s+/).slice(0, 2).join(' ') || 'Unknown';
            const created = normalizeEvent({
                id: 'e' + Date.now(),
                number: nextEventNumber(),
                agency: unit.agency || 'police',
                type: 'TRAFFIC STOP',
                title: 'TRAFFIC STOP',
                priority: 'P3',
                status: 'ACTIVE',
                origin: 'Radio',
                location: loc.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }),
                cross: '',
                postal: '',
                notes: body,
                division: DEPT_LABELS[unit.agency || 'police'] || 'LSPD',
                createdAt: Date.now(),
                time: clockOf()
            });
            addComment(created, currentAuthor(), 'TRAFFIC STOP LOGGED VIA CMD: ' + body.toUpperCase());
            state.events.push(created);
            unit.event = created.number;
            unit.status = 'EN ROUTE';
            unit.location = created.location;
            unit.time = clockOf();
            addComment(created, unit.unit, 'EN ROUTE');
            saveEvents();
            saveUnits();
            state.selectedId = created.id;
            pushTicker(unit.unit + ' ER ' + created.number);
            renderAll();
            toast('Call ' + created.number + ' created · ' + unit.unit + ' enroute');
            return true;
        }
        toast('Unknown command for unit ' + unit.unit, 'alert');
        return false;
    }
    if (/^recall\b/i.test(text)) { toast('Last call recalled'); return true; }
    if (/^help\b/i.test(text)) { toast('Try: 1864 er · 1864 os · 1864 av · 1864 traffic senora rd black bmw'); return true; }
    toast('Command not understood — try "[unit] er|os|av" or "[unit] traffic <location>"', 'alert');
    return false;
}

/* ============================================================
   其他交互
   ============================================================ */
function signal100() {
    const ev = selectedEvent();
    openModal('Signal 100',
        '<div class="dp-modal-body" style="padding:0">'
        + '<p class="dp-hint">Issue <b>Signal 100</b>? All units on the selected call will be advised to hold radio traffic.</p>'
        + '<div class="dp-modal-foot"><button type="button" class="dp-abtn" id="s100Cancel">Cancel</button><button type="button" class="dp-abtn is-danger" id="s100Ok">Issue Signal 100</button></div>'
        + '</div>');
    $('s100Cancel').addEventListener('click', closeModal);
    $('s100Ok').addEventListener('click', function () {
        if (ev) {
            addComment(ev, currentAuthor(), 'SIGNAL 100 — RADIO SILENCE REQUESTED');
            saveEvents();
        }
        closeModal();
        pushTicker('SIGNAL 100');
        beep('alert');
        renderAll();
        toast('Signal 100 issued', 'alert');
    });
}

function focusUnit(unitId) {
    const u = findUnit(unitId);
    if (!u || !state.map) { return; }
    const ev = u.event && u.event !== '—' ? state.events.find(function (e) { return e.number === u.event; }) : null;
    const pt = mapUnitPoint(u, ev);
    state.map.setView(pt.lat, pt.lng, Math.max(state.map.view.zoom, 5.2));
}

function emitBus(type, payload) {
    const set = state.listeners.get(type);
    if (!set) { return; }
    set.forEach(function (fn) {
        try { fn(payload); } catch (err) { /* 忽略监听器异常 */ }
    });
}

/* ============================================================
   事件绑定
   ============================================================ */
function bindEvents() {
    // 工具栏在 renderToolbar 内绑定；这里绑定委托类事件
    // 单位表
    $('dpUnitRows').addEventListener('click', function (e) {
        const row = e.target.closest('.dp-urow');
        if (!row) {
            const group = e.target.closest('.dp-ugroup');
            if (group) {
                const g = group.dataset.group;
                state.groups[g] = state.groups[g] === false;
                writeJson(GROUPS_KEY, state.groups);
                renderUnits();
            }
            return;
        }
        if (e.target.closest('select')) { return; }
        const cfs = e.target.closest('.dp-ucfs');
        if (cfs) {
            const u = findUnit(row.dataset.unit);
            if (!u) { return; }
            if (u.event && u.event !== '—') {
                const ev = state.events.find(function (x) { return x.number === u.event; });
                if (ev) { selectEvent(ev.id); }
            } else {
                const ev = selectedEvent();
                if (ev) { assignUnitToEvent(u.unit, ev); }
                else { toast('Select a call first, then click call ▾ to assign', 'alert'); }
            }
            return;
        }
        state.selectedUnit = row.dataset.unit === state.selectedUnit ? '' : row.dataset.unit;
        renderAll();
    });
    $('dpUnitRows').addEventListener('change', function (e) {
        const sel = e.target.closest('select[data-unit-status]');
        if (!sel) { return; }
        setUnitStatusById(sel.dataset.unitStatus, sel.value);
    });
    // 右键菜单：单位 / 呼叫
    $('dpUnitRows').addEventListener('contextmenu', function (e) {
        const row = e.target.closest('.dp-urow');
        if (!row) { return; }
        const u = findUnit(row.dataset.unit);
        if (!u) { return; }
        e.preventDefault();
        state.selectedUnit = u.unit;
        renderAll();
        openCtxMenu(e.clientX, e.clientY, unitCtxItems(u));
    });
    const onIncidentCtx = function (e) {
        const row = e.target.closest('.dp-irow[data-event]');
        if (!row) { return; }
        const ev = state.events.find(function (x) { return x.id === row.dataset.event; });
        if (!ev) { return; }
        e.preventDefault();
        selectEvent(ev.id);
        openCtxMenu(e.clientX, e.clientY, eventCtxItems(ev));
    };
    $('dpActiveRows').addEventListener('contextmenu', onIncidentCtx);
    $('dpPendingRows').addEventListener('contextmenu', onIncidentCtx);

    // 呼叫列表
    const onIncidentClick = function (e) {
        const row = e.target.closest('.dp-irow[data-event]');
        if (!row) { return; }
        selectEvent(row.dataset.event);
    };
    $('dpActiveRows').addEventListener('click', onIncidentClick);
    $('dpPendingRows').addEventListener('click', onIncidentClick);

    // 详情面板（委托）
    const detail = $('dpDetail');
    detail.addEventListener('click', function (e) {
        const tab = e.target.closest('[data-dtab]');
        if (tab) {
            state.tab = tab.dataset.dtab;
            renderDetail();
            return;
        }
        const timerBtn = e.target.closest('[data-timer]');
        if (timerBtn) {
            const ev = selectedEvent();
            if (!ev) { return; }
            if (timerBtn.dataset.timer === 'set') {
                const minInput = $('dpTimerMin');
                const mins = minInput ? minInput.value.trim() : '';
                if (!mins || isNaN(Number(mins))) { toast('Enter minutes to start the scene timer', 'alert'); return; }
                startTimer(ev, Number(mins), mins + 'm');
            } else {
                startTimer(ev, Number(timerBtn.dataset.timer), timerBtn.dataset.timer + 'm');
            }
            return;
        }
        const actBtn = e.target.closest('[data-dact]');
        if (actBtn) {
            handleDetailAct(actBtn.dataset.dact, actBtn);
        }
    });
    detail.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target && e.target.id === 'dpCommentInput') {
            e.preventDefault();
            const ev = selectedEvent();
            addCommentAction(ev, e.target.value.trim());
        }
    });
    detail.addEventListener('change', function (e) {
        const sel = e.target.closest('select[data-detail-unit-status]');
        if (sel) {
            setUnitStatusById(sel.dataset.detailUnitStatus, sel.value);
        }
    });

    // 状态行
    $('dpModes').addEventListener('click', function (e) {
        const btn = e.target.closest('.dp-mode');
        if (!btn) { return; }
        const standby = btn.textContent.trim().toLowerCase() === 'standby';
        state.consoleMode = standby ? 'standby' : 'busy';
        renderStatusRow();
        toast(standby ? 'Console set to Standby' : 'Console set to BUSY');
    });
    $('dpOperator').addEventListener('click', openDispatchersModal);
    $('dpCoverage').addEventListener('click', function () { toast('Coverage: CW — all channels monitored'); });
    $('dpLookBtn').addEventListener('click', function () {
        state.look = (state.look + 1) % LOOKS.length;
        renderStatusRow();
        toast('Console look: ' + LOOKS[state.look]);
    });
    $('dpSoundBtn').addEventListener('click', function () {
        state.muted = !state.muted;
        writeJson(MUTED_KEY, state.muted);
        renderStatusRow();
        toast(state.muted ? 'Sound muted' : 'Sound on');
    });
    $('dpSig100').addEventListener('click', signal100);
    $('dpOos').addEventListener('click', function () {
        state.oos = !state.oos;
        renderStatusRow();
        toast(state.oos ? 'Console Out of Service' : 'Console back in service');
    });

    // 终端标签行
    $('dpTermAdd').addEventListener('click', function () { toast('Single terminal workspace — multi-terminal requires PulseCAD Pro'); });
    $('dpWorkspaces').addEventListener('click', function () { toast('Workspaces: Primary Dispatch Terminal (1)'); });

    // 面板头部
    $('dpLogonBtn').addEventListener('click', openLogonModal);
    $('dpUnitsPop').addEventListener('click', function () { toast('Units panel is docked in this workspace'); });
    $('dpActivePop').addEventListener('click', function () { toast('Active Incidents panel is docked'); });
    $('dpPendingPop').addEventListener('click', function () { toast('Pending panel is docked'); });
    $('dpDetailPop').addEventListener('click', function () { toast('Incident Detail is docked'); });

    // 地图
    $('dpMapSearch').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); mapSearch(e.target.value); }
    });
    document.querySelectorAll('[data-mapzoom]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            if (!state.map) { return; }
            state.map.zoomBy(btn.dataset.mapzoom === 'in' ? 0.5 : -0.5);
        });
    });
    $('dpDispatchMap').addEventListener('click', function () {
        if (state.map) { state.map.setView(MAP_VIEW.center.lat, MAP_VIEW.center.lng, MAP_VIEW.zoom); }
        toast('Dispatch map reset');
    });

    // CMD 栏
    $('dpCmdInput').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (runCmd(e.target.value)) { e.target.value = ''; }
        }
    });
    $('dpClockBtn').addEventListener('click', function () { openBolosModal(); });
    $('dpFeedback').addEventListener('click', function () { toast('Feedback sent to T3 CAD team'); });

    // 弹窗
    $('dpModalClose').addEventListener('click', closeModal);
    $('dpOverlay').addEventListener('mousedown', function (e) { if (e.target === $('dpOverlay')) { closeModal(); } });

    // 键盘 / 点外关闭
    document.addEventListener('click', function (e) {
        if (state.menuOpen && !e.target.closest('#dpToolDrop')) { closeToolMenu(); }
        if (!$('dpCtxMenu') || !e.target.closest('#dpCtxMenu')) { closeCtxMenu(); }
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            if ($('dpCtxMenu')) { closeCtxMenu(); return; }
            if (state.menuOpen) { closeToolMenu(); return; }
            if (state.modalOpen) { closeModal(); return; }
            return;
        }
        if (state.modalOpen) { return; }
        const map = { F1: 'board', F2: '911', F3: 'newcall', F4: 'map', F5: 'lookup', F6: 'messages', F7: 'bolos', F10: 'dispatchers' };
        if (map[e.key]) { e.preventDefault(); handleTool(map[e.key]); }
    });

    window.addEventListener('resize', function () {
        if (state.map) { state.map.resize(); }
        closeToolMenu();
    });
}

/* ============================================================
   时钟 / 年龄 / 计时器 刷新
   ============================================================ */
function startClock() {
    const tick = function () {
        const now = new Date();
        $('dpClock').textContent = clockOf(now);
        $('dpDate').textContent = dateSlash(now);
        // 年龄列
        document.querySelectorAll('[data-age]').forEach(function (el) {
            const ev = state.events.find(function (e) { return e.id === el.dataset.age; });
            if (ev) { el.textContent = ageStr(ev); }
        });
        // 选中事件头部年龄
        const detail = $('dpDetail');
        if (detail && state.selectedId) {
            const ev = selectedEvent();
            const ageEl = detail.querySelector('.dp-dage');
            if (ev && ageEl) { ageEl.textContent = ageStr(ev); }
            const timerEl = $('dpTimerState');
            if (ev && timerEl) {
                const t = state.timers[ev.id];
                if (t && t.start) {
                    timerEl.textContent = fmtElapsed(Date.now() - t.start) + (t.label ? ' · ' + t.label : '');
                    timerEl.classList.add('is-running');
                }
            }
        }
    };
    tick();
    setInterval(tick, 1000);
}

/* ============================================================
   外部同步 & API
   ============================================================ */
function startExternalSync() {
    setInterval(function () {
        const ae = document.activeElement;
        if (state.modalOpen || state.menuOpen) { return; }
        if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) { return; }
        const rawEvents = localStorage.getItem(EVENTS_KEY) || '';
        const rawUnits = localStorage.getItem(UNITS_KEY) || '';
        if (rawEvents !== state.lastRawEvents || rawUnits !== state.lastRawUnits) {
            loadData();
            renderAll();
        }
    }, 1800);
}

function wireLiveFeed() {
    window.T3Dispatch = {
        setUnits(list) {
            const prev = new Map(state.units.map(function (u) { return [u.unit, u]; }));
            state.units = (Array.isArray(list) ? list : []).map(normalizeUnit);
            saveUnits();
            renderAll();
            const added = state.units.filter(function (u) { return !prev.has(u.unit); }).length;
            toast('Units synced · ' + state.units.length + ' live' + (added ? ' (+' + added + ')' : ''));
            emitBus('unitsChanged', { units: window.T3Dispatch.units, added: added });
        },
        updateUnit(raw) {
            const u = normalizeUnit(raw, state.units.length);
            const i = state.units.findIndex(function (x) { return x.unit === u.unit; });
            if (i >= 0) { state.units[i] = u; } else { state.units.push(u); }
            saveUnits();
            renderAll();
            emitBus('unitsChanged', { units: window.T3Dispatch.units, updated: u.unit });
        },
        clearUnits() {
            state.units = [];
            state.selectedUnit = '';
            saveUnits();
            renderAll();
            emitBus('unitsChanged', { units: [] });
        },
        focusUnit: focusUnit,
        gameToWorld: gameToWorld,
        setUnitStatus: function (unitId, status) {
            setUnitStatusById(unitId, status);
            emitBus('unitChanged', { action: 'status', unit: unitId, status: status });
        },
        dispatchUnitToEvent: function (unitId, eventNumber) {
            const ev = state.events.find(function (e) { return e.number === eventNumber; });
            if (!ev) { return; }
            assignUnitToEvent(unitId, ev);
            emitBus('unitChanged', { action: 'dispatch', unit: unitId, event: eventNumber });
        },
        unassignUnit: function (unitId) {
            unassignUnit(unitId);
            emitBus('unitChanged', { action: 'clear', unit: unitId });
        },
        removeUnit: function (unitId) {
            state.units = state.units.filter(function (u) { return u.unit !== unitId; });
            saveUnits();
            renderAll();
            emitBus('unitChanged', { action: 'remove', unit: unitId });
        },
        on: function (type, fn) {
            if (!state.listeners.has(type)) { state.listeners.set(type, new Set()); }
            state.listeners.get(type).add(fn);
            return function () { state.listeners.get(type).delete(fn); };
        },
        get units() { return state.units.slice(); },
        get selectedEvent() {
            const e = selectedEvent();
            return e ? Object.assign({}, e) : null;
        }
    };
}

/* ============================================================
   启动
   ============================================================ */
function init() {
    const savedOp = readJson(OPERATOR_KEY, null);
    if (typeof savedOp === 'string' && savedOp) { state.operator = savedOp; }
    state.muted = readJson(MUTED_KEY, false) === true;
    const g = readJson(GROUPS_KEY, null);
    if (g && typeof g === 'object') { Object.assign(state.groups, g); }

    seedIfEmpty();
    loadData();
    bindEvents();
    const firstActive = activeEvents()[0];
    if (firstActive) { state.selectedId = firstActive.id; }
    state.selectedUnit = '';
    renderAll();
    startClock();
    initMap();
    wireLiveFeed();
    startExternalSync();
    pushTicker('DISPATCH ONLINE');
}

init();
