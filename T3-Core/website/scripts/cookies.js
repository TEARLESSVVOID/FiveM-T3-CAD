// 统一 Cookie 存取与使用征询
// 分级：必需（登录会话，服务端 HttpOnly 下发，始终允许）
//       偏好（界面记忆类，仅在用户同意后写入，cookie 名统一 t3_ 前缀）
const CONSENT_KEY = 't3_consent';
const CONSENT_DAYS = 365;

export function getCookie(name) {
    const parts = document.cookie ? document.cookie.split(';') : [];
    for (let i = 0; i < parts.length; i++) {
        const idx = parts[i].indexOf('=');
        if (idx < 0) { continue; }
        if (parts[i].slice(0, idx).trim() === name) {
            try { return decodeURIComponent(parts[i].slice(idx + 1).trim()); }
            catch (err) { return parts[i].slice(idx + 1).trim(); }
        }
    }
    return null;
}

// days 省略时会话级 Cookie（关闭浏览器即失效）
export function setCookie(name, value, days) {
    let str = name + '=' + encodeURIComponent(value) + '; Path=/; SameSite=Lax';
    if (days) {
        const expires = new Date(Date.now() + days * 86400000);
        str += '; Expires=' + expires.toUTCString();
    }
    document.cookie = str;
}

export function deleteCookie(name) {
    document.cookie = name + '=; Path=/; SameSite=Lax; Max-Age=0';
}

// 偏好类 Cookie 写入的唯一入口：未征得同意一律丢弃
export function setPreference(name, value, days) {
    if (!hasConsent()) { return; }
    setCookie(name, value, days);
}

export function getPreference(name) {
    return hasConsent() ? getCookie(name) : null;
}

export function hasConsent() {
    return getCookie(CONSENT_KEY) === 'granted';
}

// 征询横幅：三页（门户/部门/后台）共用，首次访问出现，选择后一年内不再打扰
export function initConsent() {
    if (getCookie(CONSENT_KEY) || document.getElementById('consentBanner')) { return; }
    const banner = document.createElement('div');
    banner.id = 'consentBanner';
    banner.className = 'consent-banner';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Cookie consent');

    const text = document.createElement('p');
    text.className = 'consent-text';
    text.textContent = 'This site uses cookies: a required session cookie keeps you signed in, and optional preference cookies remember your interface choices. Nothing is used for tracking.';
    banner.appendChild(text);

    const actions = document.createElement('div');
    actions.className = 'consent-actions';
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.className = 'consent-btn consent-btn-primary';
    accept.textContent = 'Accept all';
    const essential = document.createElement('button');
    essential.type = 'button';
    essential.className = 'consent-btn consent-btn-ghost';
    essential.textContent = 'Essential only';
    actions.appendChild(accept);
    actions.appendChild(essential);
    banner.appendChild(actions);

    accept.addEventListener('click', function () {
        setCookie(CONSENT_KEY, 'granted', CONSENT_DAYS);
        banner.remove();
        document.dispatchEvent(new CustomEvent('t3:consent'));
    });
    essential.addEventListener('click', function () {
        setCookie(CONSENT_KEY, 'essential', CONSENT_DAYS);
        // 拒绝偏好时清掉历史偏好 Cookie
        document.cookie.split(';').forEach(function (part) {
            const name = part.split('=')[0].trim();
            if (name && name !== CONSENT_KEY && name.indexOf('t3_') === 0) { deleteCookie(name); }
        });
        banner.remove();
    });

    document.body.appendChild(banner);
}
