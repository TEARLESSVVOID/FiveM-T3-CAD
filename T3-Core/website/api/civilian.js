'use strict';

// 民事门户接口：/api/civilian/*
// 无需登录，通过客户端 ID（X-Civ-Client 请求头）隔离各自市民角色与提交记录
const zlib = require('zlib');

const PREFIX = '/api/civilian/';
const CLIENT_RE = /^civ_[a-f0-9]{20,40}$/;

// 记录集合在民事门户中的展示名称
const RECORD_LABELS = {
    civilians: 'Civilian Record',
    licenses: 'Driver License',
    vehicleRegistrations: 'Vehicle Registration',
    arrests: 'Arrest Report',
    warrants: 'Warrant',
    bolos: 'BOLO',
    generalCitations: 'Citation',
    vehicleCitations: 'Vehicle Citation',
    emergencyCalls: 'Emergency Call',
    dispatchCalls: 'Dispatch Call'
};

const RECORD_ORDER = Object.keys(RECORD_LABELS);

const KEY_LABELS = {
    dob: 'Date of birth',
    licenseClass: 'License class',
    zipCode: 'ZIP code',
    vin: 'VIN',
    aka: 'A.K.A.',
    callType: 'Call type',
    emergencyType: 'Emergency type',
    submittedBy: 'Submitted by',
    submittedAt: 'Submitted at',
    licenseNumber: 'License number',
    plateNumber: 'Plate number'
};

const SKIP_RECORD_KEYS = ['id', 'characterId', 'clientId', 'photo', 'createdAt', 'updatedAt', 'submittedAt'];

function json(res, code, obj) {
    const body = JSON.stringify(obj);
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    if (res._gzip && body.length > 1024) {
        headers['Content-Encoding'] = 'gzip';
        res.writeHead(code, headers);
        res.end(zlib.gzipSync(Buffer.from(body), { level: 6 }));
        return;
    }
    res.writeHead(code, headers);
    res.end(body);
}

async function readJson(req) {
    let raw = '';
    try {
        raw = await new Promise(function (resolve, reject) {
            let size = 0;
            const chunks = [];
            req.on('data', function (c) {
                size += c.length;
                if (size > 8388608) { req.destroy(); reject(new Error('payload too large')); return; }
                chunks.push(c);
            });
            req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
            req.on('error', reject);
        });
    } catch (err) {
        return null;
    }
    if (!raw) { return {}; }
    try {
        return JSON.parse(raw);
    } catch (err) {
        return null;
    }
}

function clientIdOf(req) {
    const raw = String(req.headers['x-civ-client'] || '').trim();
    return CLIENT_RE.test(raw) ? raw : '';
}

function line(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 80);
}

function multi(value, max) {
    return String(value == null ? '' : value).replace(/\r\n/g, '\n').trim().slice(0, max || 500);
}

function humanize(key) {
    if (KEY_LABELS[key]) { return KEY_LABELS[key]; }
    return String(key || '')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}

function templateFields(template) {
    const raw = template && Array.isArray(template.fields) ? template.fields : [];
    return raw.map(function (f, i) {
        const key = line(f && f.key, 40).replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() || ('field_' + i);
        return {
            key: key,
            label: line(f && f.label, 60) || humanize(key),
            type: ['text', 'textarea', 'number', 'date', 'checkbox'].indexOf(f && f.type) >= 0 ? f.type : 'text',
            required: !!(f && f.required)
        };
    });
}

function toTime(value) {
    if (typeof value === 'number' && isFinite(value)) {
        return value > 1e12 ? value : value * 1000;
    }
    if (typeof value === 'string' && value.trim()) {
        const s = value.trim();
        const n = Number(s);
        if (isFinite(n) && s.length >= 8) { return n > 1e12 ? n : n * 1000; }
        const t = Date.parse(s);
        if (!isNaN(t)) { return t; }
    }
    return 0;
}

function fullName(character) {
    if (!character) { return ''; }
    const mi = character.middleInitial ? String(character.middleInitial).replace(/\.$/, '') + '.' : '';
    return [character.firstName, mi, character.lastName].filter(Boolean).join(' ');
}

function resultFromAdminRecord(kind, rec) {
    const label = RECORD_LABELS[kind] || humanize(kind);
    const fields = [];
    Object.keys(rec).forEach(function (key) {
        if (SKIP_RECORD_KEYS.indexOf(key) >= 0) { return; }
        const val = rec[key];
        if (val === '' || val === null || val === undefined || typeof val === 'object') { return; }
        fields.push({ label: humanize(key), value: String(val) });
    });

    let title = '';
    if (kind === 'licenses') {
        title = [rec.name, rec.licenseClass || rec.type].filter(Boolean).join(' — ');
    } else if (kind === 'vehicleRegistrations') {
        title = [rec.plate, [rec.make, rec.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
    }
    if (!title) {
        const candidates = [rec.title, rec.name, rec.subject, rec.plate, rec.type, rec.callType];
        for (let i = 0; i < candidates.length; i++) {
            if (candidates[i]) { title = String(candidates[i]); break; }
        }
    }
    if (!title) { title = label; }

    const subParts = [];
    if (rec.name && String(rec.name) !== title) { subParts.push(rec.name); }
    if (rec.location) { subParts.push(rec.location); }
    const desc = rec.summary || rec.description || rec.details;
    if (desc) { subParts.push(String(desc)); }
    const subtitle = subParts.join(' · ').slice(0, 180);

    const createdAt = toTime(rec.createdAt) || toTime(rec.submittedAt) || toTime(rec.date) || toTime(rec.time) || toTime(rec.updatedAt);
    return {
        source: 'records',
        id: line(rec.id, 40) || (kind + '-' + Math.random().toString(36).slice(2, 8)),
        kind: kind,
        label: label,
        title: title,
        subtitle: subtitle,
        status: line(rec.status, 40),
        createdAt: createdAt,
        fields: fields
    };
}

function resultFromSubmission(sub) {
    return {
        source: 'submission',
        id: sub.id,
        kind: sub.kind,
        label: sub.label,
        title: sub.title,
        subtitle: sub.subtitle,
        status: sub.status,
        createdAt: sub.createdAt,
        fields: Array.isArray(sub.details) ? sub.details : []
    };
}

function normSearch(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function matchTokens(haystack, query) {
    const tokens = normSearch(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) { return true; }
    const hay = normSearch(haystack);
    return tokens.every(function (t) { return hay.indexOf(t) >= 0; });
}

function cleanFieldMap(input) {
    const src = input && typeof input === 'object' ? input : {};
    const out = {};
    Object.keys(src).forEach(function (key) {
        const val = src[key];
        if (typeof val === 'boolean') { out[key] = val; }
        else if (typeof val === 'number' && isFinite(val)) { out[key] = val; }
        else if (typeof val === 'string') { out[key] = val; }
    });
    return out;
}

function detailsFrom(pairs) {
    return pairs.filter(function (p) { return p && p.label && p.value !== '' && p.value !== null && p.value !== undefined; })
        .map(function (p) { return { label: p.label, value: String(p.value).slice(0, 500) }; });
}

async function handle(req, res, ctx, pathname) {
    const action = pathname.slice(PREFIX.length).replace(/\/+$/, '');
    const method = req.method;
    const clientId = clientIdOf(req);
    const civ = ctx.civilians;

    if (!civ) { return json(res, 503, { error: 'Civilian service unavailable' }); }
    if (!clientId) { return json(res, 400, { error: 'Missing or invalid client id' }); }

    const adminData = ctx.admin.publicData();
    const website = ctx.publicConfig();
    const geo = website.geo || {};
    const emergencyNumber = line(geo.emergencyNumber, 8) || '911';

    function servers() {
        return (Array.isArray(adminData.servers) ? adminData.servers : [])
            .filter(function (s) { return s && s.enabled !== false; })
            .map(function (s) { return { id: s.id, name: s.name || 'Server', description: s.description || '', connectUrl: s.connectUrl || '' }; });
    }

    function serverName(serverId) {
        const found = servers().find(function (s) { return s.id === serverId; });
        return found ? found.name : '';
    }

    function maxCharacters() {
        const lim = adminData.limits || {};
        return lim.maxCivilianCharacters > 0 ? lim.maxCivilianCharacters : 100;
    }

    if (action === 'data' && method === 'GET') {
        const templates = (Array.isArray(adminData.recordTemplates) ? adminData.recordTemplates : []).map(function (t) {
            return { id: t.id, name: t.name, fields: templateFields(t) };
        });
        return json(res, 200, {
            characters: civ.listCharacters(clientId),
            submissions: civ.listSubmissions(clientId),
            servers: servers(),
            templates: templates,
            limits: adminData.limits || {},
            geo: geo,
            emergencyNumber: emergencyNumber
        });
    }

    if (method !== 'POST') { return json(res, 404, { error: 'Not found' }); }

    const body = await readJson(req);
    if (body === null) { return json(res, 400, { error: 'Invalid request body' }); }

    if (action === 'character/save') {
        const result = body.id
            ? civ.updateCharacter(clientId, line(body.id, 40), body.character)
            : civ.createCharacter(clientId, body.character, maxCharacters());
        if (result.error) { return json(res, 400, { error: result.error }); }
        return json(res, 200, { character: result.character, characters: civ.listCharacters(clientId) });
    }

    if (action === 'character/remove') {
        const result = civ.deleteCharacter(clientId, line(body.id, 40));
        if (result.error) { return json(res, 400, { error: result.error }); }
        return json(res, 200, { ok: true, characters: civ.listCharacters(clientId) });
    }

    if (action === 'records/lookup') {
        const character = civ.getCharacter(clientId, line(body.characterId, 40));
        if (!character) { return json(res, 403, { error: 'Citizen not found' }); }
        const ownerName = fullName(character);
        const query = line(body.query, 80) || ownerName;

        const results = [];
        // 本客户端对当前市民的提交（驾照、车辆、报告、911）
        const ownSubs = civ.listSubmissions(clientId);
        const mirroredIds = {};
        ownSubs.forEach(function (s) { mirroredIds[s.id] = true; });
        const submissions = ownSubs.filter(function (s) {
            return s.characterId === character.id;
        });
        submissions.forEach(function (sub) {
            const detailText = (sub.details || []).map(function (d) { return d.label + ' ' + d.value; }).join(' ');
            const hay = [sub.label, sub.title, sub.subtitle, sub.status, detailText, ownerName, character.aka || ''].join(' ');
            if (matchTokens(hay, query)) { results.push(resultFromSubmission(sub)); }
        });

        // 管理后台记录库中与该市民相关的记录（跳过由本门户提交镜像生成的记录，避免重复）
        const records = adminData.records && typeof adminData.records === 'object' ? adminData.records : {};
        RECORD_ORDER.forEach(function (kind) {
            const arr = Array.isArray(records[kind]) ? records[kind] : [];
            arr.forEach(function (rec) {
                if (!rec || typeof rec !== 'object') { return; }
                if (rec.id && mirroredIds[rec.id]) { return; }
                const hay = [JSON.stringify(rec), RECORD_LABELS[kind] || kind].join(' ');
                if (matchTokens(hay, query)) { results.push(resultFromAdminRecord(kind, rec)); }
            });
        });

        results.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
        return json(res, 200, { query: query, results: results.slice(0, 80) });
    }

    if (action === 'report') {
        const character = civ.getCharacter(clientId, line(body.characterId, 40));
        if (!character) { return json(res, 403, { error: 'Citizen not found' }); }
        const ownerName = fullName(character);
        const kind = line(body.kind, 20);
        const fields = cleanFieldMap(body.fields);
        const sName = serverName(line(body.serverId, 40));
        let storedFields = {};
        let label = 'Report';
        let title = 'Report';
        let subtitle = ownerName;
        let details = [];
        let templateId = '';
        let templateName = '';
        let mirrorKind = '';
        let mirrorRecord = null;

        if (kind === 'license') {
            const licenseClass = line(fields.licenseClass, 40);
            if (!licenseClass) { return json(res, 400, { error: 'License class is required' }); }
            const endorsements = line(fields.endorsements, 120);
            const restrictions = line(fields.restrictions, 120);
            const notes = multi(fields.notes, 500);
            storedFields = { licenseClass: licenseClass, endorsements: endorsements, restrictions: restrictions, notes: notes };
            label = 'Driver License';
            title = licenseClass + ' application';
            details = detailsFrom([
                { label: 'Citizen', value: ownerName },
                { label: 'License class', value: licenseClass },
                { label: 'Endorsements', value: endorsements },
                { label: 'Restrictions', value: restrictions },
                { label: 'Notes', value: notes },
                { label: 'Server', value: sName }
            ]);
            mirrorKind = 'licenses';
            mirrorRecord = {
                name: ownerName,
                dob: character.dob || '',
                licenseClass: licenseClass,
                endorsements: endorsements,
                restrictions: restrictions,
                notes: notes,
                status: 'Pending Review',
                source: 'Civilian Portal',
                submittedAt: new Date().toISOString(),
                characterId: character.id
            };
        } else if (kind === 'vehicle') {
            const plate = line(fields.plate, 16);
            const make = line(fields.make, 40);
            const model = line(fields.model, 40);
            if (!plate || !make) { return json(res, 400, { error: 'Plate and make are required' }); }
            const year = line(fields.year, 4);
            const color = line(fields.color, 30);
            const vin = line(fields.vin, 30);
            const notes = multi(fields.notes, 500);
            storedFields = { plate: plate, make: make, model: model, year: year, color: color, vin: vin, notes: notes };
            label = 'Vehicle Registration';
            title = [plate, [make, model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
            details = detailsFrom([
                { label: 'Citizen', value: ownerName },
                { label: 'Plate', value: plate },
                { label: 'Make', value: make },
                { label: 'Model', value: model },
                { label: 'Year', value: year },
                { label: 'Color', value: color },
                { label: 'VIN', value: vin },
                { label: 'Notes', value: notes },
                { label: 'Server', value: sName }
            ]);
            mirrorKind = 'vehicleRegistrations';
            mirrorRecord = {
                name: ownerName,
                plate: plate,
                make: make,
                model: model,
                year: year,
                color: color,
                vin: vin,
                notes: notes,
                status: 'Pending Review',
                source: 'Civilian Portal',
                submittedAt: new Date().toISOString(),
                characterId: character.id
            };
        } else if (kind === 'report') {
            templateId = line(body.templateId, 40);
            const templates = Array.isArray(adminData.recordTemplates) ? adminData.recordTemplates : [];
            const template = templates.find(function (t) { return t.id === templateId; });
            if (!template) { return json(res, 400, { error: 'Record type not found' }); }
            templateName = template.name || 'Report';
            const defs = templateFields(template);
            const missing = [];
            let summaryValue = '';
            defs.forEach(function (def) {
                let val;
                if (def.type === 'checkbox') { val = !!fields[def.key]; }
                else if (def.type === 'number') {
                    val = line(fields[def.key], 20);
                    if (val && !/^-?\d+(\.\d+)?$/.test(val)) { val = ''; }
                } else if (def.type === 'textarea') { val = multi(fields[def.key], 1000); }
                else { val = line(fields[def.key], 200); }
                const display = typeof val === 'boolean' ? (val ? 'Yes' : 'No') : String(val || '');
                if (def.required && !display) { missing.push(def.label); }
                storedFields[def.key] = val;
                if (display && !(typeof val === 'boolean' && !val)) {
                    details.push({ label: def.label, value: display });
                }
                if (!summaryValue && typeof val === 'string' && val) { summaryValue = val; }
            });
            if (missing.length) { return json(res, 400, { error: 'Required fields: ' + missing.join(', ') }); }
            label = templateName;
            title = summaryValue ? templateName + ' — ' + summaryValue.slice(0, 60) : templateName;
            details = detailsFrom([{ label: 'Citizen', value: ownerName }].concat(details));
        } else {
            return json(res, 400, { error: 'Unsupported request type' });
        }

        const added = civ.addSubmission(clientId, {
            characterId: character.id,
            kind: kind,
            label: label,
            title: title,
            subtitle: subtitle,
            status: 'Pending review',
            templateId: templateId,
            templateName: templateName,
            serverId: line(body.serverId, 40),
            serverName: sName,
            fields: storedFields,
            details: details
        });
        if (added.error) { return json(res, 400, { error: added.error }); }

        // 驾照 / 车辆登记同步写入管理后台记录库，便于 CAD 与后台查看
        if (mirrorRecord) {
            mirrorRecord.id = added.submission.id;
            ctx.admin.appendRecord(mirrorKind, mirrorRecord, 'civilian:' + ownerName);
            if (ctx.broadcastAdminChange) { ctx.broadcastAdminChange(); }
        }

        return json(res, 200, { submission: resultFromSubmission(added.submission) });
    }

    if (action === 'emergency') {
        const character = civ.getCharacter(clientId, line(body.characterId, 40));
        if (!character) { return json(res, 403, { error: 'Citizen not found' }); }
        const ownerName = fullName(character);
        const type = ['Police', 'Fire', 'EMS', 'Other'].indexOf(body.emergencyType) >= 0 ? body.emergencyType : 'Other';
        const caller = line(body.caller, 80) || ownerName;
        const location = line(body.location, 120);
        const description = multi(body.description, 500);
        if (!caller) { return json(res, 400, { error: 'Caller name is required' }); }
        if (!location) { return json(res, 400, { error: 'Location is required' }); }
        if (!description) { return json(res, 400, { error: 'Description is required' }); }

        const sId = line(body.serverId, 40);
        const sName = serverName(sId);
        const label = emergencyNumber + ' Call';
        const title = type + ' — ' + location;
        const details = detailsFrom([
            { label: 'Type', value: type },
            { label: 'Caller', value: caller },
            { label: 'Location', value: location },
            { label: 'Description', value: description },
            { label: 'Server', value: sName }
        ]);
        const added = civ.addSubmission(clientId, {
            characterId: character.id,
            kind: 'emergency',
            label: label,
            title: title,
            subtitle: caller,
            status: 'Received',
            serverId: sId,
            serverName: sName,
            fields: { emergencyType: type, caller: caller, location: location, description: description },
            details: details
        });
        if (added.error) { return json(res, 400, { error: added.error }); }

        ctx.admin.appendRecord('emergencyCalls', {
            id: added.submission.id,
            title: title,
            type: type,
            caller: caller,
            location: location,
            description: description,
            status: 'Received',
            server: sName,
            submittedBy: ownerName,
            characterId: character.id,
            submittedAt: new Date().toISOString()
        }, 'civilian:' + caller);
        if (ctx.broadcastAdminChange) { ctx.broadcastAdminChange(); }

        return json(res, 200, { submission: resultFromSubmission(added.submission) });
    }

    return json(res, 404, { error: 'Not found' });
}

module.exports = [{
    prefix: PREFIX,
    handler(req, res, ctx, pathname) {
        handle(req, res, ctx, pathname).catch(function (err) {
            json(res, 500, { error: 'Server error' });
        });
    }
}];
