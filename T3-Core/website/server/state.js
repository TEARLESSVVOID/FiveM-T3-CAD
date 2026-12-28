'use strict';

// 服务器内存状态，游戏侧通过 POST /api/state 覆盖
let current = {
    server: { online: false },
    players: [],
    updatedAt: null
};

module.exports = {
    get() {
        return current;
    },

    set(data) {
        if (!data || typeof data !== 'object') { return null; }
        if (!Array.isArray(data.players)) { data.players = []; }
        if (!data.server || typeof data.server !== 'object') { data.server = { online: true }; }
        data.updatedAt = Date.now();
        current = data;
        return current;
    }
};
