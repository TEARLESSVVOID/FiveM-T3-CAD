// 加载屏幕模块（独立目录 loader/，与门户逻辑解耦）
// 分阶段策略：
//   阶段一 core   —— 等 DOM + 核心字体（首帧文字/布局所需的 CSS 与 woff2），期间展示加载画面
//   阶段二 assets —— requestIdleCallback 空闲间隙异步预取非关键资源（卡片人物图）
//   完成后平滑淡出加载层，恢复被裁剪的第二阶段元素
(function () {
    'use strict';

    var MIN_SHOW_MS = 600;      // 最短展示时长，避免闪一帧就消失
    var FADE_MS = 650;          // 与 loader.css 的过渡时长一致

    function pad(n) { return (n < 10 ? '0' : '') + n; }

    function boot() {
        var screen = document.querySelector('.loader-screen');
        if (!screen) { return; }
        // 标记脚本已接管，停用 CSS 兜底自动消失动画
        screen.classList.add('is-active');
        var fill = screen.querySelector('.loader-fill');
        var count = screen.querySelector('.loader-count');
        document.body.classList.add('booting');

        var startedAt = performance.now();
        var assetsStarted = false;
        var total = document.querySelectorAll('.dept-art img').length;
        var done = 0;

        function setBar(ratio) {
            if (fill) { fill.style.transform = 'scaleX(' + ratio.toFixed(3) + ')'; }
        }

        function setCount(n) {
            if (count && total) { count.textContent = pad(n) + ' / ' + pad(total); }
        }

        function idle(cb) {
            if (window.requestIdleCallback) { window.requestIdleCallback(cb, { timeout: 600 }); }
            else { setTimeout(cb, 80); }
        }

        function loadImage(src) {
            return new Promise(function (resolve) {
                var img = new Image();
                img.onload = img.onerror = function () { resolve(); };
                img.src = src;
            });
        }

        // 第二阶段：空闲时预取全部卡片人物图，让 <img> 命中缓存即时显示
        function loadAssets() {
            if (assetsStarted) { return; }
            assetsStarted = true;
            var srcs = [];
            document.querySelectorAll('.dept-art img').forEach(function (img) {
                if (img.currentSrc || img.src) { srcs.push(img.currentSrc || img.src); }
            });
            total = srcs.length;
            if (!total) { return finish(); }
            setBar(0.2);
            setCount(0);
            srcs.forEach(function (src) {
                loadImage(src).then(function () {
                    done += 1;
                    setBar(0.2 + 0.8 * done / total);
                    setCount(done);
                    if (done === total) { finish(); }
                });
            });
            // 兜底：图片慢速也不阻塞界面超过 4s
            setTimeout(finish, 4000);
        }

        function finish() {
            if (finish.done) { return; }
            finish.done = true;
            var wait = Math.max(0, MIN_SHOW_MS - (performance.now() - startedAt));
            setTimeout(function () {
                setBar(1);
                setCount(total);
                screen.classList.add('is-done');
                document.body.classList.remove('booting');
                setTimeout(function () { screen.remove(); }, FADE_MS);
            }, wait);
        }

        // 阶段一：boot 已在 DOMContentLoaded 之后调用，此时核心 UI 结构就位；
        // 只需等核心字体就绪（block 模式下字体未到不渲染文字，fonts.ready 返回
        // 即代表首屏文字以正确字体渲染，布局不再跳动）
        setBar(0.06);
        setCount(0);
        var fontsReady = document.fonts && document.fonts.ready
            ? Promise.all([
                document.fonts.load('600 26px "Barlow Condensed"'),
                document.fonts.load('400 14px "IBM Plex Sans"'),
                document.fonts.load('500 12px "IBM Plex Mono"')
            ]).catch(function () {})
            : Promise.resolve();

        fontsReady.then(function () {
            setBar(0.2);
            // 进入空闲间隙后开始第二阶段
            idle(loadAssets);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
