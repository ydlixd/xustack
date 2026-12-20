const REPO = 'ydlixd/xustack'
const GITHUB_BASE = `https://github.com/${REPO}/releases/latest/download/`
const ALLOWED_HOSTS = ['github.com', 'api.github.com']

function isAllowedHost(hostname) {
  const host = hostname.toLowerCase()
  return ALLOWED_HOSTS.includes(host) || host.endsWith('.github.com') || host.endsWith('.githubusercontent.com')
}

function directUrl(name) {
  return GITHUB_BASE + encodeURIComponent(name)
}

async function fetchWithRange(name, request) {
  const headers = new Headers()
  const range = request.headers.get('Range')
  const ifRange = request.headers.get('If-Range')
  if (range) headers.set('Range', range)
  if (ifRange) headers.set('If-Range', ifRange)
  headers.set('Accept', '*/*')
  headers.set('Accept-Encoding', 'identity')
  headers.set('User-Agent', 'Xustack-Download-Proxy/1.0')

  let target = directUrl(name)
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/dl/')) {
      return env.ASSETS.fetch(request)
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    let name
    try {
      name = decodeURIComponent(url.pathname.slice('/dl/'.length))
    } catch {
      return new Response('Bad Request', { status: 400, headers: { 'Cache-Control': 'no-store' } })
    }
    if (!name || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(name) || name.includes('..')) {
      return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
    }

    let upstream
    try {
      upstream = await fetchWithRange(name, request)
    } catch (e) {
      console.warn('[download-proxy] upstream failed:', e instanceof Error ? e.message : String(e))
      return Response.redirect(directUrl(name), 302)
    }
    if (upstream.ok || upstream.status === 206) {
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
      headers.set('Content-Disposition', `attachment; filename="${name}"`)
      headers.set('X-Content-Type-Options', 'nosniff')
      headers.set('Cache-Control', 'no-store')
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers
      })
    }
    if (upstream.status === 404) {
      return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
    }
    console.warn('[download-proxy] upstream status:', upstream.status)
    return Response.redirect(directUrl(name), 302)
  }
}
