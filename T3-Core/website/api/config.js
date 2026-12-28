'use strict';

module.exports = [
    {
        method: 'GET',
        path: '/api/config',
        handler(req, res, ctx) {
            ctx.sendJson(res, 200, {
                community: ctx.config.community,
                connectUrl: ctx.config.connectUrl
            });
        }
    }
];
