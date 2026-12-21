# Dawnstack 产品中心 · 下载站

在线地址：<https://xustack-download.pages.dev/>

下载首页已重构为由产品目录驱动的多产品门户。左上角使用全新的「层叠 + 日出」标识与 **Dawnstack 产品中心 / PRODUCT LIBRARY** 名称，不再只围绕单一产品排版。

## 文件结构

| 文件 | 作用 |
| --- | --- |
| `index.html` | 页面骨架：主视觉、产品陈列、下载保障、手册、更新日志、页脚与登录弹窗 |
| `site.css` | 全部视觉样式与响应式断点（桌面、平板、手机） |
| `app.js` | 产品目录读取、筛选 / 搜索 / 排序、下载渠道解析、统计、历史版本、登录与下载门禁交互 |
| `catalog.json` | **产品唯一数据源**：产品、分类、各平台安装包、版本说明与安装提示 |
| `_worker.js` | Cloudflare Pages Worker：登录门禁、GitHub 发布代理、站内 `/dl` 下载、目录驱动的安装包白名单、下载统计 |
| `brand-mark.svg` / `favicon.svg` | 新版站点标识与浏览器图标 |
| `manual/` | Dawnstack 在线手册与 PDF、码盾 CodeGuard 安装部署与操作手册 PDF（均由 Worker 登录门禁保护） |

## 页面能力

- **多产品目录**：每款产品是一张结构统一、等高的卡片；产品数量和分类数量由目录实时计算。
- **查找与排序**：支持按名称 / 类别 / 介绍关键词搜索，按分类筛选，按推荐、最新发布、下载最多、名称排序。
- **渠道标准化**：每款产品可拥有一个或多个平台渠道；客户所在系统会高亮，暂未提供的平台会被明确标注，不会误导下载。
- **持续上新提示**：产品列表下方保留「产品货架持续更新中」提示条；筛选或搜索时自动隐藏。
- **多产品手册中心**：带 `manual` 的产品各生成一张独立手册卡片，目前包含 Dawnstack 与码盾 CodeGuard；仅提供 PDF 的产品自动显示「下载手册 PDF」与「在线预览」，产品卡片也保留「使用手册」入口。
- **登录门禁不变**：未登录时只显示引导视图与登录弹窗，登录成功后才展示产品目录与下载信息；`/dl/` 与 `/manual/` 仍由 Worker 强制校验登录。
- **下载统计**：产品卡片按 `downloadMatch` 汇总累计下载次数；更新日志按「版本 + 该版本安装包」汇总，不再把其他产品的下载量混入 Dawnstack 版本历史。
- **响应式与无障碍**：支持键盘焦点、跳转链接、登录弹窗焦点循环与 Esc 关闭、`prefers-reduced-motion`；手机端重排为单列。

## 新增产品

产品卡片、主视觉、分类按钮与产品下载次数全部来自 `catalog.json`，新增产品不需要改 `index.html` 或 `app.js`。

1. 将安装包作为 GitHub Release 资产上传到 `ydlixd/xustack` 仓库已有或新建的版本节点；版本节点需为 `v数字.数字.数字` 形式。
2. 在 `docs/download/catalog.json` 的 `products` 中追加一条产品记录。
3. 如果新增了分类，同时在顶层 `categories` 追加 `{ "id": "…", "label": "…" }`。
4. 运行 Worker 测试并在本地或 Cloudflare Pages 预览确认。
5. 部署 `docs/download` 目录。

### 最小产品模板

```json
{
  "id": "your-product",
  "order": 10,
  "name": "你的产品",
  "tagline": "一句话产品定位",
  "category": "developer-tools",
  "categoryLabel": "研发工具",
  "icon": "box",
  "accent": "teal",
  "description": "面向用户的一段产品介绍。",
  "versionSource": "fixed",
  "version": "V1.0.0",
  "downloadMatch": ["^YourProduct-.*-windows-x64\\.zip$"],
  "channels": [
    {
      "id": "windows",
      "os": "windows",
      "name": "Windows x64",
      "detail": "Windows 10 / 11 · 64 位",
      "buttonLabel": "下载 Windows 版",
      "asset": { "tag": "v1.4.0", "name": "YourProduct-1.0.0-windows-x64.zip" },
      "sizeLabel": "约 120 MB"
    }
  ]
}
```

### 字段说明

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 产品唯一标识（小写字母、数字、连字符），用于卡片、统计和锚点 |
| `name` / `tagline` / `description` | 是 | 产品名称、定位与介绍 |
| `category` / `categoryLabel` | 是 | 分类 id 与展示名称；分类需存在于 `categories` |
| `icon` | 否 | `dawnstack`、`codeguard`、`box`、`spark`、`terminal`、`cloud`、`mobile`；未知值自动回退为 `box` |
| `accent` | 否 | `indigo`、`coral`、`teal`、`amber`、`plum`；未知值回退为 `indigo` |
| `order` / `featured` | 否 | 推荐顺序与主推标记；主推产品出现在主视觉前卡 |
| `versionSource` | 是 | `latest` 使用 `/api/latest`（仅 Dawnstack）；其他产品使用 `fixed` |
| `version` | `fixed` 时 | 卡片显示的产品版本，例如 `V2.1.0` |
| `downloadMatch` | 否 | 用于汇总该产品所有安装包下载次数的正则字符串数组；不填时按渠道规则与 `asset.name` 自动推导 |
| `channels[]` | 是 | 平台渠道列表；`asset.tag` + `asset.name` 为固定安装包，Worker 会自动把其中安全的安装包文件名加入 `/dl` 白名单 |
| `channels[].patterns` | 个例 | `versionSource: "latest"` 的渠道用它从最新 Release 资产中匹配安装包（沿用 Dawnstack 现有行为） |
| `sizeLabel` | 否 | 固定安装包无接口大小时，用于卡片展示的大小文本 |
| `manual` | 否 | `{ title, version, pages, description, pdf, online, coverSeries, coverName, coverTitle, theme }`；每款带手册的产品都会在「使用手册」区域生成独立卡片。`pdf` / `online` 至少填一项；仅提供 `pdf` 时自动显示下载与在线预览。封面与主题字段均可选 |
| `installTip` | 否 | `{ title, steps: ["步骤一", "步骤二"] }`，显示在卡片内 |
| `badge` | 否 | 卡片定位标签之后与主视觉状态胶囊中的短标签 |

### 重要约定

- **非 Dawnstack 产品请使用 `versionSource: "fixed"` 与 `channel.asset`**：`/api/latest` 与 `/api/releases` 是 Dawnstack 专用发布接口，新产品沿用同一 GitHub Release 仓库的固定标签即可复用站内加速下载、登录门禁与统计。
- 新增产品或新安装包的 `asset.name` 只允许 `[A-Za-z0-9][A-Za-z0-9._ -]{0,180}`，且扩展名须为 `exe`、`msi`、`zip`、`dmg`、`AppImage`、`deb`、`rpm` 或 `7z`。含 `/`、`\`、`..` 或非安装包扩展名的条目会被 Worker 忽略。
- Worker 会在首次下载请求时读取静态 `catalog.json` 并缓存 5 分钟；新部署后通常即时生效，若同一 Worker 实例刚读过旧目录，最多等待缓存过期即可。读取失败不会缓存。
- 产品卡片的下载统计按 `downloadMatch` 匹配 `/api/download-stats` 返回的安装包文件名；如果新产品有多种命名或平台，请把所有命名规则放进 `downloadMatch`。
- 登录门禁、下载统计隐私约定和已有产品路径保持兼容；`#windows`、`#macos`、`#linux`、`#codeguard`、`#history`、`#manual` 锚点保留。

## 本地验证与部署

```bash
# Worker 回归测试（Node 20+）
cd code && npx vitest run tests/unit/download-worker.test.ts

# 本地静态预览：另开终端访问 http://127.0.0.1:8765/index.html
python -m http.server 8765 --directory docs/download

# 部署到 Cloudflare Pages
npx wrangler pages deploy docs/download --project-name xustack-download
```

本地预览页面使用线上 API 域名，未登录时可直接验证登录弹窗与登录门禁；要查看已登录界面，可用浏览器网络拦截或 Cloudflare Pages 预览部署。
