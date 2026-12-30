// 班前准备（Dispatch Prep / Onboarding）：独立进入流程页 /dispatch/prep
// 流程：启动动画 → 班前准备与麦克风检查 → 连接动画 → 跳转 /dispatch（调度台）
// 入口：门户 Dispatch 部门卡 → /dispatch/prep（server.js 中注册的路由）
// 调试：网址后加 ?stage=prep|loading 可跳过前序阶段直接预览某一屏
import { iconSvg } from './admin/icons.js';
import { applyTheme } from './themes.js';

const $ = (id) => document.getElementById(id);
const STAGES = ['boot', 'prep', 'loading'];
const params = new URLSearchParams(location.search);

const state = {
    config: {},
    checklist: [],
    mic: { active: false, stream: null, ctx: null, analyser: null, raf: 0, data: null },
    clockTimer: 0
};

const BOOT_STEPS = [
    { text: 'Checking CAD services', ms: 460 },
    { text: 'Loading station profile', ms: 400 },
    { text: 'Synchronizing radio network', ms: 460 },
    { text: 'Preparing map layers', ms: 380 },
    { text: 'Ready', ms: 300 }
];

const CONNECT_STEPS = [
    { text: 'Authorizing dispatcher', ms: 420 },
    { text: 'Joining control group LSC', ms: 440 },
    { text: 'Loading active incidents', ms: 400 }
];

/* ---------- 基础工具 ---------- */
function pad(n, len) {
    return String(n).padStart(len === undefined ? 2 : len, '0');
}

function clockString(now) {
    const d = now || new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function toast(message, tone) {
    const root = $('dspToast');
    if (!root) { return; }
    const node = document.createElement('div');
    node.className = 'dsp-toast';
    const icon = document.createElement('span');
    icon.innerHTML = iconSvg(tone === 'alert' ? 'alert' : 'check', 14);
    node.appendChild(icon);
    node.appendChild(document.createTextNode(message));
    root.appendChild(node);
    setTimeout(function () {
        node.style.opacity = '0';
        node.style.transition = 'opacity .2s';
        setTimeout(function () { node.remove(); }, 220);
    }, 2600);
}

/* ---------- 阶段切换 ---------- */
function showStage(name) {
    STAGES.forEach(function (s) {
        const el = $('stage-' + s);
        if (!el) { return; }
        const on = s === name;
        el.hidden = !on;
        el.classList.toggle('is-active', on);
    });
}

/* ---------- 品牌与主题 ---------- */
function applyBranding() {
    const cfg = state.config || {};
    const community = cfg.community || {};
    applyTheme(cfg.theme);

    const name = community.name ? community.name + ' CAD' : 'T3 CAD';
    document.title = name + ' — Dispatch Onboarding';
    ['bootName', 'prepName', 'loadName'].forEach(function (id) {
        const el = $(id);
        if (el) { el.textContent = name; }
    });
    ['bootLogo', 'prepLogo', 'loadLogo'].forEach(function (id) {
        const el = $(id);
        if (!el) { return; }
        if (community.logo) {
            el.src = community.logo;
        }
    });
}

/* ---------- 全局时钟 ---------- */
function startClock() {
    const tick = function () {
        const el = $('prepClock');
        if (el) { el.textContent = clockString(new Date()); }
    };
    tick();
    if (state.clockTimer) { clearInterval(state.clockTimer); }
    state.clockTimer = setInterval(tick, 1000);
}

/* ---------- 阶段一：启动动画 ---------- */
function runBoot() {
    const fill = $('bootFill');
    const status = $('bootStatus');
    const count = $('bootCount');
    const total = BOOT_STEPS.length;
    let index = 0;

    function step() {
        if (index >= total) {
            setTimeout(function () { showStage('prep'); }, 240);
            return;
        }
        const s = BOOT_STEPS[index];
        if (status) { status.textContent = s.text; }
        if (count) { count.textContent = pad(index + 1) + ' / ' + pad(total); }
        if (fill) { fill.style.transform = 'scaleX(' + ((index + 1) / total).toFixed(3) + ')'; }
        index += 1;
        setTimeout(step, s.ms);
    }
    step();
}

/* ---------- 阶段二：班前准备与麦克风检查 ---------- */
function buildChecklist() {
    state.checklist = [
        { id: 'headset', label: 'Headset connected', hint: 'Audio in and out routed through your headset.', required: true, checked: false },
        { id: 'radio', label: 'Radio discipline reviewed', hint: 'Know your channels and voice protocols.', required: true, checked: false },
        { id: 'roster', label: 'Unit roster reviewed', hint: 'Scan available units before taking the desk.', required: false, checked: false },
        { id: 'map', label: 'Districts and postals open', hint: 'Familiarize with districts and location codes.', required: false, checked: false },
        { id: 'mic', label: 'Microphone tested', hint: 'Run the microphone check on this page.', required: true, checked: false }
    ];
    renderChecklist();
}

function renderChecklist() {
    const box = $('prepChecklist');
    if (!box) { return; }
    box.innerHTML = '';
    state.checklist.forEach(function (item) {
        const li = document.createElement('li');
        li.className = 'dsp-check' + (item.checked ? ' is-checked' : '');
        li.dataset.id = item.id;

        const checkBox = document.createElement('span');
        checkBox.className = 'dsp-check-box';
        checkBox.innerHTML = iconSvg('check', 14);

        const body = document.createElement('span');
        body.className = 'dsp-check-body';
        const label = document.createElement('span');
        label.className = 'dsp-check-label';
        label.textContent = item.label;
        if (item.required) {
            const req = document.createElement('span');
            req.className = 'dsp-req';
            req.textContent = 'Required';
            label.appendChild(req);
        }
        const hint = document.createElement('span');
        hint.className = 'dsp-check-hint';
        hint.textContent = item.hint;
        body.appendChild(label);
        body.appendChild(hint);

        li.appendChild(checkBox);
        li.appendChild(body);
        li.addEventListener('click', function () { toggleCheck(item.id); });
        box.appendChild(li);
    });
}

function toggleCheck(id, force) {
    const item = state.checklist.find(function (i) { return i.id === id; });
    if (!item) { return; }
    item.checked = force === undefined ? !item.checked : !!force;
    renderChecklist();
    updateEnterState();
}

function allRequiredChecked() {
    return state.checklist.filter(function (i) { return i.required; }).every(function (i) { return i.checked; });
}

function updateEnterState() {
    const btn = $('enterBtn');
    if (btn) { btn.disabled = !allRequiredChecked(); }
}

/* ----- 麦克风检查 ----- */
function setMicStatus(text, tone) {
    const el = $('micStatus');
    if (!el) { return; }
    el.textContent = text;
    el.classList.remove('is-live', 'is-warn', 'is-error');
    if (tone) { el.classList.add('is-' + tone); }
}

function setMicLevel(value) {
    const v = Math.max(0, Math.min(1, value));
    const fill = $('micFill');
    const level = $('micLevel');
    if (fill) { fill.style.transform = 'scaleX(' + v.toFixed(3) + ')'; }
    if (level) { level.textContent = Math.round(v * 100) + '%'; }
}

function stopMicTest(keepStatus) {
    if (state.mic.raf) { cancelAnimationFrame(state.mic.raf); state.mic.raf = 0; }
    if (state.mic.stream) {
        state.mic.stream.getTracks().forEach(function (t) { t.stop(); });
        state.mic.stream = null;
    }
    if (state.mic.ctx) {
        try { state.mic.ctx.close(); } catch (err) { /* 忽略 */ }
        state.mic.ctx = null;
    }
    state.mic.analyser = null;
    state.mic.active = false;
    setMicLevel(0);
    const testBtn = $('micTestBtn');
    const stopBtn = $('micStopBtn');
    if (testBtn) { testBtn.hidden = false; testBtn.disabled = false; testBtn.textContent = 'Test microphone'; }
    if (stopBtn) { stopBtn.hidden = true; }
    if (!keepStatus) { setMicStatus('Microphone not tested', null); }
}

function describeMicError(err) {
    const name = err && err.name ? err.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') { return 'Microphone permission was blocked'; }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') { return 'No microphone was found'; }
    if (name === 'NotReadableError') { return 'Microphone is already in use'; }
    return 'Microphone could not be started';
}

function startMicTest() {
    if (state.mic.active) { return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicStatus('Microphone access is unavailable in this environment', 'warn');
        toast('Microphone API unavailable — confirm the item manually', 'alert');
        return;
    }
    const testBtn = $('micTestBtn');
    if (testBtn) { testBtn.disabled = true; testBtn.textContent = 'Starting…'; }
    setMicStatus('Requesting microphone…', 'warn');

    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        state.mic.stream = stream;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        state.mic.ctx = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        state.mic.analyser = analyser;
        state.mic.data = new Uint8Array(analyser.fftSize);
        state.mic.active = true;

        const track = stream.getAudioTracks()[0];
        const deviceEl = $('micDevice');
        if (deviceEl) { deviceEl.textContent = (track && track.label) || 'Default input'; }

        setMicStatus('Listening — speak now', 'live');
        const stopBtn = $('micStopBtn');
        if (stopBtn) { stopBtn.hidden = false; }
        const testButton = $('micTestBtn');
        if (testButton) { testButton.hidden = true; }

        const loop = function () {
            if (!state.mic.active || !state.mic.analyser) { return; }
            state.mic.analyser.getByteTimeDomainData(state.mic.data);
            let peak = 0;
            for (let i = 0; i < state.mic.data.length; i++) {
                peak = Math.max(peak, Math.abs(state.mic.data[i] - 128) / 128);
            }
            setMicLevel(peak * 1.6);
            if (peak > 0.06) { setMicStatus('Signal detected — microphone is working', 'live'); }
            state.mic.raf = requestAnimationFrame(loop);
        };
        loop();

        // 首次检测到有效信号即视为测试通过
        const confirm = setInterval(function () {
            if (!state.mic.active) { clearInterval(confirm); return; }
            if (peakDetected()) {
                clearInterval(confirm);
                stopMicTest(true);
                setMicStatus('Microphone verified', 'live');
                toggleCheck('mic', true);
            }
        }, 300);
    }).catch(function (err) {
        stopMicTest(true);
        setMicStatus(describeMicError(err), 'error');
        toast(describeMicError(err) + ' — confirm the item manually', 'alert');
    });
}

// 最近一帧是否检测到足够强度的语音信号
function peakDetected() {
    if (!state.mic.analyser || !state.mic.data) { return false; }
    state.mic.analyser.getByteTimeDomainData(state.mic.data);
    let peak = 0;
    for (let i = 0; i < state.mic.data.length; i++) {
        peak = Math.max(peak, Math.abs(state.mic.data[i] - 128) / 128);
    }
    return peak > 0.06;
}

/* ---------- 阶段三：连接动画 → 跳转调度台 ---------- */
function runConnect() {
    const fill = $('loadFill');
    const status = $('loadStatus');
    const tip = $('loadTip');
    if (tip) { tip.textContent = 'Desk 1 · LSC · Operator ' + (state.config.community && state.config.community.name ? 'on duty' : 'assigned'); }
    const total = CONNECT_STEPS.length;
    let index = 0;

    function step() {
        if (index >= total) {
            if (fill) { fill.style.transform = 'scaleX(1)'; }
            // 连接完成，进入调度台（/dispatch 只含控制台本体）
            setTimeout(function () { location.href = '/dispatch'; }, 260);
            return;
        }
        const s = CONNECT_STEPS[index];
        if (status) { status.textContent = s.text; }
        if (fill) { fill.style.transform = 'scaleX(' + ((index + 1) / total).toFixed(3) + ')'; }
        index += 1;
        setTimeout(step, s.ms);
    }
    step();
}

/* ---------- 启动 ---------- */
function bindEvents() {
    const enterIcon = $('enterIcon');
    if (enterIcon) { enterIcon.innerHTML = iconSvg('log-in', 15); }
    const enter = $('enterBtn');
    if (enter) {
        enter.addEventListener('click', function () {
            if (enter.disabled) { return; }
            if (state.mic.active) { stopMicTest(true); setMicStatus('Microphone verified', 'live'); }
            showStage('loading');
            runConnect();
        });
    }
    const testBtn = $('micTestBtn');
    if (testBtn) { testBtn.addEventListener('click', startMicTest); }
    const stopBtn = $('micStopBtn');
    if (stopBtn) {
        stopBtn.addEventListener('click', function () {
            stopMicTest(true);
            setMicStatus('Microphone test stopped', null);
        });
    }
}

async function init() {
    startClock();
    bindEvents();
    try {
        const res = await fetch('/api/config');
        state.config = await res.json();
    } catch (err) {
        state.config = {};
    }
    applyBranding();
    buildChecklist();

    // 运营信息（操作员 / 呼号）
    const community = state.config.community || {};
    const prepOp = $('prepOperator');
    if (prepOp) { prepOp.textContent = community.name ? community.name + ' dispatcher' : 'Assigned'; }
    const prepCall = $('prepCallsign');
    if (prepCall) { prepCall.textContent = 'DESK 1'; }

    // 调试参数：?stage= 直接进入指定阶段
    const forced = params.get('stage');
    if (forced === 'prep') { showStage('prep'); return; }
    if (forced === 'loading') { showStage('loading'); runConnect(); return; }
    runBoot();
}

init();
