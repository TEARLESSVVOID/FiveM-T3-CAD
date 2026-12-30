// 调度台（Dispatch Console）：CAD 风格控制台，页面 /dispatch
// 进入流程（启动动画 → 班前准备/麦克风检查 → 连接动画）已独立为
// /dispatch/prep（scripts/prep.js），完成后跳转到本页直接进入控制台
// 门户入口：Dispatch 部门卡 → /dispatch/prep（server.js 中注册的路由）
//
// ★ 单位实时位置接入点（给负责玩家位置的模块用）：
//   window.T3Dispatch.setUnits([{ unit, agency, type, speed, time, event,
//       status, location, x, y }, ...])  → 整体刷新单位表 + 地图标记
//   x/y 直接传 GTA 世界坐标（GetEntityCoords 的 x/y），前端自动换算到地图；
//   也可以传已换算的 lat/lng（十进制度，WGS84 / Web Mercator，与本地瓦片同坐标系）
//   window.T3Dispatch.gameToWorld(x, y) → {lat, lng} 换算函数（调试用）
//   window.T3Dispatch.focusUnit('3A10')  → 地图居中到该单位
//   window.T3Dispatch.clearUnits()       → 清空全部单位
//   agency 取 config 里的部门 id（police/fire/ems...）用于配色
import { iconSvg } from './admin/icons.js';
import { applyTheme } from './themes.js';
import { createTileMap } from './gtamap.js';

const $ = (id) => document.getElementById(id);

const state = {
    config: {},
    events: [],
    units: [],          // 只放真实数据（window.T3Dispatch.setUnits 注入），不再有示例单位
    selectedId: '',
    emsFilter: false,
    seq: 1,
    clockTimer: 0,
    map: null,
    markerByUnit: new Map(),   // unit 标识 → 地图 pin 引用，支持增量更新
    lastUnitId: '',            // 最近一次点击/右键的单位，菜单与快捷操作的目标
    listeners: new Map()       // 外部模块事件总线：type → Set<fn>
};

const EVENT_TYPES = [
    'BURGLARY', 'ASSAULT', 'TRAFFIC STOP', 'DISTURBANCE', 'TRAFFIC COLLISION',
    'ALARM', 'WELFARE CHECK', 'SUSPICIOUS PERSON', 'MEDICAL AID', 'FIRE',
    'PURSUIT', 'ROBBERY', 'OFFICER DOWN', 'HAZARD'
];

const AGENCY_RESPONSES = ['Police', 'Sheriff', 'Highway Patrol', 'Fire', 'EMS', 'Joint Response', 'No Units Needed'];

// GTA V 卫星地图：本地瓦片金字塔（tools/minimap/build-tiles.js 从源图生成，
// /media/tiles 静态服务直供，离线可用，无外网依赖）。坐标换算见 mapPoint()。
const MAP = {
    tileUrl: '/media/tiles/minimap/{z}/{x}/{y}.png',
    center: mapPoint(0.35, 0.70),
    zoom: 5,
    minZoom: 3,
    maxZoom: 7,
    maxNativeZoom: 6
};
const DEFAULT_VIEW = { fx: 0.35, fy: 0.70, zoom: MAP.zoom };

// 地图内分数坐标 → 经纬度：fx 0..1（西→东）、fy 0..1（北→南），
// 与 build-tiles.js 的世界布局对应（地图水平居中于正方形 Mercator 世界）
function mapPoint(fx, fy) {
    const lng = (1 / 6 + fx * 2 / 3) * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI;
    return { lat: lat, lng: lng };
}

/* ---------- GTA 世界坐标标定（tools/minimap 网格标定成果） ----------
 * 源图内嵌 1000 游戏单位间隔的网格线，逐像素扫描后最小二乘拟合：
 *   纵向（世界 Y）：10 条网格线 + 上下框线(+8300 / -5100)，残差 ≤ 2 画布像素
 *   横向（世界 X）：7 条网格线 + 西框线(-4100)，残差 ≤ 1.5 画布像素
 * 比例尺两轴各 ≈ 911.4 px / 1000 单位（各向同性），画布 1px ≈ 1.1 游戏单位。
 * 换算链：GTA(x,y) → 画布像素 → 地图内分数(fx,fy) → Mercator 经纬度。
 * 锚点自检：Mount Chiliad (450, 5567) → z6 瓦片 (32,13) ✓ 与源图地貌一致。
 */
const GEO = {
    X_SCALE: 1.096731,   // 游戏单位 / 画布像素（横向）
    X_OFF: -6370.4,      // worldX = X_OFF + canvasX * X_SCALE
    Y_SCALE: 1.097695,   // 游戏单位 / 画布像素（纵向）
    Y_TOP: 12190.45,     // worldY = -5000 + (Y_TOP - canvasY) * Y_SCALE
    PAD_X: 2048,         // 地图内容在 12288² 画布中的横向起点（左右各补 2048 黑边）
    MAP_W: 8192,         // 拼合地图内容宽（3 行 × 2 列 × 4096² 源图）
    WORLD: 12288         // Mercator 正方形世界边长
};

// GTA V 世界坐标（GetEntityCoords 的 x/y）→ 本地瓦片经纬度
function gameToWorld(x, y) {
    const canvasX = (Number(x) - GEO.X_OFF) / GEO.X_SCALE;
    const canvasY = GEO.Y_TOP - (Number(y) + 5000) / GEO.Y_SCALE;
    const fx = (canvasX - GEO.PAD_X) / GEO.MAP_W;
    const fy = canvasY / GEO.WORLD;
    return mapPoint(fx, fy);
}

/* ---------- 基础工具 ---------- */
function pad(n, len) {
    return String(n).padStart(len === undefined ? 2 : len, '0');
}

function clockString(now) {
    const d = now || new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function toast(message, tone, action) {
    const root = $('dspToast');
    if (!root) { return; }
    const node = document.createElement('div');
    node.className = 'dsp-toast';
    const icon = document.createElement('span');
    icon.innerHTML = iconSvg(tone === 'alert' ? 'alert' : 'check', 14);
    node.appendChild(icon);
    node.appendChild(document.createTextNode(message));
    if (action && action.label && typeof action.fn === 'function') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dsp-toast-action';
        btn.textContent = action.label;
        btn.addEventListener('click', function () {
            action.fn();
            node.style.opacity = '0';
            node.style.transition = 'opacity .2s';
            setTimeout(function () { node.remove(); }, 220);
        });
        node.appendChild(btn);
    }
    root.appendChild(node);
    setTimeout(function () {
        node.style.opacity = '0';
        node.style.transition = 'opacity .2s';
        setTimeout(function () { node.remove(); }, 220);
    }, action ? 6500 : 2600);
}

/* ---------- 音频提示（tone 通知音，可静音） ---------- */
const TONES = {
    open: '/media/audio/notifications/tone/callOpen.mp3',
    edit: '/media/audio/notifications/tone/callEdit.mp3',
    close: '/media/audio/notifications/tone/callClose.mp3',
    priority: '/media/audio/notifications/tone/callPriority.mp3',
    assigned: '/media/audio/notifications/tone/callAssigned.mp3',
    status: '/media/audio/notifications/tone/statusChange.mp3',
    dispatch: '/media/audio/notifications/tone/dispatchNote.mp3',
    removed: '/media/audio/notifications/tone/callRemoved.mp3'
};

function isMuted() {
    try { return localStorage.getItem('t3_dispatch_muted') === '1'; }
    catch (err) { return false; }
}

function setMuted(m) {
    try { localStorage.setItem('t3_dispatch_muted', m ? '1' : '0'); }
    catch (err) { /* 存储不可用时静默 */ }
}

function playTone(name) {
    if (isMuted()) { return; }
    const src = TONES[name];
    if (!src) { return; }
    try {
        const audio = new Audio(src);
        audio.volume = 0.4;
        const p = audio.play();
        if (p && p.catch) { p.catch(function () { /* 首次交互前浏览器可能拦截，静默降级 */ }); }
    } catch (err) { /* 音频不可用不阻断 */ }
}

/* ---------- 品牌与主题 ---------- */
function applyBranding() {
    const cfg = state.config || {};
    const community = cfg.community || {};
    applyTheme(cfg.theme);

    const name = community.name ? community.name + ' CAD' : 'T3 CAD';
    document.title = name + ' — Dispatch Console';
}

// 按时段给调度员一句问候（人性化细节）
function greetOperator() {
    const h = new Date().getHours();
    let line;
    if (h < 5) { line = 'Late shift — coffee strong, radio loud. Stay safe out there.'; }
    else if (h < 12) { line = 'Good morning. Desk 1 is yours — have a quiet shift.'; }
    else if (h < 18) { line = 'Good afternoon. Desk 1 is yours — watch the traffic grid.'; }
    else { line = 'Good evening. Desk 1 is yours — night watch begins.'; }
    setTimeout(function () { toast(line); }, 800);
}

/* ---------- 全局时钟 ---------- */
function startClock() {
    const tick = function () {
        const t = clockString(new Date());
        ['mapClock', 'cadStatusTime'].forEach(function (id) {
            const el = $(id);
            if (el) { el.textContent = t; }
        });
        // 值班时长计时
        const duty = $('cadStatusDuty');
        if (duty && state.dutyStart) {
            const s = Math.max(0, Math.floor((Date.now() - state.dutyStart) / 1000));
            duty.textContent = 'On duty ' + pad(Math.floor(s / 3600), 2) + ':' + pad(Math.floor(s / 60) % 60, 2) + ':' + pad(s % 60, 2);
        }
    };
    tick();
    if (state.clockTimer) { clearInterval(state.clockTimer); }
    state.clockTimer = setInterval(tick, 1000);
}

/* ---------- 调度台 ---------- */
function agencyColor(id) {
    const list = (state.config.departments || []);
    const found = list.find(function (d) { return d.id === id; });
    return (found && found.color) || '#5f7ea8';
}

function teamName(id) {
    const list = (state.config.departments || []);
    const found = list.find(function (d) { return d.id === id; });
    return (found && found.label) || (id ? id.charAt(0).toUpperCase() + id.slice(1) : '—');
}

// 事件本地持久化：刷新/重开浏览器后调度记录不丢
function loadEvents() {
    try {
        const raw = localStorage.getItem('t3_dispatch_events');
        if (raw) { state.events = JSON.parse(raw) || []; }
    } catch (err) { state.events = []; }
}

function saveEvents() {
    try { localStorage.setItem('t3_dispatch_events', JSON.stringify(state.events)); }
    catch (err) { /* 存储不可用时静默 */ }
}

/* ---------- 菜单栏（下拉交互） ---------- */
const MENUS = {
    Workstation: [
        { label: 'Sign out of workstation', act: 'signout' },
        { label: 'Lock console', act: 'lock' }
    ],
    Unit: [
        { label: 'Focus unit on map…', act: 'focusUnit' },
        { label: 'Set status: Available', act: 'status:AVAILABLE' },
        { label: 'Set status: En route', act: 'status:EN ROUTE' },
        { label: 'Set status: On scene', act: 'status:ON SCENE' },
        { label: 'Set status: Out of service', act: 'status:OUT OF SERVICE' },
        { label: 'Dispatch to selected event', act: 'dispatchToEvent' },
        { label: 'Refresh live units', act: 'refreshUnits' }
    ],
    Event: [
        { label: 'New event', act: 'new' },
        { label: 'Create from form', act: 'create' },
        { label: 'Update from form', act: 'update' },
        { label: 'Toggle ALERT priority', act: 'alert' },
        { label: 'Close selected event', act: 'close' }
    ],
    Info: [
        { label: 'Control group: LSC · Desk 1', act: 'noop' },
        { label: 'Toggle EMS filter', act: 'ems' }
    ],
    View: [
        { label: 'Maximize event form (Alt+1)', act: 'max:event' },
        { label: 'Maximize map view (Alt+2)', act: 'max:map' },
        { label: 'Maximize pending events (Alt+3)', act: 'max:pending' },
        { label: 'Maximize units table (Alt+4)', act: 'max:units' },
        { label: 'Reset layout (double-click a divider)', act: 'resetLayout' },
        { label: 'Reset map view', act: 'resetMap' },
        { label: 'Zoom in', act: 'zoomIn' },
        { label: 'Zoom out', act: 'zoomOut' },
        { label: 'Right-click map for actions', act: 'noop' }
    ],
    Inquiry: [{ label: 'Focus location field', act: 'focusLocation' }],
    Tools: [
        { label: 'Clear all events', act: 'clearEvents' },
        { label: 'Copy live roster JSON', act: 'copyRoster' }
    ],
    Database: [
        { label: 'Unit roster (live)', act: 'refreshUnits' },
        { label: 'Focus unit on map…', act: 'focusUnit' }
    ],
    Help: [
        { label: 'N — new event draft', act: 'noop' },
        { label: 'Ctrl+Enter — create event', act: 'noop' },
        { label: 'U — update event', act: 'noop' },
        { label: 'Esc — close / deselect / restore pane', act: 'noop' },
        { label: 'Alt+1..4 — maximize event / map / pending / units', act: 'noop' },
        { label: 'Drag dividers — resize panels (double-click resets)', act: 'noop' },
        { label: '+ / − — map zoom', act: 'noop' },
        { label: 'Arrow keys — pan map (Shift = fast)', act: 'noop' },
        { label: 'Right-click — context actions', act: 'noop' }
    ]
};

function closeMenus() {
    document.querySelectorAll('.cad-menu-drop').forEach(function (n) { n.remove(); });
}

function renderMenu() {
    const bar = $('cadMenu');
    if (!bar) { return; }
    bar.innerHTML = '';
    Object.keys(MENUS).forEach(function (name) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cad-menu-item';
        btn.textContent = name;
        btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            const existed = bar.querySelector('.cad-menu-drop');
            closeMenus();
            if (existed && existed.dataset.owner === name) { return; }
            openMenu(bar, btn, name);
        });
        bar.appendChild(btn);
    });
    document.addEventListener('click', closeMenus);
}

function openMenu(bar, btn, name) {
    const drop = document.createElement('div');
    drop.className = 'cad-menu-drop';
    drop.dataset.owner = name;
    MENUS[name].forEach(function (item) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'cad-menu-drop-item';
        row.textContent = item.label;
        if (item.act === 'noop') { row.disabled = true; }
        row.addEventListener('click', function (ev) {
            ev.stopPropagation();
            closeMenus();
            runMenuAct(item.act);
        });
        drop.appendChild(row);
    });
    // 定位到按钮下方
    const rect = btn.getBoundingClientRect();
    const hostRect = bar.parentElement.getBoundingClientRect();
    drop.style.left = (rect.left - hostRect.left) + 'px';
    drop.style.top = (rect.bottom - hostRect.top) + 'px';
    bar.parentElement.style.position = 'relative';
    bar.parentElement.appendChild(drop);
}

function runMenuAct(act) {
    switch (act) {
        case 'new': newEvent(); break;
        case 'create': createEvent(); break;
        case 'update': updateEvent(); break;
        case 'close': closeEvent(); break;
        case 'alert': alertEvent(); break;
        case 'ems': toggleEmsFilter(); break;
        case 'resetLayout': resetLayout(); break;
        case 'resetMap': resetMapView(); break;
        case 'zoomIn': if (state.map) { state.map.zoomBy(0.5); } break;
        case 'zoomOut': if (state.map) { state.map.zoomBy(-0.5); } break;
        case 'focusLocation': { const el = $('evLocation'); if (el) { el.focus(); } break; }
        case 'clearEvents': clearAllEvents(); break;
        case 'copyRoster': copyText(JSON.stringify(state.units, null, 2), 'Roster JSON copied'); break;
        case 'refreshUnits': toast(state.units.length ? state.units.length + ' live unit(s) on roster' : 'No live units yet — waiting for position feed'); break;
        case 'focusUnit': {
            const el = $('evSignature');
            if (el) { el.focus(); el.placeholder = 'Type unit id, press Enter to focus'; }
            toast('Type a unit id in Signature and press Enter');
            break;
        }
        case 'dispatchToEvent': dispatchUnitToEvent(state.lastUnitId); break;
        case 'signout': case 'lock': location.href = '/dispatch/prep?stage=prep'; break;
        default: {
            if (act.indexOf('max:') === 0) { toggleMaxPane(act.slice(4)); break; }
            if (act.indexOf('status:') === 0) {
                const status = act.slice(7);
                if (state.lastUnitId) { setUnitStatus(state.lastUnitId, status); }
                else { toast('Right-click or click a unit first', 'alert'); }
            }
            break;
        }
    }
}

/* ---------- 待处理事件表 ---------- */
function renderPending() {
    const body = $('pendingRows');
    const count = $('pendingCount');
    const statusPending = $('cadStatusPending');
    const list = state.emsFilter
        ? state.events.filter(function (e) { return e.agency === 'fire' || e.agency === 'ems'; })
        : state.events;
    if (count) { count.textContent = list.length + (state.emsFilter ? ' / ' + state.events.length : ''); }
    if (statusPending) { statusPending.textContent = state.events.length; }
    if (!body) { return; }
    body.innerHTML = '';
    if (!list.length) {
        const tr = document.createElement('tr');
        tr.className = 'is-empty';
        tr.innerHTML = '<td colspan="5">' + (state.emsFilter ? 'No Fire/EMS events' : 'No pending events — create one with New Event') + '</td>';
        body.appendChild(tr);
        return;
    }
    list.forEach(function (e) {
        const tr = document.createElement('tr');
        if (e.id === state.selectedId) { tr.classList.add('is-selected'); }
        if (e.priority === 'ALERT') { tr.classList.add('is-alert'); }
        const tag = '<span class="cad-agency-tag" style="background:' + agencyColor(e.agency) + '">' + teamName(e.agency).slice(0, 4).toUpperCase() + '</span>';
        tr.innerHTML = '<td>' + tag + '</td>'
            + '<td class="is-mono">' + e.rrg + '</td>'
            + '<td>' + escapeHtml(e.location) + '</td>'
            + '<td class="cad-event-link">' + escapeHtml(e.number) + '</td>'
            + '<td>' + escapeHtml(e.type) + '</td>';
        tr.title = 'Click to select · double-click to close';
        tr.addEventListener('click', function () { selectEvent(e.id); });
        tr.addEventListener('dblclick', function () { closeEvent(e.id); });
        body.appendChild(tr);
    });
}

/* ---------- 单位表（仅真实数据） ---------- */
function renderUnits() {
    const body = $('unitRows');
    const count = $('unitsCount');
    const available = $('cadStatusAvailable');
    if (count) { count.textContent = state.units.length; }
    if (available) {
        const free = state.units.filter(function (u) { return u.status === 'AVAILABLE'; }).length;
        available.textContent = free;
    }
    if (!body) { return; }
    body.innerHTML = '';
    if (!state.units.length) {
        const tr = document.createElement('tr');
        tr.className = 'is-empty';
        tr.innerHTML = '<td colspan="7">Waiting for live unit data — positions feed via window.T3Dispatch.setUnits()</td>';
        body.appendChild(tr);
        return;
    }
    state.units.forEach(function (u) {
        const tr = document.createElement('tr');
        if (u.unit === state.lastUnitId) { tr.classList.add('is-selected'); }
        const tag = '<span class="cad-agency-tag" style="background:' + agencyColor(u.agency) + '">' + escapeHtml(u.unit) + '</span>';
        const statusClass = statusClassOf(u.status);
        tr.innerHTML = '<td>' + tag + '</td>'
            + '<td class="is-mono">' + escapeHtml(u.type || '—') + '</td>'
            + '<td class="is-mono">' + escapeHtml(String(u.speed != null ? u.speed : '—')) + '</td>'
            + '<td class="is-mono">' + escapeHtml(u.time || clockString()) + '</td>'
            + '<td class="cad-event-link">' + escapeHtml(u.event || '—') + '</td>'
            + '<td class="cad-status-cell' + (statusClass ? ' ' + statusClass : '') + '">' + escapeHtml(u.status || '—') + '</td>'
            + '<td>' + escapeHtml(u.location || '—') + '</td>';
        tr.title = 'Left-click: focus on map · right-click: unit controls';
        tr.addEventListener('click', function () { state.lastUnitId = u.unit; renderUnits(); focusUnit(u.unit); });
        tr.addEventListener('contextmenu', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            state.lastUnitId = u.unit;
            renderUnits();
            openContextMenu(unitMenuItems(u), ev.clientX, ev.clientY);
        });
        body.appendChild(tr);
    });
}

// 状态 → 配色类（调度台通用语义色）
function statusClassOf(status) {
    const s = String(status || '').toUpperCase();
    if (s === 'AVAILABLE' || s === '10-8') { return 'is-st-available'; }
    if (s === 'EN ROUTE' || s === '10-9' || s === 'RESPONDING') { return 'is-st-enroute'; }
    if (s === 'ON SCENE' || s === '10-97') { return 'is-st-onscene'; }
    if (s === 'OUT OF SERVICE' || s === '10-7' || s === 'OFF DUTY') { return 'is-st-oos'; }
    return '';
}

/* ---------- 地图 ---------- */
function initMap() {
    const box = $('cadMap');
    if (!box || state.map) { return; }
    try {
        state.map = createTileMap(box, MAP);
    } catch (err) {
        toast('Map could not be initialized', 'alert');
        return;
    }
    mapMarkers();
    // 面板尺寸在阶段切换后才确定，下一帧再渲染一次
    requestAnimationFrame(function () { if (state.map) { state.map.resize(); } });

    const zin = $('mapZoomIn');
    const zout = $('mapZoomOut');
    if (zin) { zin.addEventListener('click', function () { state.map.zoomBy(0.5); }); }
    if (zout) { zout.addEventListener('click', function () { state.map.zoomBy(-0.5); } ); }
}

function mapMarkers() {
    if (!state.map) { return; }
    state.map.clearMarkers();
    state.markerByUnit.clear();
    state.units.forEach(function (u) {
        if (typeof u.lat !== 'number' || typeof u.lng !== 'number') { return; }
        const pin = state.map.addMarker({
            lat: u.lat,
            lng: u.lng,
            className: u.unit === state.lastUnitId ? 'is-target' : '',
            html: '<i style="background:' + agencyColor(u.agency) + '"></i>' + escapeHtml(u.unit),
            title: u.unit + (u.status ? ' · ' + u.status : '') + (u.location ? ' · ' + u.location : '') + ' · left-click focus / right-click controls',
            data: u,
            onClick: function (m) { state.lastUnitId = m.data.unit; renderUnits(); focusUnit(m.data.unit); }
        });
        state.markerByUnit.set(u.unit, pin);
    });
}

function focusUnit(unitId) {
    const u = state.units.find(function (x) { return x.unit === unitId; });
    if (!u || typeof u.lat !== 'number') {
        toast('Unit ' + unitId + ' has no live position yet', 'alert');
        return;
    }
    if (state.map) {
        state.map.setView(u.lat, u.lng, Math.max(state.map.view.zoom, 5.5));
        mapMarkers(); // 刷新目标高亮描边
    }
    toast(unitId + (u.location ? ' · ' + u.location : ' · position focused'));
}

function resetMapView() {
    if (!state.map) { return; }
    const v = mapPoint(DEFAULT_VIEW.fx, DEFAULT_VIEW.fy);
    state.map.setView(v.lat, v.lng, DEFAULT_VIEW.zoom);
    toast('Map view reset');
}

/* ---------- 事件表单交互 ---------- */
function fillSelects() {
    const typeSel = $('evType');
    if (typeSel && !typeSel.options.length) {
        EVENT_TYPES.forEach(function (t) {
            const o = document.createElement('option');
            o.value = t;
            o.textContent = t;
            typeSel.appendChild(o);
        });
        typeSel.value = 'BURGLARY';
    }
    const agencySel = $('evAgency');
    if (agencySel && !agencySel.options.length) {
        AGENCY_RESPONSES.forEach(function (t) {
            const o = document.createElement('option');
            o.value = t;
            o.textContent = t;
            agencySel.appendChild(o);
        });
        agencySel.value = 'Police';
    }
}

function updateSubtable() {
    renderSubRows();
    const hint = $('cadRunHint');
    if (hint) {
        const e = state.events.find(function (x) { return x.id === state.selectedId; });
        hint.textContent = e ? (e.number + ' · ' + e.type) : 'No event selected';
    }
}

function renderSubRows() {
    const box = $('cadSubRows');
    if (!box) { return; }
    const sel = state.events.find(function (x) { return x.id === state.selectedId; });
    box.innerHTML = '';
    if (!sel) {
        const empty = document.createElement('div');
        empty.className = 'cad-sub-row';
        empty.innerHTML = '<span class="cad-sub-cell">—</span><span class="cad-sub-cell">—</span><span class="cad-sub-cell mono">—</span><span class="cad-sub-cell">—</span>';
        box.appendChild(empty);
        return;
    }
    const row = document.createElement('div');
    row.className = 'cad-sub-row is-active';
    row.innerHTML = '<span class="cad-sub-cell">' + teamName(sel.agency) + '</span>'
        + '<span class="cad-sub-cell">' + sel.rrg + '</span>'
        + '<span class="cad-sub-cell mono">' + escapeHtml(sel.number) + '</span>'
        + '<span class="cad-sub-cell">' + escapeHtml(sel.type) + '</span>';
    box.appendChild(row);
}

function loadEventIntoForm(e) {
    const set = function (id, value) {
        const el = $(id);
        if (el) { el.value = value; }
    };
    if (!e) { return; }
    set('evLocation', e.location);
    set('evCross', e.cross || '');
    set('evType', EVENT_TYPES.indexOf(e.type) >= 0 ? e.type : 'BURGLARY');
    set('evSignature', e.signature || '');
    set('evAgencyNum', e.number);
    set('evRemarks', e.remarks || '');
    const tag = $('cadEventTag');
    if (tag) { tag.textContent = e.number; }
    const tabId = $('cadTabId');
    if (tabId) { tabId.textContent = '[' + e.number + ']'; }
    const callNum = $('cadCallNum');
    if (callNum) { callNum.textContent = 'Call # ' + e.number; }
}

function selectEvent(id) {
    state.selectedId = id;
    const e = state.events.find(function (x) { return x.id === id; });
    if (!e) {
        state.selectedId = '';
        const tag = $('cadEventTag');
        if (tag) { tag.textContent = 'NEW EVENT'; }
        const tabId = $('cadTabId');
        if (tabId) { tabId.textContent = '[—]'; }
    } else {
        loadEventIntoForm(e);
    }
    renderPending();
    updateSubtable();
}

function nextEventNumber() {
    const n = 'L' + (20358350 + state.seq);
    state.seq += 1;
    return n;
}

function newEvent() {
    state.selectedId = '';
    ['evLocation', 'evCross', 'evSignature', 'evRemarks', 'evAddress', 'evPhone'].forEach(function (id) {
        const el = $(id);
        if (el) { el.value = ''; }
    });
    const number = nextEventNumber();
    state.seq -= 1; // 编号在实际创建时再消耗，草稿先借用
    const agencyNum = $('evAgencyNum');
    if (agencyNum) { agencyNum.value = number; }
    const tag = $('cadEventTag');
    if (tag) { tag.textContent = 'NEW EVENT'; }
    const tabId = $('cadTabId');
    if (tabId) { tabId.textContent = '[—]'; }
    const callNum = $('cadCallNum');
    if (callNum) { callNum.textContent = 'Call # —'; }
    renderPending();
    updateSubtable();
    toast('New event drafted · ' + number);
    const loc = $('evLocation');
    if (loc) { loc.focus(); }
}

function agencyFromResponse(value) {
    if (value === 'Fire') { return 'fire'; }
    if (value === 'EMS') { return 'ems'; }
    return 'police';
}

function createEvent() {
    const locationEl = $('evLocation');
    const typeEl = $('evType');
    const agencyEl = $('evAgency');
    const location = locationEl ? locationEl.value.trim() : '';
    if (!location) {
        toast('Location is required to create an event', 'alert');
        if (locationEl) { locationEl.focus(); }
        return;
    }
    const number = nextEventNumber();
    const created = {
        id: 'e' + Date.now(),
        agency: agencyFromResponse(agencyEl ? agencyEl.value : ''),
        rrg: String(state.events.length + 1),
        location: location,
        cross: ($('evCross') || {}).value || '',
        number: number,
        type: (typeEl && typeEl.value) || 'BURGLARY',
        signature: ($('evSignature') || {}).value || '',
        remarks: ($('evRemarks') || {}).value || '',
        createdAt: Date.now()
    };
    state.events.push(created);
    saveEvents();
    state.selectedId = created.id;
    loadEventIntoForm(created);
    renderPending();
    updateSubtable();
    toast('Event ' + number + ' created');
}

// Update：把表单当前值写回选中事件（含 Remarks / Cross / Signature）
function updateEvent() {
    const e = state.events.find(function (x) { return x.id === state.selectedId; });
    if (!e) {
        toast('Select an event to update', 'alert');
        return;
    }
    const get = function (id) { const el = $(id); return el ? el.value.trim() : ''; };
    const location = get('evLocation');
    if (!location) {
        toast('Location is required', 'alert');
        return;
    }
    e.location = location;
    e.cross = get('evCross');
    e.type = get('evType') || e.type;
    e.signature = get('evSignature');
    e.remarks = get('evRemarks');
    saveEvents();
    renderPending();
    updateSubtable();
    toast('Event ' + e.number + ' updated');
}

// Select：无选中时滚动到待处理列表并闪烁提示
function selectFromList() {
    if (!state.events.length) {
        toast('No events to select — create one first', 'alert');
        return;
    }
    const pane = document.querySelector('.cad-pending-pane');
    if (pane) { pane.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    if (!state.selectedId) { selectEvent(state.events[0].id); }
}

// 关闭事件：从待处理列表移除
function closeEvent(id) {
    const target = id || state.selectedId;
    const e = state.events.find(function (x) { return x.id === target; });
    if (!e) {
        toast('Select an event to close', 'alert');
        return;
    }
    state.events = state.events.filter(function (x) { return x.id !== e.id; });
    state.selectedId = '';
    saveEvents();
    renderPending();
    updateSubtable();
    // 关联单位解除事件引用
    let touched = false;
    state.units.forEach(function (u) {
        if (u.event === e.number) { u.event = '—'; touched = true; }
    });
    if (touched) { renderUnits(); }
    toast('Event ' + e.number + ' closed');
}

function clearAllEvents() {
    if (!state.events.length) { toast('Event list already empty'); return; }
    const n = state.events.length;
    state.events = [];
    state.selectedId = '';
    saveEvents();
    renderPending();
    updateSubtable();
    toast(n + ' event(s) cleared');
}

// ALERT：把选中事件标记为高优先级（行闪烁 + 状态提示）
function alertEvent() {
    const e = state.events.find(function (x) { return x.id === state.selectedId; });
    if (!e) {
        toast('Select an event to alert', 'alert');
        return;
    }
    e.priority = e.priority === 'ALERT' ? '' : 'ALERT';
    saveEvents();
    renderPending();
    toast(e.priority === 'ALERT' ? 'Event ' + e.number + ' flagged ALERT' : 'Alert cleared on ' + e.number, e.priority === 'ALERT' ? 'alert' : undefined);
}

// EMS：待处理列表只显示 Fire/EMS 事件
function toggleEmsFilter() {
    state.emsFilter = !state.emsFilter;
    renderPending();
    toast(state.emsFilter ? 'EMS filter on — Fire/EMS only' : 'EMS filter off');
}

// Run Reply：往选中事件的 Remarks 追加一条带时间戳的调度记录
function runReply() {
    const e = state.events.find(function (x) { return x.id === state.selectedId; });
    if (!e) {
        toast('Select an event before running reply', 'alert');
        return;
    }
    const line = '[' + clockString() + '] Reply sent to units.';
    e.remarks = e.remarks ? e.remarks + '\n' + line : line;
    saveEvents();
    const el = $('evRemarks');
    if (el) { el.value = e.remarks; }
    toast('Reply logged on ' + e.number);
}

// Add Unit / Summon：真实单位数据未接入前的占位提示
function summonUnits() {
    toast(state.units.length
        ? 'Select units from the live roster to attach'
        : 'No live units yet — positions feed via window.T3Dispatch.setUnits()', 'alert');
}

/* ---------- 单位控制 ---------- */
function copyText(text, message) {
    if (!text) { return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(message || 'Copied'); },
            function () { toast('Copy blocked by browser', 'alert'); });
    } else {
        toast('Clipboard unavailable', 'alert');
    }
}

// 外部事件总线：调度台内的单位操作通知位置模块（可写回游戏侧）
function emitBus(type, payload) {
    const set = state.listeners.get(type);
    if (!set) { return; }
    set.forEach(function (fn) {
        try { fn(payload); } catch (err) { /* 监听器异常不阻断 */ }
    });
}

function findUnit(unitId) {
    return state.units.find(function (x) { return x.unit === unitId; });
}

// 设置单位状态（本地实时生效 + 广播给位置模块写回游戏）
function setUnitStatus(unitId, status) {
    const u = findUnit(unitId);
    if (!u) { toast('Unit ' + unitId + ' not on roster', 'alert'); return; }
    u.status = status;
    u.time = clockString();
    renderUnits();
    mapMarkers();
    emitBus('unitChanged', { action: 'status', unit: u.unit, status: status, at: u.time });
    toast(unitId + ' → ' + status);
}

// 把单位指派到当前选中事件：事件号写进单位 Event 列，状态转 EN ROUTE
function dispatchUnitToEvent(unitId) {
    const u = findUnit(unitId);
    if (!u) { toast('Unit ' + unitId + ' not on roster', 'alert'); return; }
    const e = state.events.find(function (x) { return x.id === state.selectedId; });
    if (!e) { toast('Select an event to dispatch to', 'alert'); return; }
    u.event = e.number;
    u.status = 'EN ROUTE';
    u.time = clockString();
    if (!u.location && e.location) { u.location = e.location; }
    renderUnits();
    mapMarkers();
    emitBus('unitChanged', { action: 'dispatch', unit: u.unit, event: e.number, status: 'EN ROUTE' });
    toast(unitId + ' dispatched to ' + e.number);
}

function unassignUnit(unitId) {
    const u = findUnit(unitId);
    if (!u) { return; }
    u.event = '—';
    u.status = 'AVAILABLE';
    u.time = clockString();
    renderUnits();
    mapMarkers();
    emitBus('unitChanged', { action: 'clear', unit: u.unit, status: 'AVAILABLE' });
    toast(unitId + ' cleared · available');
}

function removeUnit(unitId) {
    const before = state.units.length;
    state.units = state.units.filter(function (x) { return x.unit !== unitId; });
    if (state.units.length === before) { return; }
    if (state.lastUnitId === unitId) { state.lastUnitId = ''; }
    renderUnits();
    mapMarkers();
    emitBus('unitChanged', { action: 'remove', unit: unitId });
    toast(unitId + ' removed from roster');
}

/* ---------- 自定义右键菜单（禁用浏览器默认右键） ---------- */
let ctxRoot = null;

function closeContextMenu() {
    if (ctxRoot) { ctxRoot.remove(); ctxRoot = null; }
}

// items: [{label, act, disabled, tone}] 或 {sep: true}
function openContextMenu(items, x, y) {
    closeContextMenu();
    closeMenus();
    const stage = $('stage-console');
    const host = stage || document.body;
    const hostRect = host.getBoundingClientRect();
    ctxRoot = document.createElement('div');
    ctxRoot.className = 'cad-ctx-menu';
    items.forEach(function (item) {
        if (item.sep) {
            const hr = document.createElement('div');
            hr.className = 'cad-ctx-sep';
            ctxRoot.appendChild(hr);
            return;
        }
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'cad-ctx-item' + (item.tone === 'alert' ? ' is-alert' : '');
        row.textContent = item.label;
        row.disabled = !!item.disabled;
        row.addEventListener('click', function (ev) {
            ev.stopPropagation();
            closeContextMenu();
            runCtxAct(item.act);
        });
        ctxRoot.appendChild(row);
    });
    host.appendChild(ctxRoot);
    // 视口边缘防溢出
    const w = ctxRoot.offsetWidth || 220;
    const h = ctxRoot.offsetHeight || 120;
    let left = x - hostRect.left;
    let top = y - hostRect.top;
    if (left + w > hostRect.width - 8) { left = hostRect.width - w - 8; }
    if (top + h > hostRect.height - 8) { top = hostRect.height - h - 8; }
    ctxRoot.style.left = Math.max(4, left) + 'px';
    ctxRoot.style.top = Math.max(4, top) + 'px';
}

// 右键目标分类 → 各自菜单
function bindContextMenus() {
    const stage = $('stage-console');
    if (!stage) { return; }
    // 整个调度台禁用浏览器默认右键，统一走自建菜单
    stage.addEventListener('contextmenu', function (ev) {
        ev.preventDefault();
        closeContextMenu();

        // 1) 地图标记 / 单位表行 → 单位控制菜单
        const marker = ev.target.closest && ev.target.closest('.gtamap-marker');
        if (marker) {
            const pin = state.units.find(function (u) { return marker.textContent.indexOf(u.unit) >= 0; });
            if (pin) {
                state.lastUnitId = pin.unit;
                renderUnits();
                openContextMenu(unitMenuItems(pin), ev.clientX, ev.clientY);
                return;
            }
        }

        // 2) 事件行 → 事件控制菜单
        const evRow = ev.target.closest && ev.target.closest('#pendingRows tr');
        if (evRow && !evRow.classList.contains('is-empty')) {
            // 反查行对应事件（渲染顺序与列表一致）
            const list = state.emsFilter
                ? state.events.filter(function (e) { return e.agency === 'fire' || e.agency === 'ems'; })
                : state.events;
            const idx = Array.prototype.indexOf.call(evRow.parentElement.children, evRow);
            const e = list[idx];
            if (e) { openContextMenu(eventMenuItems(e), ev.clientX, ev.clientY); return; }
        }

        // 3) 地图空白 → 地图操作菜单（含右键取点建事件）
        if (ev.target.closest && ev.target.closest('#cadMap')) {
            const ll = state.map ? state.map.screenToLatLng(ev.clientX, ev.clientY) : null;
            openContextMenu(mapMenuItems(ll, ev.clientX, ev.clientY), ev.clientX, ev.clientY);
            return;
        }

        // 4) 其余区域 → 通用调度菜单
        openContextMenu(generalMenuItems(), ev.clientX, ev.clientY);
    });
    document.addEventListener('click', closeContextMenu);
    document.addEventListener('keydown', closeContextMenu);
}

function unitMenuItems(u) {
    const selected = state.events.find(function (x) { return x.id === state.selectedId; });
    return [
        { label: 'Focus on map', act: '_focus:' + u.unit },
        { label: 'Copy unit id', act: '_copy:' + u.unit },
        { sep: true },
        { label: 'Status: Available', act: '_status:' + u.unit + '|AVAILABLE' },
        { label: 'Status: En route', act: '_status:' + u.unit + '|EN ROUTE' },
        { label: 'Status: On scene', act: '_status:' + u.unit + '|ON SCENE' },
        { label: 'Status: Out of service', act: '_status:' + u.unit + '|OUT OF SERVICE' },
        { sep: true },
        { label: selected ? 'Dispatch to ' + selected.number : 'Dispatch to selected event', act: '_dispatch:' + u.unit, disabled: !selected },
        { label: 'Clear assignment', act: '_unassign:' + u.unit, disabled: !u.event || u.event === '—' },
        { sep: true },
        { label: 'Remove from roster', act: '_remove:' + u.unit, tone: 'alert' }
    ];
}

function eventMenuItems(e) {
    return [
        { label: 'Select ' + e.number, act: '_selectEvent:' + e.id },
        { label: 'Update from form', act: '_updateSel:' + e.id },
        { label: e.priority === 'ALERT' ? 'Clear ALERT' : 'Flag ALERT', act: '_alertSel:' + e.id },
        { sep: true },
        { label: 'Copy event number', act: '_copyEvent:' + e.number },
        { label: 'Close event', act: '_closeEvent:' + e.id, tone: 'alert' }
    ];
}

function mapMenuItems(ll) {
    if (!ll) { return generalMenuItems(); }
    const coord = ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5);
    return [
        { label: 'Create event here', act: '_eventHere:' + coord },
        { label: 'Center view here', act: '_centerHere:' + coord },
        { sep: true },
        { label: 'Zoom in here', act: '_zoomHere:+1' },
        { label: 'Zoom out here', act: '_zoomHere:-1' },
        { label: 'Reset view', act: 'resetMap' },
        { sep: true },
        { label: 'Copy coordinates', act: '_copy:' + coord }
    ];
}

function generalMenuItems() {
    return [
        { label: 'New event draft', act: 'new' },
        { label: 'Create event from form', act: 'create' },
        { sep: true },
        { label: 'Toggle EMS filter', act: 'ems' },
        { label: 'Reset map view', act: 'resetMap' },
        { label: 'Copy roster JSON', act: 'copyRoster', disabled: !state.units.length }
    ];
}

// 右键菜单专用动作（带参数，走 _ 前缀避免与菜单栏动作混淆）
function runCtxAct(act) {
    if (act.indexOf('_focus:') === 0) { focusUnit(act.slice(7)); return; }
    if (act.indexOf('_copy:') === 0) { copyText(act.slice(6), 'Copied'); return; }
    if (act.indexOf('_status:') === 0) {
        const parts = act.slice(8).split('|');
        setUnitStatus(parts[0], parts[1]);
        return;
    }
    if (act.indexOf('_dispatch:') === 0) { dispatchUnitToEvent(act.slice(10)); return; }
    if (act.indexOf('_unassign:') === 0) { unassignUnit(act.slice(10)); return; }
    if (act.indexOf('_remove:') === 0) { removeUnit(act.slice(8)); return; }
    if (act.indexOf('_selectEvent:') === 0) { selectEvent(act.slice(13)); return; }
    if (act.indexOf('_updateSel:') === 0) { selectEvent(act.slice(11)); updateEvent(); return; }
    if (act.indexOf('_alertSel:') === 0) { selectEvent(act.slice(10)); alertEvent(); return; }
    if (act.indexOf('_copyEvent:') === 0) { copyText(act.slice(11), 'Event number copied'); return; }
    if (act.indexOf('_closeEvent:') === 0) { closeEvent(act.slice(12)); return; }
    if (act.indexOf('_eventHere:') === 0) {
        const coord = act.slice(11);
        newEvent();
        const loc = $('evLocation');
        if (loc) { loc.value = coord; }
        toast('Event drafted at ' + coord);
        return;
    }
    if (act.indexOf('_centerHere:') === 0) {
        const parts = act.slice(12).split(',').map(function (v) { return parseFloat(v); });
        if (state.map) { state.map.setView(parts[0], parts[1]); }
        return;
    }
    if (act.indexOf('_zoomHere:') === 0) {
        if (state.map) { state.map.zoomBy(parseFloat(act.slice(10))); }
        return;
    }
    runMenuAct(act);
}


function bindShortcuts() {
    document.addEventListener('keydown', function (ev) {
        const tag = (ev.target && ev.target.tagName || '').toLowerCase();
        const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
        if (ev.key === 'Escape') {
            closeMenus();
            const cad = document.querySelector('.cad');
            if (cad && cad.dataset.max) { toggleMaxPane(cad.dataset.max); return; }
            if (state.selectedId) { selectEvent(''); }
            return;
        }
        // Alt+1..4：最大化 / 还原对应板块（表单 / 地图 / 待处理 / 单位）
        if (ev.altKey && ['1', '2', '3', '4'].indexOf(ev.key) >= 0) {
            ev.preventDefault();
            toggleMaxPane(PANE_NAMES[+ev.key - 1]);
            return;
        }
        if (typing && !(ev.ctrlKey || ev.metaKey)) { return; }
        if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); createEvent(); return; }
        if (typing) { return; }
        const k = ev.key.toLowerCase();
        if (k === 'n') { ev.preventDefault(); newEvent(); }
        else if (k === 'u') { ev.preventDefault(); updateEvent(); }
        else if (k === '+') { if (state.map) { state.map.zoomBy(0.5); } }
        else if (k === '-') { if (state.map) { state.map.zoomBy(-0.5); } }
        else if (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown') {
            // 方向键快移地图（Shift 加速 3 倍）
            if (state.map) {
                ev.preventDefault();
                const step = (ev.shiftKey ? 180 : 60);
                const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0;
                const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0;
                state.map.panBy(dx, dy);
            }
        }
    });
    // Signature 输入框按 Enter → 地图聚焦该单位
    const sig = $('evSignature');
    if (sig) {
        sig.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                const id = sig.value.trim().toUpperCase();
                if (id) { focusUnit(id); }
            }
        });
    }
}

/* ---------- 板块布局：可拖分隔条 + 板块最大化 ---------- */
const LAYOUT_KEY = 't3_dispatch_layout';
const LAYOUT_DEFAULT = { rowTop: 0.53, topA: 0.57, botA: 0.5 };
const LAYOUT = (function () {
    try {
        const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}');
        return {
            rowTop: isFinite(raw.rowTop) ? Math.min(0.85, Math.max(0.15, raw.rowTop)) : LAYOUT_DEFAULT.rowTop,
            topA: isFinite(raw.topA) ? Math.min(0.85, Math.max(0.15, raw.topA)) : LAYOUT_DEFAULT.topA,
            botA: isFinite(raw.botA) ? Math.min(0.85, Math.max(0.15, raw.botA)) : LAYOUT_DEFAULT.botA
        };
    } catch (err) { return Object.assign({}, LAYOUT_DEFAULT); }
})();

function applyLayout() {
    const cad = document.querySelector('.cad');
    if (!cad) { return; }
    cad.style.setProperty('--cad-row-top', String(LAYOUT.rowTop));
    cad.style.setProperty('--cad-row-bot', String(1 - LAYOUT.rowTop));
    cad.style.setProperty('--cad-col-top-a', LAYOUT.topA + 'fr');
    cad.style.setProperty('--cad-col-top-b', (1 - LAYOUT.topA) + 'fr');
    cad.style.setProperty('--cad-col-bot-a', LAYOUT.botA + 'fr');
    cad.style.setProperty('--cad-col-bot-b', (1 - LAYOUT.botA) + 'fr');
}

function saveLayout() {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(LAYOUT)); }
    catch (err) { /* 存储不可用时静默 */ }
}

// 通用分隔条拖拽：opts.measure() 返回 { total, frac }（total=可拖总长，frac=当前比例），
// opts.set(frac) 写回比例，frac ∈ [0.15, 0.85]
function wireSplitter(el, opts) {
    if (!el) { return; }
    el.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        el.setPointerCapture(ev.pointerId);
        const horizontal = !!opts.horizontal;
        const startPos = horizontal ? ev.clientY : ev.clientX;
        const m = opts.measure();
        if (!m || !m.total) { return; }
        el.classList.add('is-drag');
        document.body.classList.add(horizontal ? 'is-row-dragging' : 'is-col-dragging');
        const onMove = function (e2) {
            const pos = horizontal ? e2.clientY : e2.clientX;
            opts.set(Math.min(0.85, Math.max(0.15, m.frac + (pos - startPos) / m.total)));
            applyLayout();
        };
        const onUp = function () {
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointercancel', onUp);
            el.classList.remove('is-drag');
            document.body.classList.remove('is-row-dragging', 'is-col-dragging');
            saveLayout();
            if (state.map) { state.map.resize(); }
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
    });
    // 双击恢复默认比例
    el.addEventListener('dblclick', function () {
        Object.assign(LAYOUT, opts.reset);
        applyLayout();
        saveLayout();
        requestAnimationFrame(function () { if (state.map) { state.map.resize(); } });
        toast('Layout section reset');
    });
}

function resetLayout() {
    Object.assign(LAYOUT, LAYOUT_DEFAULT);
    applyLayout();
    saveLayout();
    if (state.map) { requestAnimationFrame(function () { if (state.map) { state.map.resize(); } }); }
    toast('Layout reset to defaults');
}

// 板块最大化 / 还原（再次调用同一切换回来；Esc 也可还原）
const PANE_NAMES = ['event', 'map', 'pending', 'units'];

function toggleMaxPane(name) {
    const cad = document.querySelector('.cad');
    const pane = document.querySelector('.cad-pane[data-pane="' + name + '"]');
    if (!cad || !pane) { return; }
    const wasActive = cad.dataset.max === name;
    delete cad.dataset.max;
    cad.querySelectorAll('.cad-pane.is-max').forEach(function (n) { n.classList.remove('is-max'); });
    cad.querySelectorAll('.cad-main.is-max-row').forEach(function (n) { n.classList.remove('is-max-row'); });
    if (!wasActive) {
        cad.dataset.max = name;
        pane.classList.add('is-max');
        const row = pane.closest('.cad-main');
        if (row) { row.classList.add('is-max-row'); }
    }
    cad.querySelectorAll('.cad-pane-max').forEach(function (btn) {
        btn.innerHTML = iconSvg(cad.dataset.max ? 'minimize' : 'maximize', 13);
    });
    requestAnimationFrame(function () { if (state.map) { state.map.resize(); } });
}

function wireLayout() {
    applyLayout();
    const cad = document.querySelector('.cad');
    if (!cad) { return; }
    const rowTopEl = document.querySelector('.cad-main:not(.cad-main-bottom)');
    const rowBotEl = document.querySelector('.cad-main-bottom');
    const topPanes = rowTopEl ? rowTopEl.querySelectorAll('.cad-pane') : [];
    const botPanes = rowBotEl ? rowBotEl.querySelectorAll('.cad-pane') : [];

    // 横向分隔条：按上下两行的实际高度计算比例
    wireSplitter($('cadSplitRow'), {
        horizontal: true,
        measure: function () {
            const a = rowTopEl.offsetHeight, b = rowBotEl.offsetHeight;
            return { total: a + b, frac: a / (a + b) };
        },
        set: function (v) { LAYOUT.rowTop = v; },
        reset: { rowTop: LAYOUT_DEFAULT.rowTop }
    });
    // 竖向分隔条：按左右两栏的实际宽度计算比例
    wireSplitter($('cadSplitTop'), {
        measure: function () {
            const a = topPanes[0].offsetWidth, b = topPanes[topPanes.length - 1].offsetWidth;
            return { total: a + b, frac: a / (a + b) };
        },
        set: function (v) { LAYOUT.topA = v; },
        reset: { topA: LAYOUT_DEFAULT.topA }
    });
    wireSplitter($('cadSplitBot'), {
        measure: function () {
            const a = botPanes[0].offsetWidth, b = botPanes[botPanes.length - 1].offsetWidth;
            return { total: a + b, frac: a / (a + b) };
        },
        set: function (v) { LAYOUT.botA = v; },
        reset: { botA: LAYOUT_DEFAULT.botA }
    });

    // 板块最大化按钮 + 双击板块头
    cad.querySelectorAll('.cad-pane-max').forEach(function (btn) {
        btn.innerHTML = iconSvg('maximize', 13);
        btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            toggleMaxPane(btn.dataset.maxPane);
        });
    });
    cad.querySelectorAll('.cad-pane-head').forEach(function (head) {
        head.addEventListener('dblclick', function () {
            const pane = head.closest('.cad-pane');
            if (pane && pane.dataset.pane) { toggleMaxPane(pane.dataset.pane); }
        });
    });
    // 顶部假窗口按钮 Maximize → 最大化地图
    const winMax = cad.querySelector('.cad-winbtn[aria-label="Maximize"]');
    if (winMax) { winMax.addEventListener('click', function () { toggleMaxPane('map'); }); }
}

/* ---------- 工具 ---------- */
function escapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ---------- 启动 ---------- */
function bindEvents() {
    bindContextMenus();
    const newTab = $('cadNewTab');
    if (newTab) {
        newTab.innerHTML = iconSvg('plus', 12);
        newTab.addEventListener('click', newEvent);
    }

    const toolbar = $('cadEventToolbar');
    if (toolbar) {
        toolbar.addEventListener('click', function (ev) {
            const btn = ev.target.closest('.cad-tbtn');
            if (!btn) { return; }
            const act = btn.dataset.act;
            if (act === 'new') { newEvent(); return; }
            if (act === 'create') { createEvent(); return; }
            if (act === 'update') { updateEvent(); return; }
            if (act === 'select') { selectFromList(); return; }
            if (act === 'close') { closeEvent(); return; }
            if (act === 'alert') { alertEvent(); return; }
            if (act === 'ems') { toggleEmsFilter(); return; }
            if (act === 'reply') { runReply(); return; }
            if (act === 'summon' || act === 'add') { summonUnits(); return; }
            if (act === 'event') { selectFromList(); return; }
        });
    }
}

async function init() {
    startClock();
    bindEvents();
    bindShortcuts();
    wireLayout();
    try {
        const res = await fetch('/api/config');
        state.config = await res.json();
    } catch (err) {
        state.config = {};
    }
    applyBranding();

    const cfg = state.config || {};
    const operator = $('cadStatusOperator');
    if (operator) {
        operator.textContent = (cfg.community && cfg.community.name) ? cfg.community.name + ' dispatcher' : 'Unassigned';
    }

    renderMenu();
    fillSelects();
    loadEvents();
    state.seq = state.events.length + 1;
    renderPending();
    renderUnits();
    initMap();
    updateSubtable();
    wireLiveFeed();
}

/* ---------- 实时单位接入 API（给玩家位置模块调用） ---------- */
// 标准化一条单位记录；lat/lng 缺失时仍进表格但不画标记
function normalizeUnit(raw, i) {
    const u = raw || {};
    let lat = typeof u.lat === 'number' ? u.lat : (u.lat != null && u.lng != null && isFinite(Number(u.lat)) ? Number(u.lat) : undefined);
    let lng = typeof u.lng === 'number' ? u.lng : (u.lat != null && u.lng != null && isFinite(Number(u.lng)) ? Number(u.lng) : undefined);
    // 直接推游戏世界坐标 x/y 也可（GetEntityCoords），自动换算成本地瓦片经纬度
    if ((lat == null || lng == null) && u.x != null && u.y != null && isFinite(Number(u.x)) && isFinite(Number(u.y))) {
        const ll = gameToWorld(Number(u.x), Number(u.y));
        lat = ll.lat;
        lng = ll.lng;
    }
    return {
        unit: String(u.unit || u.id || ('U' + (i + 1))),
        agency: u.agency || 'police',
        type: u.type || '',
        speed: u.speed != null ? u.speed : '',
        time: u.time || clockString(),
        event: u.event || '—',
        status: u.status || '',
        location: u.location || '',
        lat: lat,
        lng: lng
    };
}

function wireLiveFeed() {
    window.T3Dispatch = {
        // 整体刷新：替换全部单位（表格 + 地图标记增量 diff）
        setUnits(list) {
            const prev = new Map(state.units.map(function (u) { return [u.unit, u]; }));
            state.units = (Array.isArray(list) ? list : []).map(normalizeUnit);
            if (state.lastUnitId && !findUnit(state.lastUnitId)) { state.lastUnitId = ''; }
            renderUnits();
            mapMarkers();
            const added = state.units.filter(function (u) { return !prev.has(u.unit); }).length;
            const suffix = added ? ' (+' + added + ')' : '';
            toast('Units synced · ' + state.units.length + ' live' + suffix);
            emitBus('unitsChanged', { units: window.T3Dispatch.units, added: added });
        },
        // 单条更新：存在则替换，否则追加
        updateUnit(raw) {
            const u = normalizeUnit(raw, state.units.length);
            const i = state.units.findIndex(function (x) { return x.unit === u.unit; });
            if (i >= 0) { state.units[i] = u; } else { state.units.push(u); }
            renderUnits();
            mapMarkers();
            emitBus('unitsChanged', { units: window.T3Dispatch.units, updated: u.unit });
        },
        clearUnits() {
            state.units = [];
            state.lastUnitId = '';
            renderUnits();
            mapMarkers();
            emitBus('unitsChanged', { units: [] });
        },
        focusUnit: focusUnit,
        // 坐标换算：GTA 世界坐标 → 本地瓦片经纬度（调试/外部模块复用）
        gameToWorld: gameToWorld,
        // 单位控制（调度台右键/菜单也走这些）：状态流转、指派、移除
        setUnitStatus: setUnitStatus,
        dispatchUnitToEvent: dispatchUnitToEvent,
        unassignUnit: unassignUnit,
        removeUnit: removeUnit,
        // 事件总线：订阅调度台内的操作以便写回游戏侧
        // on('unitChanged',   fn({action:'status|dispatch|clear|remove', unit, status?, event?}))
        // on('unitsChanged',  fn({units:[...], added?, updated?}))
        on(type, fn) {
            if (!state.listeners.has(type)) { state.listeners.set(type, new Set()); }
            state.listeners.get(type).add(fn);
            return function () { state.listeners.get(type).delete(fn); };
        },
        get units() { return state.units.slice(); },
        get selectedEvent() {
            const e = state.events.find(function (x) { return x.id === state.selectedId; });
            return e ? Object.assign({}, e) : null;
        }
    };
}

init();
