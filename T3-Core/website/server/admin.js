'use strict';

// 管理员数据存储与业务逻辑：账户、权限密钥、代码表、记录模板、日志等
// 数据持久化在 config/admin.json；密码使用 scrypt + 随机盐，不保存明文
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const RAPID_QUESTIONS = require('./rapidDefaults');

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
// 记录料库类型：清空记录与索引统计按这些键遍历
const RECORD_KEYS = ['civilians', 'dispatchCalls', 'emergencyCalls', 'arrests', 'bolos', 'warrants', 'generalCitations', 'vehicleCitations', 'vehicleRegistrations', 'licenses'];
const ACCOUNT_STATUSES = ['active', 'suspended', 'banned'];
const ANSWER_TYPES = ['text', 'number', 'address', 'truefalse', 'multiplechoice'];
const AUTOMATION_TRIGGERS = ['created', 'saved'];
const AUTOMATION_OPS = ['equals', 'not_equals', 'contains', 'empty', 'not_empty'];
// 通知音效事件与默认合成提示音（14 个事件）
const SOUND_EVENT_KEYS = ['call_assigned', 'call_removed', 'call_priority', 'dispatch_update', 'call_closed', 'dispatch_note', 'new_call', 'emergency_call', 'unit_message', 'unit_emergency', 'signal_activated', 'signal_cleared', 'status_updated', 'timer_expired'];
const SOUND_EVENT_TONES = {
    call_assigned: 'chime', call_removed: 'ping', call_priority: 'beep', dispatch_update: 'ping',
    call_closed: 'chime', dispatch_note: 'ping', new_call: 'alert', emergency_call: 'alert',
    unit_message: 'ping', unit_emergency: 'alert', signal_activated: 'beep', signal_cleared: 'beep',
    status_updated: 'ping', timer_expired: 'chime'
};
// 事件与内置音频文件的对应关系：音效位于 media/audio/notifications/{tone,voice}/<file>.mp3
const SOUND_EVENT_FILES = {
    call_assigned: 'callAssigned', call_removed: 'callRemoved', call_priority: 'callPriority',
    dispatch_update: 'callEdit', call_closed: 'callClose', dispatch_note: 'dispatchNote',
    new_call: 'callOpen', emergency_call: 'emergencyCall', unit_message: 'chat',
    unit_emergency: 'panic', signal_activated: 'signal', signal_cleared: 'signalClear',
    status_updated: 'statusChange', timer_expired: 'timer'
};
// 每个事件的默认播放模式（tone 提示音 / voice 语音 / both 先提示音后语音）
const SOUND_EVENT_MODES = {
    call_assigned: 'both', call_removed: 'both', call_priority: 'both', dispatch_update: 'tone',
    call_closed: 'both', dispatch_note: 'tone', new_call: 'both', emergency_call: 'both',
    unit_message: 'tone', unit_emergency: 'both', signal_activated: 'both', signal_cleared: 'both',
    status_updated: 'tone', timer_expired: 'both'
};
const SOUND_MODES = ['tone', 'voice', 'both'];
const SOUND_MEDIA_BASE = '/media/audio/notifications';
const DATA_VERSION = 3;
// 旧版默认数据指纹：仅当现有内容仍是初始默认值时，升级为新的默认集合
const LEGACY_TEN_CODE_IDS = ['10-4', '10-20', '10-22', '10-50', '10-97', '10-99'];
const LEGACY_RAPID_KEYS = ['aed', 'age', 'sex', 'conscious', 'breathing', 'bleeding', 'aicd', 'allergies', 'medications', 'pain'];
const LEGACY_SOUNDBOARD_FILES = { 'Dispatch Beep': 'statusChange', 'Attention': 'emergencyCall', 'Chime': 'signalClear', 'Ping': 'chat' };
// 默认 10 代码列表
const DEFAULT_TEN_CODES = [
    ['10-10', 'Fight In Progress'],
    ['10-11', 'Dog Case'],
    ['10-15', 'Civil Disturbance'],
    ['10-16', 'Domestic Problem'],
    ['10-17', 'Meet Complainant'],
    ['10-25', 'Report in Person (Meet)'],
    ['10-31', 'Crime in Progress'],
    ['10-32', 'Man with Gun'],
    ['10-33', 'Emergency'],
    ['10-34', 'Riot'],
    ['10-35', 'Major Crime Alert'],
    ['10-37', 'Suspicious Vehicle'],
    ['10-45', 'Animal Carcass'],
    ['10-46', 'Assist Motorist'],
    ['10-52', 'Ambulance Needed'],
    ['10-55', 'Intoxicated Driver'],
    ['10-56', 'Intoxicated Pedestrian'],
    ['10-57', 'Hit and Run'],
    ['10-59', 'Escort'],
    ['10-70', 'Fire Alarm'],
    ['10-73', 'Smoke Report'],
    ['10-80', 'Chase in Progress'],
    ['10-89', 'Bomb Threat'],
    ['10-90', 'Bank Alarm'],
    ['10-91', 'Pick Up Prisoner / Subject'],
    ['10-92', 'Improperly Parked Vehicle'],
    ['10-94', 'Street Racing'],
    ['10-96', 'Mental Subject'],
    ['10-98', 'Prison / Jail Break']
];

function soundFileUrl(key, kind) {
    const file = SOUND_EVENT_FILES[key];
    return file ? SOUND_MEDIA_BASE + '/' + kind + '/' + file + '.mp3' : '';
}

function defaultTenCodes() {
    return DEFAULT_TEN_CODES.map(function (pair) {
        return { id: uid('tc'), code: pair[0], meaning: pair[1] };
    });
}

function defaultRapidQuestions() {
    return RAPID_QUESTIONS.map(function (q) {
        return {
            id: uid('rq'),
            key: q.key,
            text: q.text,
            answerType: q.answerType,
            mask: q.mask || '',
            options: (q.options || []).map(function (o) { return { value: o.value, label: o.label }; })
        };
    });
}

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

// 音频地址：http(s)、站内路径或上传后的 data:audio 内联数据（限制体积，避免 admin.json 膨胀）
function audioUrl(value, maxLen) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) { return ''; }
    if (/^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
        return raw.length <= (maxLen || 420000) ? raw : '';
    }
    if (/^https?:\/\//i.test(raw) || (raw.charAt(0) === '/' && raw.charAt(1) !== '/')) {
        return raw.slice(0, 300);
    }
    return '';
}

function monthKey() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
}

function defaultSoundEvents() {
    const out = {};
    SOUND_EVENT_KEYS.forEach(function (k) {
        out[k] = { url: soundFileUrl(k, 'tone'), tone: SOUND_EVENT_TONES[k] || 'chime', mode: SOUND_EVENT_MODES[k] || 'tone' };
    });
    return out;
}

function defaultRecords() {
    const out = {};
    RECORD_KEYS.forEach(function (k) { out[k] = []; });
    return out;
}

function hashPassword(password, salt) {
    return crypto.scryptSync(String(password), salt, 32).toString('hex');
}

function seedData() {
    const salt = crypto.randomBytes(16).toString('hex');
    const now = Date.now();
    const ownerId = uid('acc');
    return {
        version: DATA_VERSION,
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
            status: 'active',
            createdAt: now,
            lastLogin: null
        }],
        keys: [],
        unitIdentifiers: [
            { id: uid('uid'), label: 'Badge Number', type: 'number', required: true },
            { id: uid('uid'), label: 'Callsign', type: 'text', required: true }
        ],
        unitAssignments: [
            { id: uid('ua'), username: 'admin', callsign: 'A-01', assignment: 'Patrol — Central' },
            { id: uid('ua'), username: 'jdoe', callsign: 'A-02', assignment: 'Patrol — West' }
        ],
        agencies: [
            { id: uid('ag'), name: 'San Diego Police Department', description: 'Primary law enforcement agency', color: '#5f7ea8' }
        ],
        unitGroups: [],
        limits: {
            maxAccounts: 25,
            maxDepartments: 16,
            maxRecords: 500,
            maxCivilianCharacters: 100,
            requireApproval: false
        },
        unitStatuses: [
            { id: uid('us'), code: 'BUSY', label: 'Busy', color: '#a89a5f', default: false },
            { id: uid('us'), code: 'UNAVAILABLE', label: 'Unavailable / Out', color: '#8b929c', default: false },
            { id: uid('us'), code: 'AVAILABLE', label: 'Available', color: '#5f9c82', default: true },
            { id: uid('us'), code: 'ENROUTE', label: 'Enroute', color: '#5f7ea8', default: false },
            { id: uid('us'), code: 'ON SCENE', label: 'On Scene', color: '#9188b8', default: false }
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
        callLayouts: [{
            id: uid('cl'),
            name: 'Default call layout',
            default: true,
            sections: [
                {
                    id: uid('sec'), title: 'Call Origin',
                    areas: [{ id: uid('area'), title: 'Origin', fields: [{ id: uid('fld'), label: 'Origin', type: 'text', placeholder: 'Example value' }] }]
                },
                {
                    id: uid('sec'), title: 'Call Status',
                    areas: [{ id: uid('area'), title: 'Status', fields: [
                        { id: uid('fld'), label: 'Call Status', type: 'text', placeholder: 'Pending' },
                        { id: uid('fld'), label: 'Priority', type: 'number', placeholder: '1' }
                    ] }]
                },
                {
                    id: uid('sec'), title: 'Location',
                    areas: [{ id: uid('area'), title: 'Location', fields: [
                        { id: uid('fld'), label: 'Postal', type: 'text', placeholder: 'Postal code' },
                        { id: uid('fld'), label: 'Block', type: 'text', placeholder: 'Street block' },
                        { id: uid('fld'), label: 'Address', type: 'text', placeholder: 'Full address' }
                    ] }]
                },
                {
                    id: uid('sec'), title: 'Call Details',
                    areas: [{ id: uid('area'), title: 'Details', fields: [
                        { id: uid('fld'), label: 'Call Title', type: 'text', placeholder: 'Call title' },
                        { id: uid('fld'), label: '10-Codes', type: 'text', placeholder: '10-Codes' },
                        { id: uid('fld'), label: 'Units', type: 'text', placeholder: 'Assigned units' },
                        { id: uid('fld'), label: 'Call Description', type: 'textarea', placeholder: 'Describe the call' }
                    ] }]
                }
            ]
        }],
        quickLinks: [],
        automations: [
            { id: uid('au'), name: 'Broadcast new calls', trigger: 'call_created', action: 'notify_dispatch', target: 'dispatch', enabled: true }
        ],
        recordAutomations: [{
            id: uid('ra'),
            name: 'Mark incident reviewed',
            recordType: 'Incident Report',
            trigger: 'saved',
            enabled: false,
            conditions: [{ field: 'location', operator: 'not_empty', value: '' }],
            updates: [{ field: 'summary', value: 'Reviewed' }]
        }],
        sounds: {
            enabled: true,
            volume: 0.6,
            events: defaultSoundEvents()
        },
        discord: { webhookUrl: '', alerts: { call: true, unit: true, record: false, audit: false }, banner: true },
        servers: [
            { id: uid('srv'), name: 'Main server', description: 'Default server description', connectUrl: '', enabled: true }
        ],
        soundboard: [
            { id: uid('sb'), label: 'Dispatch Beep', tone: 'beep', url: SOUND_MEDIA_BASE + '/tone/statusChange.mp3', color: '#5f7ea8', icon: 'broadcast' },
            { id: uid('sb'), label: 'Attention', tone: 'alert', url: SOUND_MEDIA_BASE + '/tone/emergencyCall.mp3', color: '#b0603f', icon: 'alert' },
            { id: uid('sb'), label: 'Chime', tone: 'chime', url: SOUND_MEDIA_BASE + '/tone/signalClear.mp3', color: '#a89a5f', icon: 'bell' },
            { id: uid('sb'), label: 'Ping', tone: 'ping', url: SOUND_MEDIA_BASE + '/tone/chat.mp3', color: '#5f9c82', icon: 'volume' }
        ],
        quickIntel: [
            { id: uid('qi'), label: 'Traffic stop', text: 'Unit out on a traffic stop. Plate and location to follow.' },
            { id: uid('qi'), label: 'Backup request', text: 'Requesting additional units to my location, code 3.' }
        ],
        rapidIq: {
            questions: defaultRapidQuestions(),
            defaultPaths: [
                { id: uid('rp'), label: 'Medical — unconscious', value: 'aed,conscious,breathing' },
                { id: uid('rp'), label: 'Trauma — bleeding', value: 'bleeding,age,sex' }
            ],
            codes: [
                { id: uid('rp'), label: 'Cardiac Arrest', value: 'CA' },
                { id: uid('rp'), label: 'Difficulty Breathing', value: 'DB' }
            ],
            flows: [
                { id: uid('rp'), label: 'Primary survey', value: 'aed → conscious → breathing → bleeding' }
            ]
        },
        tenCodes: defaultTenCodes(),
        chargeTypes: ['Misdemeanor', 'Felony', 'Infraction', 'Warning'],
        bondTypes: ['Citation Release', 'Recognizance Release', 'Cash Bail', 'Surety Bond', 'Property Bond', 'Federal Bail Bond', 'Immigration Bail Bond', 'No Bail'],
        penalCodes: [
            { id: uid('pc'), code: 'PC 459', title: 'Burglary', cls: 'Felony', chargeType: 'Felony', bondType: 'Surety Bond', fine: 5000, jailMonths: 36, description: 'Unlawful entry into a structure with intent to commit a crime.' },
            { id: uid('pc'), code: 'VC 22350', title: 'Basic Speed Law', cls: 'Infraction', chargeType: 'Infraction', bondType: 'Citation Release', fine: 250, jailMonths: 0, description: 'Driving at a speed unsafe for current conditions.' },
            { id: uid('pc'), code: 'PC 240', title: 'Assault', cls: 'Misdemeanor', chargeType: 'Misdemeanor', bondType: 'Cash Bail', fine: 1500, jailMonths: 6, description: 'Unlawful attempt to injure another person.' }
        ],
        addresses: [
            { id: uid('ad'), street: '1400 Imperial Ave', city: 'San Diego', postal: '92101', zone: 'Central' },
            { id: uid('ad'), street: '100 Park Blvd', city: 'San Diego', postal: '92101', zone: 'Central' }
        ],
        searchTypes: [
            { id: uid('st'), label: 'Person', mode: 'basic', fields: [{ label: 'Name', placeholder: 'Full name' }] },
            { id: uid('st'), label: 'Vehicle', mode: 'advanced', fields: [{ label: 'Plate', placeholder: 'License plate' }, { label: 'VIN', placeholder: 'Vehicle identification number' }, { label: 'Make', placeholder: 'Manufacturer' }, { label: 'Model', placeholder: 'Model' }] },
            { id: uid('st'), label: 'Address', mode: 'basic', fields: [{ label: 'Street', placeholder: 'Street address' }] }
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
        records: Object.assign(defaultRecords(), {
            civilians: [{ id: uid('rec'), name: 'John Doe', dob: '1990-04-12', job: 'Unemployed' }],
            dispatchCalls: [{ id: uid('rec'), title: 'Welfare check', location: '1400 Imperial Ave', status: 'Closed' }]
        }),
        fivemSettings: { enabled: true, manualPush: false, liveMap: true, notifications: true, ipPort: '', resourceVersion: '1.0.0' },
        datasyncSettings: { enabled: false, host: '', port: 3306, database: '', characters: true, licenses: true, vehicles: true, records: false },
        discordRich: {
            userId: '',
            iconName: 'icon',
            buttons: [{ label: 'Learn More', url: '' }, { label: 'Join our CAD!', url: '' }]
        },
        inferno: {
            nodes: [{ id: uid('nd'), name: 'Emergency Services', parentId: '', route: '', priority: 0, enabled: true }]
        },
        discordRoleSync: { mappings: [] },
        ai: { enabled: false, requests: 0, tokens: 0, month: monthKey(), history: [] },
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
        const v = value && typeof value === 'object' ? value : {};
        const src = v.events && typeof v.events === 'object' ? v.events : {};
        // 旧版事件键迁移：call→new_call, message→unit_message, alert→emergency_call
        const legacy = { call: 'new_call', message: 'unit_message', alert: 'emergency_call' };
        const events = {};
        SOUND_EVENT_KEYS.forEach(function (k) {
            let raw = src[k];
            if (raw === undefined) {
                Object.keys(legacy).forEach(function (oldKey) {
                    if (legacy[oldKey] === k && src[oldKey] !== undefined) { raw = src[oldKey]; }
                });
            }
            if (typeof raw === 'string') { raw = { url: '', tone: raw }; }
            const item = raw && typeof raw === 'object' ? raw : {};
            const tone = TONES.indexOf(item.tone) >= 0 && item.tone !== 'none' ? item.tone : (SOUND_EVENT_TONES[k] || 'chime');
            const mode = SOUND_MODES.indexOf(item.mode) >= 0 ? item.mode : (SOUND_EVENT_MODES[k] || 'tone');
            // 未指定音频时默认使用随站点内置的提示音
            events[k] = { url: audioUrl(item.url, 420000) || soundFileUrl(k, 'tone'), tone: tone, mode: mode };
        });
        return {
            enabled: v.enabled !== false,
            volume: number(v.volume, 0, 1, 0.6),
            events: events
        };
    },
    soundboard: function (items) {
        return items.slice(0, 40).map(function (it) {
            const tone = TONES.indexOf(it.tone) >= 0 && it.tone !== 'none' ? it.tone : 'beep';
            return {
                id: text(it.id, 20) || uid('sb'),
                label: text(it.label, 30),
                tone: tone,
                url: audioUrl(it.url, 420000),
                color: color(it.color, '#8b929c'),
                icon: text(it.icon, 24) || 'broadcast'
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
            const chargeType = text(it.chargeType, 40) || text(it.cls, 40) || 'Misdemeanor';
            return {
                id: text(it.id, 20) || uid('pc'),
                code: text(it.code, 24),
                title: text(it.title, 80),
                cls: chargeType,
                chargeType: chargeType,
                bondType: text(it.bondType, 60),
                fine: number(it.fine, 0, 10000000, 0),
                jailMonths: number(it.jailMonths, 0, 1200, 0),
                description: multiline(it.description, 500)
            };
        }).filter(function (it) { return it.code || it.title; });
    },
    chargeTypes: function (items) {
        if (!Array.isArray(items)) { return []; }
        const out = [];
        items.forEach(function (it) {
            const s = text(typeof it === 'string' ? it : (it && (it.name || it.label)), 40);
            if (s && out.indexOf(s) < 0) { out.push(s); }
        });
        return out.slice(0, 40);
    },
    bondTypes: function (items) {
        if (!Array.isArray(items)) { return []; }
        const out = [];
        items.forEach(function (it) {
            const s = text(typeof it === 'string' ? it : (it && (it.name || it.label)), 60);
            if (s && out.indexOf(s) < 0) { out.push(s); }
        });
        return out.slice(0, 40);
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
        return (Array.isArray(items) ? items : []).slice(0, 60).map(function (it) {
            const raw = Array.isArray(it.fields) ? it.fields : [];
            const fields = raw.slice(0, 16).map(function (f) {
                if (typeof f === 'string') { return { label: text(f, 40), placeholder: text(f, 60) }; }
                const item = f && typeof f === 'object' ? f : {};
                return { label: text(item.label, 40), placeholder: text(item.placeholder, 60) };
            }).filter(function (f) { return f.label || f.placeholder; });
            return {
                id: text(it.id, 20) || uid('st'),
                label: text(it.label, 40),
                mode: it.mode === 'advanced' ? 'advanced' : 'basic',
                fields: fields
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
                members: slugList(it.members, 30, 30),
                persistent: it.persistent !== false
            };
        }).filter(function (it) { return it.name; });
    },
    limits: function (value) {
        const v = value || {};
        return {
            maxAccounts: Math.round(number(v.maxAccounts, 1, 200, 25)),
            maxDepartments: Math.round(number(v.maxDepartments, 1, 32, 16)),
            maxRecords: Math.round(number(v.maxRecords, 0, 5000, 500)),
            maxCivilianCharacters: Math.round(number(v.maxCivilianCharacters, 0, 100, 100)),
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
            },
            banner: v.banner !== false
        };
    },
    servers: function (items) {
        return (Array.isArray(items) ? items : []).slice(0, 20).map(function (it) {
            return {
                id: text(it.id, 20) || uid('srv'),
                name: text(it.name, 40),
                description: multiline(it.description, 200) || 'Default server description',
                connectUrl: text(it.connectUrl, 200),
                enabled: it.enabled !== false
            };
        }).filter(function (it) { return it.name; });
    },
    unitAssignments: function (items) {
        return (Array.isArray(items) ? items : []).slice(0, 500).map(function (it) {
            return {
                id: text(it.id, 20) || uid('ua'),
                username: text(it.username, 24).toLowerCase(),
                callsign: text(it.callsign, 16),
                assignment: text(it.assignment, 80)
            };
        }).filter(function (it) { return it.username || it.callsign; });
    },
    agencies: function (items) {
        return (Array.isArray(items) ? items : []).slice(0, 40).map(function (it) {
            return {
                id: text(it.id, 20) || uid('ag'),
                name: text(it.name, 60),
                description: multiline(it.description, 200),
                color: color(it.color, '#5f7ea8')
            };
        }).filter(function (it) { return it.name; });
    },
    discordRoleSync: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        const mappings = (Array.isArray(v.mappings) ? v.mappings : []).slice(0, 50).map(function (m) {
            const item = m && typeof m === 'object' ? m : {};
            return { discordRole: text(item.discordRole, 60), cadRole: text(item.cadRole, 40) };
        }).filter(function (m) { return m.discordRole || m.cadRole; });
        return { mappings: mappings };
    },
    callLayouts: function (items) {
        const layouts = (Array.isArray(items) ? items : []).slice(0, 20).map(function (it) {
            const v = it && typeof it === 'object' ? it : {};
            const sections = (Array.isArray(v.sections) ? v.sections : []).slice(0, 30).map(function (sec) {
                const s = sec && typeof sec === 'object' ? sec : {};
                const areas = (Array.isArray(s.areas) ? s.areas : []).slice(0, 20).map(function (area) {
                    const a = area && typeof area === 'object' ? area : {};
                    const fields = (Array.isArray(a.fields) ? a.fields : []).slice(0, 40).map(function (f) {
                        const item = f && typeof f === 'object' ? f : {};
                        return {
                            id: text(item.id, 20) || uid('fld'),
                            label: text(item.label, 60),
                            type: FIELD_TYPES.indexOf(item.type) >= 0 ? item.type : 'text',
                            placeholder: text(item.placeholder, 80)
                        };
                    });
                    return { id: text(a.id, 20) || uid('area'), title: text(a.title, 60) || 'Area', fields: fields };
                });
                return { id: text(s.id, 20) || uid('sec'), title: text(s.title, 60) || 'Section', areas: areas };
            });
            return {
                id: text(v.id, 20) || uid('cl'),
                name: text(v.name, 60) || 'Untitled layout',
                default: !!v.default,
                sections: sections
            };
        }).filter(function (it) { return it.name; });
        if (layouts.length && !layouts.some(function (l) { return l.default; })) { layouts[0].default = true; }
        return layouts;
    },
    rapidIq: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        function optionList(arr) {
            return (Array.isArray(arr) ? arr : []).slice(0, 20).map(function (o) {
                const item = o && typeof o === 'object' ? o : {};
                return { value: text(item.value, 40), label: text(item.label, 60) };
            }).filter(function (o) { return o.value || o.label; });
        }
        const questions = (Array.isArray(v.questions) ? v.questions : []).slice(0, 150).map(function (q) {
            const item = q && typeof q === 'object' ? q : {};
            const type = ANSWER_TYPES.indexOf(item.answerType) >= 0 ? item.answerType : 'truefalse';
            let options = optionList(item.options);
            if (type === 'truefalse') { options = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]; }
            else if (type === 'text' || type === 'number' || type === 'address') { options = []; }
            const key = text(item.key, 40).replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
            const mask = type === 'multiplechoice' || type === 'truefalse' ? '' : text(item.mask, 40);
            return {
                id: text(item.id, 20) || uid('rq'),
                key: key || uid('q'),
                text: multiline(item.text, 240),
                answerType: type,
                mask: mask,
                options: options
            };
        }).filter(function (q) { return q.text || q.key; });
        function rows(arr) {
            return (Array.isArray(arr) ? arr : []).slice(0, 100).map(function (r) {
                if (typeof r === 'string') { return { id: uid('rp'), label: r.slice(0, 200), value: '' }; }
                const item = r && typeof r === 'object' ? r : {};
                return { id: text(item.id, 20) || uid('rp'), label: text(item.label, 200), value: text(item.value, 200) };
            }).filter(function (r) { return r.label || r.value; });
        }
        return { questions: questions, defaultPaths: rows(v.defaultPaths), codes: rows(v.codes), flows: rows(v.flows) };
    },
    recordAutomations: function (items) {
        return (Array.isArray(items) ? items : []).slice(0, 60).map(function (it) {
            const v = it && typeof it === 'object' ? it : {};
            const conditions = (Array.isArray(v.conditions) ? v.conditions : []).slice(0, 20).map(function (c) {
                const item = c && typeof c === 'object' ? c : {};
                return {
                    field: text(item.field, 60),
                    operator: AUTOMATION_OPS.indexOf(item.operator) >= 0 ? item.operator : 'equals',
                    value: text(item.value, 120)
                };
            }).filter(function (c) { return c.field; });
            const updates = (Array.isArray(v.updates) ? v.updates : []).slice(0, 20).map(function (u) {
                const item = u && typeof u === 'object' ? u : {};
                return { field: text(item.field, 60), value: text(item.value, 200) };
            }).filter(function (u) { return u.field; });
            return {
                id: text(v.id, 20) || uid('ra'),
                name: text(v.name, 60),
                recordType: text(v.recordType, 60),
                trigger: AUTOMATION_TRIGGERS.indexOf(v.trigger) >= 0 ? v.trigger : 'saved',
                enabled: v.enabled !== false,
                conditions: conditions,
                updates: updates
            };
        }).filter(function (it) { return it.name || it.recordType; });
    },
    records: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        const out = {};
        RECORD_KEYS.forEach(function (k) {
            const arr = Array.isArray(v[k]) ? v[k] : [];
            out[k] = arr.slice(0, 500).map(function (it) {
                if (!it || typeof it !== 'object') { return null; }
                const clean = {};
                Object.keys(it).slice(0, 30).forEach(function (rawKey) {
                    const key = String(rawKey).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40);
                    if (!key) { return; }
                    const val = it[rawKey];
                    if (typeof val === 'string') { clean[key] = val.slice(0, 500); }
                    else if (typeof val === 'number' && isFinite(val)) { clean[key] = val; }
                    else if (typeof val === 'boolean') { clean[key] = val; }
                });
                return Object.keys(clean).length ? clean : null;
            }).filter(Boolean);
        });
        return out;
    },
    fivemSettings: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        const pl = v.plugins && typeof v.plugins === 'object' ? v.plugins : {};
        return {
            enabled: v.enabled !== false,
            manualPush: !!v.manualPush,
            liveMap: v.liveMap !== false,
            notifications: v.notifications !== false,
            ipPort: text(v.ipPort, 80),
            resourceVersion: text(v.resourceVersion, 20) || '1.0.0',
            plugins: {
                liveMap: pl.liveMap !== false,
                notifications: pl.notifications !== false,
                voice: pl.voice !== false,
                bridge: !!pl.bridge
            }
        };
    },
    datasyncSettings: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        return {
            enabled: !!v.enabled,
            host: text(v.host, 80),
            port: Math.round(number(v.port, 1, 65535, 3306)),
            database: text(v.database, 60),
            characters: v.characters !== false,
            licenses: v.licenses !== false,
            vehicles: v.vehicles !== false,
            records: !!v.records
        };
    },
    discordRich: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        const buttons = (Array.isArray(v.buttons) ? v.buttons : []).slice(0, 2);
        while (buttons.length < 2) { buttons.push({ label: '', url: '' }); }
        return {
            userId: text(v.userId, 30),
            iconName: text(v.iconName, 40) || 'icon',
            buttons: buttons.map(function (b) {
                const item = b && typeof b === 'object' ? b : {};
                const url = text(item.url, 300);
                return { label: text(item.label, 40), url: /^https?:\/\//i.test(url) ? url : '' };
            })
        };
    },
    inferno: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        const nodes = (Array.isArray(v.nodes) ? v.nodes : []).slice(0, 200).map(function (n) {
            const item = n && typeof n === 'object' ? n : {};
            return {
                id: text(item.id, 20) || uid('nd'),
                name: text(item.name, 60),
                parentId: text(item.parentId, 20),
                route: text(item.route, 80),
                priority: Math.round(number(item.priority, 0, 99, 1)),
                enabled: item.enabled !== false
            };
        }).filter(function (n) { return n.name; });
        const ids = {};
        nodes.forEach(function (n) {
            if (ids[n.id]) { n.id = uid('nd'); }
            ids[n.id] = true;
        });
        // 清理指向不存在节点或自身的父级，避免出现悬空节点
        nodes.forEach(function (n) {
            if (n.parentId && (!ids[n.parentId] || n.parentId === n.id)) { n.parentId = ''; }
        });
        return { nodes: nodes };
    },
    ai: function (value) {
        const v = value && typeof value === 'object' ? value : {};
        const history = (Array.isArray(v.history) ? v.history : []).slice(-12).map(function (h) {
            const item = h && typeof h === 'object' ? h : {};
            return {
                month: text(item.month, 7),
                requests: Math.round(number(item.requests, 0, 1000000, 0)),
                tokens: Math.round(number(item.tokens, 0, 1000000000, 0))
            };
        }).filter(function (h) { return h.month; });
        return {
            enabled: !!v.enabled,
            requests: Math.round(number(v.requests, 0, 1000000, 0)),
            tokens: Math.round(number(v.tokens, 0, 1000000000, 0)),
            month: text(v.month, 7) || monthKey(),
            history: history
        };
    }
};

const COLLECTIONS = Object.keys(CLEANERS);

module.exports = function createAdmin(filePath, onExternalChange, db) {
    let data = null;
    // 磁盘基线：仅在不使用 SQLite 的回退模式下用于判定文件是否变化
    let diskBaseline = null;

    function persist() {
        // 重要数据统一落库到 SQLite；无可用引擎时回退写 admin.json
        if (db && db.available) { db.writeAdmin(data); return; }
        diskBaseline = JSON.stringify(data, null, 4) + '\n';
        fs.writeFileSync(filePath, diskBaseline);
    }

    // 回退模式（无 SQLite）下仍支持直接编辑 admin.json 热重载
    if (!(db && db.available)) {
        fs.watchFile(filePath, { interval: 300 }, function () {
            if (!data) { return; }
            let raw;
            try { raw = fs.readFileSync(filePath, 'utf8'); } catch (err) { return; }
            if (raw === diskBaseline) { return; }
            let parsed;
            try { parsed = JSON.parse(raw); } catch (err) { return; /* 编辑器写入中间态，等下次轮询 */ }
            if (!parsed || typeof parsed !== 'object') { return; }
            data = null;
            ensure();
            if (typeof onExternalChange === 'function') { onExternalChange(); }
        });
    }

    function destroy() {
        if (!(db && db.available)) { fs.unwatchFile(filePath); }
    }

    // 仅当集合仍是旧版初始默认内容时替换，保留用户自定义数据
    function upgradeLegacyDefaults(data) {
        if (Array.isArray(data.tenCodes) && data.tenCodes.length) {
            const codes = data.tenCodes.map(function (it) { return it && it.code; }).sort();
            const legacy = LEGACY_TEN_CODE_IDS.slice().sort();
            if (codes.length === legacy.length && codes.every(function (c, i) { return c === legacy[i]; })) {
                data.tenCodes = defaultTenCodes();
            }
        }
        if (data.rapidIq && Array.isArray(data.rapidIq.questions) && data.rapidIq.questions.length) {
            const keys = data.rapidIq.questions.map(function (q) { return q && q.key; }).join(',');
            if (keys === LEGACY_RAPID_KEYS.join(',')) {
                data.rapidIq = Object.assign({}, data.rapidIq, { questions: defaultRapidQuestions() });
            }
        }
        if (Array.isArray(data.soundboard)) {
            data.soundboard = data.soundboard.map(function (it) {
                if (it && !it.url && LEGACY_SOUNDBOARD_FILES[it.label]) {
                    return Object.assign({}, it, { url: SOUND_MEDIA_BASE + '/tone/' + LEGACY_SOUNDBOARD_FILES[it.label] + '.mp3' });
                }
                return it;
            });
        }
    }

    function ensure() {
        if (data) { return data; }
        if (db && db.available) {
            // 从 SQLite 读取；库为空时 db.readAdmin 会自动从 admin.json 迁移，或返回 null 交由下方种子默认
            const loaded = db.readAdmin();
            if (loaded) { data = loaded; }
            else { data = seedData(); persist(); return data; }
        } else {
            try {
                const raw = fs.readFileSync(filePath, 'utf8');
                data = JSON.parse(raw);
                diskBaseline = raw;
            } catch (err) {
                data = seedData();
                persist();
                return data;
            }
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
        // 数据版本迁移：旧集合结构按新清洗规则升级，账户/密钥补齐新字段
        if (data.version !== DATA_VERSION) {
            // v2 → v3：仍是旧默认内容的 10 代码/RapidIQ/音效面板升级为新的默认值
            upgradeLegacyDefaults(data);
            COLLECTIONS.forEach(function (name) {
                if (CLEANERS[name]) { data[name] = CLEANERS[name](data[name]); }
            });
            data.accounts.forEach(function (a) {
                if (ACCOUNT_STATUSES.indexOf(a.status) < 0) { a.status = a.disabled ? 'suspended' : 'active'; }
            });
            data.keys.forEach(function (k) {
                if (!Array.isArray(k.permissions)) { k.permissions = SECTIONS.slice(); }
            });
            data.version = DATA_VERSION;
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

    function statusOf(a) {
        if (ACCOUNT_STATUSES.indexOf(a.status) >= 0) { return a.status; }
        return a.disabled ? 'suspended' : 'active';
    }

    function publicAccount(a) {
        return {
            id: a.id,
            username: a.username,
            displayName: a.displayName,
            unit: a.unit,
            role: a.role,
            permissions: accountPermissions(a),
            status: statusOf(a),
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
            keys: d.keys.map(function (k) {
                return Object.assign({}, k, { permissions: Array.isArray(k.permissions) ? k.permissions : SECTIONS.slice() });
            }),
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

    // 登录校验：失败返回 { error }，成功返回 { account }；封禁与停用给出明确提示
    function auth(username, password) {
        const d = ensure();
        const name = text(username, 40).toLowerCase();
        const account = d.accounts.find(function (a) { return a.username === name; });
        if (!account) { return { error: 'Invalid username or password' }; }
        const status = statusOf(account);
        if (status === 'banned') { return { error: 'This account has been banned' }; }
        if (status === 'suspended' || account.disabled) { return { error: 'This account is suspended' }; }
        const attempt = Buffer.from(hashPassword(password || '', account.salt), 'hex');
        const stored = Buffer.from(account.passwordHash, 'hex');
        if (attempt.length !== stored.length || !crypto.timingSafeEqual(attempt, stored)) { return { error: 'Invalid username or password' }; }
        account.lastLogin = Date.now();
        addLog(account.username, 'account.login', 'Signed in to admin');
        persist();
        return { account: publicAccount(account) };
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
                const nextStatus = ACCOUNT_STATUSES.indexOf(p.status) >= 0 ? p.status : (p.disabled === true ? 'suspended' : (p.disabled === false ? 'active' : null));
                if (nextStatus) { account.status = nextStatus; }
                account.disabled = statusOf(account) !== 'active';
                if (Array.isArray(p.permissions)) {
                    const perms = cleanSections(p.permissions);
                    if (!perms.length) { return { error: 'Select at least one admin section' }; }
                    account.permissions = perms;
                }
            } else {
                account.status = 'active';
                account.disabled = false;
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
            status: ACCOUNT_STATUSES.indexOf(p.status) >= 0 ? p.status : 'active',
            disabled: false,
            createdAt: Date.now(),
            lastLogin: null
        };
        account.disabled = statusOf(account) !== 'active';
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
        let permissions = SECTIONS.slice();
        if (Array.isArray(p.permissions)) {
            permissions = cleanSections(p.permissions);
            if (!permissions.length) { return { error: 'Select at least one page permission' }; }
        }
        const key = {
            id: uid('key'),
            label: text(p.label, 40) || 'Integration key',
            role: ['integration', 'readonly'].indexOf(p.role) >= 0 ? p.role : 'integration',
            permissions: permissions,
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

    // 民事门户提交的公开记录写入：按集合清洗后插入队首，受社区记录总量上限约束
    function appendRecord(kind, record, actor) {
        const d = ensure();
        if (RECORD_KEYS.indexOf(kind) < 0) { return { error: 'Unknown record type' }; }
        if (!d.records || typeof d.records !== 'object') { d.records = defaultRecords(); }
        const max = d.limits && d.limits.maxRecords ? d.limits.maxRecords : 0;
        if (max > 0) {
            const total = RECORD_KEYS.reduce(function (sum, key) {
                return sum + (Array.isArray(d.records[key]) ? d.records[key].length : 0);
            }, 0);
            if (total >= max) { return { error: 'Record limit reached (' + max + ')' }; }
        }
        const wrap = {};
        wrap[kind] = [record || {}];
        const cleaned = CLEANERS.records(wrap)[kind][0];
        if (!cleaned) { return { error: 'Invalid record' }; }
        if (!cleaned.id) { cleaned.id = uid('rec'); }
        const arr = Array.isArray(d.records[kind]) ? d.records[kind] : (d.records[kind] = []);
        arr.unshift(cleaned);
        if (arr.length > 500) { arr.length = 500; }
        addLog(actor || 'civilian', 'record.create', 'Created ' + kind + ' record');
        persist();
        return { record: cleaned };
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
        function valid(t) {
            if (WIPE_TARGETS.indexOf(t) >= 0) { return true; }
            if (t === 'records') { return true; }
            return t.indexOf('records:') === 0 && RECORD_KEYS.indexOf(t.slice(8)) >= 0;
        }
        const list = Array.isArray(targets) ? targets.filter(function (t) { return typeof t === 'string' && valid(t); }) : [];
        if (!list.length) { return { error: 'Nothing selected' }; }
        const counts = {};
        list.forEach(function (t) {
            if (t === 'logs') { d.logs = []; return; }
            if (t === 'records') {
                RECORD_KEYS.forEach(function (k) {
                    const arr = d.records && Array.isArray(d.records[k]) ? d.records[k] : [];
                    counts['records:' + k] = arr.length;
                    d.records[k] = [];
                });
                return;
            }
            if (t.indexOf('records:') === 0) {
                const key = t.slice(8);
                if (!d.records || typeof d.records !== 'object') { d.records = defaultRecords(); }
                const arr = Array.isArray(d.records[key]) ? d.records[key] : [];
                counts[t] = arr.length;
                d.records[key] = [];
                return;
            }
            if (Array.isArray(d[t])) { counts[t] = d[t].length; }
            d[t] = [];
        });
        addLog(actor, 'danger.wipe', 'Wiped: ' + list.join(', '));
        persist();
        return { ok: true, wiped: list, counts: counts };
    }

    // 重建记录索引：清点各类已保存记录并写入审计日志
    function reindex(actor) {
        const d = ensure();
        if (!d.records || typeof d.records !== 'object') { d.records = defaultRecords(); }
        const types = {};
        let total = 0;
        RECORD_KEYS.forEach(function (k) {
            const n = Array.isArray(d.records[k]) ? d.records[k].length : 0;
            types[k] = n;
            total += n;
        });
        addLog(actor, 'records.reindex', 'Re-indexed ' + total + ' records');
        persist();
        return { ok: true, records: total, types: types };
    }

    function transfer(accountId, actor) {
        const d = ensure();
        const target = findAccount(accountId);
        if (!target) { return { error: 'Account not found' }; }
        if (statusOf(target) !== 'active') { return { error: 'Cannot transfer to a suspended or banned account' }; }
        if (target.id === d.ownerId) { return { error: 'Account already owns the community' }; }
        const current = findAccount(d.ownerId);
        if (current && current.id !== target.id) { current.role = 'admin'; }
        target.role = 'owner';
        target.status = 'active';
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
        appendRecord: appendRecord,
        clearLogs: clearLogs,
        wipe: wipe,
        reindex: reindex,
        transfer: transfer,
        reset: reset,
        addLog: addLog,
        log: function (actor, action, detail) {
            addLog(actor, action, detail);
            persist();
        },
        accountCount: function () { return ensure().accounts.length; },
        limits: function () { return ensure().limits; },
        // 数据库管理页直接改动底层表后，重置内存文档以重新读取最新数据
        reload: function () { data = null; return ensure(); },
        destroy: destroy
    };
};
