// 管理后台导航结构：四个分区与分组行
export const SECTIONS = [
    {
        id: 'access',
        label: 'Personnel & Access',
        icon: 'users',
        groups: [
            {
                label: 'Members and permissions',
                rows: [
                    { id: 'accounts', title: 'Accounts', desc: 'Create accounts and manage their access.', icon: 'user' },
                    { id: 'identifiers', title: 'Unit identifiers', desc: 'Callsigns and assignments for community members.', icon: 'idcard' },
                    { id: 'keys', title: 'Permission keys', desc: 'API keys and page permissions for integrations.', icon: 'key' },
                    { id: 'departments', title: 'Departments', desc: 'Agencies, departments and who can access them.', icon: 'layers' },
                    { id: 'unitgroups', title: 'Persistent unit groups', desc: 'Groups that always show in dispatch even when empty.', icon: 'users' }
                ]
            },
            {
                label: 'Access rules',
                rows: [
                    { id: 'limits', title: 'User account rules', desc: 'Limits applied to member accounts.', icon: 'shield' }
                ]
            }
        ]
    },
    {
        id: 'customization',
        label: 'Customization',
        icon: 'sliders',
        groups: [
            {
                label: 'Community appearance',
                rows: [
                    { id: 'community', title: 'Community information', desc: 'Community identity, links and voice keyword.', icon: 'building' },
                    { id: 'style', title: 'Style', desc: 'Accent color, typography and terminology settings.', icon: 'palette' },
                    { id: 'login', title: 'Custom login screen', desc: 'Custom domain, background, tint and portal copy.', icon: 'log-in' }
                ]
            },
            {
                label: 'Dispatch settings',
                rows: [
                    { id: 'calllayout', title: 'Dispatch call layout', desc: 'Build the call form with sections, areas and fields.', icon: 'layout' },
                    { id: 'unitstatus', title: 'Unit status codes', desc: 'Statuses units can set on the radio.', icon: 'shield' },
                    { id: 'notifications', title: 'Notification sounds', desc: 'Custom sounds or default tones for dispatch events.', icon: 'bell' },
                    { id: 'soundboard', title: 'Soundboard', desc: 'Tones dispatch can play on demand.', icon: 'volume' },
                    { id: 'quickintel', title: 'RapidIQ', desc: 'Questions, paths, codes and flows for rapid call intake.', icon: 'sparkles' }
                ]
            },
            {
                label: 'Workflows',
                rows: [
                    { id: 'automations', title: 'Automations', desc: 'Automatically update record fields when a record is created or saved.', icon: 'zap' },
                    { id: 'quicklinks', title: 'Quick links', desc: 'Shortcuts shared with every member.', icon: 'link' }
                ]
            }
        ]
    },
    {
        id: 'records',
        label: 'Records & Codes',
        icon: 'file-text',
        groups: [
            {
                label: 'Records and codes editor',
                rows: [
                    { id: 'records', title: 'Custom records', desc: 'Record templates and their fields.', icon: 'file-text' },
                    { id: 'tencodes', title: '10-Codes', desc: 'Codes used on the radio.', icon: 'hash' },
                    { id: 'penalcodes', title: 'Penal codes', desc: 'Charges, fines and jail time.', icon: 'scale' }
                ]
            },
            {
                label: 'Lookup settings',
                rows: [
                    { id: 'addresses', title: 'Addresses', desc: 'Addresses searchable in the CAD.', icon: 'map-pin' },
                    { id: 'searchtypes', title: 'Search types', desc: 'What members can search records by.', icon: 'search' }
                ]
            }
        ]
    },
    {
        id: 'integrations',
        label: 'Integrations',
        icon: 'link',
        groups: [
            {
                label: 'In-game integrations',
                rows: [
                    { id: 'fivem', title: 'Manage FiveM integration', desc: 'Connect the FiveM resource and push live unit state.', icon: 'cpu' },
                    { id: 'datasync', title: 'Database sync', desc: 'Look up FiveM characters, licenses and vehicles in CAD.', icon: 'layers' }
                ]
            },
            {
                label: 'Connections',
                rows: [
                    { id: 'discord', title: 'Discord integration', desc: 'Invite the bot, push messages and sync roles.', icon: 'message' },
                    { id: 'webapi', title: 'Web API', desc: 'Community ID, URL, API key and tool keys.', icon: 'key' }
                ]
            },
            {
                label: 'Integration settings',
                rows: [
                    { id: 'servers', title: 'Servers', desc: 'Game servers that can push units to the portal.', icon: 'layers' },
                    { id: 'discordrich', title: 'Discord Rich Presence', desc: 'Discord application profile and buttons.', icon: 'message' },
                    { id: 'inferno', title: 'Inferno pager', desc: 'Pager node tree for emergency dispatch routing.', icon: 'bell' }
                ]
            }
        ]
    },
    {
        id: 'system',
        label: 'System',
        icon: 'settings',
        groups: [
            {
                label: 'Storage',
                rows: [
                    { id: 'database', title: 'Database', desc: 'Browse, query and manage the SQLite database behind the community.', icon: 'layers' }
                ]
            },
            {
                label: 'Activity and usage',
                rows: [
                    { id: 'version', title: 'Version & updates', desc: 'Check GitHub for new releases through built-in CDN mirrors.', icon: 'download' },
                    { id: 'logs', title: 'Logs', desc: 'What administrators changed and when.', icon: 'history' },
                    { id: 'ai', title: 'AI usage', desc: 'How much AI your community used.', icon: 'cpu' },
                    { id: 'limitsinfo', title: 'Limits', desc: 'See what the community is limited to.', icon: 'gauge' }
                ]
            },
            {
                label: 'Community management',
                rows: [
                    { id: 'communityid', title: 'Community ID', desc: 'Unique ID used by integrations.', icon: 'hash' },
                    { id: 'donations', title: 'Donations', desc: 'Support and licensing for T3 CAD.', icon: 'heart' }
                ]
            },
            {
                label: 'Danger zone',
                danger: true,
                rows: [
                    { id: 'wipe', title: 'Wipe records', desc: 'Remove records, codes and audit logs.', icon: 'trash', danger: true },
                    { id: 'transfer', title: 'Transfer ownership', desc: 'Move community ownership to another account.', icon: 'swap', danger: true },
                    { id: 'delete', title: 'Delete community', desc: 'Reset website configuration and admin data.', icon: 'alert', danger: true }
                ]
            }
        ]
    }
];

export function findSection(id) {
    return SECTIONS.find(function (s) { return s.id === id; }) || SECTIONS[0];
}

export function findPanel(panelId) {
    for (let i = 0; i < SECTIONS.length; i++) {
        const section = SECTIONS[i];
        for (let g = 0; g < section.groups.length; g++) {
            const row = section.groups[g].rows.find(function (r) { return r.id === panelId; });
            if (row) { return { section: section, row: row }; }
        }
    }
    return null;
}

export function findRow(sectionId, rowId) {
    const section = SECTIONS.find(function (s) { return s.id === sectionId; });
    if (!section) { return null; }
    for (let g = 0; g < section.groups.length; g++) {
        const row = section.groups[g].rows.find(function (r) { return r.id === rowId; });
        if (row) { return row; }
    }
    return null;
}
