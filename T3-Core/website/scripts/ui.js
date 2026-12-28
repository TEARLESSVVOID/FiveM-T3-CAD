// 页面文字更新：全部短句、无感叹号
export function applyCommunity(cfg) {
    const community = cfg.community || {};
    document.getElementById('communityName').textContent = community.name || '';
    document.getElementById('communityTagline').textContent = community.tagline || '';
    document.title = community.name ? community.name + ' CAD' : 'T3 CAD';
    document.getElementById('connectBtn').href = cfg.connectUrl || '#';
}

export function applyState(state) {
    const players = Array.isArray(state.players) ? state.players : [];
    const online = !!(state.server && state.server.online);
    const name = (state.server && state.server.name) || '';

    document.getElementById('onlineCount').textContent = players.length + ' online';

    const serverName = document.getElementById('serverName');
    serverName.textContent = name;

    const detail = document.getElementById('statusDetail');
    if (online) {
        detail.textContent = players.length + ' players connected' + (name ? ' — ' + name : '');
    } else {
        detail.textContent = 'Server offline';
    }
}

export function setSyncState(mode) {
    const wrap = document.getElementById('syncState');
    const label = document.getElementById('syncLabel');
    wrap.classList.toggle('on', mode === 'live' || mode === 'sync');
    label.textContent = mode === 'live' ? 'Live' : mode === 'sync' ? 'Synced' : mode === 'lost' ? 'Reconnecting' : 'Connecting';
}
