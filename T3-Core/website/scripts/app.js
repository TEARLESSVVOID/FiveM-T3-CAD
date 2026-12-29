import { renderCards } from './cards.js';
import { fetchConfig, fetchState, connectEvents } from './api.js';
import { applyCommunity, applyState, startSyncWatchdog } from './ui.js';
import { initLoop } from './looping.js';
import { setDepartments, getVisibleDepartments } from './departments.js';
import { initConsent } from './cookies.js';

let loop = null;
let deptKey = '';

// 部门列表来自配置：增删改或调整顺序后重建卡片与轮播
function mountDepartments(cfg) {
    setDepartments(cfg.departments);
    const visible = getVisibleDepartments();
    const key = JSON.stringify(visible);
    if (key === deptKey && loop) { return; }
    deptKey = key;
    renderCards(visible);
    if (loop) { loop.destroy(); }
    loop = initLoop();
}

function applyConfig(cfg) {
    mountDepartments(cfg);
    applyCommunity(cfg);
}

startSyncWatchdog();
initConsent();

fetchConfig().then(applyConfig).catch(function () {});

// 首屏兜底：SSE 首包未到前先拉一次当前状态
fetchState().then(applyState).catch(function () {});

connectEvents({
    onConfig(cfg) {
        applyConfig(cfg);
    },
    onState(state) {
        applyState(state);
    }
});
