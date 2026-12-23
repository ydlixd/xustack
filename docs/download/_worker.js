const REPO = 'ydlixd/xustack'
const GITHUB_API = 'https://api.github.com'
const RELEASES_URL = `https://api.github.com/repos/${REPO}/releases`
const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`
const RELEASE_TAG_RE = /^v\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?$/
const INSTALLER_RE = /^(?:Dawnstack-\d+\.\d+\.\d+(?:-windows-(?:x64|arm64|x86)\.(?:exe|msi|zip)|-macos-(?:aarch64|x64)\.(?:dmg|zip)|-linux-(?:amd64|x64|arm64)\.(?:AppImage|deb|rpm))|Dawnstack-Setup-\d+\.\d+\.\d+\.(?:exe|msi|zip)|QianShou-Setup-\d+\.\d+\.\d+\.(?:exe|msi))$/i
// 校验清单只保留在 GitHub Release 供发布流水线与自动更新核对，不通过公开下载门户提供。
// 无论产品目录如何配置，门户的 /dl 都不得代理这些校验文件。
const PRIVATE_CHECKSUM_RE = /^SHA256SUMS(?:-macos)?\.txt$/i
// 代码审计平台（码盾 CodeGuard）Windows 离线安装包，随 v1.3.11 发布资产一同托管；不混入 Dawnstack 历史安装包列表。
const CODEGUARD_ASSET_RE = /^cpcm-windows-x64\.zip$/i
// add by ydlixd 20261222：码盾 CodeGuard 新版本发布资产（CodeGuard-<版本>-<平台>.zip），
// 用于共用门户的 CodeGuard 更新日志接口；Dawnstack 的 /api/releases 仍只返回含 Dawnstack 安装包的版本。
const CODEGUARD_RELEASE_ASSET_RE = /^CodeGuard-\d+\.\d+\.\d+-(?:windows-x64|linux-x64|kylin-v10-arm64)\.zip$/i
const ALLOWED_HOSTS = ['github.com', 'api.github.com']

function isAllowedHost(hostname) {
  const host = hostname.toLowerCase()
  return ALLOWED_HOSTS.includes(host) || host.endsWith('.github.com') || host.endsWith('.githubusercontent.com')
}

const CATALOG_INSTALLER_EXT_RE = /\.(?:exe|msi|zip|dmg|AppImage|deb|rpm|7z)$/i
const PRODUCT_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
const PRODUCT_ICONS = new Set(['dawnstack', 'codeguard', 'box', 'spark', 'terminal', 'cloud', 'mobile'])
const PRODUCT_ACCENTS = new Set(['indigo', 'coral', 'teal', 'amber', 'plum'])
const PRODUCT_OS_VALUES = new Set(['windows', 'macos', 'linux', 'generic'])
const PRODUCT_STATUSES = new Set(['active', 'inactive'])
const PRODUCT_SELECT_COLUMNS = 'id, payload, status, sort_order, created_at, updated_at'

function dbRows(result) {
  return Array.isArray(result && result.results) ? result.results : []
}

/**
 * 产品目录的唯一数据源是 D1 的 download_products / download_categories。
 * 返回所有记录（含已下架）；门户的使用场景只取 active，管理端可维护全部。
 */
async function readProductRecords(env) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function') throw new Error('DOWNLOAD_STATS binding is not configured')
  const result = await db
    .prepare('SELECT ' + PRODUCT_SELECT_COLUMNS + ' FROM download_products ORDER BY sort_order ASC, created_at ASC, id ASC')
    .all()
  const records = []
  for (const row of dbRows(result)) {
    try {
      const payload = JSON.parse(String((row && row.payload) || '{}'))
      const id = String(row.id || '')
      if (!id || !payload || typeof payload !== 'object' || Array.isArray(payload)) continue
      records.push({
        ...payload,
        id,
        order: Number(row.sort_order) || 0,
        status: row.status === 'active' ? 'active' : 'inactive',
        createdAt: String(row.created_at || ''),
        updatedAt: String(row.updated_at || '')
      })
    } catch {
      console.warn('[download-catalog] invalid product payload skipped:', String(row && row.id))
    }
  }
  return records
}

async function readCategoryRecords(env) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function') return []
  const result = await db.prepare('SELECT id, label, sort_order FROM download_categories ORDER BY sort_order ASC, id ASC').all()
  return dbRows(result).map((row) => ({ id: String(row.id || ''), label: String(row.label || ''), order: Number(row.sort_order) || 0 }))
    .filter((item) => item.id && item.label)
}

function publicProductFields(product) {
  const copy = { ...product }
  delete copy.createdAt
  delete copy.updatedAt
  return copy
}

async function publicCatalogData(env) {
  const all = await readProductRecords(env)
  const active = all.filter((product) => product.status === 'active')
  const allCategories = await readCategoryRecords(env)
  const used = new Set(active.map((product) => product.category).filter(Boolean))
  const categories = [{ id: 'all', label: '全部产品' }].concat(
    allCategories.filter((category) => used.has(category.id)).map((category) => ({ id: category.id, label: category.label }))
  )
  for (const product of active) {
    if (product.category && !categories.some((category) => category.id === product.category)) {
      categories.push({ id: product.category, label: product.categoryLabel || product.category })
    }
  }
  const latestUpdate = active.map((product) => product.updatedAt).filter(Boolean).sort().at(-1) || new Date().toISOString()
  return {
    ok: true,
    schemaVersion: 2,
    categories,
    products: active.map((product) => ({ ...publicProductFields(product), status: 'active' })),
    updatedAt: latestUpdate
  }
}

function safeCatalogAssetName(value) {
  const name = String(value || '')
  if (!name || name.length > 181 || /[/\\]/.test(name) || name.includes('..')) return ''
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,180}$/.test(name) || !CATALOG_INSTALLER_EXT_RE.test(name)) return ''
  return name
}

function productDownloadPatterns(product) {
  const patterns = []
  if (Array.isArray(product && product.downloadMatch)) patterns.push(...product.downloadMatch.map(String))
  const channels = product && Array.isArray(product.channels) ? product.channels : []
  for (const channel of channels) {
    if (Array.isArray(channel && channel.patterns)) patterns.push(...channel.patterns.map(String))
    const assetName = safeCatalogAssetName(channel && channel.asset && channel.asset.name)
    if (assetName) patterns.push('^' + assetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')
  }
  return Array.from(new Set(patterns))
}

function productMatchesAsset(product, name) {
  const text = String(name || '')
  if (!text) return false
  for (const pattern of productDownloadPatterns(product)) {
    try {
      if (new RegExp(pattern, 'i').test(text)) return true
    } catch {
      // 忽略目录中的单条异常表达式，不影响其他产品的授权判断。
    }
  }
  return false
}

function owningProductsForAsset(name, products) {
  return products.filter((product) => productMatchesAsset(product, name))
}

function manualOwners(pathname, products) {
  let target = String(pathname || '')
  try {
    target = decodeURIComponent(target)
  } catch {
    return []
  }
  const exact = []
  for (const product of products) {
    const manual = product && product.manual
    if (!manual) continue
    const pdf = String(manual.pdf || '').replace(/^\/+/, '')
    if (pdf && target === '/' + pdf) exact.push(product)
  }
  if (exact.length) return exact
  const owners = []
  for (const product of products) {
    const manual = product && product.manual
    if (!manual || !manual.online) continue
    const online = '/' + String(manual.online).replace(/^\/+/, '')
    let prefix = ''
    if (online.endsWith('/')) prefix = online
    else if (online.endsWith('/index.html')) prefix = online.slice(0, -'index.html'.length)
    if (prefix) {
      if (!target.startsWith(prefix)) continue
      // Dawnstack 的在线手册与其它产品的 PDF 共用 manual/ 目录；根目录不能隐式放行未知 PDF 或子目录。
      if (prefix === '/manual/') {
        if (/\.pdf$/i.test(target)) continue
        const rootAllowed =
          target === '/manual/' ||
          target === '/manual/index.html' ||
          target === '/manual/manual.css' ||
          target === '/manual/dawnstack-64.png' ||
          /^\/manual\/assets\/[A-Za-z0-9._/-]+$/.test(target)
        if (!rootAllowed) continue
      }
      owners.push(product)
    } else if (target === online) owners.push(product)
  }
  return owners
}

async function catalogAssets(env) {
  try {
    const names = new Set()
    for (const product of await readProductRecords(env)) {
      for (const channel of Array.isArray(product.channels) ? product.channels : []) {
        const name = safeCatalogAssetName(channel && channel.asset && channel.asset.name)
        if (name) names.add(name.toLowerCase())
      }
    }
    return names
  } catch {
    return new Set()
  }
}

function installersFor(release) {
  const assets = Array.isArray(release.assets) ? release.assets : []
  return assets
    .filter((asset) => asset && typeof asset.name === 'string' && INSTALLER_RE.test(asset.name))
    .map((asset) => ({
      name: asset.name,
      size: Number(asset.size) || 0,
      digest: typeof asset.digest === 'string' ? asset.digest.replace(/^sha256:/i, '') : undefined,
      download: `/dl/${encodeURIComponent(release.tag_name)}/${encodeURIComponent(asset.name)}`
    }))
}

function publicNotes(text) {
  return String(text || '').replace(/https:\/\/ydlixd\.github\.io\/[^\s，。；）)]+/gi, (url) =>
    /\/verify\/?$/i.test(url) ? 'https://xustack-download.pages.dev/verify/' : 'https://xustack-download.pages.dev/'
  )
}

function publicRelease(release) {
  if (!release || !RELEASE_TAG_RE.test(String(release.tag_name || ''))) return null
  const assets = Array.isArray(release.assets) ? release.assets : []
  return {
    tag: release.tag_name,
    name: String(release.name || release.tag_name || ''),
    publishedAt: release.published_at || release.created_at || '',
    notes: publicNotes(release.body),
    assets: installersFor(release)
  }
}

// add by ydlixd 20261222：CodeGuard 版本记录（发布在同一个 ydlixd/xustack GitHub Release 仓库，make_latest=false）。
// 只返回带 CodeGuard 安装包的版本，不混入 Dawnstack 的安装包与更新说明。
function publicCodeGuardRelease(release) {
  if (!release || !RELEASE_TAG_RE.test(String(release.tag_name || ''))) return null
  const rawAssets = Array.isArray(release.assets) ? release.assets : []
  const assets = rawAssets
    .filter((asset) => asset && typeof asset.name === 'string' && CODEGUARD_RELEASE_ASSET_RE.test(asset.name))
    .map((asset) => ({
      name: asset.name,
      size: Number(asset.size) || 0,
      download: `/dl/${encodeURIComponent(release.tag_name)}/${encodeURIComponent(asset.name)}`
    }))
  if (!assets.length) return null
  return {
    tag: release.tag_name,
    name: String(release.name || release.tag_name || ''),
    publishedAt: release.published_at || release.created_at || '',
    notes: publicNotes(release.body),
    assets
  }
}

async function githubJson(url, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Dawnstack-Download-Proxy/1.0',
    'X-GitHub-Api-Version': '2022-11-28'
  }
  // Cloudflare 出口 IP 共享，未认证的 GitHub API 限额很低；生产环境通过 Pages Secret 提供只读令牌
  if (token) headers.Authorization = `Bearer ${token}`
  let lastError = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url, { headers })
      if (res.ok) return await res.json()
      lastError = new Error(`GitHub API HTTP ${res.status}`)
      if (res.status < 500 && res.status !== 429 && res.status !== 403) break
    } catch (e) {
      lastError = e
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
  }
  throw lastError || new Error('GitHub API request failed')
}

/**
 * 发布节点状态轮询专用：使用 Pages Secret 中的 GitHub Token 访问 API，
 * 避免桌面端匿名轮询共享出口 IP 而触发 HTTP 403 rate limit。
 * 仅返回发布状态所需字段；校验文件走站内白名单下载，不返回仓库/源码或其它附件地址。
 */
async function releaseStatus(tag, token, origin) {
  if (!RELEASE_TAG_RE.test(tag)) return errorResponse('Not Found', 404)
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Dawnstack-Download-Proxy/1.0',
    'X-GitHub-Api-Version': '2022-11-28'
  }
  if (token) headers.Authorization = `Bearer ${token}`
  let lastError = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(`${GITHUB_API}/repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`, { headers })
      if (res.status === 404) return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
      if (res.ok) {
        const release = await res.json()
        const assets = Array.isArray(release.assets) ? release.assets : []
        const payload = {
          tag_name: release.tag_name,
          name: release.name || release.tag_name,
          draft: !!release.draft,
          assets: assets
            .filter((asset) => asset && typeof asset.name === 'string')
            .map((asset) => ({
              name: asset.name,
              size: Number(asset.size) || 0,
              state: asset.state || 'uploaded',
              digest: typeof asset.digest === 'string' ? asset.digest : undefined
            }))
        }
        return new Response(JSON.stringify(payload), {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
          }
        })
      }
      lastError = new Error(`GitHub API HTTP ${res.status}`)
      if (res.status < 500 && res.status !== 429 && res.status !== 403) break
    } catch (e) {
      lastError = e
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
  }
  throw lastError || new Error('GitHub API request failed')
}

function jsonResponse(data, ttlSeconds = 300) {
  return new Response(JSON.stringify(data), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttlSeconds}`,
      'X-Content-Type-Options': 'nosniff'
    }
  })
}

async function cachedReleaseList(ctx, request, token) {
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null
  const cacheKey = new Request(`${new URL(request.url).origin}/__cache/v2/releases`, { method: 'GET' })
  let cached = null
  if (cache) {
    try {
      cached = await cache.match(cacheKey)
    } catch {
      cached = null
    }
  }
  if (cached) return cached
  const list = await githubJson(`${RELEASES_URL}?per_page=100`, token)
  const releases = (Array.isArray(list) ? list : [])
    .filter((release) => release && !release.draft && !release.prerelease)
    .map(publicRelease)
    .filter(Boolean)
    .filter((release) => release.assets.length > 0)
  const response = jsonResponse({ releases }, 300)
  if (cache) {
    try {
      ctx.waitUntil(cache.put(cacheKey, response.clone()))
    } catch {
      // ignore cache failures
    }
  }
  return response
}

// add by ydlixd 20261222：CodeGuard 专用版本列表，包含同一 Release 仓库里带 CodeGuard 安装包的全部正式版本。
async function cachedCodeGuardReleaseList(ctx, request, token) {
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null
  const cacheKey = new Request(`${new URL(request.url).origin}/__cache/v3/codeguard-releases`, { method: 'GET' })
  let cached = null
  if (cache) {
    try {
      cached = await cache.match(cacheKey)
    } catch {
      cached = null
    }
  }
  if (cached) return cached
  const list = await githubJson(`${RELEASES_URL}?per_page=100`, token)
  const releases = (Array.isArray(list) ? list : [])
    .filter((release) => release && !release.draft && !release.prerelease)
    .map(publicCodeGuardRelease)
    .filter(Boolean)
  const response = jsonResponse({ releases }, 300)
  if (cache) {
    try {
      ctx.waitUntil(cache.put(cacheKey, response.clone()))
    } catch {
      // ignore cache failures
    }
  }
  return response
}

async function latestRelease(ctx, request, token) {
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null
  const cacheKey = new Request(`${new URL(request.url).origin}/__cache/v2/latest`, { method: 'GET' })
  let cached = null
  if (cache) {
    try {
      cached = await cache.match(cacheKey)
    } catch {
      cached = null
    }
  }
  if (cached) return cached
  const release = publicRelease(await githubJson(LATEST_RELEASE_URL, token))
  if (!release || release.assets.length === 0) throw new Error('No released installer found')
  const response = jsonResponse({ release }, 300)
  if (cache) {
    try {
      ctx.waitUntil(cache.put(cacheKey, response.clone()))
    } catch {
      // ignore cache failures
    }
  }
  return response
}

async function resolveAsset(tag, name, token) {
  if (tag !== 'latest') {
    if (!RELEASE_TAG_RE.test(tag)) return null
    return { tag, name }
  }
  const release = await githubJson(LATEST_RELEASE_URL, token)
  const assets = Array.isArray(release.assets) ? release.assets : []
  const matched = assets.find((asset) => asset && asset.name === name)
  if (!matched) return null
  return { tag: release.tag_name, name }
}

async function fetchWithRange(tag, name, request) {
  const headers = new Headers()
  const range = request.headers.get('Range')
  const ifRange = request.headers.get('If-Range')
  if (range) headers.set('Range', range)
  if (ifRange) headers.set('If-Range', ifRange)
  headers.set('Accept', '*/*')
  headers.set('Accept-Encoding', 'identity')
  headers.set('User-Agent', 'Dawnstack-Download-Proxy/1.0')

  let target = `https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`
  for (let hop = 0; hop < 6; hop += 1) {
    const res = await fetch(target, { method: request.method, headers, redirect: 'manual' })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('Location')
      if (!location) throw new Error('GitHub redirect without Location')
      const next = new URL(location, target)
      if (next.protocol !== 'https:' || !isAllowedHost(next.hostname)) {
        throw new Error(`Unexpected redirect host: ${next.hostname}`)
      }
      target = next.toString()
      continue
    }
    return res
  }
  throw new Error('Too many redirects from GitHub')
}

async function fetchAsset(tag, name, request) {
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchWithRange(tag, name, request)
      if (res.status !== 502 && res.status !== 503 && res.status !== 504) return res
      lastError = new Error(`upstream HTTP ${res.status}`)
    } catch (e) {
      lastError = e
    }
  }
  throw lastError || new Error('upstream failed')
}

function errorResponse(message, status = 502) {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  })
}

// 下载统计只保存「版本 + 安装包文件名」的累计次数，以及每次完整下载的服务器时间与
// Cloudflare 边缘提供的粗略地区（国家 / 地区 / 城市）。不保存 IP、Cookie、UA 或设备标识。
function isCountableInstaller(name, extraAssets) {
  return (
    INSTALLER_RE.test(String(name || '')) ||
    CODEGUARD_ASSET_RE.test(String(name || '')) ||
    (!!extraAssets && extraAssets.has(String(name || '').toLowerCase()))
  )
}

const DOWNLOAD_COUNT_SQL =
  'INSERT INTO download_counts (tag, name, downloads, updated_at) VALUES (?, ?, 1, ?) ' +
  'ON CONFLICT(tag, name) DO UPDATE SET downloads = downloads + 1, updated_at = excluded.updated_at'
const DOWNLOAD_EVENT_SQL =
  'INSERT INTO download_events (tag, name, downloaded_at, country, region, city, user_id, user_email, user_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
const SESSION_COOKIE = 'dawnstack_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const PASSWORD_ITERATIONS = 100000

function cleanCfText(value, maxLength) {
  return String(value == null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

/** 仅读取 Cloudflare 提供的粗粒度地理字段；不在任何表中保存 IP、ASN、坐标或设备标识。 */
function requestLocation(request) {
  let cf = null
  try {
    cf = request && request.cf && typeof request.cf === 'object' ? request.cf : null
  } catch {
    cf = null
  }
  let headerCountry = ''
  try {
    headerCountry = request && request.headers && typeof request.headers.get === 'function' ? request.headers.get('cf-ipcountry') || '' : ''
  } catch {
    headerCountry = ''
  }
  const rawCountry = cleanCfText((cf && cf.country) || headerCountry, 2).toUpperCase()
  const country = /^[A-Z0-9]{2}$/.test(rawCountry) ? rawCountry : ''
  const region = cleanCfText(cf && (cf.region || cf.regionCode), 80)
  const city = cleanCfText(cf && cf.city, 80)
  return { country, region, city }
}

async function recordDownload(env, tag, name, request, user, extraAssets) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function' || !isCountableInstaller(name, extraAssets)) return false
  const at = new Date().toISOString()
  const location = requestLocation(request)
  const userId = user && user.id ? String(user.id) : ''
  const userEmail = user && user.email ? String(user.email) : ''
  const userName = user && user.nickname ? String(user.nickname) : ''
  try {
    const countOnly = () => db.prepare(DOWNLOAD_COUNT_SQL).bind(tag, name, at).run()
    const eventStmt = () =>
      db
        .prepare(DOWNLOAD_EVENT_SQL)
        .bind(tag, name, at, location.country, location.region, location.city, userId, userEmail, userName)
    if (typeof db.batch === 'function') {
      // 次数与明细在同一批事务中写入。若明细表尚未迁移，则至少保留累计次数，不影响后续下载。
      try {
        await db.batch([db.prepare(DOWNLOAD_COUNT_SQL).bind(tag, name, at), eventStmt()])
        return true
      } catch (e) {
        console.warn('[download-stats] detail write failed, falling back to count only:', e instanceof Error ? e.message : String(e))
        await countOnly()
        return true
      }
    }
    await countOnly()
    await eventStmt().run()
    return true
  } catch (e) {
    // 统计失败绝不能影响安装包下载。
    console.warn('[download-stats] record failed:', e instanceof Error ? e.message : String(e))
    return false
  }
}

function statsResponse(data) {
  return new Response(JSON.stringify(data), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}

const DOWNLOAD_EVENT_LIMIT = 50
const DOWNLOAD_LOCATION_LIMIT = 12

function publicDownloadEvent(row, extraAssets) {
  const tag = String((row && row.tag) || '')
  const name = String((row && row.name) || '')
  const at = String((row && row.downloaded_at) || '').slice(0, 40)
  if (!tag || !at || !isCountableInstaller(name, extraAssets)) return null
  const country = cleanCfText(row && row.country, 2).toUpperCase()
  return {
    at,
    tag,
    name,
    country: /^[A-Z0-9]{2}$/.test(country) ? country : '',
    region: cleanCfText(row && row.region, 80),
    city: cleanCfText(row && row.city, 80),
    // 下载动态公开展示注册用户名（昵称）；邮箱、用户 ID 与密码信息绝不进入公开接口。
    userName: cleanCfText(row && row.user_name, 32)
  }
}

/**
 * 下载动态：最近 50 次完整下载的时间 / 版本 / 安装包 / 粗略地区，以及来源地区计数。
 * 旧版聚合数据没有逐条时间与地点，明确返回 detailAvailable=false 而不是伪造明细。
 */
async function readDownloadDetails(db, extraAssets) {
  try {
    const eventsResult = await db
      .prepare(
        'SELECT tag, name, downloaded_at, country, region, city, user_name FROM download_events ' +
          'ORDER BY downloaded_at DESC, id DESC LIMIT ' + DOWNLOAD_EVENT_LIMIT
      )
      .all()
    const eventRows = Array.isArray(eventsResult && eventsResult.results) ? eventsResult.results : []
    const events = eventRows.map((row) => publicDownloadEvent(row, extraAssets)).filter(Boolean)
    const locationsResult = await db
      .prepare(
        'SELECT country, region, city, COUNT(*) AS downloads FROM download_events ' +
          'GROUP BY country, region, city ORDER BY downloads DESC, country ASC, region ASC, city ASC LIMIT ' + DOWNLOAD_LOCATION_LIMIT
      )
      .all()
    const locationRows = Array.isArray(locationsResult && locationsResult.results) ? locationsResult.results : []
    const locations = locationRows
      .map((row) => {
        const downloads = Math.max(0, Number(row && row.downloads) || 0)
        if (downloads <= 0) return null
        const country = cleanCfText(row && row.country, 2).toUpperCase()
        return {
          country: /^[A-Z0-9]{2}$/.test(country) ? country : '',
          region: cleanCfText(row && row.region, 80),
          city: cleanCfText(row && row.city, 80),
          downloads
        }
      })
      .filter(Boolean)
    const countResult = await db.prepare('SELECT COUNT(*) AS total FROM download_events').all()
    const countRows = Array.isArray(countResult && countResult.results) ? countResult.results : []
    const eventsTotal = Math.max(0, Number(countRows[0] && countRows[0].total) || 0)
    return { events, locations, eventsTotal, detailAvailable: true }
  } catch (e) {
    console.warn('[download-stats] detail query failed:', e instanceof Error ? e.message : String(e))
    return { events: [], locations: [], eventsTotal: 0, detailAvailable: false }
  }
}

async function downloadStats(env, extraAssets) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function') {
    return {
      available: false,
      total: 0,
      updatedAt: '',
      assets: [],
      releases: [],
      events: [],
      locations: [],
      eventsTotal: 0,
      detailAvailable: false
    }
  }
  const result = await db
    .prepare('SELECT tag, name, downloads, updated_at FROM download_counts ORDER BY downloads DESC, tag DESC, name ASC')
    .all()
  const rows = Array.isArray(result && result.results) ? result.results : []
  const byRelease = new Map()
  const assets = []
  let total = 0
  let updatedAt = ''
  for (const row of rows) {
    const tag = String((row && row.tag) || '')
    const name = String((row && row.name) || '')
    const downloads = Math.max(0, Number(row && row.downloads) || 0)
    const updated = String((row && row.updated_at) || '')
    if (!tag || !isCountableInstaller(name, extraAssets) || downloads <= 0) continue
    total += downloads
    byRelease.set(tag, (byRelease.get(tag) || 0) + downloads)
    assets.push({ tag, name, downloads, updatedAt: updated })
    if (updated > updatedAt) updatedAt = updated
  }
  const releases = Array.from(byRelease, ([tag, downloads]) => ({ tag, downloads })).sort((a, b) =>
    b.tag.localeCompare(a.tag, undefined, { numeric: true })
  )
  const details = await readDownloadDetails(db, extraAssets)
  return { available: true, total, updatedAt, assets, releases, ...details }
}

/* ---------------------------------------------------------------------------
 * 下载站账号：注册、登录、会话与下载门禁。
 * 密码使用 PBKDF2-SHA256（随机盐）派生；会话只保存随机令牌的 SHA-256 摘要。
 * Cookie 为 HttpOnly + Secure + SameSite=Lax。不保存明文密码、IP 或设备指纹。
 * ------------------------------------------------------------------------- */

function apiJson(data, status = 200, extraHeaders = {}) {
  const headers = new Headers(extraHeaders)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  headers.set('X-Content-Type-Options', 'nosniff')
  return new Response(JSON.stringify(data), { status, headers })
}

function bytesToBase64Url(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function randomBytes(length) {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

function randomHex(length) {
  return Array.from(randomBytes(length), (b) => b.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqual(a, b) {
  const left = String(a || '')
  const right = String(b || '')
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
  return diff === 0
}

async function sha256Hex(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function derivePassword(password, saltText, iterations) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const saltBinary = atob(saltText.replace(/-/g, '+').replace(/_/g, '/'))
  const salt = new Uint8Array(saltBinary.length)
  for (let i = 0; i < saltBinary.length; i += 1) salt[i] = saltBinary.charCodeAt(i)
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: Math.max(10000, Number(iterations) || PASSWORD_ITERATIONS) },
    material,
    256
  )
  return bytesToBase64Url(new Uint8Array(bits))
}

function cookieValue(header, name) {
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim()
  }
  return ''
}

function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`
}

function publicAuthUser(row) {
  return {
    id: String(row.id || ''),
    email: String(row.email || ''),
    nickname: String(row.nickname || ''),
    createdAt: String(row.created_at || row.createdAt || ''),
    lastLoginAt: String(row.last_login_at || row.lastLoginAt || '')
  }
}

async function readJsonBody(request) {
  try {
    const value = await request.json()
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

async function getSessionUser(request, env) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function') return null
  const raw = cookieValue(request.headers.get('cookie'), SESSION_COOKIE)
  if (!raw || raw.length > 200) return null
  const tokenHash = await sha256Hex(raw)
  try {
    const result = await db
      .prepare(
        'SELECT u.id AS id, u.email AS email, u.nickname AS nickname, u.created_at AS created_at, ' +
          'u.last_login_at AS last_login_at, s.expires_at AS expires_at ' +
          'FROM download_sessions s JOIN download_users u ON u.id = s.user_id WHERE s.token_hash = ? LIMIT 1'
      )
      .bind(tokenHash)
      .all()
    const rows = Array.isArray(result && result.results) ? result.results : []
    const row = rows[0]
    if (!row) return null
    if (Number(row.expires_at) <= Date.now()) {
      try {
        await db.prepare('DELETE FROM download_sessions WHERE token_hash = ?').bind(tokenHash).run()
      } catch {}
      return null
    }
    return publicAuthUser(row)
  } catch (e) {
    console.warn('[download-auth] session lookup failed:', e instanceof Error ? e.message : String(e))
    return null
  }
}

async function createSession(env, userId) {
  const db = env.DOWNLOAD_STATS
  const token = bytesToBase64Url(randomBytes(32))
  const tokenHash = await sha256Hex(token)
  const now = Date.now()
  await db
    .prepare('INSERT INTO download_sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
    .bind(tokenHash, userId, now, now + SESSION_TTL_MS, now)
    .run()
  return { token, header: sessionCookie(token, Math.floor(SESSION_TTL_MS / 1000)) }
}

function validateRegistration(body) {
  const email = String((body && body.email) || '').trim().toLowerCase()
  const nickname = String((body && body.nickname) || '').trim()
  const password = String((body && body.password) || '')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: '请输入有效的邮箱地址' }
  if (nickname.length < 1 || nickname.length > 32 || /[\r\n\t]/.test(nickname)) return { error: '用户名长度需为 1–32 个字符，且不能包含控制字符' }
  // add by ydlixd 2026-12-23: 安全修复 B2，用户名禁止包含 @，确保「邮箱登录」与「用户名登录」空间互不重叠
  if (nickname.includes('@')) return { error: '用户名不能包含 @ 符号' }
  if (password.length < 8 || password.length > 128) return { error: '密码长度需为 8–128 位' }
  return { email, nickname, password }
}

/* ---------------------------------------------------------------------------
 * 认证接口限流（安全修复 B1）
 * 旧实现 /api/auth/{register,login,client-verify} 没有任何频率限制，可被在线爆破密码 / 批量注册。
 * 采用 D1 表 download_auth_attempts 按「CF 真实客户端 IP + 动作」滑动窗口计数；
 * 若表不可用（旧库未迁移且 DDL 失败），回退到 isolate 内内存计数（尽力而为，不阻断登录）。
 * ------------------------------------------------------------------------- */
const AUTH_RATE_RULES = {
  register: { limit: 10, windowMs: 10 * 60 * 1000 },
  login: { limit: 30, windowMs: 5 * 60 * 1000 },
  'client-verify': { limit: 30, windowMs: 5 * 60 * 1000 }
}
const AUTH_RATE_TABLE_SQL =
  'CREATE TABLE IF NOT EXISTS download_auth_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT NOT NULL, action TEXT NOT NULL, created_at INTEGER NOT NULL)'
let authRateTableReady = false
const memoryAuthRate = new Map()

function memoryAuthRateAllow(key, limit, windowMs) {
  const now = Date.now()
  if (memoryAuthRate.size > 5000) {
    for (const [k, v] of memoryAuthRate) {
      if (v.resetAt <= now) memoryAuthRate.delete(k)
    }
    if (memoryAuthRate.size > 5000) memoryAuthRate.clear()
  }
  const entry = memoryAuthRate.get(key)
  if (!entry || entry.resetAt <= now) {
    memoryAuthRate.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (entry.count >= limit) return false
  entry.count += 1
  return true
}

async function authRateAllow(db, request, action) {
  const rule = AUTH_RATE_RULES[action]
  if (!rule) return true
  const ip = String(request.headers.get('cf-connecting-ip') || '').trim().slice(0, 64) || 'unknown'
  const key = `${action}:${ip}`
  if (db && typeof db.prepare === 'function') {
    try {
      if (!authRateTableReady) {
        await db.prepare(AUTH_RATE_TABLE_SQL).run()
        authRateTableReady = true
      }
      const now = Date.now()
      const windowStart = now - rule.windowMs
      if (Math.random() < 0.05) {
        // 偶尔清理过期记录，避免表无限增长
        await db.prepare('DELETE FROM download_auth_attempts WHERE created_at < ?').bind(windowStart).run()
      }
      const counted = await db
        .prepare('SELECT COUNT(*) AS total FROM download_auth_attempts WHERE ip = ? AND action = ? AND created_at >= ?')
        .bind(ip, action, windowStart)
        .all()
      const rows = Array.isArray(counted && counted.results) ? counted.results : []
      const total = Number(rows[0] && rows[0].total) || 0
      if (total >= rule.limit) return false
      await db.prepare('INSERT INTO download_auth_attempts (ip, action, created_at) VALUES (?, ?, ?)').bind(ip, action, now).run()
      return true
    } catch (e) {
      console.warn('[download-auth] rate limit table unavailable, falling back to memory:', e instanceof Error ? e.message : String(e))
    }
  }
  return memoryAuthRateAllow(key, rule.limit, rule.windowMs)
}

async function handleAuth(request, env, url) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function') return apiJson({ ok: false, error: '注册登录服务暂时不可用，请稍后重试' }, 503)
  const path = url.pathname
  const rateAction =
    path === '/api/auth/register' ? 'register' : path === '/api/auth/login' ? 'login' : path === '/api/auth/client-verify' ? 'client-verify' : ''
  if (rateAction && request.method === 'POST') {
    const allowed = await authRateAllow(db, request, rateAction)
    if (!allowed) return apiJson({ ok: false, error: '操作过于频繁，请稍后再试' }, 429, { 'Retry-After': '300' })
  }
  try {
    if (path === '/api/auth/me') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const user = await getSessionUser(request, env)
      return apiJson({ ok: true, authenticated: !!user, user: user || null })
    }
    if (path === '/api/auth/logout') {
      if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const raw = cookieValue(request.headers.get('cookie'), SESSION_COOKIE)
      if (raw) {
        try {
          await db.prepare('DELETE FROM download_sessions WHERE token_hash = ?').bind(await sha256Hex(raw)).run()
        } catch {}
      }
      return apiJson({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) })
    }
    if (path === '/api/auth/change-password') {
      if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const user = await getSessionUser(request, env)
      if (!user) return apiJson({ ok: false, error: '请先登录后再修改密码' }, 401)
      const body = await readJsonBody(request)
      const currentPassword = String((body && (body.currentPassword || body.current_password)) || '')
      const newPassword = String((body && (body.newPassword || body.new_password)) || '')
      if (!currentPassword || !newPassword) return apiJson({ ok: false, error: '请输入当前密码和新密码' }, 400)
      if (newPassword.length < 8 || newPassword.length > 128) return apiJson({ ok: false, error: '新密码长度需为 8–128 位' }, 400)
      if (currentPassword === newPassword) return apiJson({ ok: false, error: '新密码不能与当前密码相同' }, 400)
      const result = await db
        .prepare('SELECT id, password_hash, password_salt, password_iterations FROM download_users WHERE id = ?')
        .bind(user.id)
        .all()
      const rows = Array.isArray(result && result.results) ? result.results : []
      const row = rows[0]
      if (!row) return apiJson({ ok: false, error: '账号不存在' }, 404)
      const iterations = Number(row.password_iterations) || PASSWORD_ITERATIONS
      const actual = await derivePassword(currentPassword, String(row.password_salt || ''), iterations)
      if (!timingSafeEqual(actual, String(row.password_hash || ''))) return apiJson({ ok: false, error: '当前密码不正确' }, 400)
      const newSalt = bytesToBase64Url(randomBytes(16))
      const newHash = await derivePassword(newPassword, newSalt, PASSWORD_ITERATIONS)
      const now = new Date().toISOString()
      await db
        .prepare('UPDATE download_users SET password_hash = ?, password_salt = ?, password_iterations = ? WHERE id = ?')
        .bind(newHash, newSalt, PASSWORD_ITERATIONS, row.id)
        .run()
      const raw = cookieValue(request.headers.get('cookie'), SESSION_COOKIE)
      if (raw) {
        const currentTokenHash = await sha256Hex(raw)
        await db.prepare('DELETE FROM download_sessions WHERE user_id = ? AND token_hash <> ?').bind(user.id, currentTokenHash).run()
      }
      return apiJson({ ok: true, changedAt: now })
    }
    if (path === '/api/auth/register') {
      if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const body = await readJsonBody(request)
      const valid = validateRegistration(body)
      if (valid.error) return apiJson({ ok: false, error: valid.error }, 400)
      const existing = await db
        .prepare('SELECT id, email, nickname FROM download_users WHERE email = ? OR lower(nickname) = lower(?) LIMIT 1')
        .bind(valid.email, valid.nickname)
        .all()
      if (Array.isArray(existing && existing.results) && existing.results.length > 0) {
        // add by ydlixd 2026-12-23: 安全修复 B2，不再区分「邮箱已注册 / 用户名已使用」，避免账号枚举
        return apiJson({ ok: false, error: '该邮箱或用户名已被使用，请直接登录或更换后重试' }, 409)
      }
      const salt = bytesToBase64Url(randomBytes(16))
      const passwordHash = await derivePassword(valid.password, salt, PASSWORD_ITERATIONS)
      const now = new Date().toISOString()
      const id = 'du_' + randomHex(12)
      try {
        await db
          .prepare(
            'INSERT INTO download_users (id, email, nickname, password_hash, password_salt, password_iterations, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind(id, valid.email, valid.nickname, passwordHash, salt, PASSWORD_ITERATIONS, now, now)
          .run()
      } catch (e) {
        if (/unique|constraint/i.test(e instanceof Error ? e.message : String(e))) return apiJson({ ok: false, error: '该邮箱或用户名已注册，请直接登录或更换用户名' }, 409)
        throw e
      }
      const session = await createSession(env, id)
      return apiJson({ ok: true, user: { id, email: valid.email, nickname: valid.nickname, createdAt: now, lastLoginAt: now } }, 201, {
        'Set-Cookie': session.header
      })
    }
    if (path === '/api/auth/login') {
      if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const body = await readJsonBody(request)
      const email = String((body && (body.identifier || body.email)) || '').trim()
      const password = String((body && body.password) || '')
      if (!email || !password) return apiJson({ ok: false, error: '请输入邮箱和密码' }, 400)
      // add by ydlixd 2026-12-23: 安全修复 B2，按是否包含 @ 明确区分邮箱 / 用户名查询，消除 OR 查询的非确定性账号混淆
      const loginByEmail = email.includes('@')
      const result = await db
        .prepare(
          'SELECT id, email, nickname, password_hash, password_salt, password_iterations, created_at, last_login_at FROM download_users WHERE ' +
            (loginByEmail ? 'lower(email) = lower(?)' : 'lower(nickname) = lower(?)') +
            ' LIMIT 1'
        )
        .bind(email)
        .all()
      const rows = Array.isArray(result && result.results) ? result.results : []
      const row = rows[0]
      const expected = row ? String(row.password_hash || '') : 'invalid-hash-placeholder'
      const actual = await derivePassword(password, row ? String(row.password_salt || '') : 'invalid-salt', row ? Number(row.password_iterations) : PASSWORD_ITERATIONS)
      if (!row || !timingSafeEqual(actual, expected)) return apiJson({ ok: false, error: '邮箱或密码不正确' }, 401)
      const now = new Date().toISOString()
      await db.prepare('UPDATE download_users SET last_login_at = ? WHERE id = ?').bind(now, row.id).run()
      const session = await createSession(env, String(row.id))
      return apiJson({ ok: true, user: { ...publicAuthUser(row), lastLoginAt: now } }, 200, { 'Set-Cookie': session.header })
    }
    if (path === '/api/auth/client-verify') {
      if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const body = await readJsonBody(request)
      const identifier = String((body && (body.identifier || body.email)) || '').trim()
      const password = String((body && body.password) || '')
      if (!identifier || !password) return apiJson({ ok: false, error: '请输入用户名和密码' }, 400)
      // add by ydlixd 2026-12-23: 安全修复 B2，按是否包含 @ 明确区分邮箱 / 用户名查询
      const verifyByEmail = identifier.includes('@')
      const result = await db
        .prepare(
          'SELECT id, email, nickname, password_hash, password_salt, password_iterations, created_at, last_login_at FROM download_users WHERE ' +
            (verifyByEmail ? 'lower(email) = lower(?)' : 'lower(nickname) = lower(?)') +
            ' LIMIT 1'
        )
        .bind(identifier)
        .all()
      const rows = Array.isArray(result && result.results) ? result.results : []
      const row = rows[0]
      const expected = row ? String(row.password_hash || '') : 'invalid-hash-placeholder'
      const actual = await derivePassword(password, row ? String(row.password_salt || '') : 'invalid-salt', row ? Number(row.password_iterations) : PASSWORD_ITERATIONS)
      if (!row || !timingSafeEqual(actual, expected)) return apiJson({ ok: false, error: '用户名或密码不正确' }, 401)
      const now = new Date().toISOString()
      // 客户端验证不创建浏览器下载会话；只更新最近登录时间并返回展示名称。
      await db.prepare('UPDATE download_users SET last_login_at = ? WHERE id = ?').bind(now, row.id).run()
      return apiJson({
        ok: true,
        user: { id: String(row.id), email: String(row.email), nickname: String(row.nickname), username: String(row.nickname), displayName: String(row.nickname), lastLoginAt: now }
      })
    }
    return apiJson({ ok: false, error: 'Not Found' }, 404)
  } catch (e) {
    console.warn('[download-auth] request failed:', e instanceof Error ? e.message : String(e))
    return apiJson({ ok: false, error: '账号服务暂时不可用，请稍后重试' }, 500)
  }
}

function adminAuthorized(request, env) {
  const expected = typeof env.DOWNLOAD_ADMIN_TOKEN === 'string' ? env.DOWNLOAD_ADMIN_TOKEN.trim() : ''
  if (!expected) return false
  const header = request.headers.get('authorization') || ''
  const supplied = header.replace(/^Bearer\s+/i, '').trim()
  return timingSafeEqual(supplied, expected)
}

/* ---------------------------------------------------------------------------
 * 产品目录维护：D1 是门户商品的唯一来源。
 * 管理端可新增、编辑、删除、上架 / 下架产品；公开 /api/catalog 只返回已上架商品。
 * 下架或删除后，/dl 与 /manual 会按产品状态硬门禁，旧直链同样失效。
 * ------------------------------------------------------------------------- */

function productText(value, maxLength, label, required = true) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
  if (!text && required) return { error: `请填写${label}` }
  if (text.length > maxLength) return { error: `${label}不能超过 ${maxLength} 个字符` }
  return { value: text }
}

function productLines(value, maxItems, maxLength, label) {
  if (value == null || value === '') return { values: [] }
  const list = Array.isArray(value) ? value : String(value).split(/\r?\n/)
  const values = list.map((item) => String(item == null ? '' : item).replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (values.length > maxItems) return { error: `${label}最多 ${maxItems} 项` }
  if (values.some((item) => item.length > maxLength)) return { error: `${label}每项不能超过 ${maxLength} 个字符` }
  return { values }
}

function productPatterns(value, label) {
  const lines = productLines(value, 12, 240, label)
  if (lines.error) return lines
  for (const pattern of lines.values) {
    try {
      new RegExp(pattern, 'i')
    } catch {
      return { error: `${label}包含无效的正则表达式：${pattern}` }
    }
  }
  return lines
}

function safeFeatureImagePath(value) {
  const image = String(value || '').trim().replace(/^\.?\//, '')
  if (!image || image.length > 181 || image.includes('..') || image.includes('//')) return ''
  if (!/^assets\/[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:png|jpe?g|webp|avif)$/i.test(image)) return ''
  return image
}

function normalizeProductInput(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: '请求内容格式不正确' }
  const rawId = String(options.id || input.id || '').trim()
  const id = rawId.toLowerCase()
  if (rawId !== id) return { error: '产品 ID 需为小写字母、数字或连字符' }
  if (!PRODUCT_ID_RE.test(id)) return { error: '产品 ID 需为 1–40 位小写字母、数字或连字符，并以字母或数字开头' }
  const name = productText(input.name, 60, '产品名称')
  if (name.error) return name
  const tagline = productText(input.tagline, 80, '一句话定位')
  if (tagline.error) return tagline
  const category = String(input.category || '').trim().toLowerCase()
  if (!PRODUCT_ID_RE.test(category)) return { error: '分类标识需为 1–40 位小写字母、数字或连字符' }
  const categoryLabel = productText(input.categoryLabel, 30, '分类名称')
  if (categoryLabel.error) return categoryLabel
  const description = productText(input.description, 600, '产品介绍')
  if (description.error) return description
  const badge = productText(input.badge, 24, '产品标签', false)
  if (badge.error) return badge
  const versionSource = input.versionSource === 'latest' ? 'latest' : 'fixed'
  if (versionSource === 'latest' && id !== 'dawnstack') {
    return { error: '只有 Dawnstack 可使用「跟随最新发布」；其他产品请选择固定版本并登记安装包' }
  }
  let version = ''
  if (versionSource === 'fixed') {
    const v = productText(input.version, 32, '当前版本')
    if (v.error) return v
    version = v.value
  }
  let order = options.defaultOrder == null ? 100 : Number(options.defaultOrder)
  if (input.order !== undefined && input.order !== null && input.order !== '') {
    order = Number(input.order)
    if (!Number.isInteger(order) || order < 0 || order > 9999) return { error: '排序需为 0–9999 的整数' }
  }
  const explicitPatterns = productPatterns(input.downloadMatch, '下载匹配规则')
  if (explicitPatterns.error) return explicitPatterns
  const rawChannels = Array.isArray(input.channels) ? input.channels : []
  if (!rawChannels.length) return { error: '请至少添加一个下载渠道' }
  if (rawChannels.length > 12) return { error: '下载渠道最多 12 个' }
  const channels = []
  const channelIds = new Set()
  for (let index = 0; index < rawChannels.length; index += 1) {
    const raw = rawChannels[index]
    if (!raw || typeof raw !== 'object') return { error: `第 ${index + 1} 个下载渠道格式不正确` }
    let cid = String(raw.id || raw.os || `channel-${index + 1}`).trim().toLowerCase()
    if (!PRODUCT_ID_RE.test(cid)) cid = `channel-${index + 1}`
    if (channelIds.has(cid)) return { error: `下载渠道标识重复：${cid}` }
    channelIds.add(cid)
    const osName = PRODUCT_OS_VALUES.has(String(raw.os || '').trim().toLowerCase()) ? String(raw.os).trim().toLowerCase() : 'generic'
    const cname = productText(raw.name, 40, `第 ${index + 1} 个渠道名称`)
    if (cname.error) return cname
    const detail = productText(raw.detail, 100, '渠道说明', false)
    if (detail.error) return detail
    const buttonLabel = productText(raw.buttonLabel, 40, '下载按钮文案', false)
    if (buttonLabel.error) return buttonLabel
    const channel = { id: cid, os: osName, name: cname.value, detail: detail.value || '', buttonLabel: buttonLabel.value || `下载 ${cname.value}` }
    if (raw.anchor && /^[a-z][a-z0-9-]{0,39}$/.test(String(raw.anchor))) channel.anchor = String(raw.anchor)
    if (raw.linkId && /^[A-Za-z][A-Za-z0-9_-]{0,49}$/.test(String(raw.linkId))) channel.linkId = String(raw.linkId)
    const patterns = productPatterns(raw.patterns, '渠道匹配规则')
    if (patterns.error) return patterns
    if (patterns.values.length) channel.patterns = patterns.values
    if (raw.asset && typeof raw.asset === 'object') {
      if (versionSource === 'latest') return { error: '跟随最新发布的渠道不需要登记固定安装包，请改用匹配规则' }
      const tag = String(raw.asset.tag || '').trim()
      const assetName = safeCatalogAssetName(raw.asset.name)
      if (!RELEASE_TAG_RE.test(tag)) return { error: `第 ${index + 1} 个渠道的资产版本需形如 v1.0.0（以 v 开头）` }
      if (!assetName) return { error: `第 ${index + 1} 个渠道的安装包文件名无效（需为安全文件名且为安装包扩展名）` }
      channel.asset = { tag, name: assetName }
    } else if (versionSource === 'fixed') {
      return { error: `固定版本产品需要为「${cname.value}」选择已上传的 Release 版本并填写安装包文件名` }
    }
    const sizeLabel = productText(raw.sizeLabel, 24, '安装包大小说明', false)
    if (sizeLabel.error) return sizeLabel
    if (sizeLabel.value) channel.sizeLabel = sizeLabel.value
    if (!channel.asset && !(channel.patterns && channel.patterns.length)) {
      return { error: `请为「${cname.value}」填写安装包文件名（固定版本）或匹配规则（跟随最新版本）` }
    }
    channels.push(channel)
  }
  let downloadMatch = explicitPatterns.values
  if (!downloadMatch.length && versionSource === 'fixed') {
    downloadMatch = channels.filter((channel) => channel.asset).map((channel) => '^' + channel.asset.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')
  }
  if (!downloadMatch.length && versionSource === 'latest') {
    downloadMatch = Array.from(new Set(channels.flatMap((channel) => channel.patterns || [])))
  }
  if (!downloadMatch.length) downloadMatch = channels.map((channel) => '^' + channel.asset.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')
  const product = {
    order,
    name: name.value,
    tagline: tagline.value,
    category,
    categoryLabel: categoryLabel.value,
    icon: PRODUCT_ICONS.has(input.icon) ? input.icon : 'box',
    accent: PRODUCT_ACCENTS.has(input.accent) ? input.accent : 'indigo',
    featured: !!input.featured,
    badge: badge.value,
    description: description.value,
    versionSource
  }
  if (versionSource === 'fixed') product.version = version
  product.downloadMatch = downloadMatch
  product.channels = channels
  const publishedAt = productText(input.publishedAt, 40, '发布日期', false)
  if (publishedAt.value && !Number.isNaN(Date.parse(publishedAt.value))) product.publishedAt = publishedAt.value
  if (input.installTip && typeof input.installTip === 'object') {
    const tipTitle = productText(input.installTip.title, 32, '安装提示标题', false)
    const steps = productLines(input.installTip.steps, 10, 240, '安装提示步骤')
    if (steps.error) return steps
    if (steps.values.length) product.installTip = { title: tipTitle.value || '安装提示', steps: steps.values }
  }
  if (input.manual && typeof input.manual === 'object') {
    const manual = {}
    const mt = productText(input.manual.title, 80, '手册标题', false)
    if (mt.error) return mt
    const mv = productText(input.manual.version, 24, '手册版本', false)
    if (mv.error) return mv
    const md = productText(input.manual.description, 500, '手册说明', false)
    if (md.error) return md
    if (mt.value) manual.title = mt.value
    if (mv.value) manual.version = mv.value
    if (md.value) manual.description = md.value
    if (input.manual.pages !== undefined && input.manual.pages !== null && input.manual.pages !== '') {
      const pages = Number(input.manual.pages)
      if (!Number.isInteger(pages) || pages < 1 || pages > 9999) return { error: '手册页数需为正整数' }
      manual.pages = pages
    }
    const pdf = String(input.manual.pdf || '').trim().replace(/^\.?\//, '')
    const online = String(input.manual.online || '').trim().replace(/^\.?\//, '')
    if (pdf) {
      if (!/^manual\/[A-Za-z0-9][A-Za-z0-9._/-]*\.pdf$/i.test(pdf) || pdf.includes('..') || pdf.includes('//')) {
        return { error: '手册 PDF 路径需为 manual/ 目录下的相对路径，例如 manual/your-product-manual-v1.0.0.pdf' }
      }
      manual.pdf = pdf
    }
    if (online) {
      const validOnline = id === 'dawnstack' ? online === 'manual/' : /^manual\/[a-z0-9][a-z0-9-]*\/(?:index\.html)?$/.test(online)
      if (!validOnline) return { error: id === 'dawnstack' ? 'Dawnstack 在线手册路径仅支持 manual/' : '在线手册需位于独立目录，例如 manual/your-product/（可带 index.html）' }
      manual.online = online
    }
    if (!manual.pdf && !manual.online) return { error: '请至少填写手册 PDF 路径或在线手册路径，二者都没有时请不要开启手册' }
    for (const key of ['coverSeries', 'coverName', 'coverTitle']) {
      const v = productText(input.manual[key], 60, '手册封面文案', false)
      if (v.error) return v
      if (v.value) manual[key] = v.value
    }
    if (PRODUCT_ACCENTS.has(input.manual.theme)) manual.theme = input.manual.theme
    product.manual = manual
  }
  if (input.features && typeof input.features === 'object') {
    const ft = productText(input.features.title, 80, '功能简介标题', false)
    if (ft.error) return ft
    const fi = productText(input.features.intro, 500, '功能简介说明', false)
    if (fi.error) return fi
    const rawItems = Array.isArray(input.features.items) ? input.features.items : []
    if (rawItems.length > 8) return { error: '功能简介最多 8 项图文内容' }
    const featureItems = []
    for (let index = 0; index < rawItems.length; index += 1) {
      const raw = rawItems[index]
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: `第 ${index + 1} 项功能简介格式不正确` }
      const itemTitle = productText(raw.title, 60, `第 ${index + 1} 项功能标题`)
      if (itemTitle.error) return itemTitle
      const itemDescription = productText(raw.description, 320, `第 ${index + 1} 项功能说明`)
      if (itemDescription.error) return itemDescription
      const image = safeFeatureImagePath(raw.image)
      if (!image) return { error: `第 ${index + 1} 项功能简介图片需为 assets/ 下的安全图片路径（png / jpg / webp / avif）` }
      const alt = productText(raw.alt, 120, `第 ${index + 1} 项图片说明`, false)
      if (alt.error) return alt
      featureItems.push({
        title: itemTitle.value,
        description: itemDescription.value,
        image,
        alt: alt.value || itemTitle.value
      })
    }
    if (featureItems.length) {
      product.features = { title: ft.value || `${name.value} 核心功能`, intro: fi.value, items: featureItems }
    } else if (ft.value || fi.value) {
      return { error: '已填写功能简介标题或说明，请至少添加一项图文功能，或关闭功能简介' }
    }
  }
  return { product, id }
}

function nonProductFields(product) {
  const payload = { ...product }
  for (const key of ['id', 'order', 'status', 'createdAt', 'updatedAt']) delete payload[key]
  return payload
}

async function adminProductList(env) {
  const all = await readProductRecords(env)
  const categories = await readCategoryRecords(env)
  return {
    ok: true,
    products: all,
    categories,
    total: all.length,
    activeCount: all.filter((product) => product.status === 'active').length,
    inactiveCount: all.filter((product) => product.status !== 'active').length,
    generatedAt: new Date().toISOString()
  }
}

async function ensureProductCategory(db, id, label) {
  const existing = dbRows(await db.prepare('SELECT sort_order FROM download_categories WHERE id = ?').bind(id).all())
  const order = existing.length ? Number(existing[0].sort_order) || 100 : Number((dbRows(await db.prepare('SELECT MAX(sort_order) AS max_order FROM download_categories').all())[0] || {}).max_order || 0) + 1
  await db
    .prepare('INSERT INTO download_categories (id, label, sort_order) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET label = excluded.label')
    .bind(id, label, order)
    .run()
}

async function getAdminProduct(db, id) {
  const rows = dbRows(await db.prepare('SELECT ' + PRODUCT_SELECT_COLUMNS + ' FROM download_products WHERE id = ?').bind(id).all())
  if (!rows.length) return null
  const row = rows[0]
  return {
    ...JSON.parse(String(row.payload || '{}')),
    id: String(row.id),
    order: Number(row.sort_order) || 0,
    status: row.status === 'active' ? 'active' : 'inactive',
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || '')
  }
}

async function handleAdminProducts(request, env, url) {
  const db = env.DOWNLOAD_STATS
  const path = url.pathname
  if (path === '/api/admin/products') {
    if (request.method === 'GET' || request.method === 'HEAD') {
      return apiJson(await adminProductList(env))
    }
    if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
    const body = await readJsonBody(request)
    const existing = await readProductRecords(env)
    const nextOrder = existing.reduce((max, product) => Math.max(max, Number(product.order) || 0), 0) + 1
    const valid = normalizeProductInput(body, { defaultOrder: nextOrder })
    if (valid.error) return apiJson({ ok: false, error: valid.error }, 400)
    if (existing.some((product) => product.id === valid.id)) return apiJson({ ok: false, error: `产品 ID「${valid.id}」已存在，请换一个` }, 409)
    if (existing.some((product) => product.name.toLowerCase() === valid.product.name.toLowerCase())) {
      return apiJson({ ok: false, error: `产品名称「${valid.product.name}」已存在` }, 409)
    }
    if (valid.product.versionSource === 'latest' && existing.some((product) => product.versionSource === 'latest')) {
      return apiJson({ ok: false, error: '同一时间只能有一个产品跟随 Dawnstack 最新发布，请选择固定版本' }, 409)
    }
    const status = body && body.status === 'inactive' ? 'inactive' : 'active'
    const now = new Date().toISOString()
    await ensureProductCategory(db, valid.product.category, valid.product.categoryLabel)
    await db
      .prepare('INSERT INTO download_products (id, payload, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(valid.id, JSON.stringify(nonProductFields(valid.product)), status, Number(valid.product.order), now, now)
      .run()
    return apiJson({ ok: true, product: await getAdminProduct(db, valid.id) }, 201)
  }
  const statusMatch = /^\/api\/admin\/products\/([a-z0-9-]+)\/status$/.exec(path)
  if (statusMatch) {
    if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
    const body = await readJsonBody(request)
    const status = String((body && body.status) || '')
    if (!PRODUCT_STATUSES.has(status)) return apiJson({ ok: false, error: '状态只能为 active（上架）或 inactive（下架）' }, 400)
    const current = await getAdminProduct(db, statusMatch[1])
    if (!current) return apiJson({ ok: false, error: '产品不存在或已被删除' }, 404)
    await db.prepare('UPDATE download_products SET status = ?, updated_at = ? WHERE id = ?').bind(status, new Date().toISOString(), statusMatch[1]).run()
    return apiJson({ ok: true, product: await getAdminProduct(db, statusMatch[1]) })
  }
  const productMatch = /^\/api\/admin\/products\/([a-z0-9-]+)$/.exec(path)
  if (!productMatch) return apiJson({ ok: false, error: 'Not Found' }, 404)
  const id = productMatch[1]
  if (request.method === 'GET' || request.method === 'HEAD') {
    const product = await getAdminProduct(db, id)
    return product ? apiJson({ ok: true, product }) : apiJson({ ok: false, error: '产品不存在或已被删除' }, 404)
  }
  const current = await getAdminProduct(db, id)
  if (!current) return apiJson({ ok: false, error: '产品不存在或已被删除' }, 404)
  if (request.method === 'DELETE') {
    await db.prepare('DELETE FROM download_products WHERE id = ?').bind(id).run()
    return apiJson({ ok: true, deletedId: id, deletedName: current.name })
  }
  if (request.method !== 'PUT') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
  const body = await readJsonBody(request)
  if (body && body.id && String(body.id).trim().toLowerCase() !== id) return apiJson({ ok: false, error: '产品 ID 不可修改' }, 400)
  const others = (await readProductRecords(env)).filter((product) => product.id !== id)
  const valid = normalizeProductInput(body, { id, defaultOrder: current.order })
  if (valid.error) return apiJson({ ok: false, error: valid.error }, 400)
  if (others.some((product) => product.name.toLowerCase() === valid.product.name.toLowerCase())) {
    return apiJson({ ok: false, error: `产品名称「${valid.product.name}」已存在` }, 409)
  }
  if (valid.product.versionSource === 'latest' && current.versionSource !== 'latest' && others.some((product) => product.versionSource === 'latest')) {
    return apiJson({ ok: false, error: '同一时间只能有一个产品跟随 Dawnstack 最新发布，请选择固定版本' }, 409)
  }
  const now = new Date().toISOString()
  await ensureProductCategory(db, valid.product.category, valid.product.categoryLabel)
  await db
    .prepare('UPDATE download_products SET payload = ?, sort_order = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(nonProductFields(valid.product)), Number(valid.product.order), now, id)
    .run()
  return apiJson({ ok: true, product: await getAdminProduct(db, id) })
}

function beijingDayKey(value) {
  const timestamp = Date.parse(String(value || ''))
  if (!Number.isFinite(timestamp)) return ''
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** 后台运营管理「数据统计」：一次返回注册用户、留言、下载与产品维护四个维度的聚合结果。 */
async function adminAnalyticsData(env) {
  const db = env.DOWNLOAD_STATS
  const products = await readProductRecords(env)
  const now = new Date()
  const userRows = dbRows(await db.prepare('SELECT created_at FROM download_users').all())

  const today = beijingDayKey(now.toISOString())
  const trend = []
  for (let offset = 13; offset >= 0; offset -= 1) {
    const date = new Date(Date.parse(today + 'T00:00:00.000Z') - offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    trend.push({ date, count: 0 })
  }
  const trendByDate = new Map(trend.map((day) => [day.date, day]))
  for (const row of userRows) {
    const bucket = trendByDate.get(beijingDayKey(row && row.created_at))
    if (bucket) bucket.count += 1
  }
  const last7Days = trend.slice(-7).reduce((sum, day) => sum + day.count, 0)

  const messageRows = dbRows(await db.prepare('SELECT kind, status, hidden_at FROM download_messages').all())
  let pending = 0
  let replied = 0
  let publicCount = 0
  let hiddenCount = 0
  let userHiddenCount = 0
  let userMessageTotal = 0
  for (const row of messageRows) {
    const kind = row && row.kind === 'admin' ? 'admin' : 'user'
    const hidden = !!String((row && row.hidden_at) || '')
    if (kind === 'user') {
      userMessageTotal += 1
      if (hidden) userHiddenCount += 1
    }
    if (hidden) hiddenCount += 1
    else if (kind === 'admin') publicCount += 1
    else if (row && row.status === 'replied') replied += 1
    else pending += 1
  }
  const messageCategories = [
    { id: 'pending', label: '待回复', count: pending },
    { id: 'replied', label: '已回复', count: replied },
    { id: 'hidden', label: '已屏蔽', count: userHiddenCount }
  ]

  const countRows = dbRows(await db.prepare('SELECT tag, name, downloads FROM download_counts WHERE downloads > 0').all())
  const countableAssets = await catalogAssets(env)
  const assetCounts = countRows
    .map((row) => ({ tag: String((row && row.tag) || ''), name: String((row && row.name) || ''), downloads: Math.max(0, Number(row && row.downloads) || 0) }))
    .filter((row) => row.downloads > 0 && isCountableInstaller(row.name, countableAssets))
  const totalDownloads = assetCounts.reduce((sum, row) => sum + row.downloads, 0)
  const productDownloads = products
    .map((product, order) => ({
      id: String(product.id),
      name: String(product.name || product.id),
      accent: PRODUCT_ACCENTS.has(product.accent) ? product.accent : 'indigo',
      status: product.status,
      order,
      downloads: assetCounts.reduce((sum, row) => sum + (productMatchesAsset(product, row.name) ? row.downloads : 0), 0)
    }))
    .sort((a, b) => b.downloads - a.downloads || a.order - b.order)
    .map(({ order, ...product }) => product)
  const assignedDownloads = products.reduce((sum, product) => {
    const value = assetCounts.reduce((subtotal, row) => subtotal + (productMatchesAsset(product, row.name) ? row.downloads : 0), 0)
    return sum + value
  }, 0)
  const eventsResult = await db.prepare('SELECT COUNT(*) AS total FROM download_events').all()
  const eventCount = dbRows(eventsResult)[0] || {}

  const activeCount = products.filter((product) => product.status === 'active').length
  const withChannels = products.filter((product) => Array.isArray(product.channels) && product.channels.length > 0).length
  const withManual = products.filter((product) => product.manual && (product.manual.pdf || product.manual.online)).length
  const withFeatures = products.filter((product) => product.features && Array.isArray(product.features.items) && product.features.items.length > 0).length
  return {
    ok: true,
    generatedAt: now.toISOString(),
    users: {
      total: userRows.length,
      today: trend[trend.length - 1].count,
      last7Days,
      trend
    },
    messages: {
      total: userMessageTotal,
      allTotal: messageRows.length,
      userTotal: userMessageTotal,
      pending,
      replied,
      publicCount,
      hiddenCount,
      userHiddenCount,
      categories: messageCategories
    },
    downloads: {
      total: totalDownloads,
      eventsTotal: Math.max(0, Number(eventCount.total) || 0),
      unmatched: Math.max(0, totalDownloads - assignedDownloads),
      products: productDownloads
    },
    products: {
      total: products.length,
      activeCount,
      inactiveCount: Math.max(0, products.length - activeCount),
      activeRate: products.length ? Math.round((activeCount / products.length) * 100) : 0,
      withChannels,
      withManual,
      withFeatures
    }
  }
}

/* ---------------------------------------------------------------------------
 * 下载站留言：登录用户提交留言、查看自己的留言与官方回复；
 * Release Console 通过 Bearer 管理令牌查看全部留言并回复。
 * 留言只保存账号快照（ID / 昵称 / 邮箱）与正文、回复，不保存 IP 或设备标识。
 * ------------------------------------------------------------------------- */

const MESSAGE_MAX_LENGTH = 1000
const REPLY_MAX_LENGTH = 2000
const MESSAGE_LIST_LIMIT = 100
const MESSAGE_RATE_WINDOW_MS = 60 * 1000
const MESSAGE_RATE_LIMIT = 5
const REPLY_AUTHOR = 'Dawnstack 产品团队'
const MESSAGE_SELECT_COLUMNS =
  'id, user_id, user_email, user_name, kind, content, status, created_at, updated_at, reply_content, replied_at, replied_by, hidden_at, hidden_by'

function cleanMessageText(value, maxLength, label) {
  const text = String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    // 仅保留换行与制表符，其余控制字符不作为留言内容存储。
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const length = Array.from(text).length
  if (length === 0) return { error: `请输入${label}内容` }
  if (length > maxLength) return { error: `${label}内容不能超过 ${maxLength} 个字符` }
  return { text }
}

function publicMessage(row, includeUser) {
  const replyText = String((row && row.reply_content) || '')
  const replied = !!(row && (row.status === 'replied' || replyText))
  const kind = row && row.kind === 'admin' ? 'admin' : 'user'
  const hiddenAt = String((row && row.hidden_at) || '')
  const message = {
    id: Number(row && row.id) || 0,
    kind,
    content: String((row && row.content) || ''),
    createdAt: String((row && row.created_at) || ''),
    updatedAt: String((row && (row.updated_at || row.created_at)) || ''),
    // 屏蔽为软隐藏：后台保留原文与回复，下载门户的所有公开/个人留言查询都会排除它。
    hidden: hiddenAt !== '',
    status: kind === 'admin' ? 'published' : replied ? 'replied' : 'open',
    reply: replyText
      ? {
          content: replyText,
          repliedAt: String((row && row.replied_at) || ''),
          repliedBy: String((row && row.replied_by) || REPLY_AUTHOR)
        }
      : null
  }
  if (includeUser) {
    message.user = {
      id: String((row && row.user_id) || ''),
      nickname: String((row && row.user_name) || ''),
      email: String((row && row.user_email) || '')
    }
    message.hiddenAt = hiddenAt
    message.hiddenBy = hiddenAt ? String((row && row.hidden_by) || '') : ''
  }
  return message
}

async function handleMessages(request, env, url) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function') return apiJson({ ok: false, error: '留言服务暂时不可用，请稍后重试' }, 503)
  const user = await getSessionUser(request, env)
  if (!user) return apiJson({ ok: false, code: 'AUTH_REQUIRED', error: '请先登录后使用留言功能' }, 401)
  if (url.pathname !== '/api/messages') return apiJson({ ok: false, error: 'Not Found' }, 404)
  try {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const listed = await db
        .prepare(
          'SELECT ' + MESSAGE_SELECT_COLUMNS + " FROM download_messages WHERE user_id = ? AND kind = 'user' AND hidden_at = '' ORDER BY created_at DESC, id DESC LIMIT " + MESSAGE_LIST_LIMIT
        )
        .bind(user.id)
        .all()
      const rows = Array.isArray(listed && listed.results) ? listed.results : []
      const published = await db
        .prepare(
          'SELECT ' + MESSAGE_SELECT_COLUMNS + " FROM download_messages WHERE kind = 'admin' AND hidden_at = '' ORDER BY created_at DESC, id DESC LIMIT 50"
        )
        .all()
      const publicRows = Array.isArray(published && published.results) ? published.results : []
      return apiJson({
        ok: true,
        messages: rows.map((row) => publicMessage(row, false)),
        publicMessages: publicRows.map((row) => publicMessage(row, false)),
        total: rows.length,
        generatedAt: new Date().toISOString()
      })
    }
    if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
    const body = await readJsonBody(request)
    const valid = cleanMessageText(body && body.content, MESSAGE_MAX_LENGTH, '留言')
    if (valid.error) return apiJson({ ok: false, error: valid.error }, 400)
    const now = new Date().toISOString()
    const since = new Date(Date.now() - MESSAGE_RATE_WINDOW_MS).toISOString()
    const recent = await db
      .prepare('SELECT COUNT(*) AS total FROM download_messages WHERE user_id = ? AND created_at >= ?')
      .bind(user.id, since)
      .all()
    const recentRows = Array.isArray(recent && recent.results) ? recent.results : []
    if (Number(recentRows[0] && recentRows[0].total) >= MESSAGE_RATE_LIMIT) {
      return apiJson({ ok: false, error: '留言提交过于频繁，请稍后再试' }, 429)
    }
    const inserted = await db
      .prepare(
        'INSERT INTO download_messages (user_id, user_email, user_name, content, kind, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(user.id, user.email || '', user.nickname || '', valid.text, 'user', 'open', now, now)
      .run()
    const id = Number(inserted && inserted.meta && inserted.meta.last_row_id) || 0
    return apiJson(
      {
        ok: true,
        message: { id, kind: 'user', content: valid.text, createdAt: now, updatedAt: now, hidden: false, status: 'open', reply: null }
      },
      201
    )
  } catch (e) {
    console.warn('[download-messages] request failed:', e instanceof Error ? e.message : String(e))
    return apiJson({ ok: false, error: '留言服务暂时不可用，请稍后重试' }, 503)
  }
}

/** Release Console 专用管理接口：必须携带 Authorization: Bearer <DOWNLOAD_ADMIN_TOKEN>。 */
async function handleAdmin(request, env, url) {
  const db = env && env.DOWNLOAD_STATS
  if (!adminAuthorized(request, env)) return apiJson({ ok: false, error: '未授权：管理凭据无效或未配置' }, 401, { 'WWW-Authenticate': 'Bearer' })
  if (!db || typeof db.prepare !== 'function') return apiJson({ ok: false, error: '统计服务暂时不可用' }, 503)
  try {
    if (url.pathname === '/api/admin/analytics') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      return apiJson(await adminAnalyticsData(env))
    }
    if (url.pathname === '/api/admin/products' || url.pathname.startsWith('/api/admin/products/')) {
      return await handleAdminProducts(request, env, url)
    }
    const moderationMatch = /^\/api\/admin\/messages\/(\d+)\/moderation$/.exec(url.pathname)
    if (moderationMatch) {
      if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const id = Number(moderationMatch[1])
      if (!Number.isSafeInteger(id) || id <= 0) return apiJson({ ok: false, error: '无效的留言编号' }, 400)
      const body = await readJsonBody(request)
      if (!body || typeof body.hidden !== 'boolean') return apiJson({ ok: false, error: '请提供有效的屏蔽状态' }, 400)
      const exists = await db.prepare('SELECT id, kind FROM download_messages WHERE id = ? LIMIT 1').bind(id).all()
      const existsRows = Array.isArray(exists && exists.results) ? exists.results : []
      if (!existsRows.length) return apiJson({ ok: false, error: '留言不存在或已被删除' }, 404)
      const now = new Date().toISOString()
      if (body.hidden) {
        await db
          .prepare('UPDATE download_messages SET hidden_at = ?, hidden_by = ?, updated_at = ? WHERE id = ?')
          .bind(now, REPLY_AUTHOR, now, id)
          .run()
      } else {
        await db
          .prepare("UPDATE download_messages SET hidden_at = '', hidden_by = '', updated_at = ? WHERE id = ?")
          .bind(now, id)
          .run()
      }
      const updated = await db.prepare('SELECT ' + MESSAGE_SELECT_COLUMNS + ' FROM download_messages WHERE id = ? LIMIT 1').bind(id).all()
      const updatedRows = Array.isArray(updated && updated.results) ? updated.results : []
      return apiJson({ ok: true, message: publicMessage(updatedRows[0], true) })
    }
    const deleteMatch = /^\/api\/admin\/messages\/(\d+)$/.exec(url.pathname)
    if (deleteMatch) {
      if (request.method !== 'DELETE') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const id = Number(deleteMatch[1])
      if (!Number.isSafeInteger(id) || id <= 0) return apiJson({ ok: false, error: '无效的留言编号' }, 400)
      const exists = await db.prepare('SELECT id, kind FROM download_messages WHERE id = ? LIMIT 1').bind(id).all()
      const existsRows = Array.isArray(exists && exists.results) ? exists.results : []
      if (!existsRows.length) return apiJson({ ok: false, error: '留言不存在或已被删除' }, 404)
      await db.prepare('DELETE FROM download_messages WHERE id = ?').bind(id).run()
      return apiJson({ ok: true, deletedId: id, deletedKind: existsRows[0].kind === 'admin' ? 'admin' : 'user' })
    }
    const replyMatch = /^\/api\/admin\/messages\/(\d+)\/reply$/.exec(url.pathname)
    if (replyMatch) {
      if (request.method !== 'POST') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      const id = Number(replyMatch[1])
      if (!Number.isSafeInteger(id) || id <= 0) return apiJson({ ok: false, error: '无效的留言编号' }, 400)
      const body = await readJsonBody(request)
      const valid = cleanMessageText(body && body.content, REPLY_MAX_LENGTH, '回复')
      if (valid.error) return apiJson({ ok: false, error: valid.error }, 400)
      const exists = await db.prepare('SELECT id, kind FROM download_messages WHERE id = ? LIMIT 1').bind(id).all()
      const existsRows = Array.isArray(exists && exists.results) ? exists.results : []
      if (!existsRows.length) return apiJson({ ok: false, error: '留言不存在或已被删除' }, 404)
      if (existsRows[0].kind === 'admin') return apiJson({ ok: false, error: '公开留言不支持回复，请发布新的留言' }, 400)
      const now = new Date().toISOString()
      await db
        .prepare(
          'UPDATE download_messages SET reply_content = ?, replied_at = ?, replied_by = ?, status = ?, updated_at = ? WHERE id = ?'
        )
        .bind(valid.text, now, REPLY_AUTHOR, 'replied', now, id)
        .run()
      const updated = await db.prepare('SELECT ' + MESSAGE_SELECT_COLUMNS + ' FROM download_messages WHERE id = ? LIMIT 1').bind(id).all()
      const updatedRows = Array.isArray(updated && updated.results) ? updated.results : []
      return apiJson({ ok: true, message: publicMessage(updatedRows[0], true) })
    }
    if (url.pathname === '/api/admin/messages') {
      if (request.method === 'GET' || request.method === 'HEAD') {
        const listed = await db
          .prepare(
            'SELECT ' + MESSAGE_SELECT_COLUMNS + ' FROM download_messages ORDER BY created_at DESC, id DESC LIMIT 200'
          )
          .all()
        const rows = Array.isArray(listed && listed.results) ? listed.results : []
        const counted = await db
          .prepare(
            "SELECT COUNT(*) AS total, " +
              "SUM(CASE WHEN kind = 'user' AND hidden_at = '' AND status = 'replied' THEN 1 ELSE 0 END) AS replied, " +
              "SUM(CASE WHEN kind = 'user' AND hidden_at = '' AND status <> 'replied' THEN 1 ELSE 0 END) AS pending, " +
              "SUM(CASE WHEN kind = 'user' THEN 1 ELSE 0 END) AS user_total, " +
              "SUM(CASE WHEN kind = 'admin' AND hidden_at = '' THEN 1 ELSE 0 END) AS public_total, " +
              "SUM(CASE WHEN hidden_at <> '' THEN 1 ELSE 0 END) AS hidden_total FROM download_messages"
          )
          .all()
        const countRows = Array.isArray(counted && counted.results) ? counted.results : []
        const total = Math.max(0, Number(countRows[0] && countRows[0].user_total) || 0)
        const replied = Math.min(total, Math.max(0, Number(countRows[0] && countRows[0].replied) || 0))
        const pending = Math.min(total - replied, Math.max(0, Number(countRows[0] && countRows[0].pending) || 0))
        return apiJson({
          ok: true,
          messages: rows.map((row) => publicMessage(row, true)),
          total,
          pending,
          replied,
          publicCount: Math.max(0, Number(countRows[0] && countRows[0].public_total) || 0),
          hiddenCount: Math.max(0, Number(countRows[0] && countRows[0].hidden_total) || 0),
          generatedAt: new Date().toISOString()
        })
      }
      if (request.method === 'POST') {
        // 后台发布团队留言：所有登录下载门户的用户都能看到。
        const body = await readJsonBody(request)
        const valid = cleanMessageText(body && body.content, MESSAGE_MAX_LENGTH, '留言')
        if (valid.error) return apiJson({ ok: false, error: valid.error }, 400)
        const now = new Date().toISOString()
        const inserted = await db
          .prepare(
            'INSERT INTO download_messages (user_id, user_email, user_name, content, kind, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind('admin', '', REPLY_AUTHOR, valid.text, 'admin', 'published', now, now)
          .run()
        const id = Number(inserted && inserted.meta && inserted.meta.last_row_id) || 0
        return apiJson(
          {
            ok: true,
            message: { id, kind: 'admin', content: valid.text, createdAt: now, updatedAt: now, hidden: false, status: 'published', reply: null }
          },
          201
        )
      }
      return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
    }
    if (url.pathname.startsWith('/api/admin/messages/')) return apiJson({ ok: false, error: 'Not Found' }, 404)
    if (request.method !== 'GET' && request.method !== 'HEAD') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
    if (url.pathname === '/api/admin/downloads') {
      const listed = await db
        .prepare(
          'SELECT id, tag, name, downloaded_at, country, region, city, user_id, user_email, user_name FROM download_events ORDER BY downloaded_at DESC, id DESC LIMIT 200'
        )
        .all()
      const rows = Array.isArray(listed && listed.results) ? listed.results : []
      const downloads = rows.map((row) => ({
        id: Number(row.id) || 0,
        at: String(row.downloaded_at || ''),
        tag: String(row.tag || ''),
        name: String(row.name || ''),
        country: cleanCfText(row.country, 2).toUpperCase(),
        region: cleanCfText(row.region, 80),
        city: cleanCfText(row.city, 80),
        userId: String(row.user_id || ''),
        userEmail: String(row.user_email || ''),
        userName: String(row.user_name || '')
      }))
      const counted = await db.prepare('SELECT COUNT(*) AS total FROM download_events').all()
      const countRows = Array.isArray(counted && counted.results) ? counted.results : []
      return apiJson({ ok: true, downloads, total: Math.max(0, Number(countRows[0] && countRows[0].total) || 0), generatedAt: new Date().toISOString() })
    }
    if (url.pathname === '/api/admin/users') {
      const listed = await db
        .prepare(
          'SELECT u.id, u.email, u.nickname, u.created_at, u.last_login_at, ' +
            '(SELECT COUNT(*) FROM download_events e WHERE e.user_id = u.id) AS downloads, ' +
            '(SELECT MAX(e.downloaded_at) FROM download_events e WHERE e.user_id = u.id) AS last_download_at ' +
            'FROM download_users u ORDER BY u.created_at DESC LIMIT 200'
        )
        .all()
      const rows = Array.isArray(listed && listed.results) ? listed.results : []
      const users = rows.map((row) => ({
        id: String(row.id || ''),
        email: String(row.email || ''),
        nickname: String(row.nickname || ''),
        createdAt: String(row.created_at || ''),
        lastLoginAt: String(row.last_login_at || ''),
        downloads: Math.max(0, Number(row.downloads) || 0),
        lastDownloadAt: String(row.last_download_at || '')
      }))
      const counted = await db.prepare('SELECT COUNT(*) AS total FROM download_users').all()
      const countRows = Array.isArray(counted && counted.results) ? counted.results : []
      return apiJson({ ok: true, users, total: Math.max(0, Number(countRows[0] && countRows[0].total) || 0), generatedAt: new Date().toISOString() })
    }
    return apiJson({ ok: false, error: 'Not Found' }, 404)
  } catch (e) {
    console.warn('[download-admin] query failed:', e instanceof Error ? e.message : String(e))
    return apiJson({ ok: false, error: '管理数据暂时不可用，请稍后重试' }, 500)
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const token = typeof env.GITHUB_TOKEN === 'string' ? env.GITHUB_TOKEN : ''
    const requireLogin = String(env.DOWNLOAD_REQUIRE_LOGIN ?? '1') !== '0'

    if (url.pathname.startsWith('/api/auth/')) return handleAuth(request, env, url)
    if (url.pathname.startsWith('/api/admin/')) return handleAdmin(request, env, url)
    if (url.pathname === '/api/messages') return handleMessages(request, env, url)
    if (url.pathname === '/api/catalog') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return apiJson({ ok: false, error: 'Method Not Allowed' }, 405)
      if (requireLogin) {
        const viewer = await getSessionUser(request, env)
        if (!viewer && !adminAuthorized(request, env)) return apiJson({ ok: false, code: 'AUTH_REQUIRED', error: '请先注册并登录后查看产品目录' }, 401)
      }
      try {
        return apiJson(await publicCatalogData(env))
      } catch (e) {
        console.warn('[download-catalog] query failed:', e instanceof Error ? e.message : String(e))
        return apiJson({ ok: false, error: '产品目录暂时不可用，请稍后重试' }, 503)
      }
    }
    // 下载站的所有版本、安装包、下载统计信息只对已注册并登录的用户开放。
    if (requireLogin && ['/api/latest', '/api/releases', '/api/release-status', '/api/download-stats'].includes(url.pathname)) {
      const viewer = await getSessionUser(request, env)
      // Release Console 等可信管理端携带 DOWNLOAD_ADMIN_TOKEN 时也可读取版本与发布状态。
      if (!viewer && !adminAuthorized(request, env)) return apiJson({ ok: false, code: 'AUTH_REQUIRED', error: '请先注册并登录后查看下载信息' }, 401)
    }

    if (url.pathname === '/api/latest') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return errorResponse('Method Not Allowed', 405)
      try {
        return await latestRelease(ctx, request, token)
      } catch (e) {
        console.warn('[download-proxy] latest failed:', e instanceof Error ? e.message : String(e))
        return errorResponse('版本信息暂时不可用，请稍后重试', 502)
      }
    }

    if (url.pathname === '/api/releases') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return errorResponse('Method Not Allowed', 405)
      try {
        if (url.searchParams.get('product') === 'codeguard') {
          return await cachedCodeGuardReleaseList(ctx, request, token)
        }
        return await cachedReleaseList(ctx, request, token)
      } catch (e) {
        console.warn('[download-proxy] releases failed:', e instanceof Error ? e.message : String(e))
        return errorResponse('版本信息暂时不可用，请稍后重试', 502)
      }
    }

    if (url.pathname === '/api/release-status') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return errorResponse('Method Not Allowed', 405)
      const tag = url.searchParams.get('tag') || ''
      try {
        return await releaseStatus(tag, token, url.origin)
      } catch (e) {
        console.warn('[download-proxy] release-status failed:', e instanceof Error ? e.message : String(e))
        return errorResponse('发布状态暂时不可用，请稍后重试', 502)
      }
    }

    if (url.pathname === '/api/download-stats') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return errorResponse('Method Not Allowed', 405)
      try {
        return statsResponse(await downloadStats(env, await catalogAssets(env)))
      } catch (e) {
        console.warn('[download-stats] query failed:', e instanceof Error ? e.message : String(e))
        return errorResponse('下载统计暂时不可用，请稍后重试', 502)
      }
    }

    const isProtectedDownload = url.pathname.startsWith('/dl/') || url.pathname === '/manual' || url.pathname.startsWith('/manual/')
    if (!isProtectedDownload) {
      // 产品目录已迁移到 D1；明确拒绝旧静态目录，避免 CDN 缓存的旧 catalog.json 继续被旧脚本读取。
      if (url.pathname === '/catalog.json') return errorResponse('Not Found', 404)
      return env.ASSETS.fetch(request)
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return errorResponse('Method Not Allowed', 405)
    }

    // 官方下载站强制先注册并登录：未登录访问下载文件或 PDF 时跳回首页弹出登录 / 注册。
    let downloadUser = null
    if (requireLogin) {
      downloadUser = await getSessionUser(request, env)
      if (!downloadUser) {
        const next = url.pathname + url.search
        return new Response(null, {
          status: 302,
          headers: { Location: `/?login=1&next=${encodeURIComponent(next)}`, 'Cache-Control': 'no-store' }
        })
      }
    }

    let catalogRows = null
    try {
      catalogRows = await readProductRecords(env)
    } catch (e) {
      console.warn('[download-catalog] gate lookup failed:', e instanceof Error ? e.message : String(e))
      return errorResponse('产品目录服务暂时不可用，请稍后重试', 503)
    }

    if (url.pathname === '/manual' || url.pathname.startsWith('/manual/')) {
      const manualPath = url.pathname === '/manual' ? '/manual/' : url.pathname
      const owners = manualOwners(manualPath, catalogRows)
      if (!owners.some((product) => product.status === 'active')) return errorResponse('Not Found', 404)
      return env.ASSETS.fetch(request)
    }

    const segments = url.pathname.slice('/dl/'.length).split('/')
    let tag = 'latest'
    let name = ''
    try {
      if (segments.length === 1) {
        name = decodeURIComponent(segments[0])
      } else if (segments.length === 2) {
        tag = decodeURIComponent(segments[0])
        name = decodeURIComponent(segments[1])
      } else {
        return errorResponse('Not Found', 404)
      }
    } catch {
      return errorResponse('Bad Request', 400)
    }
    if (tag !== 'latest' && !RELEASE_TAG_RE.test(tag)) return errorResponse('Not Found', 404)
    const safeName = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,180}$/.test(name) && !name.includes('/') && !name.includes('\\') && !name.includes('..')
    if (!safeName) return errorResponse('Not Found', 404)
    // 校验清单不属于面向用户的下载门户资产；即使已登录或产品目录曾配置放行，也一律不提供下载。
    if (PRIVATE_CHECKSUM_RE.test(name)) return errorResponse('Not Found', 404)
    const owners = owningProductsForAsset(name, catalogRows)
    const activeOwner = owners.some((product) => product.status === 'active')
    if (!activeOwner) {
      return errorResponse('Not Found', 404)
    }
    const extraAssets = await catalogAssets(env)

    const resolved = await resolveAsset(tag, name, token)
    if (!resolved) return errorResponse('Not Found', 404)
    const assetTag = resolved.tag
    const assetName = resolved.name

    let upstream
    try {
      upstream = await fetchAsset(assetTag, assetName, request)
    } catch (e) {
      console.warn('[download-proxy] upstream failed:', e instanceof Error ? e.message : String(e))
      return errorResponse('下载服务暂时不可用，请稍后重试', 502)
    }

    if (upstream.ok || upstream.status === 206) {
      // 只统计真正开始下载完整安装包的 GET 请求；HEAD、Range 续传/分片、校验文件与非安装包均不计数。
      const countable =
        request.method === 'GET' &&
        upstream.status === 200 &&
        !request.headers.get('Range') &&
        isCountableInstaller(assetName, extraAssets)
      if (countable) {
        const pending = recordDownload(env, assetTag, assetName, request, downloadUser, extraAssets)
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(pending)
        else await pending
      }
      const headers = new Headers()
      for (const key of [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
        'etag',
        'last-modified'
      ]) {
        const value = upstream.headers.get(key)
        if (value) headers.set(key, value)
      }
      headers.set('Content-Disposition', `attachment; filename="${assetName}"`)
      headers.set('X-Content-Type-Options', 'nosniff')
      headers.set('Cache-Control', 'no-store')
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers
      })
    }
    if (upstream.status === 404) return errorResponse('Not Found', 404)
    console.warn('[download-proxy] upstream status:', upstream.status)
    return errorResponse('下载服务暂时不可用，请稍后重试', 502)
  }
}
