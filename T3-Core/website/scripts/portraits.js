// 部门卡人物插画：透明底原图在 source/，已二次溶图的成品在 portraits/（GTA 载入画面风格）
// 溶图脚本：portraits/_gta_work/composite.py（统一夕阳城市背景，出 720x1010；原始高清图在同目录，不要删）
const BASE = '/media/images/portraits/';

const FILES = {
    civilian: 'civilian.webp',
    police:   'police.webp',
    fire:     'fire.webp',
    ems:      'ems.webp',
    dispatch: 'dispatch.webp',
    dmv:      'dmv.webp',
    law:      'law.webp',
    admin:    'admin.webp'
};

export function portraitImg(deptId) {
    const file = FILES[deptId] || FILES.civilian;
    return '<img src="' + BASE + file + '" alt="" loading="lazy" draggable="false">';
}
