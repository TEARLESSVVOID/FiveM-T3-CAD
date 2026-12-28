// 循环卡片模块：无限循环排布、滚轮/拖拽/点击/键盘切换、位置指示
// 用连续浮点位置 pos 表示“当前居中卡片”，8 张卡按最短循环距离围绕中心排布，
// 切换时用 rAF 缓动推进 pos，避免原生滚动在首尾出现断层与留白。
export function initLoop() {
    const roster = document.getElementById('roster');
    const track = document.getElementById('track');
    if (!roster || !track) { return; }

    const cards = Array.prototype.slice.call(track.children);
    const N = cards.length;
    if (!N) { return { destroy: function () {} }; }
    const ac = new AbortController();
    const sig = { signal: ac.signal };

    const dotsBox = document.getElementById('loopDots');
    const indexLabel = document.getElementById('loopIndex');
    const totalLabel = document.getElementById('loopTotal');
    const ambient = document.getElementById('ambient');

    let pos = 0;          // 当前居中位置（浮点，可无限延伸）
    let step = 0;         // 卡片中心间距 = 卡宽 + 间隙
    let anim = null;      // { from, to, start, dur }
    let rafId = 0;
    let activeIndex = -1;
    let drag = null;

    const ease = cubicBezier(0.3, 0.7, 0.4, 1);

    function pad(n) { return (n < 10 ? '0' : '') + n; }

    function cubicBezier(x1, y1, x2, y2) {
        function point(a, b, t) {
            return ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
        }
        return function (t) {
            let lo = 0;
            let hi = 1;
            let u = t;
            for (let i = 0; i < 10; i++) {
                const x = point(x1, x2, u);
                if (Math.abs(x - t) < 1e-4) { break; }
                if (x < t) { lo = u; } else { hi = u; }
                u = (lo + hi) / 2;
            }
            return point(y1, y2, u);
        };
    }

    function measure() {
        const cs = getComputedStyle(roster);
        const cardW = parseFloat(cs.getPropertyValue('--card-w')) || 240;
        const gap = parseFloat(cs.getPropertyValue('--card-gap')) || 32;
        step = cardW + gap;
    }

    // 把索引差折算到 [-N/2, N/2]，得到循环中的最短方位
    function wrap(d) {
        let r = d % N;
        if (r > N / 2) { r -= N; }
        if (r < -N / 2) { r += N; }
        return r;
    }

    function render() {
        cards.forEach(function (card, i) {
            const d = wrap(i - pos);
            const ad = Math.abs(d);
            const scale = 1 - Math.min(ad, 3.2) * 0.05;
            const fade = ad <= 3.2 ? 1 : Math.max(0, 1 - (ad - 3.2) / 0.8);
            card.style.transform = 'translate(-50%, -50%) translate3d(' + (d * step).toFixed(2) + 'px, 0, 0) scale(' + scale.toFixed(3) + ')';
            card.style.opacity = fade.toFixed(3);
            card.style.zIndex = String(Math.round(100 - ad * 10));
            card.style.setProperty('--dim', Math.min(0.72, ad * 0.26).toFixed(3));
            card.style.pointerEvents = ad >= 3.6 ? 'none' : '';
        });
        setActive(Math.round(pos));
    }

    function setActive(index) {
        const idx = ((index % N) + N) % N;
        if (idx === activeIndex) { return; }
        activeIndex = idx;

        cards.forEach(function (card, i) {
            card.classList.toggle('is-center', i === idx);
        });
        if (dotsBox) {
            Array.prototype.forEach.call(dotsBox.children, function (dot, i) {
                dot.classList.toggle('is-active', i === idx);
                if (i === idx) { dot.setAttribute('aria-current', 'true'); }
                else { dot.removeAttribute('aria-current'); }
            });
        }
        if (indexLabel) {
            indexLabel.textContent = pad(idx + 1);
            indexLabel.classList.remove('swap-in');
            void indexLabel.offsetWidth;
            indexLabel.classList.add('swap-in');
        }
        if (ambient) {
            const color = getComputedStyle(cards[idx]).getPropertyValue('--dept-color').trim();
            ambient.style.backgroundColor = color || 'transparent';
        }
    }

    function animateTo(target, dur) {
        cancelAnimationFrame(rafId);
        const from = pos;
        if (Math.abs(target - from) < 0.0005) {
            pos = target;
            anim = null;
            render();
            return;
        }
        anim = { from: from, to: target, start: performance.now(), dur: dur || 520 };
        rafId = requestAnimationFrame(tick);
    }

    function tick(now) {
        if (!anim) { return; }
        const t = Math.min(1, (now - anim.start) / anim.dur);
        pos = anim.from + (anim.to - anim.from) * ease(t);
        render();
        if (t < 1) {
            rafId = requestAnimationFrame(tick);
        } else {
            pos = anim.to;
            anim = null;
            render();
        }
    }

    // 从当前（或动画目标）位置出发，前进/后退 n 张卡
    function stepBy(dir, dur) {
        const base = anim ? anim.to : Math.round(pos);
        animateTo(base + dir, dur);
    }

    function goToIndex(i) {
        const base = anim ? anim.to : Math.round(pos);
        animateTo(base + wrap(i - base));
    }

    function buildDots() {
        if (!dotsBox) { return; }
        dotsBox.innerHTML = '';
        cards.forEach(function (card, i) {
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'loop-dot';
            const name = card.querySelector('.dept-name');
            dot.setAttribute('aria-label', 'Switch to ' + (name ? name.textContent : 'department ' + (i + 1)));
            dot.style.setProperty('--dept-color', card.style.getPropertyValue('--dept-color'));
            dot.addEventListener('click', function () { goToIndex(i); });
            dotsBox.appendChild(dot);
        });
    }

    // 滚轮：累积一点滚动量再翻一张，翻卡后短暂锁定以吞掉触控板惯性
    let wheelAcc = 0;
    let wheelLast = 0;
    let wheelUnlock = 0;

    roster.addEventListener('wheel', function (e) {
        e.preventDefault();
        const now = performance.now();
        if (now < wheelUnlock) { wheelAcc = 0; return; }
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
        const raw = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
        if (now - wheelLast > 180) { wheelAcc = 0; }
        wheelLast = now;
        wheelAcc += raw;
        if (Math.abs(wheelAcc) < 36) { return; }
        const dir = wheelAcc > 0 ? 1 : -1;
        wheelAcc = 0;
        wheelUnlock = now + 340;
        stepBy(dir, 480);
    }, { passive: false, signal: ac.signal });

    function openCard(card) {
        const href = card.getAttribute('href');
        if (!href) { return; }
        window.location.assign(href);
    }

    // 拖拽：按住时跟手位移，松手按末速度惯性滑行并吸附到最近卡片
    // 带修饰键的左键与中键不接管，保留浏览器新标签页打开链接的行为
    roster.addEventListener('pointerdown', function (e) {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) { return; }
        cancelAnimationFrame(rafId);
        anim = null;
        drag = {
            id: e.pointerId,
            x: e.clientX,
            pos: pos,
            card: e.target.closest ? e.target.closest('.dept') : null,
            moved: false,
            lastX: e.clientX,
            lastT: performance.now(),
            vel: 0
        };
        roster.setPointerCapture(e.pointerId);
        roster.classList.add('dragging');
    }, sig);

    roster.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) { return; }
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 5) { drag.moved = true; }
        pos = drag.pos - dx / step;
        render();
        const now = performance.now();
        const dt = now - drag.lastT;
        if (dt > 0) {
            drag.vel = (drag.lastX - e.clientX) / dt / step;
            drag.lastX = e.clientX;
            drag.lastT = now;
        }
    }, sig);

    function endDrag(e) {
        if (!drag || e.pointerId !== drag.id) { return; }
        const d = drag;
        drag = null;
        roster.classList.remove('dragging');
        if (roster.hasPointerCapture(e.pointerId)) { roster.releasePointerCapture(e.pointerId); }

        if (!d.moved) {
            // 点击卡片：非居中卡先转到正中；已居中的卡直接跳转到对应页面；点击空白则回弹
            if (d.card) {
                const i = cards.indexOf(d.card);
                if (i >= 0) {
                    if (i === activeIndex) { openCard(d.card); }
                    else { animateTo(Math.round(d.pos) + wrap(i - d.pos), 560); }
                    return;
                }
            }
            animateTo(Math.round(pos), 420);
            return;
        }
        const projected = pos + d.vel * 190;
        const base = Math.round(d.pos);
        const target = Math.max(base - 2, Math.min(base + 2, Math.round(projected)));
        animateTo(target, 480);
    }

    roster.addEventListener('pointerup', endDrag, sig);
    roster.addEventListener('pointercancel', endDrag, sig);

    // 普通左键点击已由 pointerup 处理，这里只拦掉浏览器默认跳转，避免侧卡被误跳
    track.addEventListener('click', function (e) {
        const card = e.target.closest ? e.target.closest('a.dept') : null;
        if (!card) { return; }
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) { return; }
        if (e.detail > 0) { e.preventDefault(); }
    }, sig);

    // 键盘：卡片可 Tab 聚焦，回车/空格居中或进入对应页面
    track.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') { return; }
        const card = e.target.closest ? e.target.closest('a.dept') : null;
        if (!card) { return; }
        e.preventDefault();
        const i = cards.indexOf(card);
        if (i < 0) { return; }
        if (i === activeIndex) { openCard(card); }
        else { goToIndex(i); }
    }, sig);

    // 键盘：左右方向键翻卡
    document.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepBy(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); stepBy(1); }
    }, sig);

    let resizeT = 0;
    window.addEventListener('resize', function () {
        clearTimeout(resizeT);
        resizeT = setTimeout(function () { measure(); render(); }, 80);
    }, sig);

    if (totalLabel) { totalLabel.textContent = pad(N); }
    measure();
    buildDots();
    render();

    return {
        destroy() {
            cancelAnimationFrame(rafId);
            clearTimeout(resizeT);
            ac.abort();
            roster.classList.remove('dragging');
        }
    };
}
