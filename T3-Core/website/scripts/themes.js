// 主题与特效注册表：门户、部门页与后台共用
// 新增主题/特效只需在此登记一项，并在 styles/themes.css 追加同名规则块
// preset 决定页面上的 data-theme / data-effect 属性，accent 作为自定义强调色覆盖

export const THEMES = [
    { id: 'ember', label: 'Ember', desc: 'Amber on charcoal — the classic night-shift look.', accent: '#e2a33d', swatch: ['#101114', '#1c1f24', '#e2a33d'] },
    { id: 'midnight', label: 'Midnight', desc: 'Cool steel blue on deep navy.', accent: '#5b9dff', swatch: ['#0b0f16', '#16202e', '#5b9dff'] },
    { id: 'emerald', label: 'Emerald', desc: 'Signal green on dark pine.', accent: '#3ecf8e', swatch: ['#0b1210', '#16231f', '#3ecf8e'] },
    { id: 'crimson', label: 'Crimson', desc: 'Tactical red on warm black.', accent: '#e0564f', swatch: ['#130d0e', '#231819', '#e0564f'] },
    { id: 'violet', label: 'Violet', desc: 'Soft violet on deep indigo.', accent: '#a07bff', swatch: ['#0f0d17', '#1e1930', '#a07bff'] }
];

export const EFFECTS = [
    { id: 'standard', label: 'Standard', desc: 'Restrained flat surfaces with no extra decoration.' },
    { id: 'glow', label: 'Glow', desc: 'Accent-colored glow around primary buttons, active tabs and status dots.' },
    { id: 'aurora', label: 'Aurora', desc: 'Slow animated accent washes behind the portal, department pages and admin.' }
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

// 把主题配置应用到文档根节点：预设主题 → data-theme，特效 → data-effect，自定义强调色与标题字体 → 内联变量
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
