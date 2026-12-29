// 部门详情页：/dept/<id>，数据来自 config/website.json 与 /api/state，实时随 SSE 更新
import { fetchConfig, fetchState, connectEvents } from './api.js';
import { applyTheme } from './ui.js';
import { setDepartments, getDepartments, departmentHref } from './departments.js';
import { portraitSrc } from './portraits.js';
import { initConsent } from './cookies.js';

const state = {
    config: null,
    dept: null,
    live: null
};

initConsent();

function $(id) { return document.getElementById(id); }

function deptIdFromPath() {
    const raw = location.pathname.replace(/^\/dept\/?/, '').replace(/\/+$/, '');
    try { return decodeURIComponent(raw).trim().toLowerCase(); }
    catch (err) { return raw.trim().toLowerCase(); }
}

function isFresh() {
    return !!(state.live && state.live.updatedAt && (Date.now() - state.live.updatedAt) < 20000);
}

function setLink(el, label, href, external) {
    el.textContent = label;
    el.href = href;
    if (external) {
        el.target = '_blank';
        el.rel = 'noopener';
    } else {
        el.removeAttribute('target');
        el.removeAttribute('rel');
    }
}

function renderActions(cfg, dept) {
    const primary = $('primaryAction');
    const secondary = $('secondaryAction');
    const href = departmentHref(dept);
    const portal = cfg.portal || {};
    const external = /^https?:\/\//i.test(href);
    if (external) {
        setLink(primary, 'Open department website', href, true);
        setLink(secondary, portal.joinLabel && cfg.discordUrl && cfg.discordUrl !== '#' ? portal.joinLabel : 'Back to community', portal.joinLabel && cfg.discordUrl && cfg.discordUrl !== '#' ? cfg.discordUrl : '/', !!portal.joinLabel);
        return;
    }
    if (dept.id === 'admin') {
        setLink(primary, 'Open admin console', href, false);
        setLink(secondary, 'Back to community', '/', false);
        return;
    }
    setLink(primary, 'Back to community', '/', false);
    setLink(secondary, 'Admin console', '/admin', false);
}

function renderDept() {
    const cfg = state.config;
    if (!cfg) { return; }
    const dept = state.dept;
    const hero = $('deptHero');
    const missing = $('deptMissing');
    if (!dept) {
        hero.hidden = true;
        missing.hidden = false;
        document.title = 'Department not found — ' + ((cfg.community && cfg.community.name) || 'T3 CAD');
        return;
    }
    hero.hidden = false;
    missing.hidden = true;

    const color = /^#[0-9a-fA-F]{6}$/.test(dept.color || '') ? dept.color : '#5f7ea8';
    document.documentElement.style.setProperty('--dept-color', color);

    $('deptKicker').textContent = ((cfg.community && cfg.community.name) || 'Community') + ' — Department';
    $('deptTitle').textContent = dept.label;
    $('deptRole').textContent = dept.role || 'Department page for this community.';
    $('posterName').textContent = dept.label;
    $('deptPortrait').src = portraitSrc(dept.id);
    renderActions(cfg, dept);
    document.title = dept.label + ' — ' + ((cfg.community && cfg.community.name) || 'T3 CAD');
    renderLive();
}

function renderLive() {
    const cfg = state.config;
    const dept = state.dept;
    if (!cfg || !dept) { return; }
    const portal = cfg.portal || {};
    const fresh = isFresh();
    const online = !!(fresh && state.live.server && state.live.server.online);
    const all = fresh && Array.isArray(state.live.players) ? state.live.players : [];
    const roster = all.filter(function (p) { return ((p && p.department) || 'civilian') === dept.id; });

    const liveBox = $('deptLive');
    const liveText = $('liveText');
    liveBox.classList.toggle('is-live', fresh && online);

    let text = portal.waitingText || 'Waiting for sync';
    if (fresh && !online) { text = portal.offlineText || 'Server offline'; }
    else if (fresh) {
        const n = roster.length;
        text = n + ' ' + (n === 1 ? 'member' : 'members') + ' on duty';
    }
    if (liveText.textContent !== text) {
        liveText.classList.remove('swap-in');
        void liveText.offsetWidth;
        liveText.classList.add('swap-in');
        liveText.textContent = text;
    }

    const box = $('deptRoster');
    box.innerHTML = '';
    if (!fresh) {
        box.appendChild(Object.assign(document.createElement('span'), { className: 'dept-empty', textContent: 'Waiting for live roster.' }));
    } else if (!roster.length) {
        box.appendChild(Object.assign(document.createElement('span'), { className: 'dept-empty', textContent: 'No one is on duty right now.' }));
    } else {
        roster.forEach(function (p) {
            const chip = document.createElement('span');
            chip.className = 'dept-chip';
            const dot = document.createElement('i');
            dot.setAttribute('aria-hidden', 'true');
            chip.appendChild(dot);
            chip.appendChild(document.createTextNode((p && p.name) || 'Unknown'));
            box.appendChild(chip);
        });
    }

    const count = $('posterCount');
    const n = fresh && online ? roster.length : null;
    const next = n === null ? '—' : n + ' on duty';
    if (count.textContent !== next) { count.textContent = next; }
    count.classList.toggle('has-staff', n !== null && n > 0);
}

function applyConfig(cfg) {
    state.config = cfg;
    applyTheme(cfg.theme);
    const community = cfg.community || {};
    const logo = $('brandLogo');
    if (community.logo) {
        logo.src = community.logo;
        logo.classList.remove('is-empty');
    } else {
        logo.classList.add('is-empty');
    }
    logo.onerror = function () { logo.classList.add('is-empty'); };
    $('brandWord').textContent = community.name || 'T3 CAD';

    setDepartments(cfg.departments);
    const id = deptIdFromPath();
    state.dept = getDepartments().find(function (d) { return d.id === id; }) || null;
    renderDept();
}

function applyState(live) {
    state.live = live || null;
    renderLive();
}

// 每 5 秒复评一次新鲜度，推送中断后回落到 Waiting
setInterval(function () {
    if (state.config) { renderLive(); }
}, 5000);

fetchConfig().then(function (cfg) {
    applyConfig(cfg);
    return fetchState();
}).then(applyState).catch(function () { /* 离线时保持默认 */ });

connectEvents({
    onConfig(cfg) { applyConfig(cfg); },
    onState(live) { applyState(live); }
});
