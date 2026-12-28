import { renderCards, updateBadges } from './cards.js';
import { fetchConfig, fetchState, connectEvents } from './api.js';
import { applyCommunity, applyState, setSyncState } from './ui.js';
import { initRoster } from './carousel.js';

renderCards();
initRoster();

fetchConfig().then(applyCommunity).catch(function () {});

// 首屏兜底：SSE 首包未到前先拉一次当前状态
fetchState().then(function (state) {
    applyState(state);
    updateBadges(state);
}).catch(function () {});

connectEvents({
    onOpen() {
        setSyncState('sync');
    },
    onState(state) {
        setSyncState('live');
        applyState(state);
        updateBadges(state);
    },
    onError() {
        setSyncState('lost');
    }
});
