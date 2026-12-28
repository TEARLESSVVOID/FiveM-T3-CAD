'use strict';

// SSE 客户端管理与推送
const clients = new Set();

module.exports = {
    handle(req, res, getSnapshot, getConfig) {
        res.writeHead(200, {
            'Content-Type':  'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection':    'keep-alive'
        });
        res.write('retry: 3000\n\n');
        res.write('data: ' + JSON.stringify(getSnapshot()) + '\n\n');
        if (getConfig) {
            res.write('event: config\ndata: ' + JSON.stringify(getConfig()) + '\n\n');
        }
        clients.add(res);
        req.on('close', function () { clients.delete(res); });
    },

    broadcast(data) {
        const payload = 'data: ' + JSON.stringify(data) + '\n\n';
        clients.forEach(function (res) { res.write(payload); });
    },

    // 配置变更事件：管理员页面保存后推送给所有已打开的门户页
    broadcastConfig(cfg) {
        const payload = 'event: config\ndata: ' + JSON.stringify(cfg) + '\n\n';
        clients.forEach(function (res) { res.write(payload); });
    },

    startHeartbeat() {
        // 心跳防止连接被中间层断开
        setInterval(function () {
            clients.forEach(function (res) { res.write(': ping\n\n'); });
        }, 25000);
    },

    closeAll() {
        clients.forEach(function (res) { res.end(); });
        clients.clear();
    }
};
