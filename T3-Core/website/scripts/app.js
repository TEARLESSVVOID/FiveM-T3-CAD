import { renderCards } from './cards.js';
import { fetchConfig, fetchState, connectEvents } from './api.js';
import { applyCommunity, applyState, setSyncState, startSyncWatchdog } from './ui.js';
import { initLoop } from './looping.js';

renderCards();
initLoop();
startSyncWatchdog();

fetchConfig().then(applyCommunity).catch(function () {});

// 首屏兜底：SSE 首包未到前先拉一次当前状态
fetchState().then(applyState).catch(function () {});

connectEvents({
    onOpen() {
        setSyncState('sync');
    },
    onState(state) {
        applyState(state);
    },
    onError() {
        setSyncState('lost');
    }
});
