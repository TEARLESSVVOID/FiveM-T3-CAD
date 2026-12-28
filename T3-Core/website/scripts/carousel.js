// 轮播：按钮由卡片网格取代后仅保留拖拽与滚轮横滚
export function initRoster() {
    const roster = document.querySelector('.roster');
    if (!roster) { return; }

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
}
