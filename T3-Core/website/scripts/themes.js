// 主题注册表：门户、部门页、民事门户与后台共用
// 当前仅保留默认主题与默认特效，更多主题与视觉特效留待后续统一开发
// 新增主题/特效时在此登记一项，并在 styles/themes.css 追加同名规则块

export const THEMES = [
    { id: 'ember', label: 'Ember', desc: 'Amber on charcoal — the classic night-shift look.', accent: '#e2a33d', swatch: ['#101114', '#1c1f24', '#e2a33d'] }
];

export const EFFECTS = [
    { id: 'standard', label: 'Standard', desc: 'Restrained flat surfaces with no extra decoration.' }
];

export const DEFAULT_THEME = { preset: 'ember', effect: 'standard', accent: '#e2a33d', displayFont: 'Barlow Condensed' };

export function findTheme(id) {
    return THEMES.find(function (t) { return t.id === id; }) || THEMES[0];
}

export function findEffect(id) {
    return EFFECTS.find(function (e) { return e.id === id; }) || EFFECTS[0];
}

function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)].join(', ');
}

// 把主题配置应用到文档根节点：主题 → data-theme，特效 → data-effect，自定义强调色与标题字体 → 内联变量
export function applyTheme(theme) {
    const t = theme || {};
    const preset = findTheme(t.preset);
    const effect = findEffect(t.effect);
    const root = document.documentElement;
    root.dataset.theme = preset.id;
    root.dataset.effect = effect.id;
    const accent = /^#[0-9a-fA-F]{6}$/.test(t.accent || '') ? t.accent : preset.accent;
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-rgb', hexToRgb(accent));
    const display = t.displayFont === 'IBM Plex Sans' ? 'IBM Plex Sans' : 'Barlow Condensed';
    root.style.setProperty('--font-display', '"' + display + '", "IBM Plex Sans", "PingFang SC", "Microsoft YaHei", sans-serif');
}
