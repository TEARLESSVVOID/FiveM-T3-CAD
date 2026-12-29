// 表单与通用交互控件：读取表单、可增删列表编辑器、音效合成、确认弹窗
import { iconSvg } from './icons.js';

export function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (text !== undefined && text !== null) { node.textContent = text; }
    return node;
}

export function btn(label, cls, iconName) {
    const b = el('button', 'btn ' + (cls || ''));
    b.type = 'button';
    b.innerHTML = (iconName ? iconSvg(iconName, 14) : '') + (label ? '<span>' + label + '</span>' : '');
    return b;
}

export function input(opts) {
    const o = opts || {};
    const node = document.createElement('input');
    node.className = 'input';
    node.type = o.type || 'text';
    if (o.name) { node.dataset.name = o.name; }
    if (o.tags) { node.dataset.type = 'tags'; }
    if (o.value !== undefined && o.value !== null) { node.value = o.value; }
    if (o.placeholder) { node.placeholder = o.placeholder; }
    if (o.min !== undefined) { node.min = o.min; }
    if (o.max !== undefined) { node.max = o.max; }
    if (o.step !== undefined) { node.step = o.step; }
    if (o.autocomplete) { node.autocomplete = o.autocomplete; }
    return node;
}

export function textarea(name, value, opts) {
    const o = opts || {};
    const node = document.createElement('textarea');
    node.className = 'input textarea';
    node.dataset.name = name;
    node.value = value || '';
    if (o.placeholder) { node.placeholder = o.placeholder; }
    node.rows = o.rows || 3;
    return node;
}

export function select(name, value, options) {
    const node = document.createElement('select');
    node.className = 'input select';
    node.dataset.name = name;
    (options || []).forEach(function (opt) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        if (String(opt.value) === String(value)) { o.selected = true; }
        node.appendChild(o);
    });
    return node;
}

export function check(name, labelText, checked) {
    const wrap = el('label', 'check-row');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.name = name;
    box.checked = !!checked;
    const track = el('span', 'switch');
    const text = el('span', 'check-text', labelText);
    wrap.appendChild(box);
    wrap.appendChild(track);
    wrap.appendChild(text);
    return wrap;
}

export function colorField(name, value) {
    const wrap = el('div', 'color-field');
    const valid = /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? String(value) : '#8b929c';
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'color-swatch';
    picker.value = valid;
    const text = input({ name: name, value: valid, placeholder: '#8b929c' });
    text.classList.add('color-hex');
    picker.addEventListener('input', function () { text.value = picker.value; });
    text.addEventListener('input', function () {
        if (/^#[0-9a-fA-F]{6}$/.test(text.value.trim())) { picker.value = text.value.trim(); }
    });
    wrap.appendChild(picker);
    wrap.appendChild(text);
    return wrap;
}

export function rangeField(name, value, opts) {
    const o = opts || {};
    const wrap = el('div', 'range-field');
    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'range';
    range.dataset.name = name;
    range.min = o.min !== undefined ? o.min : 0;
    range.max = o.max !== undefined ? o.max : 1;
    range.step = o.step !== undefined ? o.step : 0.05;
    range.value = value;
    const decimals = Number(range.step) >= 1 ? 0 : 2;
    const out = el('span', 'range-value mono', Number(range.value).toFixed(decimals));
    range.addEventListener('input', function () { out.textContent = Number(range.value).toFixed(decimals); });
    wrap.appendChild(range);
    wrap.appendChild(out);
    return wrap;
}

export function field(labelText, control, hint, full) {
    const wrap = el('label', 'field' + (full ? ' full' : ''));
    wrap.appendChild(el('span', 'field-label', labelText));
    wrap.appendChild(control);
    if (hint) { wrap.appendChild(el('span', 'field-hint', hint)); }
    return wrap;
}

export function readForm(root) {
    const out = {};
    root.querySelectorAll('[data-name]').forEach(function (node) {
        const name = node.dataset.name;
        if (node.dataset.type === 'tags') {
            out[name] = node.value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
        } else if (node.type === 'checkbox') {
            out[name] = node.checked;
        } else if (node.type === 'number' || node.type === 'range') {
            out[name] = node.value === '' ? 0 : Number(node.value);
        } else {
            out[name] = node.value;
        }
    });
    return out;
}

// 可增删列表编辑器：每项一张卡片，按字段规格自动生成控件，保存时从 DOM 读取全部项
export function listEditor(spec) {
    const wrap = el('div', 'list-editor');
    const rowsBox = el('div', 'item-list');
    let list = (spec.items || []).map(function (x) { return Object.assign({}, x); });

    function buildField(f, value, item) {
        const val = value === undefined || value === null ? (f.type === 'checkbox' ? false : '') : value;
        let control;
        if (f.type === 'checkbox') {
            control = check(f.key, f.label || f.key, !!val);
            return control;
        }
        if (f.type === 'select') { control = select(f.key, val, f.options); }
        else if (f.type === 'color') { control = colorField(f.key, val || '#8b929c'); }
        else if (f.type === 'number') { control = input({ name: f.key, type: 'number', value: val, min: f.min, max: f.max, step: f.step, placeholder: f.placeholder }); }
        else if (f.type === 'textarea') { control = textarea(f.key, val, { placeholder: f.placeholder, rows: f.rows || 2 }); }
        else if (f.type === 'tags') { control = input({ name: f.key, value: Array.isArray(val) ? val.join(', ') : val, placeholder: f.placeholder, tags: true }); }
        else { control = input({ name: f.key, value: val, placeholder: f.placeholder }); }
        return field(f.label || f.key, control, null, f.full);
    }

    function render() {
        rowsBox.innerHTML = '';
        if (!list.length) {
            rowsBox.appendChild(el('div', 'empty-state', spec.emptyText || 'No entries yet.'));
        }
        list.forEach(function (item, index) {
            const row = el('div', 'item');
            if (item.id) {
                const hid = document.createElement('input');
                hid.type = 'hidden';
                hid.dataset.name = 'id';
                hid.value = item.id;
                row.appendChild(hid);
            }
            const fieldsBox = el('div', 'item-fields');
            (spec.fields || []).forEach(function (f) {
                fieldsBox.appendChild(buildField(f, item[f.key], item));
            });
            row.appendChild(fieldsBox);
            const actions = el('div', 'item-actions');
            if (spec.rowExtra) { spec.rowExtra(actions, item, row); }
            if (spec.reorder) {
                const up = el('button', 'icon-btn item-move');
                up.type = 'button';
                up.title = 'Move up';
                up.innerHTML = iconSvg('arrow-up', 15);
                up.addEventListener('click', function () {
                    syncFromDom();
                    if (index <= 0) { return; }
                    const prev = list[index - 1];
                    list[index - 1] = list[index];
                    list[index] = prev;
                    render();
                    wrap.dispatchEvent(new Event('input', { bubbles: true }));
                });
                actions.appendChild(up);
                const down = el('button', 'icon-btn item-move');
                down.type = 'button';
                down.title = 'Move down';
                down.innerHTML = iconSvg('arrow-down', 15);
                down.addEventListener('click', function () {
                    syncFromDom();
                    if (index >= list.length - 1) { return; }
                    const next = list[index + 1];
                    list[index + 1] = list[index];
                    list[index] = next;
                    render();
                    wrap.dispatchEvent(new Event('input', { bubbles: true }));
                });
                actions.appendChild(down);
            }
            const rm = el('button', 'icon-btn item-remove');
            rm.type = 'button';
            rm.title = 'Remove';
            rm.innerHTML = iconSvg('x', 15);
            rm.addEventListener('click', function () {
                syncFromDom();
                list.splice(index, 1);
                render();
                wrap.dispatchEvent(new Event('input', { bubbles: true }));
            });
            actions.appendChild(rm);
            row.appendChild(actions);
            rowsBox.appendChild(row);
        });
    }

    function syncFromDom() {
        const rows = Array.from(rowsBox.querySelectorAll('.item'));
        if (rows.length !== list.length) { return; }
        list = rows.map(function (row) { return readForm(row); });
    }

    function readAll() {
        return Array.from(rowsBox.querySelectorAll('.item')).map(function (row) { return readForm(row); });
    }

    render();
    wrap.appendChild(rowsBox);
    if (!spec.noAdd) {
        const add = btn(spec.addLabel || 'Add entry', 'btn-ghost btn-add', 'plus');
        add.addEventListener('click', function () {
            syncFromDom();
            list.push(spec.blank ? spec.blank() : {});
            render();
            wrap.dispatchEvent(new Event('input', { bubbles: true }));
            const inputs = rowsBox.querySelectorAll('.item:last-child .input');
            if (inputs.length) { inputs[0].focus(); }
        });
        wrap.appendChild(add);
    }
    return {
        el: wrap,
        read: readAll,
        set: function (items) { list = (items || []).map(function (x) { return Object.assign({}, x); }); render(); }
    };
}

// WebAudio 合成提示音：无需音频文件，后台音效面板与音板共用
let audioCtx = null;

export function playTone(tone, volume) {
    if (!tone || tone === 'none') { return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { return; }
    if (!audioCtx) { audioCtx = new AC(); }
    if (audioCtx.state === 'suspended') { audioCtx.resume(); }
    const v = typeof volume === 'number' ? Math.max(0, Math.min(1, volume)) : 0.6;
    const now = audioCtx.currentTime;

    function toneAt(freq, start, dur, type, peak) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(v * peak, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.03);
    }

    if (tone === 'beep') { toneAt(880, now, 0.14, 'square', 0.14); }
    else if (tone === 'ping') { toneAt(1320, now, 0.32, 'sine', 0.26); }
    else if (tone === 'chime') { toneAt(880, now, 0.36, 'sine', 0.22); toneAt(1174.66, now + 0.13, 0.46, 'sine', 0.22); }
    else if (tone === 'alert') { toneAt(520, now, 0.16, 'sawtooth', 0.13); toneAt(520, now + 0.22, 0.16, 'sawtooth', 0.13); }
    else { toneAt(880, now, 0.14, 'square', 0.14); }
}

// 试听音板：填写了音频地址就播放自定义音频，失败或无地址时回退到内置合成音
export function playSample(url, tone, volume) {
    const link = String(url || '').trim();
    if (link) {
        try {
            const audio = new Audio(link);
            audio.volume = typeof volume === 'number' ? Math.max(0, Math.min(1, volume)) : 0.7;
            const fallback = function () { playTone(tone, volume); };
            audio.addEventListener('error', fallback, { once: true });
            const p = audio.play();
            if (p && typeof p.catch === 'function') { p.catch(fallback); }
            return;
        } catch (err) { /* 回退到合成音 */ }
    }
    playTone(tone, volume);
}

// 通知音效试听：按模式播放提示音（tone）与语音（voice）；both 先播提示音，结束后接语音
export function playEventSample(url, tone, voiceUrl, mode, volume) {
    const v = typeof volume === 'number' ? Math.max(0, Math.min(1, volume)) : 0.6;
    const toneUrl = String(url || '').trim();
    const voice = String(voiceUrl || '').trim();
    function playVoice() {
        if (!voice) { playSample(toneUrl, tone, v); return; }
        try {
            const audio = new Audio(voice);
            audio.volume = v;
            const fallback = function () { playTone(tone, v); };
            audio.addEventListener('error', fallback, { once: true });
            const pr = audio.play();
            if (pr && typeof pr.catch === 'function') { pr.catch(fallback); }
        } catch (err) { playTone(tone, v); }
    }
    if (mode === 'voice') { playVoice(); return; }
    if (mode === 'both' && voice) {
        if (!toneUrl) { playVoice(); return; }
        try {
            const audio = new Audio(toneUrl);
            audio.volume = v;
            let moved = false;
            const next = function () { if (moved) { return; } moved = true; playVoice(); };
            audio.addEventListener('ended', next, { once: true });
            audio.addEventListener('error', next, { once: true });
            const pr = audio.play();
            if (pr && typeof pr.catch === 'function') { pr.catch(next); }
        } catch (err) { playVoice(); }
        return;
    }
    playSample(toneUrl, tone, v);
}

// 确认弹窗：可选要求输入指定文字才允许确认，危险操作使用红色按钮
export function confirmDialog(opts) {
    const o = opts || {};
    return new Promise(function (resolve) {
        const root = document.getElementById('modalRoot');
        const prevFocus = document.activeElement;
        root.hidden = false;
        root.innerHTML = '';

        const card = el('div', 'modal-card');
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'true');
        card.appendChild(el('h2', 'modal-title', o.title || 'Are you sure?'));
        if (o.desc) { card.appendChild(el('p', 'modal-desc', o.desc)); }

        let confirmInput = null;
        if (o.requireText) {
            const f = el('label', 'field modal-field');
            f.appendChild(el('span', 'field-label', o.inputLabel || ('Type "' + o.requireText + '" to confirm')));
            confirmInput = input({ placeholder: o.requireText });
            f.appendChild(confirmInput);
            card.appendChild(f);
        }

        const actions = el('div', 'modal-actions');
        const cancel = btn('Cancel', 'btn-ghost');
        const confirm = btn(o.confirmLabel || 'Confirm', o.danger ? 'btn-danger' : 'btn-primary');
        if (o.requireText) { confirm.disabled = true; }
        actions.appendChild(cancel);
        actions.appendChild(confirm);
        card.appendChild(actions);
        root.appendChild(card);

        function close(result) {
            document.removeEventListener('keydown', onKey, true);
            root.hidden = true;
            root.innerHTML = '';
            if (prevFocus && prevFocus.focus) { prevFocus.focus(); }
            resolve(result);
        }
        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); close(false); }
            else if (e.key === 'Enter' && confirmInput && document.activeElement === confirmInput) {
                e.preventDefault();
                if (!confirm.disabled) { close(true); }
            }
        }
        if (confirmInput) {
            confirmInput.addEventListener('input', function () {
                confirm.disabled = confirmInput.value.trim() !== o.requireText;
            });
        }
        cancel.addEventListener('click', function () { close(false); });
        confirm.addEventListener('click', function () { close(true); });
        root.addEventListener('click', function (e) { if (e.target === root) { close(false); } });
        document.addEventListener('keydown', onKey, true);
        setTimeout(function () {
            if (confirmInput) { confirmInput.focus(); }
            else if (!confirm.disabled) { confirm.focus(); }
            else { cancel.focus(); }
        }, 30);
    });
}
