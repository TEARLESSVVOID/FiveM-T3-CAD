// 页面文字更新：全部短句、无感叹号
// 数据新鲜度以服务端 updatedAt 为准，超过 20 秒未更新一律如实显示 Waiting，不展示过期数字
import { DEPARTMENTS } from './departments.js';
import { updateBadges } from './cards.js';

export function applyCommunity(cfg) {
    const community = cfg.community || {};
    document.getElementById('communityName').textContent = community.name || '';
    document.getElementById('communityTagline').textContent = community.tagline || '';
    document.title = community.name ? community.name + ' CAD' : 'T3 CAD';
    document.getElementById('discordBtn').href = cfg.discordUrl || '#';
}

let lastRaw = null;
let conn = 'boot';
let rosterKey = '';

function swapText(el, next) {
    if (!el || el.textContent === next) { return; }
    el.classList.remove('swap-in');
    void el.offsetWidth;
    el.classList.add('swap-in');
    el.textContent = next;
}

function isFresh() {
    return !!(lastRaw && lastRaw.updatedAt && (Date.now() - lastRaw.updatedAt) < 20000);
}

function renderRoster(players) {
    const box = document.getElementById('statusRoster');
    const key = players ? players.map(function (p) {
        return (p && p.name) + ':' + ((p && p.department) || '');
    }).join('|') : '';
    if (key === rosterKey) { return; }
    rosterKey = key;
    box.innerHTML = '';
    (players || []).forEach(function (p) {
        const id = (p && p.department) || 'civilian';
        const dept = DEPARTMENTS.find(function (d) { return d.id === id; }) || DEPARTMENTS[0];
        const chip = document.createElement('span');
        chip.className = 'player-chip';
        chip.innerHTML = '<i style="background:' + dept.color + '"></i>';
        chip.appendChild(document.createTextNode((p && p.name) || 'Unknown'));
        box.appendChild(chip);
    });
}

function render() {
    const fresh = isFresh();
    const online = !!(lastRaw && lastRaw.server && lastRaw.server.online);
    const name = online ? ((lastRaw.server && lastRaw.server.name) || '') : '';
    const players = fresh ? (Array.isArray(lastRaw.players) ? lastRaw.players : []) : null;

    const bar = document.getElementById('statusBar');
    const detail = document.getElementById('statusDetail');
    bar.classList.toggle('server-off', !fresh || !online);

    let text = 'Waiting for sync';
    if (fresh && !online) { text = 'Server offline'; }
    else if (fresh) {
        text = players.length + (players.length === 1 ? ' player' : ' players')
            + ' connected' + (name ? ' — ' + name : '');
    }
    swapText(detail, text);
    renderRoster(players);
    updateBadges(lastRaw || {});

    let mode = 'Connecting';
    if (conn === 'lost') { mode = 'Reconnecting'; }
    else if (fresh && online) { mode = 'Live'; }
    else if (fresh && !online) { mode = 'Offline'; }
    else if (conn === 'open') { mode = 'Waiting'; }
    const wrap = document.getElementById('syncState');
    wrap.classList.toggle('on', mode === 'Live');
    document.getElementById('syncLabel').textContent = mode;
}

export function applyState(state) {
    lastRaw = state || null;
    render();
}

export function setSyncState(mode) {
    conn = (mode === 'live' || mode === 'sync') ? 'open' : (mode === 'lost' ? 'lost' : conn);
    render();
}

// 每 5 秒重评一次新鲜度，推送中断后自动回落到 Waiting
export function startSyncWatchdog() {
    setInterval(render, 5000);
}
