'use strict';

// 管理员数据存储与业务逻辑：账户、权限密钥、代码表、记录模板、日志等
// 数据持久化在 config/admin.json；密码使用 scrypt + 随机盐，不保存明文
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LOG_LIMIT = 400;
const ASSIGNABLE_ROLES = ['admin', 'moderator', 'dispatcher'];
// 后台分区权限：owner 固定全部，其余账户按 permissions 数组放行
const SECTIONS = ['access', 'customization', 'records', 'integrations', 'system'];
const ROLE_SECTIONS = {
    admin: SECTIONS.slice(),
    moderator: ['customization', 'records'],
    dispatcher: ['records']
};

function cleanSections(list, fallback) {
    if (!Array.isArray(list)) { return (fallback || []).slice(); }
    const out = [];
    SECTIONS.forEach(function (id) { if (list.indexOf(id) >= 0) { out.push(id); } });
    return out;
}
const PRIORITIES = ['low', 'medium', 'high'];
const TONES = ['chime', 'ping', 'alert', 'beep', 'none'];
const TRIGGERS = ['call_created', 'unit_status_changed', 'player_joined', 'record_created'];
const ACTIONS = ['notify_dispatch', 'play_sound', 'log_event', 'webhook'];
const FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'checkbox'];
const WIPE_TARGETS = ['recordTemplates', 'penalCodes', 'tenCodes', 'addresses', 'logs'];

function uid(prefix) {
    return prefix + '_' + crypto.randomBytes(4).toString('hex');
}

function text(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 120);
}

function multiline(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max || 500);
}

function color(value, fallback) {
    const s = String(value || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

function number(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) { return fallback; }
    return Math.max(min, Math.min(max, n));
}

function slugList(list, maxItems, maxLen) {
    if (!Array.isArray(list)) { return []; }
    return list.map(function (v) { return text(v, maxLen || 30); }).filter(Boolean).slice(0, maxItems || 20);
}

function hashPassword(password, salt) {
    return crypto.scryptSync(String(password), salt, 32).toString('hex');
}

function seedData() {
    const salt = crypto.randomBytes(16).toString('hex');
    const now = Date.now();
    const ownerId = uid('acc');
    return {
        version: 1,
        ownerId: ownerId,
        accounts: [{
            id: ownerId,
            username: 'admin',
            displayName: 'Administrator',
            unit: 'A-01',
            role: 'owner',
            permissions: SECTIONS.slice(),
            passwordHash: hashPassword('t3admin', salt),
            salt: salt,
            disabled: false,
            createdAt: now,
            lastLogin: null
        }],
        keys: [],
        unitIdentifiers: [
            { id: uid('uid'), label: 'Badge Number', type: 'number', required: true },
            { id: uid('uid'), label: 'Callsign', type: 'text', required: true }
        ],
        unitGroups: [],
        limits: {
            maxAccounts: 25,
            maxDepartments: 16,
            maxRecords: 500,
            maxCivilianCharacters: 2,
            requireApproval: false
        },
        unitStatuses: [
            { id: uid('us'), code: '10-8', label: 'Available', color: '#5f9c82', default: true },
            { id: uid('us'), code: '10-6', label: 'Busy', color: '#a89a5f', default: false },
            { id: uid('us'), code: '10-7', label: 'Out of Service', color: '#8b929c', default: false },
            { id: uid('us'), code: 'CODE 6', label: 'Investigating', color: '#5f7ea8', default: false },
            { id: uid('us'), code: 'CODE 4', label: 'No Further Action', color: '#6b717c', default: false }
        ],
        callTypes: [
            { id: uid('ct'), code: '911', label: '911 Hang-up', priority: 'high', color: '#b0603f' },
            { id: uid('ct'), code: 'TC', label: 'Traffic Collision', priority: 'medium', color: '#a89a5f' },
            { id: uid('ct'), code: 'TS', label: 'Traffic Stop', priority: 'low', color: '#5f7ea8' },
            { id: uid('ct'), code: 'DOM', label: 'Domestic Disturbance', priority: 'high', color: '#b0603f' },
            { id: uid('ct'), code: 'MED', label: 'Medical Emergency', priority: 'high', color: '#5f9c82' },
            { id: uid('ct'), code: 'ALM', label: 'Fire Alarm', priority: 'medium', color: '#b0603f' },
            { id: uid('ct'), code: 'WEL', label: 'Welfare Check', priority: 'low', color: '#9188b8' }
        ],
        quickLinks: [],
        automations: [
            { id: uid('au'), name: 'Broadcast new calls', trigger: 'call_created', action: 'notify_dispatch', target: 'dispatch', enabled: true }
        ],
        sounds: {
            enabled: true,
            volume: 0.6,
            events: { call: 'chime', message: 'ping', alert: 'alert' }
        },
        discord: { webhookUrl: '', alerts: { call: true, unit: true, record: false, audit: false } },
        servers: [
            { id: uid('srv'), name: 'Main server', connectUrl: '', enabled: true }
        ],
        soundboard: [
            { id: uid('sb'), label: 'Dispatch Beep', tone: 'beep', url: '', color: '#5f7ea8' },
            { id: uid('sb'), label: 'Attention', tone: 'alert', url: '', color: '#b0603f' },
            { id: uid('sb'), label: 'Chime', tone: 'chime', url: '', color: '#a89a5f' },
            { id: uid('sb'), label: 'Ping', tone: 'ping', url: '', color: '#5f9c82' }
        ],
        quickIntel: [
            { id: uid('qi'), label: 'Traffic stop', text: 'Unit out on a traffic stop. Plate and location to follow.' },
            { id: uid('qi'), label: 'Backup request', text: 'Requesting additional units to my location, code 3.' }
        ],
        tenCodes: [
            { id: uid('tc'), code: '10-4', meaning: 'Acknowledged' },
            { id: uid('tc'), code: '10-20', meaning: 'Location' },
            { id: uid('tc'), code: '10-22', meaning: 'Disregard' },
            { id: uid('tc'), code: '10-50', meaning: 'Traffic collision' },
            { id: uid('tc'), code: '10-97', meaning: 'Arrived on scene' },
            { id: uid('tc'), code: '10-99', meaning: 'Wanted or stolen' }
        ],
        penalCodes: [
            { id: uid('pc'), code: 'PC 459', title: 'Burglary', cls: 'Felony', fine: 5000, jailMonths: 36, description: 'Unlawful entry into a structure with intent to commit a crime.' },
            { id: uid('pc'), code: 'VC 22350', title: 'Basic Speed Law', cls: 'Infraction', fine: 250, jailMonths: 0, description: 'Driving at a speed unsafe for current conditions.' },
            { id: uid('pc'), code: 'PC 240', title: 'Assault', cls: 'Misdemeanor', fine: 1500, jailMonths: 6, description: 'Unlawful attempt to injure another person.' }
        ],
        addresses: [
            { id: uid('ad'), street: '1400 Imperial Ave', city: 'San Diego', postal: '92101', zone: 'Central' },
            { id: uid('ad'), street: '100 Park Blvd', city: 'San Diego', postal: '92101', zone: 'Central' }
        ],
        searchTypes: [
            { id: uid('st'), label: 'Person', fields: ['name', 'dob', 'license'] },
            { id: uid('st'), label: 'Vehicle', fields: ['plate', 'vin', 'make', 'model'] },
            { id: uid('st'), label: 'Address', fields: ['street', 'city', 'postal'] }
        ],
        recordTemplates: [
            {
                id: uid('rt'),
                name: 'Incident Report',
                fields: [
                    { key: 'summary', label: 'Summary', type: 'textarea' },
                    { key: 'location', label: 'Location', type: 'text' },
                    { key: 'involved', label: 'Involved Parties', type: 'text' }
                ]
            },
            {
                id: uid('rt'),
                name: 'Field Interview',
                fields: [
                    { key: 'subject', label: 'Subject', type: 'text' },
                    { key: 'notes', label: 'Notes', type: 'textarea' }
                ]
            }
        ],
        ai: { enabled: false, requests: 0, tokens: 0 },
        logs: [{
            id: uid('log'),
            time: now,
            actor: 'system',
            action: 'community.create',
            detail: 'Community initialized'
        }]
    };
}

// 每个集合的清洗规则：只保留白名单字段并限制长度
const CLEANERS = {
    unitStatuses: function (items) {
        let seenDefault = false;
        return items.slice(0, 80).map(function (it) {
            const isDefault = !!it.default && !seenDefault;
            if (isDefault) { seenDefault = true; }
            return {
                id: text(it.id, 20) || uid('us'),
                code: text(it.code, 16),
                label: text(it.label, 40),
                color: color(it.color, '#8b929c'),
                default: isDefault
            };
        }).filter(function (it) { return it.code || it.label; });
    },
    callTypes: function (items) {
        return items.slice(0, 80).map(function (it) {
            return {
                id: text(it.id, 20) || uid('ct'),
                code: text(it.code, 8),
                label: text(it.label, 50),
                priority: PRIORITIES.indexOf(it.priority) >= 0 ? it.priority : 'medium',
                color: color(it.color, '#a89a5f')
            };
        }).filter(function (it) { return it.label; });
    },
    quickLinks: function (items) {
        return items.slice(0, 60).map(function (it) {
            return {
                id: text(it.id, 20) || uid('ql'),
                label: text(it.label, 40),
                url: text(it.url, 300)
            };
        }).filter(function (it) { return it.label && it.url; });
    },
    automations: function (items) {
        return items.slice(0, 60).map(function (it) {
            return {
                id: text(it.id, 20) || uid('au'),
                name: text(it.name, 50),
                trigger: TRIGGERS.indexOf(it.trigger) >= 0 ? it.trigger : 'call_created',
                action: ACTIONS.indexOf(it.action) >= 0 ? it.action : 'log_event',
                target: text(it.target, 80),
                enabled: !!it.enabled
            };
        }).filter(function (it) { return it.name; });
    },
    sounds: function (value) {
        const events = (value && value.events) || {};
        return {
            enabled: value ? !!value.enabled : true,
            volume: value ? number(value.volume, 0, 1, 0.6) : 0.6,
            events: {
                call: TONES.indexOf(events.call) >= 0 ? events.call : 'chime',
                message: TONES.indexOf(events.message) >= 0 ? events.message : 'ping',
                alert: TONES.indexOf(events.alert) >= 0 ? events.alert : 'alert'
            }
        };
    },
    soundboard: function (items) {
        return items.slice(0, 40).map(function (it) {
            const tone = TONES.indexOf(it.tone) >= 0 && it.tone !== 'none' ? it.tone : 'beep';
            const rawUrl = text(it.url, 300);
            const url = /^https?:\/\//i.test(rawUrl) || (rawUrl.charAt(0) === '/' && rawUrl.charAt(1) !== '/') ? rawUrl : '';
            return {
                id: text(it.id, 20) || uid('sb'),
                label: text(it.label, 30),
                tone: tone,
                url: url,
                color: color(it.color, '#8b929c')
            };
        }).filter(function (it) { return it.label; });
    },
    quickIntel: function (items) {
        return items.slice(0, 60).map(function (it) {
            return {
                id: text(it.id, 20) || uid('qi'),
                label: text(it.label, 40),
                text: multiline(it.text, 500)
            };
        }).filter(function (it) { return it.label; });
    },
    tenCodes: function (items) {
        return items.slice(0, 300).map(function (it) {
            return {
                id: text(it.id, 20) || uid('tc'),
                code: text(it.code, 12),
                meaning: text(it.meaning, 80)
            };
        }).filter(function (it) { return it.code; });
    },
    penalCodes: function (items) {
        return items.slice(0, 500).map(function (it) {
            const cls = ['Infraction', 'Misdemeanor', 'Felony'].indexOf(it.cls) >= 0 ? it.cls : 'Misdemeanor';
            return {
                id: text(it.id, 20) || uid('pc'),
                code: text(it.code, 24),
                title: text(it.title, 80),
                cls: cls,
                fine: number(it.fine, 0, 10000000, 0),
                jailMonths: number(it.jailMonths, 0, 1200, 0),
                description: multiline(it.description, 500)
            };
        }).filter(function (it) { return it.code || it.title; });
    },
    addresses: function (items) {
        return items.slice(0, 500).map(function (it) {
            return {
                id: text(it.id, 20) || uid('ad'),
                street: text(it.street, 100),
                city: text(it.city, 60),
                postal: text(it.postal, 12),
                zone: text(it.zone, 30)
            };
        }).filter(function (it) { return it.street; });
    },
    searchTypes: function (items) {
        return items.slice(0, 60).map(function (it) {
            return {
                id: text(it.id, 20) || uid('st'),
                label: text(it.label, 40),
                fields: slugList(it.fields, 16, 30)
            };
        }).filter(function (it) { return it.label; });
    },
    recordTemplates: function (items) {
        return items.slice(0, 100).map(function (it) {
            const fields = Array.isArray(it.fields) ? it.fields.slice(0, 40) : [];
            return {
                id: text(it.id, 20) || uid('rt'),
                name: text(it.name, 50),
                fields: fields.map(function (f) {
                    return {
                        key: text(f.key, 40).replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase(),
                        label: text(f.label, 60),
                        type: FIELD_TYPES.indexOf(f.type) >= 0 ? f.type : 'text',
                        required: !!f.required,
                        readOnly: !!f.readOnly,
                        supervisorOnly: !!f.supervisorOnly,
                        limitedEdit: !!f.limitedEdit,
                        showInLookup: !!f.showInLookup
                    };
                }).filter(function (f) { return f.key || f.label; })
            };
        }).filter(function (it) { return it.name; });
    },
    unitIdentifiers: function (items) {
        return items.slice(0, 30).map(function (it) {
            return {
                id: text(it.id, 20) || uid('uid'),
                label: text(it.label, 40),
                type: ['text', 'number', 'select'].indexOf(it.type) >= 0 ? it.type : 'text',
                required: !!it.required
            };
        }).filter(function (it) { return it.label; });
    },
    unitGroups: function (items) {
        return items.slice(0, 60).map(function (it) {
            return {
                id: text(it.id, 20) || uid('ug'),
                name: text(it.name, 50),
                members: slugList(it.members, 30, 30)
            };
        }).filter(function (it) { return it.name; });
    },
    limits: function (value) {
        const v = value || {};
        return {
            maxAccounts: Math.round(number(v.maxAccounts, 1, 200, 25)),
            maxDepartments: Math.round(number(v.maxDepartments, 1, 32, 16)),
            maxRecords: Math.round(number(v.maxRecords, 0, 5000, 500)),
            maxCivilianCharacters: Math.round(number(v.maxCivilianCharacters, 0, 50, 2)),
            requireApproval: !!v.requireApproval
        };
    },
    discord: function (value) {
        const v = value || {};
        const alerts = v.alerts || {};
        let webhookUrl = text(v.webhookUrl, 300);
        if (webhookUrl && !/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//i.test(webhookUrl)) { webhookUrl = ''; }
        return {
            webhookUrl: webhookUrl,
            alerts: {
                call: alerts.call !== false,
                unit: alerts.unit !== false,
                record: !!alerts.record,
                audit: !!alerts.audit
            }
        };
    },
    servers: function (items) {
        return (Array.isArray(items) ? items : []).slice(0, 20).map(function (it) {
            return {
                id: text(it.id, 20) || uid('srv'),
                name: text(it.name, 40),
                connectUrl: text(it.connectUrl, 200),
                enabled: it.enabled !== false
            };
        }).filter(function (it) { return it.name; });
    }
};

const COLLECTIONS = Object.keys(CLEANERS);

module.exports = function createAdmin(filePath) {
    let data = null;

    function persist() {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 4) + '\n');
    }

    function ensure() {
        if (data) { return data; }
        try {
            const raw = fs.readFileSync(filePath, 'utf8');
            data = JSON.parse(raw);
        } catch (err) {
            data = seedData();
            persist();
            return data;
        }
        // 补齐缺失集合，兼容旧文件
        const seed = seedData();
        Object.keys(seed).forEach(function (key) {
            if (data[key] === undefined) { data[key] = key === 'accounts' || key === 'logs' ? [] : seed[key]; }
        });
        if (!Array.isArray(data.accounts) || !data.accounts.length) {
            data.accounts = seed.accounts;
            data.ownerId = seed.ownerId;
            persist();
        }
        return data;
    }

    function findAccount(id) {
        return ensure().accounts.find(function (a) { return a.id === id; }) || null;
    }

    function accountPermissions(a) {
        if (a.role === 'owner' || a.id === ensure().ownerId) { return SECTIONS.slice(); }
        if (Array.isArray(a.permissions)) { return cleanSections(a.permissions, ROLE_SECTIONS[a.role] || []); }
        return (ROLE_SECTIONS[a.role] || []).slice();
    }

    function publicAccount(a) {
        return {
            id: a.id,
            username: a.username,
            displayName: a.displayName,
            unit: a.unit,
            role: a.role,
            permissions: accountPermissions(a),
            disabled: !!a.disabled,
            createdAt: a.createdAt,
            lastLogin: a.lastLogin
        };
    }

    function publicData() {
        const d = ensure();
        const out = {
            ownerId: d.ownerId,
            accounts: d.accounts.map(publicAccount),
            keys: d.keys,
            ai: d.ai,
            logs: d.logs.slice(0, LOG_LIMIT)
        };
        COLLECTIONS.forEach(function (name) { out[name] = d[name]; });
        return out;
    }

    function addLog(actor, action, detail) {
        const d = ensure();
        d.logs.unshift({
            id: uid('log'),
            time: Date.now(),
            actor: actor || 'system',
            action: action,
            detail: detail || ''
        });
        if (d.logs.length > LOG_LIMIT) { d.logs.length = LOG_LIMIT; }
    }

    function auth(username, password) {
        const d = ensure();
        const name = text(username, 40).toLowerCase();
        const account = d.accounts.find(function (a) { return a.username === name; });
        if (!account || account.disabled) { return null; }
        const attempt = Buffer.from(hashPassword(password || '', account.salt), 'hex');
        const stored = Buffer.from(account.passwordHash, 'hex');
        if (attempt.length !== stored.length || !crypto.timingSafeEqual(attempt, stored)) { return null; }
        account.lastLogin = Date.now();
        addLog(account.username, 'account.login', 'Signed in to admin');
        persist();
        return publicAccount(account);
    }

    function saveAccount(payload, actor) {
        const d = ensure();
        const p = payload || {};
        const username = text(p.username, 24).toLowerCase();
        const displayName = text(p.displayName, 40) || username;
        const unit = text(p.unit, 16);
        if (!/^[a-z0-9._-]{3,24}$/.test(username)) { return { error: 'Username must be 3-24 characters (letters, numbers, . _ -)' }; }

        if (p.id) {
            const account = findAccount(p.id);
            if (!account) { return { error: 'Account not found' }; }
            if (d.accounts.some(function (a) { return a.id !== account.id && a.username === username; })) {
                return { error: 'Username already in use' };
            }
            account.username = username;
            account.displayName = displayName;
            account.unit = unit;
            if (account.role !== 'owner') {
                account.role = ASSIGNABLE_ROLES.indexOf(p.role) >= 0 ? p.role : account.role;
                account.disabled = !!p.disabled;
                if (Array.isArray(p.permissions)) {
                    const perms = cleanSections(p.permissions);
                    if (!perms.length) { return { error: 'Select at least one admin section' }; }
                    account.permissions = perms;
                }
            }
            if (p.password) {
                if (String(p.password).length < 4) { return { error: 'Password must be at least 4 characters' }; }
                account.salt = crypto.randomBytes(16).toString('hex');
                account.passwordHash = hashPassword(p.password, account.salt);
            }
            addLog(actor, 'account.update', 'Updated account ' + account.username);
            persist();
            return { account: publicAccount(account) };
        }

        if (d.accounts.length >= d.limits.maxAccounts) { return { error: 'Account limit reached (' + d.limits.maxAccounts + ')' }; }
        if (d.accounts.some(function (a) { return a.username === username; })) { return { error: 'Username already in use' }; }
        if (!p.password || String(p.password).length < 4) { return { error: 'Password must be at least 4 characters' }; }
        const salt = crypto.randomBytes(16).toString('hex');
        const role = ASSIGNABLE_ROLES.indexOf(p.role) >= 0 ? p.role : 'dispatcher';
        let permissions = (ROLE_SECTIONS[role] || []).slice();
        if (Array.isArray(p.permissions)) {
            permissions = cleanSections(p.permissions);
            if (!permissions.length) { return { error: 'Select at least one admin section' }; }
        }
        const account = {
            id: uid('acc'),
            username: username,
            displayName: displayName,
            unit: unit,
            role: role,
            permissions: permissions,
            passwordHash: hashPassword(p.password, salt),
            salt: salt,
            disabled: false,
            createdAt: Date.now(),
            lastLogin: null
        };
        d.accounts.push(account);
        addLog(actor, 'account.create', 'Created account ' + account.username);
        persist();
        return { account: publicAccount(account) };
    }

    function deleteAccount(id, actor) {
        const d = ensure();
        const account = findAccount(id);
        if (!account) { return { error: 'Account not found' }; }
        if (account.role === 'owner' || account.id === d.ownerId) { return { error: 'The community owner cannot be deleted. Transfer ownership first.' }; }
        d.accounts = d.accounts.filter(function (a) { return a.id !== id; });
        addLog(actor, 'account.delete', 'Deleted account ' + account.username);
        persist();
        return { ok: true };
    }

    function createKey(payload, actor) {
        const d = ensure();
        const p = payload || {};
        if (d.keys.length >= 50) { return { error: 'Key limit reached' }; }
        const key = {
            id: uid('key'),
            label: text(p.label, 40) || 'Integration key',
            role: ['integration', 'readonly'].indexOf(p.role) >= 0 ? p.role : 'integration',
            key: 't3k_' + crypto.randomBytes(18).toString('hex'),
            createdAt: Date.now(),
            lastUsed: null
        };
        d.keys.push(key);
        addLog(actor, 'key.create', 'Created key "' + key.label + '"');
        persist();
        return { key: key };
    }

    function deleteKey(id, actor) {
        const d = ensure();
        const key = d.keys.find(function (k) { return k.id === id; });
        if (!key) { return { error: 'Key not found' }; }
        d.keys = d.keys.filter(function (k) { return k.id !== id; });
        addLog(actor, 'key.delete', 'Deleted key "' + key.label + '"');
        persist();
        return { ok: true };
    }

    function verifyKey(token) {
        const d = ensure();
        const match = d.keys.find(function (k) { return k.key === token; });
        if (!match) { return false; }
        if (!match.lastUsed || Date.now() - match.lastUsed > 60000) {
            match.lastUsed = Date.now();
            persist();
        }
        return true;
    }

    function saveCollection(name, value, actor) {
        const d = ensure();
        const cleaner = CLEANERS[name];
        if (!cleaner) { return { error: 'Unknown collection' }; }
        const cleaned = cleaner(value);
        d[name] = cleaned;
        addLog(actor, 'data.update', 'Saved ' + name + ' (' + (Array.isArray(cleaned) ? cleaned.length : 'settings') + ')');
        persist();
        return { value: cleaned };
    }

    function clearLogs(actor) {
        const d = ensure();
        d.logs = [{
            id: uid('log'),
            time: Date.now(),
            actor: actor,
            action: 'logs.clear',
            detail: 'Cleared audit logs'
        }];
        persist();
        return { ok: true };
    }

    function wipe(targets, actor) {
        const d = ensure();
        const list = Array.isArray(targets) ? targets.filter(function (t) { return WIPE_TARGETS.indexOf(t) >= 0; }) : [];
        if (!list.length) { return { error: 'Nothing selected' }; }
        list.forEach(function (t) {
            if (t === 'logs') { d.logs = []; } else { d[t] = []; }
        });
        addLog(actor, 'danger.wipe', 'Wiped: ' + list.join(', '));
        persist();
        return { ok: true, wiped: list };
    }

    function transfer(accountId, actor) {
        const d = ensure();
        const target = findAccount(accountId);
        if (!target) { return { error: 'Account not found' }; }
        if (target.disabled) { return { error: 'Cannot transfer to a disabled account' }; }
        if (target.id === d.ownerId) { return { error: 'Account already owns the community' }; }
        const current = findAccount(d.ownerId);
        if (current) { current.role = 'admin'; }
        target.role = 'owner';
        target.disabled = false;
        d.ownerId = target.id;
        addLog(actor, 'danger.transfer', 'Transferred ownership to ' + target.username);
        persist();
        return { ok: true };
    }

    function reset() {
        data = seedData();
        persist();
        return data;
    }

    ensure();

    return {
        publicData: publicData,
        auth: auth,
        saveAccount: saveAccount,
        deleteAccount: deleteAccount,
        createKey: createKey,
        deleteKey: deleteKey,
        verifyKey: verifyKey,
        saveCollection: saveCollection,
        clearLogs: clearLogs,
        wipe: wipe,
        transfer: transfer,
        reset: reset,
        addLog: addLog,
        log: function (actor, action, detail) {
            addLog(actor, action, detail);
            persist();
        },
        accountCount: function () { return ensure().accounts.length; },
        limits: function () { return ensure().limits; }
    };
};
