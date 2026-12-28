import { getDepartments } from './departments.js';
import { portraitImg } from './portraits.js';

// 名册卡：整卡铺满照片，顶部叠名称与箭头，底部叠职责与等宽在班计数
export function renderCards(departments) {
    const track = document.getElementById('track');
    track.innerHTML = '';
    (departments || []).forEach(function (dept, i) {
        const card = document.createElement('article');
        card.className = 'dept';
        card.style.setProperty('--dept-color', dept.color);
        card.style.setProperty('--i', i);
        card.innerHTML = ''
            + '<div class="dept-art">' + portraitImg(dept.id) + '</div>'
            + '<div class="dept-scrim" aria-hidden="true"></div>'
            + '<header class="dept-head"><h2 class="dept-name">' + dept.label + '</h2>'
            + '<svg class="dept-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></header>'
            + '<footer class="dept-meta">'
            + '<p class="dept-role">' + (dept.role || '') + '</p>'
            + '<span class="dept-count" id="badge-' + dept.id + '">—</span>'
            + '</footer>';
        track.appendChild(card);
    });
}

// 卡片计数：游戏侧推送的真实在班玩家，数字变化时滚动切换
export function updateBadges(state) {
    const players = Array.isArray(state.players) ? state.players : [];
    const fresh = state.updatedAt && (Date.now() - state.updatedAt) < 20000;
    const counts = {};
    if (fresh) {
        players.forEach(function (p) {
            const dept = (p && p.department) || 'civilian';
            counts[dept] = (counts[dept] || 0) + 1;
        });
    }
    getDepartments().forEach(function (dept) {
        const badge = document.getElementById('badge-' + dept.id);
        if (!badge) { return; }
        if (!fresh) {
            badge.textContent = '—';
            badge.classList.remove('has-staff');
            return;
        }
        const n = counts[dept.id] || 0;
        const next = n + ' on duty';
        if (badge.textContent !== next) {
            badge.classList.remove('swap-in');
            void badge.offsetWidth;
            badge.classList.add('swap-in');
        }
        badge.textContent = next;
        badge.classList.toggle('has-staff', n > 0);
    });
}
