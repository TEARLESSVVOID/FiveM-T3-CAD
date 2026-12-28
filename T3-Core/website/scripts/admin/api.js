// 管理后台接口调用：统一走 /api/admin/*
export async function api(action, payload) {
    const opts = {
        method: payload === undefined ? 'GET' : 'POST',
        credentials: 'same-origin',
        headers: {}
    };
    if (payload !== undefined) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(payload);
    }
    const res = await fetch('/api/admin/' + action, opts);
    let data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (!res.ok) {
        const err = new Error((data && data.error) || ('Request failed (' + res.status + ')'));
        err.status = res.status;
        throw err;
    }
    return data;
}
