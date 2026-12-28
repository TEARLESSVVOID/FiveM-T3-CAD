// 部门人物插画：每个部门一幅 SVG 头像（半身像，深色衬底 + 部门色调）
// 统一画风：扁平面部、分区上色、柔和暗角，全部矢量，无外部图片依赖

const W = 180;
const H = 260;

function scene(bg1, bg2) {
    return `<rect width="${W}" height="${H}" fill="url(#bg)"/>`
        + `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">`
        + `<stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient>`
        + `<radialGradient id="halo" cx="0.5" cy="0.42" r="0.6">`
        + `<stop offset="0" stop-color="#ffffff" stop-opacity="0.10"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>`
        + `<rect width="${W}" height="${H}" fill="url(#halo)"/>`;
}

function vignette() {
    return `<rect width="${W}" height="${H}" fill="url(#vig)"/>`
        + `<defs><radialGradient id="vig" cx="0.5" cy="0.45" r="0.75">`
        + `<stop offset="0.62" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.42"/></radialGradient></defs>`;
}

function neck(skin, shade) {
    return `<path d="M76 148 h28 v34 q-14 10 -28 0 z" fill="${skin}"/>`
        + `<path d="M76 148 h28 v12 q-14 8 -28 8 z" fill="${shade}"/>`;
}

function torso(uniform, dark, trim) {
    return `<path d="M90 176 q-44 2 -58 26 q-10 18 -12 58 h140 q-2 -40 -12 -58 q-14 -24 -58 -26 z" fill="${uniform}"/>`
        + `<path d="M90 176 q-10 2 -18 8 l18 26 l18 -26 q-8 -6 -18 -8 z" fill="${dark}"/>`
        + (trim || '');
}

function head(skin, shade, earR) {
    const r = earR || 7;
    return `<ellipse cx="90" cy="112" rx="37" ry="42" fill="${skin}"/>`
        + `<path d="M90 70 q37 0 37 42 q0 26 -16 36 q22 -6 24 -34 l-4 -22 q-8 -26 -41 -26 q-33 0 -41 26 l-4 22 q2 28 24 34 q-16 -10 -16 -36 q0 -42 37 -42 z" fill="${shade}" opacity="0.35"/>`
        + `<ellipse cx="53" cy="114" rx="6" ry="${r}" fill="${skin}"/>`
        + `<ellipse cx="127" cy="114" rx="6" ry="${r}" fill="${skin}"/>`;
}

function face(skin, shade) {
    return `<ellipse cx="76" cy="110" rx="4.6" ry="5.6" fill="#2c2320"/>`
        + `<ellipse cx="104" cy="110" rx="4.6" ry="5.6" fill="#2c2320"/>`
        + `<path d="M69 101 q7 -5 14 -1" stroke="#3a2c26" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
        + `<path d="M97 100 q7 -4 14 1" stroke="#3a2c26" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
        + `<path d="M88 114 q3 8 -2 12" stroke="${shade}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`
        + `<path d="M80 136 q10 6 20 0" stroke="${shade}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
}

function hairBack(color) {
    return `<path d="M53 96 q0 -52 37 -52 q37 0 37 52 l6 62 q-14 14 -22 10 l0 -34 q-14 8 -42 8 q-28 0 -42 -8 l0 34 q-8 4 -22 -10 z" fill="${color}"/>`;
}

function hairFront(color, style) {
    if (style === 'long') {
        return `<path d="M53 100 q-2 -56 37 -56 q39 0 37 56 q-4 -26 -14 -30 q-20 -8 -46 0 q-10 4 -14 30 z" fill="${color}"/>`
            + `<path d="M50 96 q-4 34 6 46 q-16 -2 -16 -30 q0 -12 10 -16 z" fill="${color}"/>`
            + `<path d="M130 96 q4 34 -6 46 q16 -2 16 -30 q0 -12 -10 -16 z" fill="${color}"/>`;
    }
    if (style === 'ponytail') {
        return `<path d="M54 102 q-2 -54 36 -54 q38 0 36 54 q-4 -24 -13 -28 q-20 -7 -46 0 q-9 4 -13 28 z" fill="${color}"/>`
            + `<path d="M124 88 q22 6 18 44 q-2 20 -14 26 q6 -18 2 -40 q-3 -18 -12 -22 z" fill="${color}"/>`;
    }
    if (style === 'curly') {
        return `<path d="M52 100 q-6 -58 38 -58 q44 0 38 58 q-2 -20 -10 -26 q-6 6 -14 2 q-6 8 -14 4 q-8 6 -16 0 q-8 4 -12 -4 q-8 6 -10 24 z" fill="${color}"/>`
            + `<circle cx="56" cy="92" r="13" fill="${color}"/><circle cx="124" cy="92" r="13" fill="${color}"/>`
            + `<circle cx="52" cy="110" r="10" fill="${color}"/><circle cx="128" cy="110" r="10" fill="${color}"/>`;
    }
    if (style === 'short') {
        return `<path d="M54 100 q-2 -52 36 -52 q38 0 36 52 q-6 -22 -16 -26 q-18 -6 -40 0 q-10 4 -16 26 z" fill="${color}"/>`
            + `<path d="M54 96 q-2 14 2 24 q-10 -6 -8 -20 q2 -6 6 -4 z" fill="${color}"/>`
            + `<path d="M126 96 q2 14 -2 24 q10 -6 8 -20 q-2 -6 -6 -4 z" fill="${color}"/>`;
    }
    if (style === 'buzz') {
        return `<path d="M56 96 q0 -46 34 -46 q34 0 34 46 q-6 -18 -16 -22 q-16 -5 -36 0 q-10 4 -16 22 z" fill="${color}" opacity="0.9"/>`;
    }
    return '';
}

function helmet(color, trim) {
    return `<path d="M50 104 q0 -58 40 -58 q40 0 40 58 l0 6 l-80 0 z" fill="${color}"/>`
        + `<path d="M50 104 q0 -58 40 -58 q40 0 40 58 l0 6 l-14 0 q0 -44 -26 -46 q-26 2 -26 46 z" fill="#000000" opacity="0.25"/>`
        + `<path d="M46 112 h88 v7 q-44 8 -88 0 z" fill="${trim}"/>`
        + `<path d="M90 58 q26 0 26 26 l-52 0 q0 -26 26 -26 z" fill="${trim}" opacity="0.9"/>`
        + `<rect x="82" y="74" width="16" height="18" rx="3" fill="#e8c56a"/>`;
}

function glasses(lens) {
    return `<g fill="none" stroke="#20242a" stroke-width="2.6">`
        + `<rect x="64" y="103" width="21" height="15" rx="6" fill="${lens}" fill-opacity="0.35"/>`
        + `<rect x="95" y="103" width="21" height="15" rx="6" fill="${lens}" fill-opacity="0.35"/>`
        + `<path d="M85 110 h10"/><path d="M64 108 l-11 3"/><path d="M116 108 l11 3"/></g>`;
}

function headset(band, pad) {
    return `<path d="M52 108 q0 -50 38 -50 q38 0 38 50" fill="none" stroke="${band}" stroke-width="7" stroke-linecap="round"/>`
        + `<rect x="118" y="106" width="14" height="24" rx="7" fill="${pad}"/>`
        + `<rect x="48" y="106" width="14" height="24" rx="7" fill="${pad}"/>`
        + `<path d="M125 128 q2 22 -14 26 l-2 -8 q10 -4 9 -18 z" fill="${band}"/>`
        + `<circle cx="110" cy="150" r="4" fill="${pad}"/>`;
}

function badge(color) {
    return `<path d="M52 196 l10 -12 l10 12 l-4 14 l-12 0 z" fill="${color}"/>`
        + `<circle cx="62" cy="196" r="4.5" fill="#f0e6c8"/>`;
}

function star(color) {
    return `<path d="M62 190 l3.6 8.4 l9 0.8 l-6.8 6 l2 8.8 l-7.8 -4.8 l-7.8 4.8 l2 -8.8 l-6.8 -6 l9 -0.8 z" fill="${color}"/>`;
}

function lanyard(c1, c2) {
    return `<path d="M74 182 l16 26 l16 -26" fill="none" stroke="${c1}" stroke-width="6"/>`
        + `<rect x="80" y="206" width="20" height="26" rx="3" fill="${c2}"/>`
        + `<rect x="84" y="212" width="12" height="3" fill="#ffffff" opacity="0.5"/>`
        + `<rect x="84" y="219" width="9" height="3" fill="#ffffff" opacity="0.35"/>`;
}

function crossedArms(uniform, dark) {
    return `<path d="M32 244 q0 -26 24 -34 l24 -8 l20 8 q24 8 24 34 l0 16 l-92 0 z" fill="${uniform}"/>`
        + `<path d="M56 214 q16 10 34 0 l-8 22 q-10 6 -18 0 z" fill="${dark}"/>`
        + `<path d="M50 228 q18 14 40 0" fill="none" stroke="${dark}" stroke-width="10" stroke-linecap="round"/>`;
}

const STYLES = {
    civilian() {
        return scene('#2c3026', '#1b1e18')
            + hairBack('#5a4232')
            + torso('#5d6244', '#3e4230', '<path d="M62 182 q28 20 56 0" fill="none" stroke="#c9c2b0" stroke-width="10"/>')
            + neck('#d9a986', '#b9886a')
            + head('#d9a986', '#b9886a')
            + face('#d9a986', '#a8765c')
            + hairFront('#5a4232', 'long')
            + vignette();
    },
    police() {
        return scene('#252e3a', '#161c25')
            + torso('#2b3a4d', '#1d2836', '<path d="M64 182 l-8 40 l10 4 l12 -30 M116 182 l8 40 l-10 4 l-12 -30" fill="#1d2836"/>')
            + neck('#c98f6f', '#a9704f')
            + head('#c98f6f', '#a9704f')
            + face('#c98f6f', '#8f5c40')
            + hairFront('#2c2622', 'short')
            + badge('#c9a54a')
            + vignette();
    },
    fire() {
        return scene('#3a2a22', '#241a15')
            + torso('#8a5a36', '#5f3d24', '<path d="M56 188 l0 52 M76 190 l0 54 M104 190 l0 54 M124 188 l0 52" stroke="#d8b04a" stroke-width="9"/>')
            + neck('#e3b394', '#c2916f')
            + head('#e3b394', '#c2916f')
            + face('#e3b394', '#a8765c')
            + helmet('#33302e', '#b8452e')
            + vignette();
    },
    ems() {
        return scene('#22332e', '#152220')
            + hairBack('#c7a45c')
            + torso('#2e5c52', '#1e4038', '<path d="M70 184 l20 34 l20 -34" fill="none" stroke="#243734" stroke-width="12"/>'
                + '<path d="M90 218 l-26 44 l-8 0 M90 218 l26 44 l8 0" stroke="#b8452e" stroke-width="8" fill="none"/>')
            + neck('#e3b394', '#c2916f')
            + head('#e3b394', '#c2916f')
            + face('#e3b394', '#a8765c')
            + hairFront('#c7a45c', 'ponytail')
            + star('#e8dfc8')
            + vignette();
    },
    dispatch() {
        return scene('#2b2836', '#1b1926')
            + hairBack('#2f2a30')
            + torso('#575070', '#3c3752', '<circle cx="90" cy="216" r="4" fill="#8d86a8"/><circle cx="90" cy="228" r="4" fill="#8d86a8"/>')
            + neck('#d9a986', '#b9886a')
            + head('#d9a986', '#b9886a')
            + face('#d9a986', '#a8765c')
            + hairFront('#2f2a30', 'curly')
            + headset('#1d1a22', '#3c3752')
            + vignette();
    },
    dmv() {
        return scene('#332e22', '#211d15')
            + torso('#6e5c42', '#4c3f2c', '<path d="M78 180 q12 14 24 0 l0 30 l-24 0 z" fill="#3d4652"/>'
                + '<path d="M90 194 l-4 8 l8 0 z" fill="#7a3a2e"/>')
            + neck('#c98f6f', '#a9704f')
            + head('#c98f6f', '#a9704f')
            + face('#c98f6f', '#8f5c40')
            + hairFront('#3a3028', 'short')
            + lanyard('#31445c', '#e8dfc8')
            + '<path d="M74 128 q6 4 12 0 M94 128 q6 4 12 0" stroke="#5c3f2c" stroke-width="3" fill="none" stroke-linecap="round"/>'
            + '<path d="M82 142 q8 4 16 -1" stroke="#5c3f2c" stroke-width="3.4" fill="none" stroke-linecap="round"/>'
            + glasses('#9db4c8')
            + vignette();
    },
    law() {
        return scene('#2e2a33', '#1d1a23')
            + hairBack('#1f1c22')
            + torso('#33313b', '#211f27', '<path d="M66 182 l24 34 l-20 14 M114 182 l-24 34 l20 14" fill="none" stroke="#e8e4da" stroke-width="9"/>')
            + neck('#e3b394', '#c2916f')
            + head('#e3b394', '#c2916f')
            + face('#e3b394', '#a8765c')
            + hairFront('#1f1c22', 'long')
            + '<rect x="118" y="226" width="34" height="24" rx="3" fill="#4a3a28"/>'
            + '<rect x="118" y="226" width="34" height="6" rx="3" fill="#5c4832"/>'
            + vignette();
    },
    admin() {
        return scene('#26282c', '#181a1d')
            + torso('#232528', '#161719', '')
            + crossedArms('#232528', '#161719')
            + neck('#c98f6f', '#a9704f')
            + head('#c98f6f', '#a9704f')
            + face('#c98f6f', '#8f5c40')
            + '<path d="M72 122 q4 -3 9 -1 M99 121 q5 -2 9 1" stroke="#3a2c26" stroke-width="2.6" fill="none" stroke-linecap="round"/>'
            + '<path d="M74 136 q6 8 0 14 M106 136 q-6 8 0 14 M78 150 q12 6 24 0 q-2 8 -12 8 q-10 0 -12 -8 z" fill="#4a3c34"/>'
            + hairFront('#3a342e', 'buzz')
            + glasses('#c8cdd4')
            + vignette();
    }
};

export function portraitSVG(deptId) {
    const build = STYLES[deptId] || STYLES.civilian;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img" aria-hidden="true">`
        + build() + '</svg>';
}
