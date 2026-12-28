import { DEPARTMENTS } from './departments.js';
import { portraitSVG } from './portraits.js';

// 名册卡：人物插画 + 名称 + 箭头 + 等宽在班计数
export function renderCards() {
    const track = document.getElementById('track');
    track.innerHTML = '';
    DEPARTMENTS.forEach(function (dept) {
        const card = document.createElement('article');
        card.className = 'dept';
        card.style.setProperty('--dept-color', dept.color);
        card.innerHTML = ''
            + '<div class="dept-art">' + portraitSVG(dept.id) + '</div>'
            + '<header class="dept-head"><h2 class="dept-name">' + dept.label + '</h2>'
            + '<svg class="dept-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></header>'
            + '<p class="dept-role">' + dept.role + '</p>'
            + '<span class="dept-count" id="badge-' + dept.id + '">0 on duty</span>';
        track.appendChild(card);
    });
}

export function updateBadges(state) {
    const players = Array.isArray(state.players) ? state.players : [];
    const counts = {};
    players.forEach(function (p) {
        const dept = (p && p.department) || 'civilian';
        counts[dept] = (counts[dept] || 0) + 1;
    });
    DEPARTMENTS.forEach(function (dept) {
        const badge = document.getElementById('badge-' + dept.id);
        if (!badge) { return; }
        const n = counts[dept.id] || 0;
        badge.textContent = n + ' on duty';
        badge.classList.toggle('has-staff', n > 0);
    });
}
