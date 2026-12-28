fx_version 'cerulean'
game 'gta5'

name 'T3-Core'
author 'T3'
description 'T3 CAD core: website host and integrations'
version '0.1.0'

node_version '22'

-- 网站入口，启动后读取 config/website.json 里的 host 与 port
server_script 'website/server.js'

files {
    'config/website.json',
    'website/**/*'
}
