import { DEPARTMENTS } from './departments.js';

// 名册卡：名称 + 职责 + 等宽在线计数，部门色只在侧标短杆上
export function renderCards() {
    const track = document.getElementById('track');
    track.innerHTML = '';
    DEPARTMENTS.forEach(function (dept) {
        const card = document.createElement('article');
        card.className = 'dept';
        card.style.setProperty('--dept-color', dept.color);
        card.innerHTML = ''
            + '<h2 class="dept-name">' + dept.label + '</h2>'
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
