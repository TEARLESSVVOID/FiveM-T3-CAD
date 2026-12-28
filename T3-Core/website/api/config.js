'use strict';

module.exports = [
    {
        method: 'GET',
        path: '/api/config',
        handler(req, res, ctx) {
            ctx.sendJson(res, 200, ctx.publicConfig());
        }
    },
    {
        // 管理员页面保存门户配置：token 校验后写回 config/website.json 并实时推送到所有页面
        method: 'POST',
        path: '/api/config',
        handler(req, res, ctx) {
            if (req.headers['x-t3-token'] !== ctx.config.syncToken) {
                return ctx.sendJson(res, 401, { error: 'unauthorized' });
            }
            ctx.readBody(req).then(function (body) {
                let patch;
                try {
                    patch = JSON.parse(body);
                } catch (err) {
                    return ctx.sendJson(res, 400, { error: 'bad json' });
                }
                if (!patch || typeof patch !== 'object') {
                    return ctx.sendJson(res, 400, { error: 'bad payload' });
                }
                const saved = ctx.saveConfig(patch);
                ctx.sse.broadcastConfig(saved);
                ctx.sendJson(res, 200, saved);
            }).catch(function () { /* 请求中断，无需响应 */ });
        }
    }
];
