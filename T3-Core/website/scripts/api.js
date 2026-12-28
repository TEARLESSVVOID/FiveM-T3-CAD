// 后端 API 访问与 SSE 实时订阅
export async function fetchConfig() {
    const r = await fetch('/api/config');
    return r.json();
}

export async function fetchState() {
    const r = await fetch('/api/state');
    return r.json();
}

export function connectEvents(handlers) {
    const es = new EventSource('/api/events');
    es.onopen = function () { if (handlers.onOpen) { handlers.onOpen(); } };
    es.onerror = function () { if (handlers.onError) { handlers.onError(); } };
    es.onmessage = function (e) {
        try {
            handlers.onState(JSON.parse(e.data));
        } catch (err) { /* 忽略坏包 */ }
    };
    // 管理员保存门户配置后推送的 config 事件
    es.addEventListener('config', function (e) {
        try {
            if (handlers.onConfig) { handlers.onConfig(JSON.parse(e.data)); }
        } catch (err) { /* 忽略坏包 */ }
    });
    return es;
}
