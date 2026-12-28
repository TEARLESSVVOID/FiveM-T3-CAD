fx_version 'cerulean'
game 'gta5'
lua54 'yes'

author 'T3'
version '1.0.0'
description 'T3 Tablet - draggable / resizable tablet shell with NUI mouse focus handling'

ui_page 'html/index.html'

shared_scripts {
    'config.lua',
}

client_scripts {
    'client/main.lua',
}

files {
    'html/index.html',
    'html/style.css',
    'html/script.js',
}
