-- 游戏侧真实花名册：收集在线玩家与所选部门，定期推送 POST /api/state
-- 玩家用 /dept <id> 选择部门，默认 civilian；推送停止 20 秒后网站自动显示 Waiting for sync
-- 部门列表与社区名实时读取 config/website.json，管理后台修改后无需重启资源
local resource = GetCurrentResourceName()
local raw = LoadResourceFile(resource, 'config/website.json')
local cfg = raw and json.decode(raw) or {}

local webUrl = 'http://127.0.0.1:' .. tostring(cfg.port or 3000)
local token = cfg.syncToken or ''

local DEPT_DEFAULTS = {
    civilian = true, police = true, fire = true, ems = true,
    dispatch = true, dmv = true, law = true, admin = true
}

local function readConfig()
    local file = LoadResourceFile(resource, 'config/website.json')
    if not file then return cfg end
    local ok, parsed = pcall(json.decode, file)
    if ok and type(parsed) == 'table' then return parsed end
    return cfg
end

local function departmentIds(conf)
    local allowed = {}
    local list = conf.departments
    if type(list) == 'table' then
        for _, dept in ipairs(list) do
            if type(dept) == 'table' and dept.id then
                allowed[tostring(dept.id):lower()] = true
            end
        end
    end
    if next(allowed) == nil then return DEPT_DEFAULTS end
    return allowed
end

local bySource = {}

local function push()
    local conf = readConfig()
    local serverName = (conf.community and conf.community.name) or ''
    local players = {}
    for _, src in ipairs(GetPlayers()) do
        players[#players + 1] = {
            name = GetPlayerName(src) or 'Unknown',
            department = bySource[src] or 'civilian'
        }
    end
    PerformHttpRequest(webUrl .. '/api/state', function() end, 'POST',
        json.encode({
            server = { online = true, name = serverName },
            players = players
        }),
        { ['Content-Type'] = 'application/json', ['x-t3-token'] = token })
end

RegisterCommand('dept', function(source, args)
    if source == 0 then return end
    local id = args[1] and args[1]:lower()
    local allowed = departmentIds(readConfig())
    if not id or not allowed[id] then
        local names = {}
        for key in pairs(allowed) do names[#names + 1] = key end
        table.sort(names)
        TriggerClientEvent('chat:addMessage', source, { args = { '^1SYSTEM', 'Usage: /dept ' .. table.concat(names, ' | ') } })
        return
    end
    bySource[source] = id
    push()
end, false)

AddEventHandler('playerJoined', function()
    push()
end)

AddEventHandler('playerDropped', function()
    bySource[source] = nil
    push()
end)

-- 心跳：即使没有变化也保持数据新鲜（5 秒粒度），停服后 20 秒网站自动转为 Waiting
CreateThread(function()
    while true do
        Wait(5000)
        push()
    end
end)

AddEventHandler('onResourceStop', function(res)
    if res ~= resource then return end
    local conf = readConfig()
    local serverName = (conf.community and conf.community.name) or ''
    PerformHttpRequest(webUrl .. '/api/state', function() end, 'POST',
        json.encode({ server = { online = false, name = serverName }, players = {} }),
        { ['Content-Type'] = 'application/json', ['x-t3-token'] = token })
end)
