// 页面文字更新：全部短句、无感叹号
// 数据新鲜度以服务端 updatedAt 为准，超过 20 秒未更新一律如实显示 Waiting，不展示过期数字
// 底栏文案、按钮与循环指示显隐均由 config.portal 驱动，后期可在管理员页面修改
import { getDepartments } from './departments.js';
import { updateBadges } from './cards.js';

const PORTAL_DEFAULTS = {
    joinLabel: 'Join Discord',
    waitingText: 'Waiting for sync',
    offlineText: 'Server offline',
    onlineText: '{count} {players} connected — {server}',
    showLoopCount: true,
    showLoopDots: true,
    showRoster: true,
    background: '/media/images/portal-bg.webp',
    backgroundTint: '#101114',
    backgroundShade: 0.45
};

let portal = Object.assign({}, PORTAL_DEFAULTS);

function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)].join(', ');
}

// 主页背景：背景图 + 可配置色调叠加；色值/透明度/图片均可由管理员页面修改
function applyBackground(p) {
    const tint = /^#[0-9a-fA-F]{6}$/.test(p.backgroundTint || '') ? p.backgroundTint : '#101114';
    document.documentElement.style.setProperty('--bg', tint);

    const body = document.body;
    if (p.background) {
        const rgb = hexToRgb(tint);
        const shade = typeof p.backgroundShade === 'number' ? p.backgroundShade : 0.45;
        const src = String(p.background).replace(/"/g, '%22');
        body.style.backgroundColor = tint;
        body.style.backgroundImage = 'linear-gradient(rgba(' + rgb + ', ' + shade + '), rgba(' + rgb + ', ' + shade + ')), url("' + src + '")';
        body.style.backgroundSize = 'cover';
        body.style.backgroundPosition = 'center';
        body.style.backgroundAttachment = 'fixed';
    } else {
        // 管理员清空背景图：去掉图片但保留色调，其余交给 CSS 默认层
        body.style.backgroundImage = 'none';
        body.style.backgroundColor = tint;
    }
}

// 主题：管理员在后台修改强调色与标题字体后立即生效
export function applyTheme(theme) {
    const t = theme || {};
    const accent = /^#[0-9a-fA-F]{6}$/.test(t.accent || '') ? t.accent : '#e2a33d';
    const display = t.displayFont === 'IBM Plex Sans' ? 'IBM Plex Sans' : 'Barlow Condensed';
    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--font-display', '"' + display + '", "IBM Plex Sans", "PingFang SC", "Microsoft YaHei", sans-serif');
}

export function applyCommunity(cfg) {
    const community = cfg.community || {};
    portal = Object.assign({}, PORTAL_DEFAULTS, cfg.portal || {});
    applyTheme(cfg.theme);

    document.getElementById('communityName').textContent = community.name || '';
    document.title = community.name ? community.name + ' CAD' : 'T3 CAD';

    // 服务器图标：由 config 的 community.logo 指定，空则隐藏
    const logo = document.getElementById('brandLogo');
    if (logo) {
        if (community.logo) {
            logo.src = community.logo;
            logo.classList.remove('is-empty');
        } else {
            logo.classList.add('is-empty');
        }
        logo.onerror = function () { logo.classList.add('is-empty'); };
    }

    // 底栏按钮：文案与链接，文案为空时隐藏
    const btn = document.getElementById('discordBtn');
    if (btn) {
        btn.textContent = portal.joinLabel || '';
        btn.href = cfg.discordUrl || '#';
        btn.hidden = !portal.joinLabel;
    }

    // 循环计数 / 圆点 / 玩家名单显隐
    const loopCount = document.getElementById('loopCount');
    const loopDots = document.getElementById('loopDots');
    const roster = document.getElementById('statusRoster');
    if (loopCount) { loopCount.hidden = !portal.showLoopCount; }
    if (loopDots) { loopDots.hidden = !portal.showLoopDots; }
    if (roster) { roster.hidden = !portal.showRoster; }

    applyBackground(portal);

    render();
}

let lastRaw = null;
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

// 在线文案模板：{count} 人数，{players} player/players 自动单复数，{server} 服务器名
function formatOnline(count, serverName) {
    let text = portal.onlineText || PORTAL_DEFAULTS.onlineText;
    text = text
        .replace(/\{count\}/g, String(count))
        .replace(/\{players\}/g, count === 1 ? 'player' : 'players')
        .replace(/\{server\}/g, serverName || '');
    if (!serverName) {
        text = text.replace(/\s*[—–-]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
    }
    return text;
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
        const list = getDepartments();
        const id = (p && p.department) || 'civilian';
        const dept = list.find(function (d) { return d.id === id; }) || list[0];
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

    let text = portal.waitingText;
    if (fresh && !online) { text = portal.offlineText; }
    else if (fresh) { text = formatOnline(players.length, name); }
    swapText(detail, text);
    renderRoster(players);
    updateBadges(lastRaw || {});
}

export function applyState(state) {
    lastRaw = state || null;
    render();
}

// 每 5 秒重评一次新鲜度，推送中断后自动回落到 Waiting
export function startSyncWatchdog() {
    setInterval(render, 5000);
}
