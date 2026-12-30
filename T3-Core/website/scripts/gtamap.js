// 极简 GTA V 卫星瓦片地图（自研，零第三方依赖）
// - 投影：标准 Web Mercator (EPSG:3857)，与本地瓦片金字塔（tools/minimap/build-tiles.js 生成）一致
// - 能力：拖拽平移、滚轮/按钮缩放（支持小数级平滑缩放）、经纬度标记、点击回调
// - 用法：createTileMap(container, { tileUrl, center:{lat,lng}, zoom, minZoom, maxZoom, maxNativeZoom })
//   tileUrl 模板变量：{z} 瓦片层级、{x} 列、{y} 行
// - 无缝缩放：旧层级的瓦片在换层后先垫底显示（重新定位到当前坐标系），
//   新层级瓦片加载完成并覆盖后才移除——放大再缩小不会出现黑边
// - 渲染节流：拖拽/滚轮合并到 requestAnimationFrame，每帧最多重排一次

const SIZE = 256;
const MAX_LAT = 85.05112878;
const STALE_MAX_MS = 2500;  // 垫底瓦片最长保留时间
const STALE_MAX_COUNT = 64; // 垫底瓦片数量上限

export function createTileMap(container, options) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el) { throw new Error('createTileMap: container not found'); }

    const opt = Object.assign({
        tileUrl: '',
        center: { lat: 0, lng: 0 },
        zoom: 4,
        minZoom: 2,
        maxZoom: 6,
        minNativeZoom: 0,
        maxNativeZoom: 5,
        tileBounds: null,
        attribution: ''
    }, options || {});

    const view = { lat: opt.center.lat, lng: opt.center.lng, zoom: opt.zoom };

    el.classList.add('gtamap');
    const layer = document.createElement('div');
    layer.className = 'gtamap-layer';
    const markers = document.createElement('div');
    markers.className = 'gtamap-markers';
    el.appendChild(layer);
    el.appendChild(markers);

    const live = new Map();     // key -> tile（当前视野需要的瓦片）
    const stale = [];           // 垫底瓦片：上一层级已加载的内容，新层加载完成前补位
    const pins = [];
    let onStageClick = null;
    let tileZoom = 0;

    function clampLat(lat) { return Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)); }

    function project(lat, lng, zoom) {
        const world = SIZE * Math.pow(2, zoom);
        const x = (lng + 180) / 360 * world;
        const s = Math.sin(clampLat(lat) * Math.PI / 180);
        const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world;
        return { x: x, y: y };
    }

    function unproject(x, y, zoom) {
        const world = SIZE * Math.pow(2, zoom);
        const lng = x / world * 360 - 180;
        const n = Math.PI - 2 * Math.PI * y / world;
        const lat = Math.atan(Math.sinh(n)) * 180 / Math.PI;
        return { lat: lat, lng: lng };
    }

    function origin(zoom) {
        const c = project(view.lat, view.lng, zoom);
        return { x: c.x - el.clientWidth / 2, y: c.y - el.clientHeight / 2 };
    }

    function makeTile(z, tx, ty) {
        const img = document.createElement('img');
        img.className = 'gtamap-tile';
        img.decoding = 'async';
        img.addEventListener('load', function () {
            img.classList.add('is-loaded');
            cleanupStale();
        });
        img.addEventListener('error', function () { img.classList.add('is-error'); });
        img.src = opt.tileUrl.replace('{z}', z).replace('{x}', tx).replace('{y}', ty);
        layer.appendChild(img);
        return { img: img, z: z, x: tx, y: ty, staleAt: 0 };
    }

    // 垫底瓦片重定位：按其自身层级换算到当前视图坐标系，保持相互无缝
    function placeTile(tile, o) {
        const s = SIZE * Math.pow(2, view.zoom - tile.z);
        tile.img.style.width = s + 'px';
        tile.img.style.height = s + 'px';
        tile.img.style.left = (tile.x * s - o.x) + 'px';
        tile.img.style.top = (tile.y * s - o.y) + 'px';
    }

    function tileWorldRect(tile) {
        const n = Math.pow(2, tile.z);
        return { x0: tile.x / n, y0: tile.y / n, x1: (tile.x + 1) / n, y1: (tile.y + 1) / n };
    }

    function rectHit(a, b) {
        return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    }

    // 清理垫底瓦片：已被当前层级已加载瓦片覆盖、超时、超量或加载失败的移除
    function cleanupStale() {
        if (!stale.length) { return; }
        const now = Date.now();
        const loaded = [];
        live.forEach(function (t) {
            if (t.z === tileZoom && t.img.complete && t.img.naturalWidth > 0) { loaded.push(t); }
        });
        for (let i = stale.length - 1; i >= 0; i--) {
            const t = stale[i];
            const drop = (now - t.staleAt > STALE_MAX_MS) ||
                         (t.img.complete && t.img.naturalWidth === 0) ||
                         loaded.some(function (l) { return rectHit(tileWorldRect(l), tileWorldRect(t)); });
            if (drop) { t.img.remove(); stale.splice(i, 1); }
        }
        while (stale.length > STALE_MAX_COUNT) {
            stale.shift().img.remove();
        }
    }

    function demoteAll() {
        // 当前层级的所有瓦片整体降级为垫底（换层/大幅缩放时调用）
        live.forEach(function (t) {
            if (t.staleAt) { return; }
            t.staleAt = Date.now();
            stale.push(t);
        });
        live.clear();
    }

    function render() {
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (!w || !h) { return; }

        const nextZoom = Math.min(opt.maxNativeZoom, Math.max(opt.minNativeZoom || 0, Math.floor(view.zoom)));
        if (nextZoom !== tileZoom) { demoteAll(); tileZoom = nextZoom; }
        const ts = SIZE * Math.pow(2, view.zoom - tileZoom);
        const o = origin(view.zoom);
        const count = Math.pow(2, tileZoom);
        const bounds = opt.tileBounds && opt.tileBounds[tileZoom];

        const firstX = Math.floor(o.x / ts);
        const lastX = Math.floor((o.x + w) / ts);
        const firstY = Math.floor(o.y / ts);
        const lastY = Math.floor((o.y + h) / ts);
        const wanted = new Set();

        for (let tx = firstX; tx <= lastX; tx++) {
            for (let ty = firstY; ty <= lastY; ty++) {
                if (tx < 0 || ty < 0 || tx >= count || ty >= count) { continue; }
                if (bounds && (tx < bounds[0] || tx > bounds[1] || ty < bounds[2] || ty > bounds[3])) { continue; }
                const key = tileZoom + '/' + tx + '/' + ty;
                wanted.add(key);
                let t = live.get(key);
                if (!t) {
                    t = makeTile(tileZoom, tx, ty);
                    live.set(key, t);
                }
                placeTile(t, o);
            }
        }

        // 移出视野的当前层瓦片 → 垫底保留（平移/缩放过程中新瓦片未就绪前补位）
        live.forEach(function (t, key) {
            if (!wanted.has(key)) {
                live.delete(key);
                t.staleAt = Date.now();
                stale.push(t);
            }
        });

        // 垫底瓦片跟随当前视图重定位（保持无缝），视口外的直接移除
        for (let i = stale.length - 1; i >= 0; i--) {
            const t = stale[i];
            placeTile(t, o);
            const s = SIZE * Math.pow(2, view.zoom - t.z);
            const left = t.x * s - o.x;
            const top = t.y * s - o.y;
            if (left > w || top > h || left + s < 0 || top + s < 0) {
                t.img.remove();
                stale.splice(i, 1);
            }
        }
        cleanupStale();

        pins.forEach(function (pin) {
            const p = project(pin.lat, pin.lng, view.zoom);
            pin.node.style.left = (p.x - o.x) + 'px';
            pin.node.style.top = (p.y - o.y) + 'px';
        });
    }

    /* 渲染节流：一帧最多一次 */
    let rafPending = false;
    function scheduleRender() {
        if (rafPending) { return; }
        rafPending = true;
        requestAnimationFrame(function () {
            rafPending = false;
            render();
        });
    }

    function setView(lat, lng, zoom) {
        if (typeof lat === 'number') { view.lat = clampLat(lat); }
        if (typeof lng === 'number') { view.lng = lng; }
        if (typeof zoom === 'number') { view.zoom = Math.max(opt.minZoom, Math.min(opt.maxZoom, zoom)); }
        render();
    }

    // 屏幕坐标（容器内 px）→ 经纬度，供右键取点/量测使用
    function screenToLatLng(clientX, clientY) {
        const rect = el.getBoundingClientRect();
        const o = origin(view.zoom);
        return unproject(o.x + (clientX - rect.left), o.y + (clientY - rect.top), view.zoom);
    }

    // 以像素平移视图（键盘方向键快移用）
    function panBy(dxPx, dyPx) {
        const o = origin(view.zoom);
        const c = unproject(o.x + el.clientWidth / 2 + dxPx, o.y + el.clientHeight / 2 + dyPx, view.zoom);
        view.lat = clampLat(c.lat);
        view.lng = c.lng;
        scheduleRender();
    }

    // 以容器内某点（cx,cy）为锚点缩放，保持该点经纬度不动
    function zoomBy(delta, cx, cy) {
        const w = el.clientWidth;
        const h = el.clientHeight;
        const pointX = (typeof cx === 'number') ? cx : w / 2;
        const pointY = (typeof cy === 'number') ? cy : h / 2;
        const before = origin(view.zoom);
        const anchor = unproject(before.x + pointX, before.y + pointY, view.zoom);

        const next = Math.max(opt.minZoom, Math.min(opt.maxZoom, view.zoom + delta));
        if (next === view.zoom) { return; }
        view.zoom = next;

        const after = project(anchor.lat, anchor.lng, view.zoom);
        const centerX = after.x - pointX + w / 2;
        const centerY = after.y - pointY + h / 2;
        const c = unproject(centerX, centerY, view.zoom);
        view.lat = clampLat(c.lat);
        view.lng = c.lng;
        scheduleRender();
    }

    function addMarker(marker) {
        const node = document.createElement('div');
        node.className = 'gtamap-marker' + (marker.className ? ' ' + marker.className : '');
        node.innerHTML = marker.html || '';
        if (marker.title) { node.title = marker.title; }
        if (marker.onClick) { node.addEventListener('click', function (ev) { ev.stopPropagation(); marker.onClick(marker); }); }
        markers.appendChild(node);
        const pin = { lat: marker.lat, lng: marker.lng, node: node, data: marker.data };
        pins.push(pin);
        scheduleRender();
        return pin;
    }

    // 按 addMarker 返回的引用移除单个标记
    function removeMarker(pin) {
        const i = pins.indexOf(pin);
        if (i < 0) { return; }
        pins.splice(i, 1);
        pin.node.remove();
        scheduleRender();
    }

    // 清空全部标记（真实单位数据整体刷新前调用）
    function clearMarkers() {
        pins.forEach(function (pin) { pin.node.remove(); });
        pins.length = 0;
        scheduleRender();
    }

    /* ---------- 交互 ---------- */
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;

    el.addEventListener('pointerdown', function (ev) {
        if (ev.button !== 0) { return; }
        // 容器内的静态控件（如缩放按钮）不参与拖拽，避免指针捕获吞掉其点击
        if (ev.target.closest && ev.target.closest('[data-map-static]')) { return; }
        dragging = true;
        moved = false;
        lastX = ev.clientX;
        lastY = ev.clientY;
        el.classList.add('is-grabbing');
        el.setPointerCapture(ev.pointerId);
    });

    el.addEventListener('pointermove', function (ev) {
        if (!dragging) { return; }
        const dx = ev.clientX - lastX;
        const dy = ev.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 2) { moved = true; }
        lastX = ev.clientX;
        lastY = ev.clientY;
        const c = project(view.lat, view.lng, view.zoom);
        const ll = unproject(c.x - dx, c.y - dy, view.zoom);
        view.lat = clampLat(ll.lat);
        view.lng = ll.lng;
        scheduleRender();
    });

    function endDrag(ev) {
        if (!dragging) { return; }
        dragging = false;
        el.classList.remove('is-grabbing');
        if (ev) { try { el.releasePointerCapture(ev.pointerId); } catch (err) { /* 忽略 */ } }
    }

    el.addEventListener('pointerup', function (ev) {
        const wasClick = dragging && !moved;
        endDrag(ev);
        if (wasClick && onStageClick) { onStageClick(); }
    });
    el.addEventListener('pointercancel', endDrag);
    el.addEventListener('pointerleave', function (ev) { if (dragging) { endDrag(ev); } });

    el.addEventListener('wheel', function (ev) {
        ev.preventDefault();
        const rect = el.getBoundingClientRect();
        zoomBy(-ev.deltaY * 0.0022, ev.clientX - rect.left, ev.clientY - rect.top);
    }, { passive: false });

    // 双击快速放大一级（锚点为双击位置）
    el.addEventListener('dblclick', function (ev) {
        ev.preventDefault();
        const rect = el.getBoundingClientRect();
        zoomBy(1, ev.clientX - rect.left, ev.clientY - rect.top);
    });

    function resize() { scheduleRender(); }

    function destroy() {
        live.forEach(function (t) { t.img.remove(); });
        live.clear();
        stale.forEach(function (t) { t.img.remove(); });
        stale.length = 0;
        pins.length = 0;
        layer.remove();
        markers.remove();
    }

    window.addEventListener('resize', resize);
    render();

    return {
        element: el,
        view: view,
        render: render,
        resize: resize,
        setView: setView,
        zoomBy: zoomBy,
        screenToLatLng: screenToLatLng,
        panBy: panBy,
        addMarker: addMarker,
        removeMarker: removeMarker,
        clearMarkers: clearMarkers,
        onStageClick: function (fn) { onStageClick = fn; },
        destroy: destroy
    };
}
