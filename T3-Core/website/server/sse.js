'use strict';

// SSE 客户端管理与推送
const clients = new Set();

module.exports = {
    handle(req, res, getSnapshot) {
        res.writeHead(200, {
            'Content-Type':  'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection':    'keep-alive'
        });
        res.write('retry: 3000\n\n');
        res.write('data: ' + JSON.stringify(getSnapshot()) + '\n\n');
        clients.add(res);
        req.on('close', function () { clients.delete(res); });
    },

    broadcast(data) {
        const payload = 'data: ' + JSON.stringify(data) + '\n\n';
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
