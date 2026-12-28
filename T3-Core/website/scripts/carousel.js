// 轮播：按钮、滑块、拖拽与键盘横滚
export function initRoster() {
    const roster = document.querySelector('.roster');
    const track = document.getElementById('track');
    const prevBtn = document.getElementById('prevBtn');
    const nextBtn = document.getElementById('nextBtn');
    const slider = document.getElementById('slider');
    if (!roster || !track) { return; }

    const maxScroll = function () {
        return Math.max(0, track.scrollWidth - roster.clientWidth);
    };

    const syncSlider = function () {
        const max = maxScroll();
        slider.value = max === 0 ? 0 : Math.round(roster.scrollLeft / max * 1000);
        slider.disabled = max === 0;
        prevBtn.disabled = roster.scrollLeft <= 0;
        nextBtn.disabled = roster.scrollLeft >= max;
    };

    roster.addEventListener('scroll', syncSlider, { passive: true });
    window.addEventListener('resize', syncSlider);

    const step = function () {
        const card = track.querySelector('.dept');
        return card ? card.offsetWidth + 12 : 184;
    };

    prevBtn.addEventListener('click', function () {
        roster.scrollBy({ left: -step(), behavior: 'smooth' });
    });

    nextBtn.addEventListener('click', function () {
        roster.scrollBy({ left: step(), behavior: 'smooth' });
    });

    slider.addEventListener('input', function () {
        roster.scrollLeft = Math.round(slider.value / 1000 * maxScroll());
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { prevBtn.click(); }
        if (e.key === 'ArrowRight') { nextBtn.click(); }
    });

    let down = false;
    let startX = 0;
    let startLeft = 0;

    roster.addEventListener('mousedown', function (e) {
        if (e.target.closest('.dept')) { return; }
        down = true;
        startX = e.pageX;
        startLeft = roster.scrollLeft;
        roster.classList.add('dragging');
    });

    window.addEventListener('mousemove', function (e) {
        if (!down) { return; }
        roster.scrollLeft = startLeft - (e.pageX - startX);
    });

    window.addEventListener('mouseup', function () {
        down = false;
        roster.classList.remove('dragging');
    });

    syncSlider();
}
