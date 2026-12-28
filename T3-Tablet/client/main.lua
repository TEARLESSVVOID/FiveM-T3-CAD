-- T3-Tablet 客户端：命令开关、NUI 鼠标焦点获取与释放

local tabletVisible = false

local function showTablet()
    if tabletVisible then return end
    tabletVisible = true

    -- 获取鼠标焦点与光标，玩家才能操作平板外壳
    SetNuiFocus(true, true)
    SendNUIMessage({ type = 'DISPLAY_TABLET' })
end

local function hideTablet()
    tabletVisible = false

    -- 释放鼠标焦点与光标，把控制权还给游戏
    SetNuiFocus(false, false)
    SendNUIMessage({ type = 'HIDE_TABLET' })
end

RegisterCommand(Config.command, function()
    if tabletVisible then
        hideTablet()
    else
        showTablet()
    end
end, false)

if Config.keyMapping and Config.keyMapping.defaultKey ~= '' then
    RegisterKeyMapping(Config.command, Config.keyMapping.description, 'keyboard', Config.keyMapping.defaultKey)
end

-- NUI 按下 Esc 时调用：隐藏平板并释放鼠标焦点
RegisterNUICallback('closeTablet', function(_, cb)
    hideTablet()
    cb({ success = true })
end)

-- 备用关闭按键（NUI 未拦截到 Esc 时）
CreateThread(function()
    while true do
        if tabletVisible then
            if IsControlJustReleased(0, Config.closeControl) then
                hideTablet()
            end
            Wait(0)
        else
            Wait(250)
        end
    end
end)

-- 资源停止 / 重启时确保释放鼠标焦点，避免鼠标被锁在界面上
AddEventHandler('onResourceStop', function(resourceName)
    if resourceName ~= GetCurrentResourceName() then return end
    if tabletVisible then
        tabletVisible = false
        SetNuiFocus(false, false)
    end
end)
