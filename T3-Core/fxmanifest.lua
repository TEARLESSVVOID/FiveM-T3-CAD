fx_version 'cerulean'
game 'gta5'

name 'T3-Core'
author 'T3'
description 'T3 CAD core: website host and integrations'
version '0.1.0'

node_version '22'

-- 网站入口，启动后读取 config/website.json 里的 host 与 port
server_script 'website/server.js'

-- 游戏侧真实花名册：/dept 选择部门，定期推送在线玩家到网站
server_script 'integrations/roster.lua'

files {
    'config/website.json',
    'website/**/*' -- 含网站静态资源，以及 media/piper 下离线语音引擎与模型
}
