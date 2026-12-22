(function () {
  'use strict'

  // 官方 Cloudflare 站点与本地 wrangler 预览使用同源 API；旧 GitHub Pages 镜像也指向官方接口，不再直连 GitHub。
  var SITE = /(^|\.)xustack-download\.pages\.dev$/i.test(location.hostname) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
    ? location.origin
    : 'https://xustack-download.pages.dev'
  var API = SITE + '/api/latest'
  var DOWNLOAD_STATS_API = SITE + '/api/download-stats'
  // 产品目录来自服务端 D1：Release Console「产品维护」节点的新增 / 上下架 / 删除会立即反映到门户。
  var CATALOG_URL = SITE + '/api/catalog'
  var ACCENTS = ['indigo', 'coral', 'teal', 'amber', 'plum']

  var state = {
    catalog: null,
    catalogError: false,
    release: null,
    latestLoaded: false,
    latestError: false,
    stats: null,
    statsLoaded: false,
    statsFingerprint: '',
    messages: [],
    publicMessages: [],
    messagesLoaded: false,
    messagesLoading: false,
    messagesError: false,
    category: 'all',
    query: '',
    sort: 'recommended'
  }

  var currentUser = null
  var authMode = 'login'
  var pendingDownload = ''
  var authBusy = false
  var passwordSubmitting = false
  var passwordChanged = false
  var siteDataLoaded = false
  var statsLoading = false
  var messageSubmitting = false
  var lastFocusedElement = null
  var detectedOS = detectOS()

  var pageContentEl = document.getElementById('pageContent')
  var lockedViewEl = document.getElementById('lockedView')
  var productGridEl = document.getElementById('productGrid')
  var productSearchEl = document.getElementById('productSearch')
  var searchClearEl = document.getElementById('searchClear')
  var categoryFiltersEl = document.getElementById('categoryFilters')
  var sortSelectEl = document.getElementById('sortSelect')
  var resultSummaryEl = document.getElementById('resultSummary')
  var heroStageEl = document.getElementById('heroStage')
  var manualSectionEl = document.getElementById('manual')
  var manualContentEl = document.getElementById('manualContent')
  var messageFormEl = document.getElementById('messageForm')
  var messageContentEl = document.getElementById('messageContent')
  var messageCounterEl = document.getElementById('messageCounter')
  var messageErrorEl = document.getElementById('messageError')
  var messageSuccessEl = document.getElementById('messageSuccess')
  var messageSubmitEl = document.getElementById('messageSubmit')
  var messageSubmitHtml = messageSubmitEl ? messageSubmitEl.innerHTML : ''
  var messageListEl = document.getElementById('messageList')
  var messageSummaryEl = document.getElementById('messageSummary')
  var publicMessagesEl = document.getElementById('publicMessages')
  var publicListEl = document.getElementById('publicList')
  var publicCountEl = document.getElementById('publicCount')
  var communityQrEl = document.getElementById('communityQr')
  var authBackdropEl = document.getElementById('authBackdrop')
  var authDialogEl = authBackdropEl.querySelector('.auth-dialog')
  var authErrorEl = document.getElementById('authError')
  var passwordBackdropEl = document.getElementById('passwordBackdrop')
  var passwordDialogEl = passwordBackdropEl ? passwordBackdropEl.querySelector('.password-dialog') : null
  var yearEl = document.getElementById('year')
  if (yearEl) yearEl.textContent = new Date().getFullYear()

  // ------------------------------------------------------------------------
  // Inline icon set. Unknown catalog icon keys gracefully fall back to a box.
  // ------------------------------------------------------------------------

  var ICON_DOWNLOAD =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v11.2m0 0 4.1-4.1M12 14.7 7.9 10.6M5 16.5v2.2A2.3 2.3 0 0 0 7.3 21h9.4a2.3 2.3 0 0 0 2.3-2.3v-2.2"/></svg>'
  var ICON_SMALL_DOWNLOAD =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v11.2m0 0 4.1-4.1M12 14.7 7.9 10.6M5 18.5h14"/></svg>'
  var ICON_ARROW_UP_RIGHT =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>'
  var ICON_FILE =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h6.5L18 8v12.5H7V3.5Z"/><path d="M13.5 3.5V8H18M9.8 12.2h5.4M9.8 15.6h5.4"/></svg>'
  var ICON_EXTERNAL =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>'

  var PRODUCT_ICONS = {
    dawnstack:
      '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none"><path d="M7 8.2h8.2a7.6 7.6 0 0 1 0 15.2H7V8.2Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M11.2 13h3.9a3 3 0 0 1 0 6h-3.9v-6Z" fill="currentColor"/><circle cx="24.8" cy="10.2" r="2.1" fill="currentColor" opacity=".7"/></svg>',
    codeguard:
      '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4.2 25.6 7.8v7.3c0 6.1-4.1 10.4-9.6 12.3-5.5-1.9-9.6-6.2-9.6-12.3V7.8L16 4.2Z"/><path d="m12.2 13.2-2.5 2.5 2.5 2.5M19.8 13.2l2.5 2.5-2.5 2.5M17.4 11.5l-2.8 8"/></svg>',
    box:
      '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4.5 26 10v12l-10 5.5L6 22V10l10-5.5Z"/><path d="m6 10 10 5.5L26 10M16 15.5v12"/><path d="m11 7.3 10 5.5"/></svg>',
    spark:
      '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M16 3.8c.8 7.2 4.2 10.6 11.4 11.4-7.2.8-10.6 4.2-11.4 11.4C15.2 19.4 11.8 16 4.6 15.2 11.8 14.4 15.2 11 16 3.8Z"/><path d="M25.5 22.3c.3 2.4 1.4 3.5 3.8 3.8-2.4.3-3.5 1.4-3.8 3.8-.3-2.4-1.4-3.5-3.8-3.8 2.4-.3 3.5-1.4 3.8-3.8Z" fill="currentColor" stroke="none"/></svg>',
    terminal:
      '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="6" width="23" height="20" rx="4"/><path d="m10 13 3.2 3.2L10 19.4M16.5 19.5h5"/></svg>',
    cloud:
      '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.2 24.5h14.1a4.9 4.9 0 0 0 .8-9.7 8.1 8.1 0 0 0-15.6-1.1 5.5 5.5 0 0 0 .7 10.8Z"/><path d="M16 12.5v8m0 0 3-3m-3 3-3-3"/></svg>',
    mobile:
      '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="3.8" width="15" height="24.4" rx="3.2"/><path d="M14 24.2h4"/></svg>'
  }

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

  function iconSvg(key) {
    return PRODUCT_ICONS[key] || PRODUCT_ICONS.box
  }

  function osIcon(os) {
    return OS_ICONS[os] || OS_ICONS.generic
  }

  // ------------------------------------------------------------------------
  // Small utilities
  // ------------------------------------------------------------------------

  function detectOS() {
    var ua = navigator.userAgent || ''
    if (/Windows NT|Win64|Win32/i.test(ua)) return 'windows'
    if (/Mac OS X|Macintosh/i.test(ua)) return 'macos'
    if (/Linux|X11/i.test(ua)) return 'linux'
    return ''
  }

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

  function formatDateTime(value) {
    if (!value) return ''
    var d = new Date(value)
    if (isNaN(d.getTime())) return ''
    // 与 Release Console 一致：固定按北京时间（UTC+8）展示。
    var bj = new Date(d.getTime() + 8 * 60 * 60 * 1000)
    var p = function (n) { return String(n).padStart(2, '0') }
    return bj.getUTCFullYear() + '-' + p(bj.getUTCMonth() + 1) + '-' + p(bj.getUTCDate()) + ' ' + p(bj.getUTCHours()) + ':' + p(bj.getUTCMinutes())
  }

  function formatCount(value) {
    var n = Math.max(0, Number(value) || 0)
    return n.toLocaleString('zh-CN')
  }

  function accentName(value) {
    return ACCENTS.indexOf(value) >= 0 ? value : 'indigo'
  }

  function normalizeText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().toLowerCase()
  }

  function matchesAny(name, patterns) {
    var text = String(name || '')
    if (!text || !Array.isArray(patterns)) return false
    for (var i = 0; i < patterns.length; i += 1) {
      try {
        if (new RegExp(String(patterns[i]), 'i').test(text)) return true
      } catch (e) {
        // Ignore one malformed pattern in the catalog rather than breaking every card.
      }
    }
    return false
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }

  function productPatterns(product) {
    if (Array.isArray(product.downloadMatch) && product.downloadMatch.length > 0) return product.downloadMatch
    var patterns = []
    ;(product.channels || []).forEach(function (channel) {
      ;(channel.patterns || []).forEach(function (pattern) { patterns.push(pattern) })
      if (channel.asset && channel.asset.name) patterns.push('^' + escapeRegExp(channel.asset.name) + '$')
    })
    return patterns
  }

  function productTotal(product) {
    if (!state.stats || !state.stats.available || !Array.isArray(state.stats.assets)) return null
    var patterns = productPatterns(product)
    var total = 0
    state.stats.assets.forEach(function (item) {
      if (item && matchesAny(item.name, patterns)) total += Math.max(0, Number(item.downloads) || 0)
    })
    return total
  }

  function allProducts() {
    return state.catalog && Array.isArray(state.catalog.products)
      ? state.catalog.products.filter(function (product) { return product && product.status !== 'inactive' })
      : []
  }

  function hasLatestProduct() {
    return allProducts().some(function (product) { return product.versionSource === 'latest' })
  }

  function recommendedSort(a, b) {
    var featuredA = a.featured ? 0 : 1
    var featuredB = b.featured ? 0 : 1
    if (featuredA !== featuredB) return featuredA - featuredB
    var orderA = a.order == null ? 1000 : Number(a.order) || 0
    var orderB = b.order == null ? 1000 : Number(b.order) || 0
    return orderA - orderB
  }

  function productTimestamp(product) {
    if (product.versionSource === 'latest' && state.release && state.release.publishedAt) {
      var latest = Date.parse(state.release.publishedAt)
      if (!isNaN(latest)) return latest
    }
    var value = Date.parse(product.publishedAt || '')
    return isNaN(value) ? 0 : value
  }

  function activeFilter() {
    return state.category !== 'all' || normalizeText(state.query) !== ''
  }

  function getVisibleProducts() {
    var products = allProducts()
    var category = state.category
    var query = normalizeText(state.query)
    if (category !== 'all') {
      products = products.filter(function (product) { return product.category === category })
    }
    if (query) {
      products = products.filter(function (product) {
        var haystack = normalizeText([
          product.name,
          product.tagline,
          product.categoryLabel,
          product.description,
          product.badge
        ].join(' '))
        return haystack.indexOf(query) >= 0
      })
    }
    products.sort(function (a, b) {
      if (state.sort === 'downloads') {
        var totalA = productTotal(a)
        var totalB = productTotal(b)
        var diff = (totalB == null ? -1 : totalB) - (totalA == null ? -1 : totalA)
        if (diff !== 0) return diff
        return recommendedSort(a, b)
      }
      if (state.sort === 'latest') {
        var dateDiff = productTimestamp(b) - productTimestamp(a)
        if (dateDiff !== 0) return dateDiff
        return recommendedSort(a, b)
      }
      if (state.sort === 'name') {
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN')
      }
      return recommendedSort(a, b)
    })
    return products
  }

  // ------------------------------------------------------------------------
  // Hero visual + stats
  // ------------------------------------------------------------------------

  function renderHeroStage() {
    if (!heroStageEl) return
    var products = allProducts().sort(recommendedSort)
    if (!products.length) {
      heroStageEl.innerHTML =
        '<div class="catalog-state" style="min-height:360px;border:0;background:transparent">' +
          '<div class="catalog-state-icon"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3.5c.6 5.4 3.1 7.9 8.5 8.5-5.4.6-7.9 3.1-8.5 8.5-.6-5.4-3.1-7.9-8.5-8.5 5.4-.6 7.9-3.1 8.5-8.5Z"/></svg></div>' +
          '<b>' + (state.catalogError ? '产品画册正在整理' : '正在布置产品橱窗…') + '</b>' +
          '<p>' + (state.catalogError ? '稍后刷新页面即可重新查看。' : '产品目录加载后，这里会自动展示主推产品。') + '</p>' +
        '</div>'
      return
    }
    var front = products.filter(function (product) { return product.featured })[0] || products[0]
    var back = products.filter(function (product) { return product.id !== front.id })[0] || null

    function platformChips(product) {
      return (product.channels || []).slice(0, 3).map(function (channel) {
        return '<span>' + escapeHtml(channel.name || channel.id || '') + '</span>'
      }).join('')
    }

    var frontNo = String(state.catalog.products.indexOf(front) + 1).padStart(2, '0')
    var backNo = back ? String(state.catalog.products.indexOf(back) + 1).padStart(2, '0') : ''
    var backHtml = ''
    if (back) {
      backHtml =
        '<div class="stage-card stage-card--back accent-' + accentName(back.accent) + '">' +
          '<div class="stage-eyebrow">' + backNo + ' / ' + escapeHtml(back.categoryLabel || '软件产品') + '</div>' +
          '<div class="stage-back-row"><span class="stage-back-icon">' + iconSvg(back.icon) + '</span><strong>' + escapeHtml(back.name) + '</strong></div>' +
          '<span class="stage-back-tagline">' + escapeHtml(back.tagline || '') + '</span>' +
        '</div>'
    }

    var frontHtml =
      '<div class="stage-card stage-card--front accent-' + accentName(front.accent) + '">' +
        '<div class="stage-card-top">' +
          '<span>' + frontNo + ' / ' + escapeHtml(front.categoryLabel || '软件产品') + '</span>' +
          '<span class="stage-status"><i></i>' + escapeHtml(front.badge || '正式上架') + '</span>' +
        '</div>' +
        '<div class="stage-logo">' + iconSvg(front.icon) + '</div>' +
        '<h3>' + escapeHtml(front.name) + '</h3>' +
        '<p>' + escapeHtml(front.tagline || '') + '</p>' +
        '<div class="stage-platforms">' + platformChips(front) + '</div>' +
        '<div class="stage-card-foot"><span>DAWNSTACK PRODUCT CENTER</span>' + ICON_ARROW_UP_RIGHT + '</div>' +
      '</div>'

    heroStageEl.innerHTML =
      '<div class="hero-stage-sun"></div>' +
      '<div class="hero-stage-ring"></div>' +
      '<div class="hero-stage-dots"></div>' +
      '<svg class="hero-stage-spark" viewBox="0 0 42 42" aria-hidden="true" fill="currentColor"><path d="M21 1.5c1.5 10.8 8.2 17.5 19 19-10.8 1.5-17.5 8.2-19 19-1.5-10.8-8.2-17.5-19-19 10.8-1.5 17.5-8.2 19-19Z"/></svg>' +
      backHtml + frontHtml +
      '<div class="stage-stamp"><div><span>官方直链</span><strong>持续上新</strong></div></div>'
  }

  function updateHeroStats() {
    var products = allProducts()
    var categories = {}
    var productStat = document.getElementById('statProducts')
    var categoryStat = document.getElementById('statCategories')
    var totalStat = document.getElementById('downloadTotal')
    if (productStat) productStat.textContent = state.catalog ? String(products.length) : '—'
    if (categoryStat) {
      products.forEach(function (product) { if (product.category) categories[product.category] = true })
      categoryStat.textContent = state.catalog ? String(Object.keys(categories).length) : '—'
    }
    if (totalStat) {
      if (state.stats && state.stats.available) {
        totalStat.textContent = formatCount(state.stats.total)
        totalStat.title = '官方下载站累计完整安装包下载次数'
      } else {
        totalStat.textContent = '—'
        totalStat.title = state.statsLoaded ? '下载统计暂不可用' : '正在读取下载统计'
      }
    }
  }

  // 微信群二维码有有效期：到期后在页面上明确提示，避免用户扫描失效的群码。
  function updateCommunityQrState() {
    if (!communityQrEl) return
    var expiresAt = Date.parse(communityQrEl.getAttribute('data-expires') || '')
    communityQrEl.classList.toggle('is-expired', !isNaN(expiresAt) && Date.now() > expiresAt)
  }

  // ------------------------------------------------------------------------
  // Catalog: filters, cards, and catalog-driven manual section
  // ------------------------------------------------------------------------

  function renderCategoryFilters() {
    if (!categoryFiltersEl) return
    if (!state.catalog) {
      categoryFiltersEl.innerHTML = ''
      return
    }
    var categories = Array.isArray(state.catalog.categories) ? state.catalog.categories.slice() : []
    if (!categories.length) {
      var seen = {}
      ;(state.catalog.products || []).forEach(function (product) {
        if (product.category && !seen[product.category]) {
          seen[product.category] = true
          categories.push({ id: product.category, label: product.categoryLabel || product.category })
        }
      })
      categories.unshift({ id: 'all', label: '全部产品' })
    }
    var products = allProducts()
    categories = categories.filter(function (category) {
      if (!category || !category.id) return false
      if (category.id === 'all') return true
      return products.some(function (product) { return product.category === category.id })
    })
    if (!categories.some(function (category) { return category.id === 'all' })) {
      categories.unshift({ id: 'all', label: '全部产品' })
    }
    if (!categories.some(function (category) { return category.id === state.category })) state.category = 'all'
    categoryFiltersEl.innerHTML = categories.map(function (category) {
      var active = category.id === state.category
      return '<button type="button" class="filter-tab' + (active ? ' is-active' : '') + '" data-category="' +
        escapeHtml(category.id) + '" aria-pressed="' + String(active) + '">' + escapeHtml(category.label || category.id) + '</button>'
    }).join('')
  }

  function productCardHtml(product, indexInResults) {
    var accent = accentName(product.accent)
    var catalogIndex = state.catalog.products.indexOf(product)
    var no = String(catalogIndex + 1).padStart(2, '0')
    var channels = Array.isArray(product.channels) ? product.channels : []
    var cardId = product.id === 'codeguard' ? 'codeguard' : 'product-' + product.id
    var links = []
    if (product.features && Array.isArray(product.features.items) && product.features.items.length) {
      links.push('<a class="product-link" href="features.html?product=' + encodeURIComponent(product.id) + '">功能简介' + ICON_ARROW_UP_RIGHT + '</a>')
    }
    if (product.manual && (product.manual.online || product.manual.pdf)) {
      var manualHref = product.manual.online || product.manual.pdf
      var manualAttrs = product.manual.online ? '' : ' target="_blank" rel="noopener" title="查看 PDF 格式使用手册"'
      links.push('<a class="product-link" href="' + escapeHtml(manualHref) + '"' + manualAttrs + '>使用手册' + ICON_ARROW_UP_RIGHT + '</a>')
    }
    if (product.versionSource === 'latest') {
      links.push('<a class="product-link" href="changelog.html">版本记录' + ICON_ARROW_UP_RIGHT + '</a>')
    } else if (product.id === 'codeguard') {
      // add by ydlixd 20261222：码盾 CodeGuard 的更新日志（共用门户独立页面，按产品参数展示）
      links.push('<a class="product-link" href="changelog.html?product=codeguard">版本记录' + ICON_ARROW_UP_RIGHT + '</a>')
    }
    if (!links.length) {
      links.push('<a class="product-link" href="#trust">下载保障' + ICON_ARROW_UP_RIGHT + '</a>')
    }

    var total = productTotal(product)
    var totalText = !state.statsLoaded ? '…' : total == null ? '—' : formatCount(total)
    var totalTitle = total == null && state.statsLoaded ? '下载统计暂不可用' : '该产品通过官方下载站的累计完整下载次数'

    var tipHtml = ''
    if (product.installTip && Array.isArray(product.installTip.steps) && product.installTip.steps.length) {
      tipHtml =
        '<div class="install-tip">' +
          '<div class="install-tip-title">' + ICON_FILE + escapeHtml(product.installTip.title || '安装提示') + '</div>' +
          '<ol>' + product.installTip.steps.map(function (step) { return '<li>' + escapeHtml(step) + '</li>' }).join('') + '</ol>' +
        '</div>'
    }

    return (
      '<article class="product-card accent-' + accent + '" id="' + escapeHtml(cardId) + '" data-product="' + escapeHtml(product.id) + '" style="--delay:' + Math.min(indexInResults, 5) * 65 + 'ms">' +
        '<div class="product-card-top">' +
          '<span class="product-icon">' + iconSvg(product.icon) + '</span>' +
          '<div class="product-card-meta">' +
            '<span class="product-category">' + escapeHtml(product.categoryLabel || '软件产品') + '</span>' +
            '<span class="product-no" aria-hidden="true">' + no + '</span>' +
          '</div>' +
        '</div>' +
        '<h3>' + escapeHtml(product.name) + '</h3>' +
        '<p class="product-tagline">' + escapeHtml(product.tagline || '') + (product.badge ? ' · ' + escapeHtml(product.badge) : '') + '</p>' +
        '<p class="product-desc">' + escapeHtml(product.description || '') + '</p>' +
        productReleaseHtml(product) +
        '<div class="channel-list">' + channels.map(function (channel) { return channelHtml(product, channel) }).join('') + '</div>' +
        tipHtml +
        '<div class="product-footer">' +
          '<div class="product-total" data-product-count="' + escapeHtml(product.id) + '" title="' + escapeHtml(totalTitle) + '">' +
            ICON_SMALL_DOWNLOAD + '<span>累计下载</span><b>' + escapeHtml(totalText) + '</b><small>次</small>' +
          '</div>' +
          '<div class="product-links">' + links.join('') + '</div>' +
        '</div>' +
      '</article>'
    )
  }

  function productReleaseHtml(product) {
    if (product.versionSource === 'fixed') {
      return '<div class="product-release">' +
        '<span class="release-version"><i></i>当前版本 <b>' + escapeHtml(product.version || '已发布') + '</b></span>' +
        (product.publishedAt ? '<span class="release-date">' + escapeHtml(formatDate(product.publishedAt)) + ' 发布</span>' : '') +
      '</div>'
    }
    if (!state.latestLoaded) {
      return '<div class="product-release"><span class="release-version is-muted"><i></i>正在同步最新版本…</span></div>'
    }
    if (state.latestError || !state.release) {
      return '<div class="product-release"><span class="release-version is-warn"><i></i>版本信息暂时不可用</span><span class="release-date">请稍后刷新重试</span></div>'
    }
    var version = String(state.release.tag || '').replace(/^v/i, '')
    var published = formatDate(state.release.publishedAt)
    return '<div class="product-release">' +
      '<span class="release-version"><i></i>最新版本 <b>v' + escapeHtml(version) + '</b></span>' +
      (published ? '<span class="release-date">' + escapeHtml(published) + ' 发布</span>' : '') +
    '</div>'
  }

  function resolveChannel(product, channel) {
    if (product.comingSoon || channel.comingSoon) {
      return { available: false, note: channel.note || product.comingSoonNote || '即将上架，敬请期待' }
    }
    if (channel.asset && channel.asset.name) {
      var asset = channel.asset
      var tag = asset.tag || 'latest'
      var download = channel.download || ('/dl/' + encodeURIComponent(tag) + '/' + encodeURIComponent(asset.name))
      return {
        available: true,
        download: download,
        fileName: asset.name,
        sizeLabel: channel.sizeLabel || formatSize(asset.size)
      }
    }
    if (state.latestLoaded && state.release && Array.isArray(state.release.assets)) {
      var matched = state.release.assets.filter(function (asset) { return asset && matchesAny(asset.name, channel.patterns) })[0]
      if (matched) {
        return {
          available: true,
          download: matched.download || ('/dl/' + encodeURIComponent(state.release.tag) + '/' + encodeURIComponent(matched.name)),
          fileName: matched.name,
          sizeLabel: formatSize(matched.size)
        }
      }
      return { available: false }
    }
    if (state.latestLoaded && state.latestError) return { available: false, error: true }
    return { available: false, loading: true }
  }

  function channelHtml(product, channel) {
    var accent = accentName(product.accent)
    var resolved = resolveChannel(product, channel)
    var detected = !!channel.os && channel.os === detectedOS
    var classes = 'channel' + (detected ? ' is-detected' : '') + (resolved.available ? ' is-available' : ' is-unavailable')
    var anchor = channel.anchor ? ' id="' + escapeHtml(channel.anchor) + '"' : ''
    var os = channel.os || channel.id || ''
    var linkId = channel.linkId ? ' id="' + escapeHtml(channel.linkId) + '"' : ''
    var requirement = escapeHtml(channel.detail || '')
    var detectedTag = detected ? '<span class="detected-tag">当前设备</span>' : ''
    var detailText = requirement
    var fileText = ''

    if (resolved.available) {
      var parts = []
      if (channel.detail) parts.push(channel.detail)
      if (resolved.sizeLabel) parts.push(resolved.sizeLabel)
      detailText = escapeHtml(parts.join(' · '))
      fileText = '<span class="channel-file" title="' + escapeHtml(resolved.fileName) + '">' + escapeHtml(resolved.fileName) + '</span>'
    } else {
      var note = channel.note || (resolved.loading ? '正在读取安装包信息…' : resolved.error ? '版本信息暂时不可用，请稍后刷新' : '当前版本暂未提供该平台安装包')
      fileText = '<span class="channel-file">' + escapeHtml(note) + '</span>'
    }

    var action = ''
    if (resolved.available) {
      var btnLabel = channel.buttonLabel || ('下载 ' + (channel.name || '安装包'))
      action = '<a class="download-button"' + linkId + ' href="' + escapeHtml(SITE + resolved.download) + '" target="_blank" rel="noopener" ' +
        'aria-label="' + escapeHtml(btnLabel + '：' + resolved.fileName) + '" data-download-product="' + escapeHtml(product.id) + '" data-download-channel="' + escapeHtml(channel.id || '') + '">' +
        escapeHtml(btnLabel) + ICON_DOWNLOAD + '</a>'
    } else {
      action = '<span class="download-button is-unavailable" aria-disabled="true">' + (resolved.loading ? '读取中…' : '暂未提供') + '</span>'
    }

    return '<div class="' + classes + ' accent-' + accent + '"' + anchor + ' role="listitem">' +
      '<span class="channel-icon">' + osIcon(os) + '</span>' +
      '<div class="channel-copy">' +
        '<div class="channel-title"><span>' + escapeHtml(channel.name || '安装包') + '</span>' + detectedTag + '</div>' +
        '<span class="channel-detail">' + detailText + '</span>' +
        fileText +
      '</div>' +
      action +
    '</div>'
  }

  function catalogStateHtml(icon, title, copy, actionLabel, actionName) {
    return '<div class="catalog-state">' +
      '<div class="catalog-state-icon">' + icon + '</div>' +
      '<b>' + escapeHtml(title) + '</b>' +
      '<p>' + escapeHtml(copy) + '</p>' +
      (actionLabel ? '<button type="button" class="btn btn-secondary" data-action="' + escapeHtml(actionName) + '">' + escapeHtml(actionLabel) + '</button>' : '') +
    '</div>'
  }

  var STATE_ICON_SEARCH =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10.8" cy="10.8" r="6.6"/><path d="m16 16 4.2 4.2"/></svg>'
  var STATE_ICON_EMPTY =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 8.5 12 4l7.5 4.5v7L12 20l-7.5-4.5v-7Z"/><path d="m4.5 8.5 7.5 4.5 7.5-4.5M12 13v7"/></svg>'
  var STATE_ICON_ALERT =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.2M12 16.3h.01"/></svg>'

  function renderProducts() {
    if (!productGridEl) return
    if (!state.catalog) {
      productGridEl.setAttribute('aria-busy', 'true')
      if (state.catalogError) {
        productGridEl.innerHTML = catalogStateHtml(STATE_ICON_ALERT, '产品目录暂时不可用', '网络或服务暂时开小差了，请稍后重试。', '重新加载目录', 'retry-catalog')
        resultSummaryEl.textContent = '未能读取产品目录'
      } else {
        productGridEl.innerHTML = catalogStateHtml(STATE_ICON_EMPTY, '正在上架产品…', '正在从产品目录同步本页内容。', '', '')
        resultSummaryEl.textContent = '正在读取产品目录…'
      }
      return
    }

    var products = getVisibleProducts()
    var filtering = activeFilter()
    if (!state.catalog.products || state.catalog.products.length === 0) {
      productGridEl.innerHTML = catalogStateHtml(STATE_ICON_EMPTY, '首批产品正在准备中', '产品上架后会第一时间出现在这里。', '', '')
      resultSummaryEl.textContent = '暂无在架产品'
      return
    }
    if (!products.length) {
      productGridEl.innerHTML = catalogStateHtml(STATE_ICON_SEARCH, '没有找到匹配的产品', '试试更短的关键词，或者切换到「全部产品」查看完整目录。', '清除筛选条件', 'clear-filters')
      resultSummaryEl.innerHTML = '找到 <b>0</b> 款产品'
      return
    }

    productGridEl.innerHTML = products.map(function (product, index) { return productCardHtml(product, index) }).join('')
    productGridEl.setAttribute('aria-busy', 'false')
    if (filtering) {
      resultSummaryEl.innerHTML = '找到 <b>' + products.length + '</b> 款产品'
    } else {
      resultSummaryEl.innerHTML = '共 <b>' + products.length + '</b> 款在架产品'
    }
  }

  function renderManual() {
    if (!manualSectionEl || !manualContentEl) return
    var products = allProducts()
    var manualProducts = products.filter(function (item) {
      return item.manual && (item.manual.pdf || item.manual.online)
    })
    if (!manualProducts.length) {
      manualSectionEl.classList.add('hidden')
      manualContentEl.innerHTML = ''
      return
    }
    manualSectionEl.classList.remove('hidden')
    manualContentEl.innerHTML = manualProducts.map(function (product) {
      var manual = product.manual
      var theme = accentName(manual.theme || product.accent) === 'coral' ? ' manual-card--coral' : ''
      var coverSeries = manual.coverSeries || 'DAWNSTACK LIBRARY'
      var coverName = manual.coverName || product.name
      var coverTitle = manual.coverTitle || '用户操作手册'
      var kicker = 'USER MANUAL'
      if (manual.version) kicker += ' · ' + manual.version
      if (manual.pages) kicker += ' · ' + manual.pages + ' PAGES'
      var actions = ''
      if (manual.pdf) {
        actions += '<a class="btn ' + (theme ? 'btn-coral' : 'btn-indigo') + '" href="' + escapeHtml(manual.pdf) + '" download>' +
          ICON_SMALL_DOWNLOAD + '下载手册 PDF</a>'
      }
      if (manual.online) {
        actions += '<a class="btn btn-light" href="' + escapeHtml(manual.online) + '">在线阅读' + ICON_EXTERNAL + '</a>'
      } else if (manual.pdf) {
        actions += '<a class="btn btn-light" href="' + escapeHtml(manual.pdf) + '" target="_blank" rel="noopener">在线预览' + ICON_EXTERNAL + '</a>'
      }
      return '<article class="manual-card' + theme + '">' +
        '<div class="manual-cover" aria-hidden="true">' +
          '<span class="manual-cover-series">' + escapeHtml(coverSeries) + '</span>' +
          '<span class="manual-cover-sun"></span>' +
          '<strong>' + escapeHtml(coverName) + '</strong>' +
          '<span class="manual-cover-title">' + escapeHtml(coverTitle) + '</span>' +
          '<span class="manual-cover-lines"><i></i><i></i><i></i></span>' +
          '<span class="manual-cover-version">' + escapeHtml(manual.version || '') + ' · 2026</span>' +
        '</div>' +
        '<div class="manual-copy">' +
          '<p class="section-kicker">' + escapeHtml(kicker) + '</p>' +
          '<h3>' + escapeHtml(manual.title || (product.name + ' 用户操作手册')) + '</h3>' +
          '<p>' + escapeHtml(manual.description || '') + '</p>' +
        '</div>' +
        '<div class="manual-actions">' + actions + '</div>' +
      '</article>'
    }).join('')
  }

  // ------------------------------------------------------------------------
  // Release history
  // ------------------------------------------------------------------------

  function guessOS(name) {
    var value = String(name || '')
    if (/windows/i.test(value)) return 'windows'
    if (/macos|darwin/i.test(value)) return 'macos'
    if (/linux/i.test(value)) return 'linux'
    return 'generic'
  }

  function assetPlatformLabel(name) {
    var value = String(name || '')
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
    if (!state.stats || !state.stats.available || !Array.isArray(state.stats.assets)) return null
    var total = 0
    ;(item.assets || []).forEach(function (asset) {
      state.stats.assets.forEach(function (row) {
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

  // ------------------------------------------------------------------------
  // Message board: public team posts + private feedback with official replies
  // ------------------------------------------------------------------------

  var ICON_MESSAGE_PUBLIC =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5a7.6 7.6 0 0 1-8 7.7 8.6 8.6 0 0 1-3.2-.7L4 20l1.2-3.8A7.5 7.5 0 0 1 4 11.5a7.6 7.6 0 0 1 8-7.7 7.6 7.6 0 0 1 8 7.7Z"/><path d="M8.6 11.5h.01M12 11.5h.01M15.4 11.5h.01" stroke-width="2.2"/></svg>'
  var ICON_MESSAGE_REPLY =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 8 4 13l5 5M4 13h9.5a5.5 5.5 0 0 1 5.5 5.5V20"/></svg>'
  var ICON_MESSAGE_WAIT =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3 1.8"/></svg>'
  var ICON_MESSAGE_EMPTY =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5a7.6 7.6 0 0 1-8 7.7 8.6 8.6 0 0 1-3.2-.7L4 20l1.2-3.8A7.5 7.5 0 0 1 4 11.5a7.6 7.6 0 0 1 8-7.7 7.6 7.6 0 0 1 8 7.7Z"/><path d="M8.5 11.5h7"/></svg>'

  function renderPublicMessages() {
    if (!publicMessagesEl || !publicListEl) return
    var items = Array.isArray(state.publicMessages) ? state.publicMessages : []
    if (!state.messagesLoaded || items.length === 0) {
      publicMessagesEl.classList.add('hidden')
      publicListEl.innerHTML = ''
      return
    }
    publicMessagesEl.classList.remove('hidden')
    if (publicCountEl) publicCountEl.textContent = formatCount(items.length) + ' 条公开留言'
    publicListEl.innerHTML = items.map(function (item) {
      return '<article class="public-message">' +
        '<span class="public-message-icon" aria-hidden="true">' + ICON_MESSAGE_PUBLIC + '</span>' +
        '<div class="public-message-body">' +
          '<p class="public-message-content">' + escapeHtml(item.content || '') + '</p>' +
          '<div class="public-message-meta"><b>Dawnstack 产品团队</b><span>·</span><time datetime="' + escapeHtml(item.createdAt || '') + '">' +
            escapeHtml(formatDateTime(item.createdAt)) + '</time></div>' +
        '</div>' +
      '</article>'
    }).join('')
  }

  function messageItemHtml(item) {
    var replied = !!(item && item.reply && item.reply.content)
    var created = formatDateTime(item && item.createdAt)
    var replyHtml = ''
    if (replied) {
      replyHtml =
        '<div class="message-reply">' +
          '<div class="message-reply-head">' + ICON_MESSAGE_REPLY + '<span>官方回复</span>' +
            '<time datetime="' + escapeHtml(item.reply.repliedAt || '') + '">' + escapeHtml(formatDateTime(item.reply.repliedAt)) + '</time>' +
          '</div>' +
          '<p class="message-reply-content">' + escapeHtml(item.reply.content) + '</p>' +
          '<span class="message-reply-author">' + escapeHtml(item.reply.repliedBy || 'Dawnstack 产品团队') + '</span>' +
        '</div>'
    } else {
      replyHtml = '<p class="message-waiting">' + ICON_MESSAGE_WAIT + '<span>已收到你的留言，团队回复后会显示在这里。</span></p>'
    }
    return '<article class="message-item">' +
      '<div class="message-item-head">' +
        '<span class="message-state ' + (replied ? 'is-replied' : 'is-open') + '"><i></i>' + (replied ? '已回复' : '待回复') + '</span>' +
        '<time datetime="' + escapeHtml((item && item.createdAt) || '') + '">' + escapeHtml(created) + '</time>' +
      '</div>' +
      '<p class="message-item-content">' + escapeHtml((item && item.content) || '') + '</p>' +
      replyHtml +
    '</article>'
  }

  function renderMessages() {
    if (!messageListEl) return
    var items = Array.isArray(state.messages) ? state.messages : []
    if (!state.messagesLoaded && !state.messagesError) {
      if (messageSummaryEl) messageSummaryEl.textContent = '正在读取…'
      messageListEl.innerHTML = '<div class="message-empty">正在读取你的留言…</div>'
      return
    }
    if (state.messagesError && items.length === 0) {
      if (messageSummaryEl) messageSummaryEl.textContent = '暂时无法读取'
      messageListEl.innerHTML =
        '<div class="message-empty">' +
          '<div class="message-empty-icon">' + ICON_MESSAGE_EMPTY + '</div>' +
          '<b>留言暂时无法读取</b>' +
          '<p>网络或服务暂时开小差了，请稍后重试。</p>' +
          '<button type="button" class="btn btn-secondary" data-action="retry-messages">重新加载留言</button>' +
        '</div>'
      return
    }
    var repliedCount = items.filter(function (item) { return !!(item && item.reply && item.reply.content) }).length
    if (messageSummaryEl) {
      messageSummaryEl.textContent = items.length
        ? (state.messagesError ? '刷新失败 · ' : '') + '共 ' + formatCount(items.length) + ' 条 · 已回复 ' + formatCount(repliedCount) + ' 条'
        : '还没有留言'
    }
    if (items.length === 0) {
      messageListEl.innerHTML =
        '<div class="message-empty">' +
          '<div class="message-empty-icon">' + ICON_MESSAGE_EMPTY + '</div>' +
          '<b>还没有留下足迹</b>' +
          '<p>写下你的第一条留言吧。提交后，你可以在这里看到团队给你的回复。</p>' +
        '</div>'
      return
    }
    messageListEl.innerHTML = items.map(messageItemHtml).join('')
  }

  function resetMessagesState() {
    state.messages = []
    state.publicMessages = []
    state.messagesLoaded = false
    state.messagesLoading = false
    state.messagesError = false
    messageSubmitting = false
    if (messageContentEl) messageContentEl.value = ''
    updateMessageCounter()
    showMessageNotice('', '')
    if (messageSubmitEl) {
      messageSubmitEl.disabled = false
      messageSubmitEl.innerHTML = messageSubmitHtml
    }
    renderMessages()
    renderPublicMessages()
  }

  function loadMessages() {
    if (!currentUser || state.messagesLoading) return
    state.messagesLoading = true
    if (!state.messagesLoaded) renderMessages()
    fetchJson(SITE + '/api/messages')
      .then(function (data) {
        state.messagesLoading = false
        state.messages = data && Array.isArray(data.messages) ? data.messages : []
        state.publicMessages = data && Array.isArray(data.publicMessages) ? data.publicMessages : []
        state.messagesLoaded = true
        state.messagesError = false
        renderMessages()
        renderPublicMessages()
      })
      .catch(function () {
        state.messagesLoading = false
        state.messagesLoaded = true
        state.messagesError = true
        renderMessages()
        renderPublicMessages()
      })
  }

  function showMessageNotice(kind, text) {
    if (!messageErrorEl || !messageSuccessEl) return
    messageErrorEl.classList.add('hidden')
    messageSuccessEl.classList.add('hidden')
    if (!text) return
    var el = kind === 'success' ? messageSuccessEl : messageErrorEl
    el.textContent = text
    el.classList.remove('hidden')
  }

  function updateMessageCounter() {
    if (!messageCounterEl || !messageContentEl) return
    messageCounterEl.textContent = Array.from(messageContentEl.value || '').length + ' / 1000'
  }

  // ------------------------------------------------------------------------
  // Data loading
  // ------------------------------------------------------------------------

  function fetchJson(url) {
    return fetch(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin'
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
  }

  function loadCatalog(options) {
    var background = !!(options && options.background)
    if (!background) {
      state.catalogError = false
      renderProducts()
    }
    return fetchJson(CATALOG_URL)
      .then(function (data) {
        if (!data || data.ok === false || !Array.isArray(data.products)) throw new Error('Invalid product catalog')
        state.catalog = {
          schemaVersion: data.schemaVersion || 2,
          categories: Array.isArray(data.categories) ? data.categories : [],
          products: data.products,
          updatedAt: data.updatedAt || ''
        }
        state.catalogError = false
        if (!hasLatestProduct()) {
          state.release = null
          state.latestLoaded = false
          state.latestError = false
        }
        updateReleaseNavVisibility()
        renderCategoryFilters()
        renderHeroStage()
        updateHeroStats()
        renderProducts()
        renderManual()
        if (hasLatestProduct() && !state.latestLoaded) loadReleaseDataForActiveProducts()
        if (!background) restoreHashTarget()
      })
      .catch(function () {
        // 后台定时刷新失败时保留上一份可用目录，避免用户正在浏览时整页消失。
        if (background && state.catalog) return
        state.catalog = null
        state.catalogError = true
        updateReleaseNavVisibility()
        renderCategoryFilters()
        renderHeroStage()
        updateHeroStats()
        renderProducts()
        renderManual()
      })
  }

  // 更新日志与版本记录只属于仍在架的 Dawnstack；下架或删除后隐藏首页入口，独立更新日志页会显示不可用状态。
  function updateReleaseNavVisibility() {
    var visible = !!state.catalog && hasLatestProduct()
    Array.prototype.forEach.call(document.querySelectorAll('[data-requires-latest]'), function (el) {
      el.classList.toggle('hidden', !visible)
    })
  }

  // /api/latest 仅用于跟随 Dawnstack 最新发布的产品；固定版本的其余产品不请求发布接口。
  function loadReleaseDataForActiveProducts() {
    if (!hasLatestProduct()) return
    loadLatest()
  }

  function loadLatest() {
    return fetchJson(API)
      .then(function (data) {
        state.release = data && data.release ? data.release : null
        state.latestError = !state.release
        state.latestLoaded = true
        renderProducts()
        restoreHashTarget()
      })
      .catch(function () {
    state.release = null
    state.latestError = true
    state.latestLoaded = true
    renderProducts()
      })
  }

  function applyStats(data) {
    var nextStats = data && typeof data === 'object' ? data : { available: false, assets: [] }
    var fingerprint = JSON.stringify(nextStats)
    if (state.statsLoaded && state.statsFingerprint === fingerprint) return
    state.stats = nextStats
    state.statsLoaded = true
    state.statsFingerprint = fingerprint
    updateHeroStats()
    renderProducts()
  }

  function loadDownloadStats() {
    if (statsLoading) return
    statsLoading = true
    fetchJson(DOWNLOAD_STATS_API)
      .then(function (data) {
        statsLoading = false
        applyStats(data)
      })
      .catch(function () {
        statsLoading = false
        applyStats({ available: false, assets: [] })
      })
  }

  var hashRestorePending = false
  function restoreHashTarget() {
    if (hashRestorePending || !location.hash) return
    var hashId = location.hash.slice(1)
    try { hashId = decodeURIComponent(hashId) } catch (e) {}
    var target = document.getElementById(hashId)
    if (!target) return
    hashRestorePending = true
    window.requestAnimationFrame(function () {
      target.scrollIntoView({ block: 'start' })
      hashRestorePending = false
    })
  }

  function ensureSiteDataLoaded() {
    if (siteDataLoaded || !currentUser) return
    siteDataLoaded = true
    var catalogRequest = loadCatalog()
    // 只有当前目录中有跟随最新发布的产品时，才加载 Dawnstack 的发布历史与校验文件。
    if (catalogRequest && typeof catalogRequest.then === 'function') catalogRequest.then(loadReleaseDataForActiveProducts)
    loadDownloadStats()
    loadMessages()
  }

  function resetSiteData() {
    state.catalog = null
    state.catalogError = false
    state.release = null
    state.latestLoaded = false
    state.latestError = false
    state.stats = null
    state.statsLoaded = false
    state.statsFingerprint = ''
    state.category = 'all'
    state.query = ''
    state.sort = 'recommended'
    statsLoading = false
    hashRestorePending = false
    if (productSearchEl) productSearchEl.value = ''
    if (searchClearEl) searchClearEl.classList.add('hidden')
    if (sortSelectEl) sortSelectEl.value = 'recommended'
    renderCategoryFilters()
    renderHeroStage()
    updateHeroStats()
    renderProducts()
    renderManual()
    updateReleaseNavVisibility()
    resetMessagesState()
  }

  // ------------------------------------------------------------------------
  // Account + authentication
  // ------------------------------------------------------------------------

  function safeNext(value) {
    if (!value) return ''
    try {
      var u = new URL(String(value), location.origin)
      if (u.origin !== SITE && u.origin !== location.origin) return ''
      if (/^\/dl\//.test(u.pathname) || u.pathname.indexOf('/manual/') === 0) return u.pathname + u.search
      if (u.pathname === '/features' || u.pathname === '/features.html') return u.pathname + u.search
      if (u.pathname === '/changelog' || u.pathname === '/changelog.html') return u.pathname + u.search
    } catch (e) {
      // Ignore malformed redirect values.
    }
    return ''
  }

  function setAuthMode(mode) {
    authMode = mode === 'register' ? 'register' : 'login'
    var register = authMode === 'register'
    var loginTab = document.getElementById('authTabLogin')
    var registerTab = document.getElementById('authTabRegister')
    loginTab.classList.toggle('on', !register)
    registerTab.classList.toggle('on', register)
    loginTab.setAttribute('aria-selected', String(!register))
    registerTab.setAttribute('aria-selected', String(register))
    document.getElementById('authNicknameField').classList.toggle('hidden', !register)
    document.getElementById('authTitle').textContent = register ? '注册下载账号' : '登录后下载'
    document.getElementById('authPassword').setAttribute('autocomplete', register ? 'new-password' : 'current-password')
    document.getElementById('authSubmit').textContent = register ? '注册并下载' : '登录并下载'
    authErrorEl.classList.add('hidden')
  }

  function setAuthOpen(open) {
    authBackdropEl.classList.toggle('hidden', !open)
    authBackdropEl.setAttribute('aria-hidden', String(!open))
    document.body.style.overflow = open ? 'hidden' : ''
    if (!open) authErrorEl.classList.add('hidden')
  }

  function openAuth(mode, message) {
    if (authBackdropEl.classList.contains('hidden')) lastFocusedElement = document.activeElement
    setAuthMode(mode || 'login')
    document.getElementById('authSubtitle').textContent =
      message || '请先注册并登录 Dawnstack 下载站账号，登录后即可查看产品信息并开始下载。'
    setAuthOpen(true)
    window.setTimeout(function () {
      var target = authMode === 'register' ? document.getElementById('authNickname') : document.getElementById('authEmail')
      if (target) target.focus()
    }, 35)
  }

  function closeAuth() {
    setAuthOpen(false)
    try {
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function' && document.contains(lastFocusedElement)) {
        lastFocusedElement.focus({ preventScroll: true })
      }
    } catch (e) {
      // Focus restoration is a convenience only.
    }
    lastFocusedElement = null
  }

  function authFailure(message) {
    authErrorEl.textContent = message
    authErrorEl.classList.remove('hidden')
  }

  function renderAccount() {
    var area = document.getElementById('accountArea')
    if (currentUser) {
      var name = currentUser.nickname || currentUser.email || '用户'
      area.innerHTML =
        '<div class="account-menu-wrap">' +
          '<button type="button" class="account-trigger" id="accountMenuBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="accountMenu">' +
            '<span class="account-user" title="' + escapeHtml(currentUser.email || '') + '"><i>' +
              escapeHtml(name.slice(0, 1).toUpperCase()) + '</i><b>' + escapeHtml(name) + '</b></span>' +
            '<svg class="account-caret" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>' +
          '</button>' +
          '<div class="account-menu hidden" id="accountMenu" role="menu" aria-labelledby="accountMenuBtn">' +
            '<button type="button" class="account-menu-item" id="accountChangePasswordBtn" role="menuitem">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15.5" r="3.5"/><path d="m10.7 13.2 8.3-8.3m-3.2.1 3.1 3.1m-6 0 2.5 2.5"/></svg>' +
              '修改密码' +
            '</button>' +
            '<button type="button" class="account-menu-item is-danger" id="accountLogoutBtn" role="menuitem">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H10"/><path d="m14 8 4 4-4 4m4-4H9"/></svg>' +
              '退出登录' +
            '</button>' +
          '</div>' +
        '</div>'
      document.getElementById('accountMenuBtn').onclick = function (event) {
        event.stopPropagation()
        toggleAccountMenu()
      }
      document.getElementById('accountChangePasswordBtn').onclick = function () {
        closeAccountMenu()
        openPasswordDialog()
      }
      document.getElementById('accountLogoutBtn').onclick = handleLogout
    } else {
      area.innerHTML = '<button type="button" class="account-login" id="accountLoginBtn">注册 / 登录</button>'
      document.getElementById('accountLoginBtn').onclick = function () { openAuth('login') }
    }
  }

  function closeAccountMenu() {
    var menu = document.getElementById('accountMenu')
    var trigger = document.getElementById('accountMenuBtn')
    if (menu) menu.classList.add('hidden')
    if (trigger) trigger.setAttribute('aria-expanded', 'false')
  }

  function toggleAccountMenu() {
    var menu = document.getElementById('accountMenu')
    var trigger = document.getElementById('accountMenuBtn')
    if (!menu || !trigger) return
    var opening = menu.classList.contains('hidden')
    menu.classList.toggle('hidden', !opening)
    trigger.setAttribute('aria-expanded', String(opening))
  }

  document.addEventListener('click', function (event) {
    if (!event.target || !event.target.closest || !event.target.closest('.account-menu-wrap')) closeAccountMenu()
  })

  function setPasswordMessage(type, text) {
    var errorEl = document.getElementById('passwordError')
    var successEl = document.getElementById('passwordSuccess')
    if (errorEl) {
      errorEl.textContent = type === 'error' ? text : ''
      errorEl.classList.toggle('hidden', type !== 'error')
    }
    if (successEl) {
      successEl.textContent = type === 'success' ? text : ''
      successEl.classList.toggle('hidden', type !== 'success')
    }
  }

  function openPasswordDialog() {
    if (!passwordBackdropEl) return
    var form = document.getElementById('passwordForm')
    if (form) form.reset()
    passwordSubmitting = false
    passwordChanged = false
    Array.prototype.forEach.call(passwordBackdropEl.querySelectorAll('input'), function (input) { input.disabled = false })
    var submit = document.getElementById('passwordSubmit')
    if (submit) {
      submit.disabled = false
      submit.textContent = '确认修改'
    }
    setPasswordMessage('', '')
    passwordBackdropEl.classList.remove('hidden')
    passwordBackdropEl.setAttribute('aria-hidden', 'false')
    document.body.style.overflow = 'hidden'
    window.setTimeout(function () {
      var current = document.getElementById('passwordCurrent')
      if (current) current.focus()
    }, 35)
  }

  function closePasswordDialog() {
    if (!passwordBackdropEl || passwordSubmitting) return
    passwordBackdropEl.classList.add('hidden')
    passwordBackdropEl.setAttribute('aria-hidden', 'true')
    if (authBackdropEl.classList.contains('hidden')) document.body.style.overflow = ''
    setPasswordMessage('', '')
    passwordChanged = false
  }

  document.getElementById('passwordForm').addEventListener('submit', function (event) {
    event.preventDefault()
    if (passwordSubmitting) return
    if (passwordChanged) {
      closePasswordDialog()
      return
    }
    var currentEl = document.getElementById('passwordCurrent')
    var newEl = document.getElementById('passwordNew')
    var confirmEl = document.getElementById('passwordConfirm')
    var submit = document.getElementById('passwordSubmit')
    var current = currentEl.value
    var next = newEl.value
    var confirm = confirmEl.value
    if (!current) return setPasswordMessage('error', '请输入当前密码')
    if (!next) return setPasswordMessage('error', '请输入新密码')
    if (next.length < 8 || next.length > 128) return setPasswordMessage('error', '新密码长度需为 8–128 位')
    if (next === current) return setPasswordMessage('error', '新密码不能与当前密码相同')
    if (next !== confirm) return setPasswordMessage('error', '两次输入的新密码不一致')
    passwordSubmitting = true
    submit.disabled = true
    submit.textContent = '正在修改…'
    setPasswordMessage('', '')
    fetch(SITE + '/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ currentPassword: current, newPassword: next })
    })
      .then(function (res) {
        return res.json().catch(function () { return null }).then(function (data) {
          if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || '修改失败，请稍后重试')
          return data
        })
      })
      .then(function () {
        passwordSubmitting = false
        passwordChanged = true
        currentEl.value = ''
        newEl.value = ''
        confirmEl.value = ''
        Array.prototype.forEach.call(passwordBackdropEl.querySelectorAll('input'), function (input) { input.disabled = true })
        submit.disabled = false
        submit.textContent = '完成'
        setPasswordMessage('success', '密码修改成功。其他设备上的登录会话已失效，当前设备仍保持登录。')
      })
      .catch(function (err) {
        passwordSubmitting = false
        submit.disabled = false
        submit.textContent = '确认修改'
        setPasswordMessage('error', err && err.message ? err.message : '修改失败，请稍后重试')
      })
  })

  document.getElementById('passwordClose').onclick = closePasswordDialog
  document.getElementById('passwordCancel').onclick = closePasswordDialog
  passwordBackdropEl.addEventListener('click', function (event) {
    if (event.target === event.currentTarget) closePasswordDialog()
  })

  document.addEventListener('keydown', function (event) {
    if (!passwordBackdropEl || passwordBackdropEl.classList.contains('hidden')) return
    if (event.key === 'Escape') {
      closePasswordDialog()
      return
    }
    if (event.key !== 'Tab') return
    var focusable = Array.prototype.slice.call(
      passwordDialogEl.querySelectorAll('button:not([disabled]), input:not([disabled])')
    ).filter(function (node) { return node.offsetParent !== null })
    if (!focusable.length) return
    var first = focusable[0]
    var last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  })

  function handleLogout() {
    fetch(SITE + '/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    }).catch(function () {})
    currentUser = null
    siteDataLoaded = false
    resetSiteData()
    renderAccount()
    pageContentEl.classList.add('hidden')
    lockedViewEl.classList.remove('hidden')
    openAuth('login', '已退出登录。请重新登录后查看产品与下载。')
  }

  document.getElementById('authForm').addEventListener('submit', function (event) {
    event.preventDefault()
    if (authBusy) return
    var email = document.getElementById('authEmail').value.trim()
    var password = document.getElementById('authPassword').value
    var nickname = document.getElementById('authNickname').value.trim()
    if (!email || !password) return authFailure('请输入邮箱和密码。')
    if (authMode === 'register' && !nickname) return authFailure('请填写用户名。')
    var payload = authMode === 'register'
      ? { email: email, nickname: nickname, password: password }
      : { email: email, password: password }
    authBusy = true
    var submit = document.getElementById('authSubmit')
    var original = submit.textContent
    submit.disabled = true
    submit.textContent = authMode === 'register' ? '正在注册…' : '正在登录…'
    authErrorEl.classList.add('hidden')
    fetch(SITE + '/api/auth/' + authMode, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        return res.json().catch(function () { return null }).then(function (data) {
          if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || '操作失败，请稍后重试')
          return data
        })
      })
      .then(function (data) {
        authBusy = false
        submit.disabled = false
        submit.textContent = original
        currentUser = data.user || null
        document.getElementById('authPassword').value = ''
        closeAuth()
        renderAccount()
        if (currentUser) {
          lockedViewEl.classList.add('hidden')
          pageContentEl.classList.remove('hidden')
          ensureSiteDataLoaded()
        }
        var next = pendingDownload
        pendingDownload = ''
        if (next) {
          window.location.href = next
        } else {
          try { history.replaceState(null, '', location.pathname + location.hash) } catch (e) {}
          restoreHashTarget()
        }
      })
      .catch(function (err) {
        authBusy = false
        submit.disabled = false
        submit.textContent = original
        authFailure(err && err.message ? err.message : '操作失败，请稍后重试')
      })
  })

  document.getElementById('authTabLogin').onclick = function () { setAuthMode('login') }
  document.getElementById('authTabRegister').onclick = function () { setAuthMode('register') }
  document.getElementById('authClose').onclick = closeAuth
  document.getElementById('lockedLoginBtn').onclick = function () { openAuth('login') }
  document.getElementById('lockedTopLogin').onclick = function () { openAuth('login') }
  authBackdropEl.addEventListener('click', function (event) {
    if (event.target === event.currentTarget) closeAuth()
  })
  document.addEventListener('keydown', function (event) {
    if (authBackdropEl.classList.contains('hidden')) return
    if (event.key === 'Escape') {
      closeAuth()
      return
    }
    if (event.key !== 'Tab') return
    var focusable = Array.prototype.slice.call(
      authDialogEl.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')
    ).filter(function (node) { return node.offsetParent !== null })
    if (!focusable.length) return
    var first = focusable[0]
    var last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  })

  // Any protected download link clicked before login is remembered and resumed after authentication.
  document.addEventListener('click', function (event) {
    if (currentUser) return
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null
    if (!link) return
    var target
    try { target = new URL(link.getAttribute('href'), location.href) } catch (e) { return }
    if (target.origin !== SITE && target.origin !== location.origin) return
    if (target.pathname.indexOf('/dl/') !== 0 && target.pathname.indexOf('/manual/') !== 0) return
    event.preventDefault()
    pendingDownload = target.pathname + target.search
    openAuth('login', '登录后即可开始下载；还没有账号可切换到「注册新账号」。')
  }, true)

  function loadAuth() {
    return fetch(SITE + '/api/auth/me', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin'
    })
      .then(function (res) { return res.ok ? res.json() : null })
      .then(function (data) {
        currentUser = data && data.authenticated ? data.user : null
        var q = new URLSearchParams(location.search)
        if (q.get('login') === '1') pendingDownload = safeNext(q.get('next') || '') || pendingDownload
        if (currentUser && pendingDownload) {
          var go = pendingDownload
          pendingDownload = ''
          window.location.href = go
          return
        }
        renderAccount()
        if (currentUser) {
          lockedViewEl.classList.add('hidden')
          pageContentEl.classList.remove('hidden')
          ensureSiteDataLoaded()
        } else {
          pageContentEl.classList.add('hidden')
          lockedViewEl.classList.remove('hidden')
          openAuth('login', q.get('login') === '1' ? '请先登录后再下载。' : '请先注册并登录。登录后即可查看完整产品目录与下载安装包。')
        }
      })
      .catch(function () {
        currentUser = null
        pageContentEl.classList.add('hidden')
        lockedViewEl.classList.remove('hidden')
        renderAccount()
        openAuth('login', '登录状态校验失败，请登录后查看产品与下载。')
      })
  }

  // ------------------------------------------------------------------------
  // Catalog interactions (delegated, so dynamically rendered products work)
  // ------------------------------------------------------------------------

  if (productSearchEl) {
    productSearchEl.addEventListener('input', function () {
      state.query = productSearchEl.value || ''
      if (searchClearEl) searchClearEl.classList.toggle('hidden', !state.query)
      renderProducts()
    })
  }
  if (searchClearEl) {
    searchClearEl.addEventListener('click', function () {
      state.query = ''
      if (productSearchEl) {
        productSearchEl.value = ''
        productSearchEl.focus()
      }
      searchClearEl.classList.add('hidden')
      renderProducts()
    })
  }
  if (categoryFiltersEl) {
    categoryFiltersEl.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('[data-category]') : null
      if (!button) return
      state.category = button.getAttribute('data-category') || 'all'
      renderCategoryFilters()
      renderProducts()
    })
  }
  if (sortSelectEl) {
    sortSelectEl.addEventListener('change', function () {
      state.sort = sortSelectEl.value || 'recommended'
      renderProducts()
    })
  }
  if (messageContentEl) {
    messageContentEl.addEventListener('input', function () {
      updateMessageCounter()
      if (messageErrorEl) messageErrorEl.classList.add('hidden')
      if (messageSuccessEl) messageSuccessEl.classList.add('hidden')
    })
  }
  if (messageFormEl) {
    messageFormEl.addEventListener('submit', function (event) {
      event.preventDefault()
      if (messageSubmitting || !currentUser) return
      var content = messageContentEl ? messageContentEl.value.trim() : ''
      if (!content) {
        showMessageNotice('error', '请先写下留言内容。')
        if (messageContentEl) messageContentEl.focus()
        return
      }
      if (Array.from(content).length > 1000) {
        showMessageNotice('error', '留言内容不能超过 1000 个字符。')
        return
      }
      messageSubmitting = true
      if (messageSubmitEl) {
        messageSubmitEl.disabled = true
        messageSubmitEl.textContent = '正在提交…'
      }
      showMessageNotice('', '')
      fetch(SITE + '/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ content: content })
      })
        .then(function (res) {
          return res.json().catch(function () { return null }).then(function (data) {
            if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || '提交失败，请稍后重试')
            return data
          })
        })
        .then(function (data) {
          messageSubmitting = false
          if (messageSubmitEl) {
            messageSubmitEl.disabled = false
            messageSubmitEl.innerHTML = messageSubmitHtml
          }
          if (messageContentEl) messageContentEl.value = ''
          updateMessageCounter()
          if (data && data.message) {
            state.messages = [data.message].concat(Array.isArray(state.messages) ? state.messages : [])
          }
          state.messagesLoaded = true
          state.messagesError = false
          showMessageNotice('success', '留言已提交，团队回复后会显示在这里。')
          renderMessages()
        })
        .catch(function (err) {
          messageSubmitting = false
          if (messageSubmitEl) {
            messageSubmitEl.disabled = false
            messageSubmitEl.innerHTML = messageSubmitHtml
          }
          showMessageNotice('error', err && err.message ? err.message : '提交失败，请稍后重试')
        })
    })
  }
  document.addEventListener('click', function (event) {
    var target = event.target && event.target.closest ? event.target.closest('[data-action]') : null
    if (!target) return
    var action = target.getAttribute('data-action')
    if (action === 'clear-filters') {
      state.category = 'all'
      state.query = ''
      state.sort = 'recommended'
      if (productSearchEl) productSearchEl.value = ''
      if (searchClearEl) searchClearEl.classList.add('hidden')
      if (sortSelectEl) sortSelectEl.value = 'recommended'
      renderCategoryFilters()
      renderProducts()
      return
    }
    if (action === 'retry-catalog') {
      loadCatalog()
      return
    }
    if (action === 'retry-messages') {
      state.messagesError = false
      state.messagesLoaded = false
      renderMessages()
      loadMessages()
    }
  })

  // Fill initial states before network requests settle.
  renderHeroStage()
  updateHeroStats()
  renderProducts()
  updateReleaseNavVisibility()
  renderManual()
  renderMessages()
  renderPublicMessages()
  updateCommunityQrState()
  renderAccount()
  loadAuth()

  window.setInterval(function () {
    if (!document.hidden && currentUser) {
      loadCatalog({ background: true })
      loadDownloadStats()
      loadMessages()
      updateCommunityQrState()
    }
  }, 60000)
})()
