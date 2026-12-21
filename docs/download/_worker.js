const REPO = 'ydlixd/xustack'
const GITHUB_API = 'https://api.github.com'
const RELEASES_URL = `https://api.github.com/repos/${REPO}/releases`
const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`
const RELEASE_TAG_RE = /^v\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?$/
const INSTALLER_RE = /^(?:Dawnstack-\d+\.\d+\.\d+(?:-windows-(?:x64|arm64|x86)\.(?:exe|msi|zip)|-macos-(?:aarch64|x64)\.(?:dmg|zip)|-linux-(?:amd64|x64|arm64)\.(?:AppImage|deb|rpm))|Dawnstack-Setup-\d+\.\d+\.\d+\.(?:exe|msi|zip)|QianShou-Setup-\d+\.\d+\.\d+\.(?:exe|msi))$/i
const PUBLISHED_EXTRAS = new Set(['sha256sums.txt', 'sha256sums-macos.txt'])
const ALLOWED_HOSTS = ['github.com', 'api.github.com']

function isAllowedHost(hostname) {
  const host = hostname.toLowerCase()
  return ALLOWED_HOSTS.includes(host) || host.endsWith('.github.com') || host.endsWith('.githubusercontent.com')
}

function canProxyFile(name) {
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) return false
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,180}$/.test(name)) return false
  return INSTALLER_RE.test(name) || PUBLISHED_EXTRAS.has(name.toLowerCase())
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
  const sums = assets.find((asset) => asset && String(asset.name || '').toLowerCase() === 'sha256sums.txt')
  return {
    tag: release.tag_name,
    name: String(release.name || release.tag_name || ''),
    publishedAt: release.published_at || release.created_at || '',
    notes: publicNotes(release.body),
    assets: installersFor(release),
    checksum: sums
      ? {
          name: 'SHA256SUMS.txt',
          size: Number(sums.size) || 0,
          download: `/dl/${encodeURIComponent(release.tag_name)}/SHA256SUMS.txt`
        }
      : null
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
              digest: typeof asset.digest === 'string' ? asset.digest : undefined,
              // 仅校验文件可经站内白名单读取；其它附件的 GitHub 地址不下发给客户端。
              ...(PUBLISHED_EXTRAS.has(String(asset.name).toLowerCase())
                ? { browser_download_url: `${origin}/dl/${encodeURIComponent(tag)}/${encodeURIComponent(String(asset.name))}` }
                : {})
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
function isCountableInstaller(name) {
  return INSTALLER_RE.test(String(name || ''))
}

const DOWNLOAD_COUNT_SQL =
  'INSERT INTO download_counts (tag, name, downloads, updated_at) VALUES (?, ?, 1, ?) ' +
  'ON CONFLICT(tag, name) DO UPDATE SET downloads = downloads + 1, updated_at = excluded.updated_at'
const DOWNLOAD_EVENT_SQL =
  'INSERT INTO download_events (tag, name, downloaded_at, country, region, city) VALUES (?, ?, ?, ?, ?, ?)'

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

async function recordDownload(env, tag, name, request) {
  const db = env && env.DOWNLOAD_STATS
  if (!db || typeof db.prepare !== 'function' || !isCountableInstaller(name)) return false
  const at = new Date().toISOString()
  const location = requestLocation(request)
  try {
    const countOnly = () => db.prepare(DOWNLOAD_COUNT_SQL).bind(tag, name, at).run()
    const eventStmt = () =>
      db.prepare(DOWNLOAD_EVENT_SQL).bind(tag, name, at, location.country, location.region, location.city)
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

function publicDownloadEvent(row) {
  const tag = String((row && row.tag) || '')
  const name = String((row && row.name) || '')
  const at = String((row && row.downloaded_at) || '').slice(0, 40)
  if (!tag || !at || !isCountableInstaller(name)) return null
  const country = cleanCfText(row && row.country, 2).toUpperCase()
  return {
    at,
    tag,
    name,
    country: /^[A-Z0-9]{2}$/.test(country) ? country : '',
    region: cleanCfText(row && row.region, 80),
    city: cleanCfText(row && row.city, 80)
  }
}

/**
 * 下载动态：最近 50 次完整下载的时间 / 版本 / 安装包 / 粗略地区，以及来源地区计数。
 * 旧版聚合数据没有逐条时间与地点，明确返回 detailAvailable=false 而不是伪造明细。
 */
async function readDownloadDetails(db) {
  try {
    const eventsResult = await db
      .prepare(
        'SELECT tag, name, downloaded_at, country, region, city FROM download_events ' +
          'ORDER BY downloaded_at DESC, id DESC LIMIT ' + DOWNLOAD_EVENT_LIMIT
      )
      .all()
    const eventRows = Array.isArray(eventsResult && eventsResult.results) ? eventsResult.results : []
    const events = eventRows.map(publicDownloadEvent).filter(Boolean)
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

async function downloadStats(env) {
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
    if (!tag || !isCountableInstaller(name) || downloads <= 0) continue
    total += downloads
    byRelease.set(tag, (byRelease.get(tag) || 0) + downloads)
    assets.push({ tag, name, downloads, updatedAt: updated })
    if (updated > updatedAt) updatedAt = updated
  }
  const releases = Array.from(byRelease, ([tag, downloads]) => ({ tag, downloads })).sort((a, b) =>
    b.tag.localeCompare(a.tag, undefined, { numeric: true })
  )
  const details = await readDownloadDetails(db)
  return { available: true, total, updatedAt, assets, releases, ...details }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const token = typeof env.GITHUB_TOKEN === 'string' ? env.GITHUB_TOKEN : ''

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
        return statsResponse(await downloadStats(env))
      } catch (e) {
        console.warn('[download-stats] query failed:', e instanceof Error ? e.message : String(e))
        return errorResponse('下载统计暂时不可用，请稍后重试', 502)
      }
    }

    if (!url.pathname.startsWith('/dl/')) {
      return env.ASSETS.fetch(request)
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return errorResponse('Method Not Allowed', 405)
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
    if (!canProxyFile(name)) return errorResponse('Not Found', 404)
    if (tag !== 'latest' && !RELEASE_TAG_RE.test(tag)) return errorResponse('Not Found', 404)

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
        isCountableInstaller(assetName)
      if (countable) {
        const pending = recordDownload(env, assetTag, assetName, request)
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
