'use strict';

// 网站内嵌地址：暂时留空，后续填入网址后会自动显示并加载到平板屏幕
const EMBED_URL = '';

const monitor = document.getElementById('monitor');
const screen = document.getElementById('screen');

let tabletVisible = false;

function nuiFetch(handler, payload = {}) {
    if (typeof GetParentResourceName !== 'function') return;
    fetch(`https://${GetParentResourceName()}/${handler}`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload),
    }).catch(() => {});
}

function ensureEmbed() {
    if (!EMBED_URL) return;
    if (!screen.getAttribute('src')) {
        screen.src = EMBED_URL;
    }
    monitor.classList.add('has-embed');
}

function showTablet() {
    ensureEmbed();
    monitor.style.display = 'block';
    tabletVisible = true;
}

function hideTablet() {
    monitor.style.display = 'none';

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
    }

    tabletVisible = false;
}

window.addEventListener('message', function (event) {
    const type = event.data && event.data.type;
    if (type === 'DISPLAY_TABLET') {
        showTablet();
    } else if (type === 'HIDE_TABLET') {
        hideTablet();
    }
});

document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && tabletVisible) {
        hideTablet();
        nuiFetch('closeTablet');
    }
});
