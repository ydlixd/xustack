(function () {
  'use strict'

  // 官方 Cloudflare 站点与本地 wrangler 预览使用同源 API；旧 GitHub Pages 镜像仍指向官方接口。
  var SITE = /(^|\.)xustack-download\.pages\.dev$/i.test(location.hostname) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
    ? location.origin
    : 'https://xustack-download.pages.dev'
  var CATALOG_API = SITE + '/api/catalog'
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
  var ACCENTS = ['indigo', 'coral', 'teal', 'amber', 'plum']
  var ICON_ARROW_UP_RIGHT =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>'
  var ICON_STATE =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 21 7.8v6.1c0 5.4-3.6 9.2-9 10.6-5.4-1.4-9-5.2-9-10.6V7.8L12 3.5Z"/><path d="M12 8.5v4.4M12 16.3h.01"/></svg>'

  var loadingEl = document.getElementById('featureLoading')
  var stateEl = document.getElementById('featureState')
  var contentEl = document.getElementById('featureContent')
  var detailEl = document.getElementById('featureDetail')
  var crumbEl = document.getElementById('crumbProduct')
  var yearEl = document.getElementById('year')
  if (yearEl) yearEl.textContent = new Date().getFullYear()

  var params = new URLSearchParams(location.search)
  var productId = String(params.get('product') || '').trim().toLowerCase()
  var loginUrl = SITE + '/?login=1&next=' + encodeURIComponent(location.pathname + location.search)

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function iconSvg(key) {
    return PRODUCT_ICONS[key] || PRODUCT_ICONS.box
  }

  function accentName(value) {
    return ACCENTS.indexOf(value) >= 0 ? value : 'indigo'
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
        '<button type="button" class="btn btn-primary" id="featureRetry">重新加载</button>' +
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
    var retryButton = document.getElementById('featureRetry')
    if (retryButton && options.retry) retryButton.addEventListener('click', load)
    window.scrollTo(0, 0)
  }

  function featureCardHtml(item, index, isLead) {
    var title = item.title || ''
    var image = item.image
      ? '<figure class="feature-visual"><a href="' + escapeHtml(item.image) + '" target="_blank" rel="noopener" aria-label="查看大图：' + escapeHtml(title) + '"><img src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.alt || title) + '" loading="' + (isLead ? 'eager' : 'lazy') + '" decoding="async" /></a></figure>'
      : ''
    var copy =
      '<div class="feature-copy">' +
        '<span class="feature-index" aria-hidden="true">' + String(index + 1).padStart(2, '0') + '</span>' +
        '<h3>' + escapeHtml(title) + '</h3>' +
        '<p>' + escapeHtml(item.description || '') + '</p>' +
      '</div>'
    return '<article class="feature-card' + (isLead ? ' feature-card--lead' : '') + '">' + (isLead ? copy + image : image + copy) + '</article>'
  }

  function renderDetail(product) {
    var features = product.features || {}
    var items = Array.isArray(features.items)
      ? features.items.filter(function (item) { return item && item.title && item.image })
      : []
    if (!items.length) {
      showState({
        title: '功能简介整理中',
        copy: '这款产品的图文功能简介正在整理，可先前往产品中心查看下载与使用手册。'
      })
      return
    }
    var accent = accentName(product.accent)
    var title = features.title || product.name + ' 核心功能'
    var intro = features.intro || product.description || ''
    var productAnchor = product.id === 'codeguard' ? 'codeguard' : 'product-' + product.id
    var homeLink = 'index.html#' + productAnchor
    var versionText = product.versionSource === 'latest' ? '最新版本持续更新' : product.version || '正式版本'
    var category = product.categoryLabel || product.category || '软件产品'
    var cards = items.map(function (item, index) { return featureCardHtml(item, index, index === 0) }).join('')

    detailEl.innerHTML =
      '<section class="feature-hero accent-' + accent + '" aria-labelledby="featureHeroTitle">' +
        '<div class="feature-hero-copy">' +
          '<p class="feature-hero-kicker">FEATURE STORY · 功能简介</p>' +
          '<div class="feature-hero-product">' +
            '<span class="feature-hero-mark" aria-hidden="true">' + iconSvg(product.icon) + '</span>' +
            '<span><b>' + escapeHtml(product.name) + '</b><small>' + escapeHtml(product.tagline || '') + '</small></span>' +
          '</div>' +
          '<h1 id="featureHeroTitle">' + escapeHtml(title) + '</h1>' +
          (intro ? '<p class="feature-hero-intro">' + escapeHtml(intro) + '</p>' : '') +
          '<div class="feature-hero-meta">' +
            '<span>' + escapeHtml(category) + '</span>' +
            '<span>' + escapeHtml(versionText) + '</span>' +
            '<span>' + items.length + ' 项图文功能</span>' +
          '</div>' +
          '<div class="feature-hero-actions">' +
            '<a class="btn btn-primary" href="' + escapeHtml(homeLink) + '">查看下载与手册' + ICON_ARROW_UP_RIGHT + '</a>' +
            '<a class="btn btn-secondary" href="index.html#products">返回全部产品</a>' +
          '</div>' +
        '</div>' +
        '<div class="feature-hero-art" aria-hidden="true">' +
          '<span class="feature-hero-orbit"></span>' +
          '<span class="feature-hero-bigmark">' + iconSvg(product.icon) + '</span>' +
          '<span class="feature-hero-chip">CORE CAPABILITIES</span>' +
        '</div>' +
      '</section>' +
      '<section class="feature-detail-section" aria-labelledby="featureListTitle">' +
        '<div class="feature-detail-head">' +
          '<div><p class="section-kicker">CORE CAPABILITIES · 核心能力</p><h2 id="featureListTitle">' + escapeHtml(product.name) + ' 能做什么</h2></div>' +
          '<span class="feature-detail-count">' + items.length + ' 项图文 · 点击图片可查看大图</span>' +
        '</div>' +
        '<div class="feature-grid">' + cards + '</div>' +
      '</section>'

    if (crumbEl) crumbEl.textContent = product.name + ' · 功能简介'
    document.title = product.name + ' 功能简介 · Dawnstack 产品中心'
    var description = document.querySelector('meta[name="description"]')
    if (description) description.setAttribute('content', product.name + '功能简介：' + title)
    setView('content')
    window.scrollTo(0, 0)
  }

  function renderOverview(products) {
    var featured = products.filter(function (product) {
      return product && product.features && Array.isArray(product.features.items) && product.features.items.length > 0
    })
    if (!featured.length) {
      showState({
        title: '功能简介整理中',
        copy: '当前在架产品的图文功能简介正在整理，可以返回产品中心查看下载与使用手册。'
      })
      return
    }
    var cards = featured.map(function (product) {
      var features = product.features || {}
      var items = features.items.filter(function (item) { return item && item.title && item.image })
      if (!items.length) return ''
      var accent = accentName(product.accent)
      var cover = items[0]
      var href = 'features.html?product=' + encodeURIComponent(product.id)
      return (
        '<article class="feature-index-card accent-' + accent + '">' +
          '<a class="feature-index-visual" href="' + escapeHtml(href) + '" aria-label="查看 ' + escapeHtml(product.name) + ' 功能详情">' +
            '<img src="' + escapeHtml(cover.image) + '" alt="' + escapeHtml(cover.alt || cover.title || '') + '" loading="lazy" decoding="async" />' +
          '</a>' +
          '<div class="feature-index-copy">' +
            '<div class="feature-index-product">' +
              '<span class="feature-hero-mark" aria-hidden="true">' + iconSvg(product.icon) + '</span>' +
              '<span><b>' + escapeHtml(product.name) + '</b><small>' + escapeHtml(product.tagline || '') + '</small></span>' +
            '</div>' +
            '<h3>' + escapeHtml(features.title || product.name + ' 核心功能') + '</h3>' +
            (features.intro ? '<p>' + escapeHtml(features.intro) + '</p>' : '') +
            '<div class="feature-index-tags">' +
              '<span>' + items.length + ' 项图文功能</span>' +
              '<span>' + escapeHtml(product.categoryLabel || '软件产品') + '</span>' +
            '</div>' +
            '<a class="btn btn-primary feature-index-link" href="' + escapeHtml(href) + '">查看功能详情' + ICON_ARROW_UP_RIGHT + '</a>' +
          '</div>' +
        '</article>'
      )
    }).join('')
    detailEl.innerHTML =
      '<section class="feature-index-hero" aria-labelledby="featureIndexHeroTitle">' +
        '<p class="feature-index-kicker">FEATURE LIBRARY · 功能简介</p>' +
        '<h1 id="featureIndexHeroTitle">每款产品，都有清晰的核心能力。</h1>' +
        '<p class="feature-index-lead">从多 Agent 协作到代码安全审计，看看每款产品具体能为你做什么。选择一款产品，查看图文并茂的功能详情。</p>' +
      '</section>' +
      '<section class="feature-index-section" aria-labelledby="featureIndexTitle">' +
        '<div class="feature-detail-head">' +
          '<div><p class="section-kicker">PRODUCT FEATURE STORIES · 产品功能档案</p><h2 id="featureIndexTitle">选择产品，查看功能详情</h2></div>' +
          '<span class="feature-detail-count">共 ' + featured.length + ' 款在架产品</span>' +
        '</div>' +
        '<div class="feature-index-grid">' + cards + '</div>' +
      '</section>'
    if (crumbEl) crumbEl.textContent = '功能简介'
    document.title = '功能简介 · Dawnstack 产品中心'
    var description = document.querySelector('meta[name="description"]')
    if (description) description.setAttribute('content', 'Dawnstack 产品中心功能简介：图文了解每款产品的核心能力与使用场景。')
    setView('content')
    window.scrollTo(0, 0)
  }

  function load() {
    setView('loading')
    var isOverview = productId === ''
    if (!isOverview && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(productId)) {
      showState({
        title: '未找到产品',
        copy: '请从产品中心选择一款产品，再点击卡片上的「功能简介」查看图文详情。'
      })
      return
    }
    fetch(CATALOG_API, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin'
    })
      .then(function (res) {
        if (res.status === 401) {
          var authError = new Error('AUTH_REQUIRED')
          authError.code = 401
          throw authError
        }
        if (!res.ok) throw new Error('HTTP ' + res.status)
        return res.json()
      })
      .then(function (data) {
        if (!data || data.ok === false || !Array.isArray(data.products)) throw new Error('Invalid product catalog')
        if (isOverview) {
          renderOverview(data.products)
          return
        }
        var product = null
        for (var i = 0; i < data.products.length; i += 1) {
          if (data.products[i] && data.products[i].id === productId) {
            product = data.products[i]
            break
          }
        }
        if (!product) {
          showState({
            title: '这款产品暂未上架',
            copy: '它可能已经下架、被删除，或功能简介地址已更新。可以返回产品中心查看当前在架产品。'
          })
          return
        }
        renderDetail(product)
      })
      .catch(function (err) {
        if (err && err.code === 401) {
          showState({
            title: '登录后查看产品功能简介',
            copy: '产品功能简介仅对已注册并登录的用户开放。登录成功后会自动返回当前页面。',
            login: true
          })
          return
        }
        showState({
          title: '功能简介暂时无法加载',
          copy: '网络或服务暂时开小差了，请稍后重试。',
          retry: true,
          alert: true
        })
      })
  }

  load()
})()
