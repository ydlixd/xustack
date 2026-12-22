(function () {
  'use strict'

  // 官方 Cloudflare 站点与本地 wrangler 预览使用同源 API；旧 GitHub Pages 镜像仍指向官方接口。
  var SITE = /(^|\.)xustack-download\.pages\.dev$/i.test(location.hostname) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
    ? location.origin
    : 'https://xustack-download.pages.dev'
  var CATALOG_API = SITE + '/api/catalog'
  var RELEASES_API = SITE + '/api/releases'
  var STATS_API = SITE + '/api/download-stats'
  var OS_ICONS = {
    windows:
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M3 5.5l7-1v7H3v-6zm8-1.1 10-1.4v8H11v-6.6zM3 13h7v7l-7-1v-6zm8 0h10v8l-10-1.4V13z"/></svg>',
    macos:
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M16.3 12.8c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.8-3.5.8-.7 0-1.8-.8-3-.8-1.6 0-3 .9-3.8 2.4-1.6 2.8-.4 6.9 1.1 9.2.8 1.1 1.7 2.4 2.9 2.4 1.2 0 1.6-.8 3-.8 1.4 0 1.8.8 3 .7 1.3 0 2.1-1.1 2.9-2.2.9-1.3 1.3-2.6 1.3-2.7-.1 0-2.5-1-2.5-3.7zM14.1 5.5c.7-.8 1.1-1.9 1-3-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.2-.6 2.9-1.4z"/></svg>',
    linux:
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2c-2.4 0-4.3 2-4.3 4.5 0 1.6.8 3 2 3.9-1.8.9-3.1 2.6-3.1 4.6 0 .8.2 1.5.6 2.1-.8.5-1.4 1.3-1.4 2.2 0 .4.3.7.7.7.2 0 .4-.1.6-.3.4-.4 1-.7 1.7-.8.6 1.2 1.9 2.1 3.2 2.1s2.6-.9 3.2-2.1c.7.1 1.3.4 1.7.8.2.2.4.3.6.3.4 0 .7-.3.7-.7 0-.9-.6-1.7-1.4-2.2.4-.6.6-1.3.6-2.1 0-2-1.3-3.7-3.1-4.6 1.2-.9 2-2.3 2-3.9C16.3 4 14.4 2 12 2zm-1.7 4.6c.5 0 .9.6.9 1.4 0 .8-.4 1.4-.9 1.4s-.9-.6-.9-1.4c0-.8.4-1.4.9-1.4zm3.4 0c.5 0 .9.6.9 1.4 0 .8-.4 1.4-.9 1.4s-.9-.6-.9-1.4c0-.8.4-1.4.9-1.4zM12 17.2c-1 0-1.9-.6-2.4-1.5.7-.3 1.5-.5 2.4-.5s1.7.2 2.4.5c-.5.9-1.4 1.5-2.4 1.5z"/></svg>',
    generic:
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12.5" rx="2.4"/><path d="M8.5 20h7M12 17v3"/></svg>'
  }
  var ICON_FILE =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h6.5L18 8v12.5H7V3.5Z"/><path d="M13.5 3.5V8H18M9.8 12.2h5.4M9.8 15.6h5.4"/></svg>'
  var ICON_ARROW_UP_RIGHT =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>'
  var ICON_STATE =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 21 7.8v6.1c0 5.4-3.6 9.2-9 10.6-5.4-1.4-9-5.2-9-10.6V7.8L12 3.5Z"/><path d="M12 8.5v4.4M12 16.3h.01"/></svg>'

  var loadingEl = document.getElementById('changelogLoading')
  var stateEl = document.getElementById('changelogState')
  var contentEl = document.getElementById('changelogContent')
  var detailEl = document.getElementById('changelogDetail')
  var crumbEl = document.getElementById('crumbChangelog')
  var yearEl = document.getElementById('year')
  if (yearEl) yearEl.textContent = new Date().getFullYear()

  var loginUrl = SITE + '/?login=1&next=' + encodeURIComponent(location.pathname + location.search)
  var releases = []
  var stats = null
  // add by ydlixd 20261222：共用更新日志页支持 ?product=codeguard（码盾 CodeGuard），默认仍展示 Dawnstack
  var productParam = ''
  try { productParam = String(new URLSearchParams(location.search).get('product') || '').trim().toLowerCase() } catch (e) { productParam = '' }
  var catalogProducts = []

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function formatSize(bytes) {
    var n = Number(bytes)
    if (!n || n < 0) return ''
    var mb = n / 1024 / 1024
    if (mb >= 1024) return (mb / 1024).toFixed(2) + ' GB'
    return mb.toFixed(1) + ' MB'
  }

  function formatDate(value) {
    if (!value) return ''
    var d = new Date(value)
    if (isNaN(d.getTime())) return ''
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  }

  function formatCount(value) {
    var n = Math.max(0, Number(value) || 0)
    return n.toLocaleString('zh-CN')
  }

  function guessOS(name) {
    var value = String(name || '')
    if (/kylin|麒麟/i.test(value)) return 'linux'
    if (/windows/i.test(value)) return 'windows'
    if (/macos|darwin/i.test(value)) return 'macos'
    if (/linux/i.test(value)) return 'linux'
    return 'generic'
  }

  function osIcon(os) {
    return OS_ICONS[os] || OS_ICONS.generic
  }

  function assetPlatformLabel(name) {
    var value = String(name || '')
    if (/kylin|麒麟/i.test(value)) return '麒麟 V10（arm64）'
    if (/windows/i.test(value)) {
      if (/arm64/i.test(value)) return 'Windows ARM64'
      return 'Windows x64'
    }
    if (/macos/i.test(value)) {
      if (/aarch64|arm64/i.test(value)) return 'macOS Apple Silicon'
      return 'macOS'
    }
    if (/linux/i.test(value)) {
      if (/arm64|aarch64/i.test(value)) return 'Linux ARM64'
      return 'Linux x64'
    }
    return '安装包'
  }

  function assetKind(name) {
    var match = /\.([A-Za-z0-9]+)$/.exec(String(name || ''))
    if (!match) return ''
    var ext = match[1].toLowerCase()
    if (ext === 'appimage') return 'AppImage'
    if (ext === 'dmg') return 'DMG'
    if (ext === 'msi') return 'MSI'
    return ext.toUpperCase()
  }

  function releaseTotal(item) {
    if (!stats || !stats.available || !Array.isArray(stats.assets)) return null
    var total = 0
    ;(item.assets || []).forEach(function (asset) {
      stats.assets.forEach(function (row) {
        if (row && row.tag === item.tag && row.name === asset.name) total += Math.max(0, Number(row.downloads) || 0)
      })
    })
    return total
  }

  function releaseItemHtml(item, isLatest) {
    var tag = String(item.tag || '')
    var version = /^v/i.test(tag) ? tag : 'v' + tag
    var title = item.name || ('Dawnstack ' + version)
    var assets = Array.isArray(item.assets) ? item.assets : []
    var buttons = assets.map(function (asset, index) {
      var kind = assetKind(asset.name)
      var size = formatSize(asset.size)
      var meta = [kind, size].filter(Boolean).join(' · ')
      return '<a class="release-download' + (index === 0 ? ' is-primary' : '') + '" href="' + escapeHtml(SITE + (asset.download || '')) + '" target="_blank" rel="noopener">' +
        osIcon(guessOS(asset.name)) +
        '<span>' + escapeHtml(assetPlatformLabel(asset.name)) + ' <small>' + escapeHtml(meta) + '</small></span>' +
      '</a>'
    }).join('')
    if (item.checksum && item.checksum.download) {
      buttons += '<a class="release-download is-checksum" href="' + escapeHtml(SITE + item.checksum.download) + '" target="_blank" rel="noopener" title="校验文件 SHA256SUMS.txt">' +
        ICON_FILE + '<span>SHA256SUMS</span></a>'
    }
    var count = releaseTotal(item)
    var notes = String(item.notes || '').trim()
    return '<article class="release-item' + (isLatest ? ' is-latest' : '') + '">' +
      '<div class="release-head">' +
        '<div class="release-title"><span class="release-tag">' + escapeHtml(version) + '</span><h3>' + escapeHtml(title) + '</h3></div>' +
        '<div class="release-side">' +
          (count != null && count > 0 ? '<span class="release-total">累计 ' + escapeHtml(formatCount(count)) + ' 次下载</span>' : '') +
          (item.publishedAt ? '<time class="release-date" datetime="' + escapeHtml(item.publishedAt) + '">' + escapeHtml(formatDate(item.publishedAt)) + '</time>' : '') +
        '</div>' +
      '</div>' +
      (buttons ? '<div class="release-downloads">' + buttons + '</div>' : '') +
      (notes ? '<details class="release-notes"><summary>查看更新说明</summary><pre>' + escapeHtml(notes) + '</pre></details>' : '') +
    '</article>'
  }

  // add by ydlixd 20261222：产品切换（Dawnstack / 码盾 CodeGuard），让共用门户能查看不同产品的更新日志
  function changelogSwitchHtml(current) {
    var items = catalogProducts.filter(function (p) {
      return p && (p.id === 'codeguard' || p.versionSource === 'latest')
    })
    if (items.length < 2) return ''
    return items.map(function (p) {
      var active = current && p.id === current.id
      var href = p.versionSource === 'latest' ? 'changelog.html' : 'changelog.html?product=' + encodeURIComponent(p.id)
      return '<a class="changelog-switch-item' + (active ? ' is-active' : '') + '" role="tab" aria-selected="' + String(active) +
        '" href="' + escapeHtml(href) + '">' + escapeHtml(p.name) + '</a>'
    }).join('')
  }

  function setView(view) {
    loadingEl.classList.toggle('hidden', view !== 'loading')
    stateEl.classList.toggle('hidden', view !== 'state')
    contentEl.classList.toggle('hidden', view !== 'content')
  }

  function showState(options) {
    var actions = ''
    if (options.login) {
      actions =
        '<a class="btn btn-primary" href="' + escapeHtml(loginUrl) + '">登录后查看' + ICON_ARROW_UP_RIGHT + '</a>' +
        '<a class="btn btn-secondary" href="index.html">返回产品中心</a>'
    } else if (options.retry) {
      actions =
        '<button type="button" class="btn btn-primary" id="changelogRetry">重新加载</button>' +
        '<a class="btn btn-secondary" href="index.html#products">返回产品中心</a>'
    } else {
      actions = '<a class="btn btn-primary" href="index.html#products">返回全部产品' + ICON_ARROW_UP_RIGHT + '</a>'
    }
    stateEl.setAttribute('role', options.alert ? 'alert' : 'status')
    stateEl.innerHTML =
      '<div class="feature-state-icon" aria-hidden="true">' + ICON_STATE + '</div>' +
      '<b>' + escapeHtml(options.title) + '</b>' +
      '<p>' + escapeHtml(options.copy) + '</p>' +
      '<div class="feature-state-actions">' + actions + '</div>'
    setView('state')
    var retryButton = document.getElementById('changelogRetry')
    if (retryButton && options.retry) retryButton.addEventListener('click', load)
    window.scrollTo(0, 0)
  }

  function renderChangelog(latestProduct) {
    if (!releases.length) {
      showState({
        title: '暂无已发布版本',
        copy: '新的版本发布后，安装包、校验文件与更新说明会出现在这里。'
      })
      return
    }
    var latest = releases[0] || {}
    var latestTag = String(latest.tag || '')
    latestTag = latestTag ? (/^v/i.test(latestTag) ? latestTag : 'v' + latestTag) : '—'
    var latestDate = formatDate(latest.publishedAt) || '—'
    var productAnchor = latestProduct.id === 'codeguard' ? 'codeguard' : 'product-' + latestProduct.id
    var items = releases.map(function (item, index) { return releaseItemHtml(item, index === 0) }).join('')

    detailEl.innerHTML =
      '<section class="changelog-hero" aria-labelledby="changelogHeroTitle">' +
        '<div class="changelog-hero-copy">' +
          '<p class="changelog-hero-kicker">RELEASE NOTES · 更新日志</p>' +
          '<h1 id="changelogHeroTitle">每一次更新，<br /><span>都有迹可循。</span></h1>' +
          '<p class="changelog-hero-lead">这里保留 ' + escapeHtml(latestProduct.name) + ' 的历次正式版本、安装包与更新说明。下载次数按该版本的安装包累计。</p>' +
          '<div class="changelog-switch" role="tablist" aria-label="选择产品更新日志">' + changelogSwitchHtml(latestProduct) + '</div>' +
          '<div class="changelog-hero-actions">' +
            '<a class="btn btn-primary" href="index.html#' + escapeHtml(productAnchor) + '">查看 ' + escapeHtml(latestProduct.name) + ' 下载' + ICON_ARROW_UP_RIGHT + '</a>' +
            '<a class="btn btn-secondary" href="index.html#products">返回全部产品</a>' +
          '</div>' +
        '</div>' +
        '<div class="changelog-hero-stats">' +
          '<div class="changelog-stat"><span>已发布版本</span><b>' + escapeHtml(formatCount(releases.length)) + '</b><small>个</small></div>' +
          '<div class="changelog-stat"><span>最新版本</span><b class="is-tag">' + escapeHtml(latestTag) + '</b><small>' + escapeHtml(latestDate) + '</small></div>' +
        '</div>' +
      '</section>' +
      '<section class="changelog-list-section" aria-labelledby="changelogListTitle">' +
        '<div class="feature-detail-head">' +
          '<div><p class="section-kicker">VERSION ARCHIVE · 版本档案</p><h2 id="changelogListTitle">全部版本记录</h2></div>' +
          '<span class="feature-detail-count">' + releases.length + ' 个版本 · 点击版本可展开更新说明</span>' +
        '</div>' +
        '<div class="release-list" id="releaseList">' + items + '</div>' +
      '</section>'

    if (crumbEl) crumbEl.textContent = latestProduct.name + ' · 更新日志'
    document.title = '更新日志 · ' + latestProduct.name + ' · Dawnstack 产品中心'
    var description = document.querySelector('meta[name="description"]')
    if (description) description.setAttribute('content', latestProduct.name + ' 更新日志：查看历次正式版本、安装包、校验文件与更新说明。')
    setView('content')
    window.scrollTo(0, 0)
  }

  function fetchReleases(productId) {
    var apiUrl = productId === 'codeguard' ? RELEASES_API + '?product=codeguard' : RELEASES_API
    return fetch(apiUrl, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin'
    }).then(function (res) {
      if (res.status === 401) {
        var authError = new Error('AUTH_REQUIRED')
        authError.code = 401
        throw authError
      }
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    }).then(function (data) {
      if (!data || !Array.isArray(data.releases)) throw new Error('Invalid releases')
      return data.releases
    })
  }

  function fetchStats() {
    return fetch(STATS_API, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin'
    }).then(function (res) {
      if (!res.ok) return null
      return res.json()
    }).catch(function () { return null })
  }

  function load() {
    setView('loading')
    fetch(CATALOG_API, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin'
    }).then(function (res) {
      if (res.status === 401) {
        var authError = new Error('AUTH_REQUIRED')
        authError.code = 401
        throw authError
      }
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    }).then(function (catalog) {
      if (!catalog || catalog.ok === false || !Array.isArray(catalog.products)) throw new Error('Invalid product catalog')
      catalogProducts = catalog.products
      var latestProduct = null
      if (productParam) {
        // add by ydlixd 20261222：指定产品（例如 codeguard）的更新日志；产品下架 / 删除时不可查看
        for (var i = 0; i < catalog.products.length; i += 1) {
          if (catalog.products[i] && catalog.products[i].id === productParam) {
            latestProduct = catalog.products[i]
            break
          }
        }
        if (!latestProduct) {
          showState({
            title: '该产品暂未上架',
            copy: '产品可能已下架或已从产品目录移除，返回产品中心查看当前在售产品。'
          })
          return
        }
      } else {
        for (var j = 0; j < catalog.products.length; j += 1) {
          if (catalog.products[j] && catalog.products[j].versionSource === 'latest') {
            latestProduct = catalog.products[j]
            break
          }
        }
      }
      if (!latestProduct) {
        showState({
          title: '更新日志暂未开放',
          copy: 'Dawnstack 当前未上架或已从产品目录移除，恢复上架后可再次查看版本记录。'
        })
        return
      }
      return Promise.all([fetchReleases(latestProduct.id), fetchStats()]).then(function (results) {
        releases = results[0]
        stats = results[1]
        renderChangelog(latestProduct)
      })
    }).catch(function (err) {
      if (err && err.code === 401) {
        showState({
          title: '登录后查看更新日志',
          copy: '更新日志仅对已注册并登录的用户开放。登录成功后会自动返回当前页面。',
          login: true
        })
        return
      }
      showState({
        title: '更新日志暂时无法加载',
        copy: '网络或服务暂时开小差了，请稍后重试。',
        retry: true,
        alert: true
      })
    })
  }

  load()
})()
