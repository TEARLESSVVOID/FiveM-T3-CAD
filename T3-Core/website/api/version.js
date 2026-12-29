'use strict';

// 公开版本检查接口：服务端并发探测 GitHub API 与国内可达的 CDN 镜像后返回结果，
// 浏览器只需访问本机服务，不受 api.github.com / raw.githubusercontent.com 连通性影响。
module.exports = [
    {
        method: 'GET',
        path: '/api/version',
        handler(req, res, ctx) {
            const force = /[?&]refresh=1(&|$)/.test(String(req.url || ''));
            ctx.versionCheck(force).then(function (info) {
                ctx.sendJson(res, 200, info);
            }).catch(function (err) {
                ctx.sendJson(res, 200, {
                    current: ctx.localVersion,
                    latest: null,
                    hasUpdate: false,
                    error: String((err && err.message) || 'Version check failed'),
                    checkedAt: new Date().toISOString()
                });
            });
        }
    }
];
