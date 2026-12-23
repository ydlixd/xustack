# Dawnstack 产品中心 · 下载站

在线地址：<https://xustack-download.pages.dev/>

下载首页是由产品目录驱动的多产品门户。左上角使用重新设计的「产品合集」标识：墨绿底上的多枚圆角产品卡片错落排列，橙色卡片里的暖圆保留 Dawnstack 的日出基因；文字组合为 **Dawnstack · 产品中心**，副标为「PRODUCT CENTER · 多款好产品，一个入口」，明确这是汇集多款产品的中心，而不是单一产品。图标为独立的 `brand-mark.svg`（浏览器图标为 `favicon.svg`），页面的未登录引导页、登录弹窗、主视觉与页脚统一引用；品牌设计稿位于 `build/brand-v2/`（本地预览，不随站点发布）。

## 文件结构

| 文件 | 作用 |
| --- | --- |
| `index.html` | 页面骨架：主视觉、产品陈列、使用手册、交流群、留言板、下载保障、官方来源安全提示、页脚与登录弹窗（不再内嵌更新日志与功能简介） |
| `site.css` | 全部视觉样式与响应式断点（桌面、平板、手机） |
| `app.js` | 从 `/api/catalog` 读取服务端产品目录、筛选 / 搜索 / 排序、下载渠道解析、统计、历史版本、留言板（团队公开留言 / 我的留言与回复）、登录与下载门禁交互 |
| `features.html` / `features.css` / `features.js` | 独立的功能简介页面：`features.html` 为产品功能档案总览，`features.html?product=<产品ID>` 为单款产品图文详情；自带登录校验、下架 / 删除状态处理与返回产品中心入口 |
| `changelog.html` / `changelog.css` / `changelog.js` | 独立的更新日志页面：展示历次正式版本、安装包下载、累计下载次数与可展开的更新说明；自带登录校验、重试与 Dawnstack 未上架状态处理 |
| `_worker.js` | Cloudflare Pages Worker：登录门禁、GitHub 发布代理、站内 `/dl` 下载、D1 产品目录 API 与上下架硬门禁、下载统计、留言板 API 与 后台运营管理 管理接口 |
| `brand-mark.svg` / `favicon.svg` | 新版站点标识与浏览器图标 |
| `assets/` | `community-qr.png` 产品交流群二维码；`assets/features/` 为功能简介图文区的产品功能截图（Dawnstack 实机截图与 CodeGuard V2.1.0 手册截图，已压缩优化） |
| `manual/` | Dawnstack V1.3.12 在线手册与 PDF（44 页 / 110 个书签）、码盾 CodeGuard V2.1.0 手册 PDF（45 页）；`manual/assets/` 为实机截图；均由 Worker 登录门禁保护 |

产品目录的运行时唯一数据源是 D1 的 `download_products` / `download_categories`，由 后台运营管理「产品维护」节点维护；静态 `docs/download/catalog.json` 已移除。`scripts/download-products-seed.json` 与 `scripts/d1-download-products.sql` 只用于首次建表和种子数据，重复执行不会覆盖后台维护结果。

## 页面能力

- **多产品目录**：每款产品是一张结构统一、等高的卡片；产品数量和分类数量由服务端目录实时计算。门户登录后加载 `/api/catalog`（仅返回已上架产品），并每 60 秒后台同步一次，上架 / 下架 / 编辑无需重新部署站点。
- **查找与排序**：支持按名称 / 类别 / 介绍关键词搜索，按分类筛选，按推荐、最新发布、下载最多、名称排序。
- **渠道标准化**：每款产品可拥有一个或多个平台渠道；客户所在系统会高亮，暂未提供的平台会被明确标注，不会误导下载。
- **下载保障与官方来源提示**：深色「从点击下载，到安心安装」下载保障区块已移动到页面下方，紧邻「下载前，请认准官方来源」安全提示之前；原产品列表下方的「产品货架持续更新中」提示条已移除，下载保障区块内的「获取最新 SHA256SUMS」链接也已移除，首页更紧凑。**下载门户不展示、不代理 SHA256SUMS 校验文件**：公开页面、`/api/latest`、`/api/releases` 与 `/api/release-status` 均不再下发校验文件链接，`/dl/<tag>/SHA256SUMS.txt`（及 `SHA256SUMS-macos.txt`）登录后也一律返回 `404`，不会读取 GitHub 上游。校验清单仍保留在 GitHub Release，供发布流水线、更新校验与审计使用，不属于面向用户的门户下载物。
- **独立更新日志页面**：首页不再渲染更新日志区块；顶部导航与页脚的「更新日志」以及 Dawnstack 产品卡片的「版本记录」均跳转到 `changelog.html`（Cloudflare Pages 规范地址为 `/changelog`）。页面展示全部正式版本、最新版本摘要、安装包、累计下载次数与可展开的更新说明；需要登录，Dawnstack 未上架 / 已删除时显示不可用提示。首页相关入口在 Dawnstack 下架时自动隐藏。
- **多产品手册中心**：带 `manual` 的产品各生成一张独立手册卡片，目前包含 Dawnstack 与码盾 CodeGuard；仅提供 PDF 的产品自动显示「下载手册 PDF」与「在线预览」，产品卡片也保留「使用手册」入口。
- **登录门禁不变**：未登录时只显示引导视图与登录弹窗，登录成功后才展示产品目录与下载信息；`/dl/` 与 `/manual/` 仍由 Worker 强制校验登录。
- **右上角用户菜单与修改密码**：登录后右上角显示用户名下拉菜单，包含「修改密码」「退出登录」。修改密码弹窗校验当前密码、新密码长度（8–128 位）与两次输入一致性；成功后新密码以新的随机盐重新做 PBKDF2-SHA256 派生，当前设备保持登录，其他设备上的旧会话立即失效。新密码同时适用于下载门户登录与 Dawnstack 客户端登录验证。
- **下载统计**：产品卡片按 `downloadMatch` 汇总累计下载次数；更新日志按「版本 + 该版本安装包」汇总，不再把其他产品的下载量混入 Dawnstack 版本历史。
- **响应式与无障碍**：支持键盘焦点、跳转链接、登录弹窗焦点循环与 Esc 关闭、`prefers-reduced-motion`；手机端重排为单列。
- **留言板**：登录用户可在「留言板」提交留言（1–1000 字，每分钟最多 5 条），在「我的留言与回复」中查看自己的留言与官方回复（仅本人与管理员可见）；页面顶部「来自产品团队」公开显示管理员在 后台运营管理 发布的团队留言，所有登录用户可见。管理员可屏蔽、恢复展示或永久删除任意留言：屏蔽和删除后，对应留言立即从下载门户（作者个人列表与公开团队留言区）消失。
- **产品交流群**：注册并登录后的「交流群」区域展示「产品交流沟通群」微信群二维码（`assets/community-qr.png`），用户可用微信扫码入群；页面标注二维码有效期（2026-12-29），到期后由 `app.js` 自动显示「二维码已过期，请前往留言板联系产品团队」提示。更换群码时替换图片并同步更新 `#communityQr` 的 `data-expires` 与文案中的日期。
- **产品维护与硬门禁**：管理员在 后台运营管理 v1.4.0「产品维护」新增、编辑、删除或上下架产品。下架 / 删除的产品立即从 `/api/catalog`、门户首页商品与手册卡片消失；即使已登录并持有旧的 `/dl/...` 安装包或 `/manual/...` 手册直链，Worker 也会返回 `404`（不会请求 GitHub 上游），重新上架后恢复。Dawnstack 下架时还会隐藏更新日志入口、拒绝校验文件与整份在线手册和 PDF。
- **功能简介（独立页面、图文并茂）**：首页不再内嵌大块功能简介，只在每张产品卡片保留「功能简介」链接，点击跳转到独立详情页 `features.html?product=<产品ID>`；页面包含产品专属标题、引导说明、版本 / 分类标签、最多 8 项图文功能（第一项大图主推，其余两列展示，图片可点击查看大图）。顶部导航与页脚的「功能简介」进入新页面 `features.html` 的产品功能档案总览，再选择产品查看详情。图片来自 `assets/features/`，懒加载并带 `alt` 文本。详情页需要登录；产品下架 / 删除后不再返回该产品，并显示「这款产品暂未上架」提示。当前 Dawnstack 与码盾 CodeGuard 各配置 5 项核心功能图文。

## 产品目录 API 与权限

| 接口 | 鉴权 | 说明 |
| --- | --- | --- |
| `GET /api/catalog` | 登录用户 Cookie（登录门禁开启时）；Bearer 管理凭据也可读取 | 返回 `products`（仅 `status: "active"` 的在架产品）、`categories`（仅门户需要的分类）与 `schemaVersion: 2`；不含已下架产品 |
| `GET /api/admin/products` | `Authorization: Bearer <DOWNLOAD_ADMIN_TOKEN>` | 后台运营管理 使用；返回全部未删除产品（含 `status: "active" \| "inactive"`、`createdAt`、`updatedAt`）、全部分类及 `total / activeCount / inactiveCount` |
| `POST /api/admin/products` | 同上 | 新增产品；请求体为产品 JSON（见下方字段说明），可带 `status: "active" \| "inactive"`（默认 `active`）；成功返回 `201` 与 `product` |
| `PUT /api/admin/products/:id` | 同上 | 编辑产品；产品 ID 不可修改，`status` 仍通过上下架接口维护；成功返回更新后的 `product` |
| `POST /api/admin/products/:id/status` | 同上 | 上架 / 下架 `{ "status": "active" \| "inactive" }`；上下架即时影响公开目录与下载、手册门禁 |
| `DELETE /api/admin/products/:id` | 同上 | 永久删除产品记录；返回 `{ ok: true, deletedId, deletedName }`，再次删除返回 `404` |

管理接口的错误约定：未授权返回 `401`；非法产品 ID、空渠道、非法正则、缺少固定版本资产、无效手册路径等返回 `400`；产品 ID 或名称重复返回 `409`；不存在返回 `404`。只有 `dawnstack` 可以使用 `versionSource: "latest"`，其他产品必须使用 `fixed` 并登记 `asset.tag` 与 `asset.name`。

### 码盾 CodeGuard 更新日志（add by ydlixd 20261222）

- `GET /api/releases?product=codeguard`：登录用户或 Bearer 管理凭据可读；只返回带 `CodeGuard-<版本>-<windows-x64|linux-x64|kylin-v10-arm64>.zip` 安装包的 GitHub Release，安装包映射为站内 `/dl/<tag>/<文件名>` 下载路径，不返回仓库或上游地址。`SHA256SUMS.txt` 不属于门户下载物，不在响应中暴露。
- 页面入口：`changelog.html?product=codeguard`（码盾 CodeGuard 产品卡片「版本记录」），页面顶部可在 Dawnstack 与码盾 CodeGuard 之间切换；不带 `product` 参数的 `changelog.html` 仍展示 Dawnstack 更新日志。
- 码盾 CodeGuard 与 Dawnstack 共用 `ydlixd/xustack` 的 GitHub Release 仓库；CodeGuard 发布时设置 `make_latest=false`，不会改变 Dawnstack 的 `/api/latest` 与 `/api/releases`。
- 门户 `codeguard` 产品的版本、三平台下载渠道与 `downloadMatch` 由 code-review-java 仓库的发布流水线通过 `PUT /api/admin/products/codeguard` 维护（版本标签形如 `v2.1.1`）。

### 管理端数据统计接口

`GET /api/admin/analytics`（`Authorization: Bearer <DOWNLOAD_ADMIN_TOKEN>`，仅 `GET` / `HEAD`）返回后台运营管理「数据统计」页面使用的聚合数据，不包含用户邮箱、昵称、留言正文或下载明细：

| 字段 | 含义 |
| --- | --- |
| `users` | `total` 注册用户总数；`today` 今日（北京时间）新增；`last7Days` 近 7 天新增；`trend` 近 14 天逐日新增注册（无新增日期也补齐为 0） |
| `messages` | `total` / `allTotal` / `userTotal`；用户留言按 `pending` 待回复、`replied` 已回复、`hiddenCount` / `userHiddenCount` 已屏蔽互斥分类；`publicCount` 团队公开留言单列；`allTotal` 为用户留言 + 已发布及已屏蔽的团队公开留言总数 |
| `downloads` | `total` 官方累计完整下载次数（口径与 `/api/download-stats` 一致）；`eventsTotal` 可追溯下载明细数；`unmatched` 未能归属当前产品的次数；`products[]` 每款产品（含已下架）的累计下载次数、状态与强调色 |
| `products` | `total` 产品总数；`activeCount` / `inactiveCount` 在架与下架数；`activeRate` 在架率（整数百分比）；`withChannels` / `withManual` / `withFeatures` 已配置下载渠道、手册、功能简介的产品数 |

后台运营管理「数据统计」还会以管理员 Bearer 凭据读取 `GET /api/releases`（官方正式版本列表）与 `GET /api/download-stats`（各安装包累计下载次数），在第五张「发布版本」卡片中用纵向柱状图展示每个正式版本的自身安装包下载量；版本安装包按发布记录中的资产文件名匹配，不含同标签下的其他产品资产。该卡片读取失败不影响其余四项统计。

## 账号与密码 API

| 接口 | 鉴权 | 说明 |
| --- | --- | --- |
| `POST /api/auth/change-password` | 登录用户 Cookie | `{ "currentPassword": "…", "newPassword": "…" }`。校验当前密码正确、新密码为 8–128 位且不与当前密码相同；成功后更新密码哈希与盐值，保留当前会话并删除该用户的其他会话。成功返回 `{ ok: true, changedAt }`；未登录 `401`；当前密码错误 / 参数不合法 `400` |

修改密码成功不会回显或保存明文密码；当前浏览器保持登录状态，其他设备需使用新密码重新登录。测试密码错误、长度不足、两次输入不一致等场景均不会改动账号密码或会话。

## 留言板 API 与权限

| 接口 | 鉴权 | 说明 |
| --- | --- | --- |
| `GET /api/messages` | 登录用户 Cookie | 返回 `messages`（仅本人提交且未被屏蔽的留言及回复）与 `publicMessages`（未被屏蔽的管理员团队公开留言）；不含邮箱、用户 ID、屏蔽操作人等管理字段 |
| `POST /api/messages` | 登录用户 Cookie | `{ "content": "…" }`；1–1000 字符，同一账号每分钟最多 5 条，超出返回 429；成功返回 201 与留言对象 |
| `GET /api/admin/messages` | `Authorization: Bearer <DOWNLOAD_ADMIN_TOKEN>` | 后台运营管理 使用；返回全部未删除留言（含用户昵称 / 邮箱、`hidden` / `hiddenAt` / `hiddenBy`）及统计 `total / pending / replied / publicCount / hiddenCount`。`total` 为用户留言总数（含已屏蔽）；`pending`、`replied`、`publicCount` 仅统计未屏蔽内容；`hiddenCount` 为已屏蔽的用户留言与公开留言总数 |
| `POST /api/admin/messages` | 同上 | 发布团队公开留言 `{ "content": "…" }`（1–1000 字符）；所有登录下载站用户可见 |
| `POST /api/admin/messages/:id/reply` | 同上 | 回复或更新回复 `{ "content": "…" }`（1–2000 字符）；仅支持用户留言，公开留言返回 400 |
| `POST /api/admin/messages/:id/moderation` | 同上 | 屏蔽 / 恢复展示 `{ "hidden": true \| false }`。屏蔽写入 `hidden_at` / `hidden_by` 并保留原文、回复与状态；取消屏蔽清空两字段并恢复原状态 |
| `DELETE /api/admin/messages/:id` | 同上 | 永久删除该留言（用户留言会连同其回复一起删除）；成功返回 `{ ok: true, deletedId, deletedKind }`，重复删除返回 404 |

留言数据表 `download_messages` 的定义与索引在 `scripts/d1-download-stats.sql`；已有线上数据库请执行增量迁移 `scripts/d1-download-messages.sql`。若数据库中已存在旧版 `download_messages` 表（尚无 `hidden_at` / `hidden_by`），再执行一次 `scripts/d1-download-messages-moderation.sql`（全新库直接执行 `d1-download-stats.sql` 即包含全部字段）。留言保存提交时的账号快照（`user_id`、`user_email`、`user_name`）、正文、状态、回复人与时间、屏蔽时间与操作人，不保存 IP、设备标识或任何密码信息。`kind` 为 `user`（用户留言，状态 `open` / `replied`）或 `admin`（团队公开留言，状态 `published`）；`hidden_at` 非空表示已屏蔽，屏蔽不改变 `kind` / `status`。

## 新增与维护产品

产品卡片、主视觉、分类按钮、下载渠道与产品下载次数全部来自服务端 D1 目录，新增 / 修改产品不需要改 `index.html`、`app.js` 或重新部署静态站点。

1. 将安装包作为 GitHub Release 资产上传到 `ydlixd/xustack` 仓库已有或新建的版本节点；版本节点需为 `v数字.数字.数字` 形式，文件名须为安全文件名且是安装包扩展名。
2. 打开 后台运营管理 v1.4.0 的「产品维护」节点，点击「新增产品」。
3. 填写基础信息（产品 ID、名称、定位、分类、排序、介绍等）与下载渠道。固定版本产品填写 Release 标签和安装包文件名（例如 `v1.3.13` / `Dawnstack-1.3.13-windows-x64.zip`）；匹配规则留空会按安装包文件名自动生成。
4. 如需提供手册，先把 PDF / 在线手册文件放到 `docs/download/manual/` 对应路径并随站点部署，再在表单开启「使用手册」登记路径。PDF 必须在 `manual/` 下；新产品在线手册必须使用独立的 `manual/<产品ID>/` 目录（Dawnstack 的在线手册为 `manual/`）。
5. 如需展示「功能简介」，先把功能截图放入 `docs/download/assets/features/` 并随站点部署，再在表单开启「功能简介（图文）」填写标题、引导说明与图文项。图片路径仅接受 `assets/` 下安全的 `png / jpg / jpeg / webp / avif` 相对路径；每项包含功能标题、功能说明、图片路径与可选 `alt`（留空自动使用功能标题）。第一项作为大图主推，最多 8 项。
6. 保存后门户刷新或下一次 60 秒同步即加载；可随时编辑、下架、上架或删除。上下架 / 删除同时作用于门户展示与 Worker 下载、手册门禁。

> 维护线上目录请使用 后台运营管理，不要修改 `scripts/download-products-seed.json`（它只在首次迁移时写入种子，重复执行不会覆盖已有产品）。后台运营管理 的写入需要 `DOWNLOAD_ADMIN_TOKEN`，仅在主进程 `adminFetch` 中使用，不会进入渲染进程。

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
  "downloadMatch": [],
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
| `order` / `featured` | 否 | 推荐顺序（0–9999，数字越小越靠前）与主推标记；主推产品出现在主视觉前卡 |
| `versionSource` | 是 | `latest` 跟随最新发布（仅 Dawnstack 可用）；其他产品必须使用 `fixed` |
| `version` | `fixed` 时 | 卡片显示的产品版本，例如 `V2.1.0` |
| `downloadMatch` | 否 | 用于汇总该产品安装包下载次数与判断安装包归属的正则字符串数组；不填时按渠道规则与 `asset.name` 自动推导 |
| `channels[]` | 是 | 平台渠道列表；`asset.tag` + `asset.name` 为固定安装包，Worker 会按文件名归属判断下载权限 |
| `channels[].patterns` | 个例 | `versionSource: "latest"` 的渠道用它从最新 Release 资产中匹配安装包（沿用 Dawnstack 现有行为） |
| `sizeLabel` | 否 | 固定安装包无接口大小时，用于卡片展示的大小文本 |
| `manual` | 否 | `{ title, version, pages, description, pdf, online, coverSeries, coverName, coverTitle, theme }`；每款带手册的产品都会在「使用手册」区域生成独立卡片。`pdf` / `online` 至少填一项；仅提供 `pdf` 时自动显示下载与在线预览。封面与主题字段均可选。文件本身需已随站点部署 |
| `installTip` | 否 | `{ title, steps: ["步骤一", "步骤二"] }`，显示在卡片内 |
| `features` | 否 | `{ title, intro, items: [{ title, description, image, alt }] }` 功能简介图文内容；`items` 最多 8 项，每项标题 / 说明 / 图片必填；`image` 须为 `assets/` 下安全图片相对路径（png / jpg / jpeg / webp / avif），`alt` 留空自动使用功能标题。第一项在门户作为主推大图，其余两列展示 |
| `badge` | 否 | 卡片定位标签之后与主视觉状态胶囊中的短标签 |

### 重要约定

- **非 Dawnstack 产品请使用 `versionSource: "fixed"` 与 `channel.asset`**：`/api/latest` 与 `/api/releases` 是 Dawnstack 专用发布接口，新产品沿用同一 GitHub Release 仓库的固定标签即可复用站内加速下载、登录门禁与统计。
- 新增产品或新安装包的 `asset.name` 只允许 `[A-Za-z0-9][A-Za-z0-9._ -]{0,180}`，且扩展名须为 `exe`、`msi`、`zip`、`dmg`、`AppImage`、`deb`、`rpm` 或 `7z`。含 `/`、`\`、`..` 或非安装包扩展名的条目会被 Worker 忽略。
- **上下架硬门禁**：`/dl/` 只允许仍处于上架状态的产品的安装包；`SHA256SUMS.txt` 与 `SHA256SUMS-macos.txt` 无论上下架、是否登录或产品目录 `downloadMatch` 如何配置，均直接返回 `404` 且不请求 GitHub 上游。`/manual/` 仅允许仍上架产品的手册，Dawnstack 的 `manual/` 根目录只放行其手册页面、样式与 `assets/` 资源，其他产品的独立 PDF 按各自 `manual.pdf` 判定。下架 / 删除后，即使已登录，旧直链也返回 `404` 且不会请求 GitHub 上游；重新上架后恢复安装包与手册。产品目录与门禁每次请求实时读取 D1，没有 5 分钟静态目录缓存。
- 产品卡片的下载统计按 `downloadMatch` 匹配 `/api/download-stats` 返回的安装包文件名；如果新产品有多种命名或平台，请把所有命名规则放进 `downloadMatch`。
- 功能简介图片是静态资源，需提前放入 `docs/download/assets/features/` 并部署；Worker 会校验图片路径，不接受外链、`..`、`//` 或 `assets/` 之外的路径。功能简介只是产品目录数据的一部分；首页不再渲染 `#features` 区块，产品卡片、顶部导航与页脚均跳转到独立的 `features.html` 页面。详情页只从登录后的 `/api/catalog`（仅上架产品）读取内容，产品下架 / 删除后页面显示不可用状态。
- 登录门禁、下载统计隐私约定和已有产品路径保持兼容；`#windows`、`#macos`、`#linux`、`#codeguard`、`#manual`、`#trust` 锚点保留。更新日志与版本记录已迁移到独立的 `changelog.html`，不再使用首页 `#history` 锚点；Dawnstack 下架 / 删除后，首页更新日志入口隐藏，独立页面显示不可用。校验文件始终只保留在 GitHub Release，门户不展示也不提供下载。

### 产品表迁移

```bash
# 生成建表 / 首次种子 SQL（种子变化后才需要重新生成）
node scripts/build-download-catalog-migration.cjs

# 本地或远程 D1 初始化产品表（可重复执行，不会覆盖后台维护结果）
npx wrangler d1 execute dawnstack-download-stats --local --file scripts/d1-download-products.sql
npx wrangler d1 execute dawnstack-download-stats --remote --file scripts/d1-download-products.sql

# 为已有产品补充功能简介（仅当 payload 尚无 features 时写入，不覆盖后台维护结果）
npx wrangler d1 execute dawnstack-download-stats --local --file scripts/d1-download-product-features.sql
npx wrangler d1 execute dawnstack-download-stats --remote --file scripts/d1-download-product-features.sql
```

`download_products` 保存 `id`、`payload`（产品 JSON，不含 id / order / status，包含 `features` 功能简介）、`status`、`sort_order`、`created_at`、`updated_at`；`download_categories` 保存分类 `id / label / sort_order`。`scripts/d1-download-stats.sql` 为全新数据库的总建表脚本，同样包含这两张表。`scripts/download-products-seed.json` 已包含 Dawnstack / CodeGuard 的功能简介图文数据；`scripts/build-download-catalog-migration.cjs` 会同时生成种子 SQL 与功能简介增量 SQL。

## 本地验证与部署

```bash
# Worker 回归测试（Node 20+）
cd code && npx vitest run tests/unit/download-worker.test.ts

# 本地完整预览（静态页面 + Worker API + 本地 D1）：先迁移本地产品表，再启动
npx wrangler d1 execute dawnstack-download-stats --local --file scripts/d1-download-products.sql
npx wrangler pages dev docs/download --port 8788 --binding DOWNLOAD_ADMIN_TOKEN=local-admin-token

# 部署到 Cloudflare Pages
npx wrangler pages deploy docs/download --project-name xustack-download
```

`app.js` 在 `xustack-download.pages.dev` 与 `localhost` / `127.0.0.1` 下使用同源 API；旧 GitHub Pages 镜像仍指向官方接口。后台运营管理 通过环境变量 `DAWNSTACK_DOWNLOAD_ADMIN_URL=http://127.0.0.1:8788` 与 `DAWNSTACK_DOWNLOAD_ADMIN_TOKEN=local-admin-token` 可在本地进行产品维护端到端验证。
