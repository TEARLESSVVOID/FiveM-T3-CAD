// 管理后台入口：登录会话、路由（?section=&panel=）、侧栏导航与实时同步
import { api } from './api.js';
import { SECTIONS, findSection, findPanel, findRow } from './schema.js';
import { renderAdminPanel } from './panels.js';
import { iconSvg } from './icons.js';
import { el, confirmDialog } from './controls.js';

function $(id) { return document.getElementById(id); }

const state = {
    account: null,
    data: null,
    section: 'access',
    panel: null,
    panelDirty: false,
    ignoreConfigUntil: 0,
    es: null
};

function toast(message, type) {
    const stack = $('toasts');
    const node = el('div', 'toast' + (type === 'error' ? ' is-error' : ''), message);
    stack.appendChild(node);
    setTimeout(function () {
        node.classList.add('is-out');
        setTimeout(function () { node.remove(); }, 280);
    }, 2600);
}

async function request(action, payload) {
    try {
        return await api(action, payload);
    } catch (err) {
        if (err.status === 401) { handleSessionLost(); }
        throw err;
    }
}

function handleSessionLost() {
    if (!state.account) { return; }
    closeEvents();
    state.account = null;
    state.data = null;
    showLogin('Your session expired. Sign in again.');
}

async function loadData() {
    const res = await api('data');
    state.data = { config: res.config, admin: res.admin };
}

function updateBranding() {
    const cfg = state.data && state.data.config;
    if (!cfg) { return; }
    const logo = $('brandLogo');
    if (cfg.community && cfg.community.logo) {
        logo.src = cfg.community.logo;
        logo.classList.remove('is-empty');
    } else {
        logo.classList.add('is-empty');
    }
    logo.onerror = function () { logo.classList.add('is-hidden'); };
    $('brandWord').textContent = 'T3 CAD';
    updateTitle();
}

function updateTitle() {
    const cfg = state.data && state.data.config;
    const community = cfg && cfg.community && cfg.community.name ? cfg.community.name + ' — ' : '';
    let label = findSection(state.section).label;
    if (state.panel) {
        const match = findPanel(state.panel);
        if (match) { label = match.row.title; }
    }
    document.title = label + ' — ' + community + 'Admin — T3 CAD';
}

function renderAccount() {
    if (!state.account) { return; }
    $('accountName').textContent = state.account.displayName || state.account.username;
    $('accountUser').textContent = state.account.username;
    const roleEl = $('accountRole');
    roleEl.textContent = state.account.role;
    roleEl.classList.toggle('is-owner', state.account.role === 'owner');
}

function canSection(sectionId) {
    const account = state.account;
    if (!account) { return false; }
    if (account.role === 'owner') { return true; }
    return (account.permissions || []).indexOf(sectionId) >= 0;
}

function allowedSections() {
    const list = SECTIONS.filter(function (s) { return canSection(s.id); });
    return list.length ? list : [SECTIONS[0]];
}

function renderSidebar() {
    const nav = $('sideNav');
    nav.innerHTML = '';
    allowedSections().forEach(function (section) {
        const active = state.section === section.id;
        const item = el('a', 'side-item' + (active ? ' is-active' : ''));
        item.href = routeUrl(section.id, null);
        item.dataset.route = '';
        item.dataset.section = section.id;
        if (active) { item.setAttribute('aria-current', 'page'); }
        item.innerHTML = iconSvg(section.icon, 17) + '<span>' + section.label + '</span>';
        nav.appendChild(item);
    });

    const foot = $('sideFoot');
    foot.innerHTML = '';
    const cfg = state.data && state.data.config;
    const docs = el('a', 'side-link');
    docs.href = 'https://github.com/TEARLESSVVOID/FiveM-T3-CAD';
    docs.target = '_blank';
    docs.rel = 'noopener';
    docs.innerHTML = iconSvg('book', 16) + '<span>Documentation</span>' + iconSvg('external', 12);
    foot.appendChild(docs);

    const community = el('a', 'side-link');
    community.href = (cfg && cfg.discordUrl && cfg.discordUrl !== '#') ? cfg.discordUrl : 'https://github.com/TEARLESSVVOID/FiveM-T3-CAD';
    community.target = '_blank';
    community.rel = 'noopener';
    community.innerHTML = iconSvg('message', 16) + '<span>Community</span>' + iconSvg('external', 12);
    foot.appendChild(community);
}

function routeUrl(sectionId, panelId) {
    const params = new URLSearchParams();
    params.set('section', sectionId);
    if (panelId) { params.set('panel', panelId); }
    return '/admin?' + params.toString();
}

// 解析地址栏，返回规范化后的路由（面板所属分区优先，未知值回退到默认列表）
function parseRoute() {
    const params = new URLSearchParams(location.search);
    const rawSection = params.get('section');
    const rawPanel = params.get('panel');
    const allowed = allowedSections();
    let section = rawSection ? allowed.find(function (s) { return s.id === rawSection; }) : null;
    let panel = null;
    if (rawPanel) {
        const match = findPanel(rawPanel);
        if (match && allowed.some(function (s) { return s.id === match.section.id; })) {
            section = match.section;
            panel = rawPanel;
        }
    }
    if (!section) { section = allowed[0]; }
    if (panel && !findRow(section.id, panel)) { panel = null; }
    return { section: section.id, panel: panel };
}

function readRoute() {
    const route = parseRoute();
    state.section = route.section;
    state.panel = route.panel;
    return route;
}

function syncUrl(replace) {
    const url = routeUrl(state.section, state.panel);
    const current = location.pathname + location.search;
    if (current === url) { return; }
    const payload = { section: state.section, panel: state.panel };
    if (replace) { history.replaceState(payload, '', url); }
    else { history.pushState(payload, '', url); }
}

function navigate(sectionId, panelId, replace) {
    const section = findSection(sectionId);
    const panel = panelId && findRow(section.id, panelId) ? panelId : null;
    state.section = section.id;
    state.panel = panel;
    syncUrl(replace);
    renderSidebar();
    renderMain();
}

async function confirmLeave() {
    if (!state.panelDirty) { return true; }
    return confirmDialog({
        title: 'Discard unsaved changes?',
        desc: 'Changes on this panel have not been saved. Leaving now will discard them.',
        confirmLabel: 'Discard changes',
        danger: true
    });
}

async function go(sectionId, panelId) {
    const section = allowedSections().find(function (s) { return s.id === sectionId; }) || allowedSections()[0];
    const panel = panelId && findRow(section.id, panelId) ? panelId : null;
    if (section.id === state.section && panel === state.panel) { closeSidebar(); return; }
    if (!(await confirmLeave())) { return; }
    state.panelDirty = false;
    navigate(section.id, panel);
}

function renderMain() {
    const main = $('adminMain');
    main.innerHTML = '';
    state.panelDirty = false;
    const section = findSection(state.section);
    if (state.panel) {
        if (!renderAdminPanel(state.panel, main, buildCtx())) {
            state.panel = null;
            syncUrl(true);
            renderSection(main, section);
        }
    } else {
        renderSection(main, section);
    }
    updateTitle();
    main.scrollTop = 0;
}

function renderSection(main, section) {
    const view = el('div', 'section-view');
    const head = el('header', 'section-head');
    head.appendChild(el('h1', 'section-title', section.label));
    view.appendChild(head);

    section.groups.forEach(function (group) {
        const g = el('section', 'group' + (group.danger ? ' is-danger-group' : ''));
        g.appendChild(el('h2', 'group-label', group.label));
        const rows = el('div', 'rows');
        group.rows.forEach(function (row) {
            const b = el('a', 'row' + (row.danger ? ' is-danger' : ''));
            b.href = routeUrl(section.id, row.id);
            b.dataset.route = '';
            b.dataset.section = section.id;
            b.dataset.panel = row.id;
            b.innerHTML = ''
                + '<span class="row-icon">' + iconSvg(row.icon, 18) + '</span>'
                + '<span class="row-text"><span class="row-title">' + row.title + '</span>'
                + '<span class="row-desc">' + row.desc + '</span></span>'
                + '<span class="row-arrow">' + iconSvg('chevron-right', 17) + '</span>';
            rows.appendChild(b);
        });
        g.appendChild(rows);
        view.appendChild(g);
    });
    main.appendChild(view);
}

function buildCtx() {
    return {
        get data() { return state.data; },
        get config() { return state.data.config; },
        get admin() { return state.data.admin; },
        section: state.section,
        panel: state.panel,
        account: state.account,
        toast: toast,
        confirm: confirmDialog,
        request: request,
        goList() { return go(state.section, null); },
        goTo(section, panel) { return go(section, panel); },
        applyConfig(cfg) {
            state.data.config = cfg;
            state.ignoreConfigUntil = Date.now() + 900;
            updateBranding();
        },
        applyCollection(name, value) { state.data.admin[name] = value; },
        async reload() { await loadData(); renderMain(); },
        async refreshSession() {
            try {
                const s = await api('session');
                if (s.authenticated) { state.account = s.account; renderAccount(); }
            } catch (err) { /* 忽略 */ }
        },
        onDirtyChange(isDirty) { state.panelDirty = isDirty; },
        async onCommunityDeleted() {
            closeEvents();
            state.account = null;
            state.data = null;
            state.panelDirty = false;
            history.replaceState({}, '', '/admin');
            await initLoginBranding();
            showLogin('The community was reset. Sign in with the default account.');
        }
    };
}

// ---- 登录 ----
async function initLoginBranding() {
    try {
        const res = await fetch('/api/config');
        const cfg = await res.json();
        const community = cfg.community || {};
        $('loginCommunity').textContent = community.name || 'T3 CAD';
        const logo = $('loginLogo');
        if (community.logo) {
            logo.src = community.logo;
            logo.hidden = false;
        } else {
            logo.hidden = true;
        }
    } catch (err) { /* 离线时保持默认 */ }
}

function showLogin(message) {
    $('appView').hidden = true;
    $('loginView').hidden = false;
    const err = $('loginError');
    if (message) {
        err.hidden = false;
        err.textContent = message;
    } else {
        err.hidden = true;
        err.textContent = '';
    }
    $('loginPass').value = '';
    setTimeout(function () {
        const inEl = $('loginUser');
        if (inEl.value) { $('loginPass').focus(); } else { inEl.focus(); }
    }, 40);
}

async function onLoginSubmit(e) {
    e.preventDefault();
    const submit = $('loginSubmit');
    submit.disabled = true;
    submit.textContent = 'Signing in...';
    try {
        const res = await api('login', {
            username: $('loginUser').value.trim(),
            password: $('loginPass').value
        });
        state.account = res.account;
        await loadData();
        $('loginError').hidden = true;
        enterApp();
    } catch (err) {
        const box = $('loginError');
        box.hidden = false;
        box.textContent = err.message || 'Sign in failed';
        $('loginPass').select();
    } finally {
        submit.disabled = false;
        submit.textContent = 'Sign in';
    }
}

function enterApp() {
    $('loginView').hidden = true;
    $('appView').hidden = false;
    readRoute();
    syncUrl(true);
    updateBranding();
    renderAccount();
    renderSidebar();
    startEvents();
    renderMain();
}

// ---- SSE：配置被其他标签页或外部修改时同步刷新 ----
function closeEvents() {
    if (state.es) {
        state.es.close();
        state.es = null;
    }
}

function startEvents() {
    closeEvents();
    state.es = new EventSource('/api/events');
    state.es.addEventListener('config', async function () {
        if (!state.account) { return; }
        if (Date.now() < state.ignoreConfigUntil) { return; }
        if (state.panel && state.panelDirty) { return; }
        try {
            await loadData();
            updateBranding();
            renderSidebar();
            renderMain();
        } catch (err) { /* 忽略 */ }
    });
}

// ---- 侧栏（移动端）与账户菜单 ----
function openSidebar() {
    $('sidebar').classList.add('is-open');
    $('sidebarScrim').hidden = false;
}
function closeSidebar() {
    $('sidebar').classList.remove('is-open');
    $('sidebarScrim').hidden = true;
}

function wireStatic() {
    $('menuBtn').innerHTML = iconSvg('menu', 18);
    $('loginForm').addEventListener('submit', onLoginSubmit);
    $('menuBtn').addEventListener('click', function () {
        if ($('sidebar').classList.contains('is-open')) { closeSidebar(); } else { openSidebar(); }
    });
    $('sidebarScrim').addEventListener('click', closeSidebar);

    const accountBtn = $('accountBtn');
    accountBtn.innerHTML = '<span id="accountName">Account</span>' + iconSvg('chevron-down', 14);
    accountBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        const drop = $('accountDrop');
        drop.hidden = !drop.hidden;
        accountBtn.setAttribute('aria-expanded', drop.hidden ? 'false' : 'true');
    });
    document.addEventListener('click', function (e) {
        const menu = document.querySelector('.account-menu');
        if (menu && !menu.contains(e.target)) {
            $('accountDrop').hidden = true;
            accountBtn.setAttribute('aria-expanded', 'false');
        }
    });
    $('logoutBtn').addEventListener('click', async function () {
        try { await api('logout', {}); } catch (err) { /* 忽略 */ }
        closeEvents();
        state.account = null;
        state.data = null;
        state.panelDirty = false;
        state.panel = null;
        $('accountDrop').hidden = true;
        history.replaceState({}, '', '/admin');
        await initLoginBranding();
        showLogin();
    });

    // 所有带 data-route 的链接（侧栏、分区行）走无刷新跳转；中键/修饰键保留新标签页打开
    document.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) { return; }
        const link = e.target.closest('a[data-route]');
        if (!link) { return; }
        e.preventDefault();
        closeSidebar();
        go(link.dataset.section, link.dataset.panel || null);
    });

    window.addEventListener('popstate', async function () {
        if (!state.account) { return; }
        const prevUrl = routeUrl(state.section, state.panel);
        if (state.panelDirty) {
            const ok = await confirmLeave();
            if (!ok) {
                history.pushState({ section: state.section, panel: state.panel }, '', prevUrl);
                return;
            }
        }
        state.panelDirty = false;
        readRoute();
        syncUrl(true);
        renderSidebar();
        renderMain();
    });
}

async function boot() {
    wireStatic();
    try {
        const session = await api('session');
        if (session.authenticated) {
            state.account = session.account;
            await loadData();
            enterApp();
            return;
        }
    } catch (err) { /* 未登录 */ }
    await initLoginBranding();
    showLogin();
}

boot();
