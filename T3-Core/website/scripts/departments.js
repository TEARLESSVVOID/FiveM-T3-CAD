// 部门清单：默认值 + 运行时由 config/website.json 的 departments 覆盖（管理员页面可编辑）
export const DEPARTMENT_DEFAULTS = [
    { id: 'civilian', label: 'Civilian', role: 'General public',           color: '#8f9463', visible: true },
    { id: 'police',   label: 'Police',   role: 'Patrol and investigations', color: '#5f7ea8', visible: true },
    { id: 'fire',     label: 'Fire',     role: 'Suppression and rescue',    color: '#b0603f', visible: true },
    { id: 'ems',      label: 'EMS',      role: 'Medical response',          color: '#5f9c82', visible: true },
    { id: 'dispatch', label: 'Dispatch', role: 'Radio coordination',        color: '#9188b8', visible: true },
    { id: 'dmv',      label: 'DMV',      role: 'Records and licensing',     color: '#a89a5f', visible: true },
    { id: 'law',      label: 'Law',      role: 'Legal counsel',             color: '#a878a0', visible: true },
    { id: 'admin',    label: 'Admin',    role: 'Server operations',         color: '#8b929c', visible: true }
];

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
