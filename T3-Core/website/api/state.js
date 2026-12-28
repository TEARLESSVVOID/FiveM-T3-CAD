'use strict';

module.exports = [
    {
        method: 'GET',
        path: '/api/state',
        handler(req, res, ctx) {
            ctx.sendJson(res, 200, ctx.store.get());
        }
    },
    {
        method: 'POST',
        path: '/api/state',
        handler(req, res, ctx) {
            ctx.readBody(req).then(function (body) {
                const token = req.headers['x-t3-token'];
                if (token !== ctx.config.syncToken && !ctx.admin.verifyKey(token)) {
                    return ctx.sendJson(res, 401, { error: 'unauthorized' });
                }
                let data;
                try {
                    data = JSON.parse(body);
                } catch (err) {
                    return ctx.sendJson(res, 400, { error: 'bad json' });
                }
                const saved = ctx.store.set(data);
                if (!saved) { return ctx.sendJson(res, 400, { error: 'bad payload' }); }
                ctx.sse.broadcast(saved);
                ctx.sendJson(res, 200, saved);
            }).catch(function () { /* 请求中断，无需响应 */ });
        }
    }
];
