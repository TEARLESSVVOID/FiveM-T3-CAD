'use strict';

// SSE 客户端管理与推送
const clients = new Set();

function removeClient(res) {
    clients.delete(res);
}

// 安全写入：对每个客户端单独容错，写入失败的连接立即移除
function writeAll(payload) {
    const dead = [];
    clients.forEach(function (res) {
        try {
            res.write(payload);
        } catch (err) {
            dead.push(res);
        }
    });
    dead.forEach(removeClient);
}

// 通用命名事件广播：config 与 admin-data 复用
function broadcastEvent(name, data) {
    writeAll('event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n');
}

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
        // 客户端断开或连接异常时立即清理，避免死连接堆积
        res.on('error', function () { removeClient(res); });
        res.on('close', function () { removeClient(res); });
        req.on('close', function () { removeClient(res); });
    },

    // 状态推送：纯 data 包，走客户端 onmessage
    broadcast(data) {
        writeAll('data: ' + JSON.stringify(data) + '\n\n');
    },

    broadcastEvent: broadcastEvent,

    // 配置变更事件：管理员页面保存后推送给所有已打开的门户页
    broadcastConfig(cfg) {
        broadcastEvent('config', cfg);
    },

    startHeartbeat() {
        // 心跳防止连接被中间层断开，顺带清掉写失败的死连接
        setInterval(function () {
            writeAll(': ping\n\n');
        }, 25000);
    },

    closeAll() {
        clients.forEach(function (res) { res.end(); });
        clients.clear();
    }
};
