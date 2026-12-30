# 分布开发 · 协作交接说明

> 本目录用于记录 T3-CAD 各页面/功能的开发进度与交接提示，方便多个 AI（或多个开发会话）并行开发而互不冲突。每次动工后在此登记「做了什么、改了什么文件、还剩什么」。

---

## 一、当前工程位置

- 网站与后端都在一起：`c:/Users/24121/Desktop/新建文件夹/[T3-CAD]/T3-Core/`
- 这是 FiveM 资源 `T3-Core`，同时也是一个纯 Node 网站：
  - 入口 `website/server.js`（无第三方依赖，FiveM 内用 `node_version '22'` 启动，也可本地 `node website/server.js`）
  - 配置 `config/website.json`（host/port/社区名/主题/部门/底栏文案等，管理员页面可改，改动会热重载并 SSE 广播）
- 本地预览：`cd [T3-CAD]/T3-Core/website && node server.js`，浏览器打开 `http://127.0.0.1:3000/`
- GitHub 仓库：`https://github.com/TEARLESSVVOID/FiveM-T3-CAD`（仓库根 = `[T3-CAD]/`）

## 二、网站目录约定（务必沿用）

```
website/
  server.js          入口：静态服务 + SSE + 自动扫描 api/ 路由
  pages/             页面 html（index 门户 / department / civ / dispatch / admin ...）
  styles/            样式（themes.css 定义颜色令牌；base/topbar 通用；各页一份专属 css）
  scripts/           前端脚本（各页一份入口脚本；admin/ 为后台专用；themes.js 主题注册表）
  api/               后端接口路由（每个文件导出 [{method,path,handler}]）
  server/            后端模块（db/sse/state/admin/civilian/version ...）
  loader/            通用加载屏（loader.js + loader.css）
  media/             字体 / 图片 / 音频（fonts, images, audio, piper 离线语音, videos）
config/              运行配置（website.json 等）
integrations/        游戏侧 Lua（integrations/roster.lua 推送在线花名册）
```

新增一个页面时的标准步骤：

1. `pages/<name>.html`（可加 `?stage=` 等调试参数）
2. `styles/<name>.css`
3. `scripts/<name>.js`
4. 在 `website/server.js` 的 `resolveFile()` 里加一条路由（页面路径 → html），静态资源走 `/styles`、`/scripts`、`/media` 前缀自动映射
5. 如需后端：在 `website/api/` 加路由文件（会被自动加载），数据层放 `website/server/`

## 三、必须遵守的约定（避免风格割裂）

- **语言**：所有网站界面文案一律英文，短句、不加感叹号。
- **颜色**：只用 `styles/themes.css` 里的令牌（`--bg/--surface/--surface-2/--hairline/--hairline-strong/--text-1..3/--accent/--accent-rgb/--on-accent`），不要硬编码主色；主题功能暂缓，先用默认 ember。
- **字体**：`--font-display`(Barlow Condensed) 标题、`--font-ui`(IBM Plex Sans) 界面、`--font-mono`(IBM Plex Mono) 数字/元信息。
- **图标**：复用 `scripts/admin/icons.js` 的 `iconSvg(name,size)`，不要把图标内联进 html。
- **实时数据**：读 `GET /api/config`（公开配置）与 `GET /api/state`（在线状态），并用 `scripts/api.js` 的 `connectEvents()` 订阅 SSE。数据 20 秒不更新一律显示 Waiting，不显示过期数字。
- **游戏侧同步**：网站状态由 FiveM 资源 `POST /api/state`（header `x-t3-token` = config.syncToken）覆盖。

## 四、进度登记

| 模块 | 状态 | 入口 | 说明文档 |
| --- | --- | --- | --- |
| 门户 / 部门页 / 民事门户(civ) / 后台(admin) | 已完成 | `/`、`/dept/*`、`/civ`、`/admin` | 见 `[T3-CAD]/README.md` |
| **调度台 Dispatch** | **本次已开发（见 `调度页面.md`）** | `/dispatch` | `调度页面.md` |

## 五、给并行开发 AI 的提示

- 动工前先读本目录对应文档，确认自己要改的文件没有和其他人重叠；改完请更新本表格与对应文档的「进度/待办」。
- 调度台的后续工作（后端接线、音频、地图、实时同步）已在 `调度页面.md` 的「后续开发建议」里列清，可直接按条认领。
- 不要改 `config/website.json` 里的 `host/port/syncToken/apiKey` 语义；改端口需重启。
