// 部门清单：默认值 + 运行时由 config/website.json 的 departments 覆盖（管理员页面可编辑）
export const DEPARTMENT_DEFAULTS = [
    { id: 'civilian', label: 'Civilian', role: 'General public',           color: '#8f9463', visible: true, link: '/civ' },
    { id: 'police',   label: 'Police',   role: 'Patrol and investigations', color: '#5f7ea8', visible: true, link: '/dept/police' },
    { id: 'fire',     label: 'Fire',     role: 'Suppression and rescue',    color: '#b0603f', visible: true, link: '/dept/fire' },
    { id: 'ems',      label: 'EMS',      role: 'Medical response',          color: '#5f9c82', visible: true, link: '/dept/ems' },
    { id: 'dispatch', label: 'Dispatch', role: 'Radio coordination',        color: '#9188b8', visible: true, link: '/dept/dispatch' },
    { id: 'dmv',      label: 'DMV',      role: 'Records and licensing',     color: '#a89a5f', visible: true, link: '/dept/dmv' },
    { id: 'law',      label: 'Law',      role: 'Legal counsel',             color: '#a878a0', visible: true, link: '/dept/law' },
    { id: 'admin',    label: 'Admin',    role: 'Server operations',         color: '#8b929c', visible: true, link: '/admin' }
];

// 卡片点击目标：优先读取后台配置的 link，否则回退到部门页（Admin 回退到后台）
export function departmentHref(dept) {
    const id = (dept && dept.id) || '';
    const link = String((dept && dept.link) || '').trim();
    if (link) { return link; }
    if (id === 'admin') { return '/admin'; }
    if (id === 'civilian') { return '/civ'; }
    return '/dept/' + encodeURIComponent(id);
}

let current = DEPARTMENT_DEFAULTS;

export function setDepartments(list) {
    if (Array.isArray(list) && list.length) { current = list; }
    else { current = DEPARTMENT_DEFAULTS; }
    return current;
}

export function getDepartments() {
    return current;
}

export function getVisibleDepartments() {
    const visible = current.filter(function (d) { return d.visible !== false; });
    return visible.length ? visible : current;
}
