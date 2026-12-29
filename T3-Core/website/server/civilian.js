'use strict';

// 民事门户（CIV）数据存储：市民角色与门户提交记录（驾照 / 车辆登记 / 报告 / 911）
// 数据持久化在 config/civilian.json；按浏览器客户端 ID 隔离，无需登录
const fs = require('fs');
const crypto = require('crypto');

const DATA_VERSION = 1;
const MAX_CHARACTERS_TOTAL = 500;
const MAX_SUBMISSIONS_PER_CLIENT = 400;
const PHOTO_MAX = 400000;
const SEX_VALUES = ['', 'Male', 'Female', 'Other', 'Unspecified'];

function uid(prefix) {
    return prefix + '_' + crypto.randomBytes(4).toString('hex');
}

function line(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 80);
}

// 照片：仅接受上传后的 data:image（体积受限）、http(s) 地址或站内路径
function imageUrl(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) { return { value: '' }; }
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
        if (raw.length > PHOTO_MAX) { return { error: 'Photo is too large. Use an image under 300 KB.' }; }
        return { value: raw };
    }
    if (/^https?:\/\//i.test(raw) || (raw.charAt(0) === '/' && raw.charAt(1) !== '/')) {
        return { value: raw.slice(0, 400) };
    }
    return { error: 'Photo must be a PNG, JPG or WEBP image.' };
}

function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) { return false; }
    const parts = value.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return d.getUTCFullYear() === parts[0] && d.getUTCMonth() === parts[1] - 1 && d.getUTCDate() === parts[2]
        && parts[0] >= 1900 && parts[0] <= 2100;
}

function ageFromDob(dob) {
    const d = new Date(dob + 'T00:00:00');
    if (isNaN(d.getTime())) { return 0; }
    const now = new Date();
    let age = now.getFullYear() - d.getFullYear();
    const m = now.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) { age--; }
    return Math.max(0, Math.min(120, age));
}

// 清洗并校验市民档案字段，返回 { value } 或 { error }
function cleanCharacter(input) {
    const src = input && typeof input === 'object' ? input : {};
    const firstName = line(src.firstName, 40);
    const lastName = line(src.lastName, 40);
    if (!firstName || !lastName) { return { error: 'First and last name are required' }; }

    let dob = line(src.dob, 10);
    if (dob && !validDate(dob)) { return { error: 'Date of birth must be a valid date (YYYY-MM-DD)' }; }

    let age = 0;
    if (dob) { age = ageFromDob(dob); }
    else {
        const n = Number(src.age);
        age = Number.isFinite(n) ? Math.max(0, Math.min(120, Math.round(n))) : 0;
    }

    const sex = SEX_VALUES.indexOf(src.sex) >= 0 ? src.sex : '';
    const photo = imageUrl(src.photo);
    if (photo.error) { return { error: photo.error }; }

    return {
        value: {
            firstName: firstName,
            lastName: lastName,
            middleInitial: line(src.middleInitial, 4),
            dob: dob,
            age: age,
            sex: sex,
            aka: line(src.aka, 80),
            residence: line(src.residence, 120),
            zipCode: line(src.zipCode, 12),
            occupation: line(src.occupation, 60),
            height: line(src.height, 16),
            weight: line(src.weight, 16),
            skinTone: line(src.skinTone, 30),
            hairColor: line(src.hairColor, 30),
            eyeColor: line(src.eyeColor, 30),
            emergencyContact: line(src.emergencyContact, 80),
            relationship: line(src.relationship, 40),
            contactNumber: line(src.contactNumber, 30),
            photo: photo.value
        }
    };
}

function publicCharacter(c) {
    const out = Object.assign({}, c);
    delete out.clientId;
    return out;
}

function publicSubmission(s) {
    const out = Object.assign({}, s);
    delete out.clientId;
    return out;
}

function cleanSubmissionFields(input) {
    const src = input && typeof input === 'object' ? input : {};
    const out = {};
    Object.keys(src).slice(0, 30).forEach(function (rawKey) {
        const key = String(rawKey).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40);
        if (!key) { return; }
        const val = src[rawKey];
        if (typeof val === 'boolean') { out[key] = val; }
        else if (typeof val === 'number' && isFinite(val)) { out[key] = val; }
        else if (typeof val === 'string') { out[key] = val.trim().slice(0, 500); }
    });
    return out;
}

function cleanDetails(input) {
    if (!Array.isArray(input)) { return []; }
    return input.slice(0, 30).map(function (item) {
        const it = item && typeof item === 'object' ? item : {};
        const label = line(it.label, 60);
        const value = String(it.value == null ? '' : it.value).trim().slice(0, 500);
        return (label && value) ? { label: label, value: value } : null;
    }).filter(Boolean);
}

module.exports = function createCivilianStore(filePath, db) {
    let data = null;

    function persist() {
        // 市民档案与提交统一落库到 SQLite；无可用引擎时回退写 civilian.json
        if (db && db.available) { db.writeCivilian(data); return; }
        fs.writeFileSync(filePath, JSON.stringify(data, null, 4) + '\n');
    }

    function ensure() {
        if (data) { return data; }
        if (db && db.available) {
            const loaded = db.readCivilian();
            if (loaded) {
                data = {
                    version: DATA_VERSION,
                    characters: Array.isArray(loaded.citizens) ? loaded.citizens : [],
                    submissions: Array.isArray(loaded.submissions) ? loaded.submissions : []
                };
            } else {
                data = { version: DATA_VERSION, characters: [], submissions: [] };
                persist();
            }
            return data;
        }
        try {
            const raw = fs.readFileSync(filePath, 'utf8');
            const parsed = JSON.parse(raw);
            data = {
                version: DATA_VERSION,
                characters: Array.isArray(parsed.characters) ? parsed.characters : [],
                submissions: Array.isArray(parsed.submissions) ? parsed.submissions : []
            };
        } catch (err) {
            data = { version: DATA_VERSION, characters: [], submissions: [] };
            persist();
        }
        return data;
    }

    function listCharacters(clientId) {
        const d = ensure();
        return d.characters
            .filter(function (c) { return c.clientId === clientId; })
            .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); })
            .map(publicCharacter);
    }

    function getCharacter(clientId, id) {
        const d = ensure();
        return d.characters.find(function (c) { return c.clientId === clientId && c.id === id; }) || null;
    }

    function createCharacter(clientId, payload, maxPerClient) {
        const d = ensure();
        const owned = d.characters.filter(function (c) { return c.clientId === clientId; });
        const max = maxPerClient > 0 ? maxPerClient : 100;
        if (owned.length >= max) { return { error: 'Citizen limit reached (' + max + ')' }; }
        if (d.characters.length >= MAX_CHARACTERS_TOTAL) { return { error: 'Community citizen limit reached' }; }
        const cleaned = cleanCharacter(payload);
        if (cleaned.error) { return { error: cleaned.error }; }
        const now = Date.now();
        const character = Object.assign({
            id: uid('cit'),
            clientId: clientId,
            createdAt: now,
            updatedAt: now
        }, cleaned.value);
        d.characters.push(character);
        persist();
        return { character: publicCharacter(character) };
    }

    function updateCharacter(clientId, id, payload) {
        const d = ensure();
        const character = d.characters.find(function (c) { return c.clientId === clientId && c.id === id; });
        if (!character) { return { error: 'Citizen not found' }; }
        const cleaned = cleanCharacter(payload);
        if (cleaned.error) { return { error: cleaned.error }; }
        Object.assign(character, cleaned.value);
        character.updatedAt = Date.now();
        persist();
        return { character: publicCharacter(character) };
    }

    function deleteCharacter(clientId, id) {
        const d = ensure();
        const idx = d.characters.findIndex(function (c) { return c.clientId === clientId && c.id === id; });
        if (idx < 0) { return { error: 'Citizen not found' }; }
        d.characters.splice(idx, 1);
        d.submissions = d.submissions.filter(function (s) {
            return !(s.clientId === clientId && s.characterId === id);
        });
        persist();
        return { ok: true };
    }

    function listSubmissions(clientId) {
        const d = ensure();
        return d.submissions
            .filter(function (s) { return s.clientId === clientId; })
            .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); })
            .map(publicSubmission);
    }

    function addSubmission(clientId, payload) {
        const d = ensure();
        const count = d.submissions.filter(function (s) { return s.clientId === clientId; }).length;
        if (count >= MAX_SUBMISSIONS_PER_CLIENT) { return { error: 'Submission limit reached' }; }
        const p = payload && typeof payload === 'object' ? payload : {};
        const submission = {
            id: uid('sub'),
            clientId: clientId,
            characterId: line(p.characterId, 40),
            kind: line(p.kind, 20) || 'report',
            label: line(p.label, 60) || 'Report',
            title: line(p.title, 140) || 'Report',
            subtitle: line(p.subtitle, 200),
            status: line(p.status, 40) || 'Pending review',
            templateId: line(p.templateId, 40),
            templateName: line(p.templateName, 60),
            serverId: line(p.serverId, 40),
            serverName: line(p.serverName, 60),
            fields: cleanSubmissionFields(p.fields),
            details: cleanDetails(p.details),
            createdAt: Date.now()
        };
        d.submissions.unshift(submission);
        persist();
        return { submission: publicSubmission(submission) };
    }

    return {
        listCharacters: listCharacters,
        getCharacter: getCharacter,
        createCharacter: createCharacter,
        updateCharacter: updateCharacter,
        deleteCharacter: deleteCharacter,
        listSubmissions: listSubmissions,
        addSubmission: addSubmission,
        // 数据库管理页直接改动底层表后，重置内存数据以重新读取
        reload: function () { data = null; return ensure(); }
    };
};
