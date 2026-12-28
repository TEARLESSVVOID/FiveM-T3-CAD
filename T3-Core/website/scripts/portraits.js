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

export function portraitSrc(deptId) {
    return BASE + (FILES[deptId] || FILES.civilian);
}

export function portraitImg(deptId) {
    // 同步加载不懒加载：刷新时图片随首帧一起就位，避免卡片先空后弹入
    return '<img src="' + portraitSrc(deptId) + '" alt="" draggable="false" decoding="async">';
}
