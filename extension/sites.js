// Site configuration for semi-automatic collection.
// Everything site-specific lives here so it is easy to fix when a site changes.
// Matching is mostly by visible TEXT, not CSS classes, because text changes less often.
(function (root) {
  const enc = encodeURIComponent;

  const SITES = {
    jd: {
      name: "京东",
      kind: "shop",
      searchUrl: (kw) => `https://search.jd.com/Search?keyword=${enc(kw)}&enc=utf-8`,
      itemLink: /^https?:\/\/item\.jd\.com\/(\d+)\.html/,
      // buttons that open the review list on a product page
      openReviews: [/^全部评价/, /^商品评价/, /^评价\s*[\d(（]/, /^查看全部评价/],
      // review filters to go through, in order
      reviewFilters: [/^追评/, /^差评/, /^中评/, /^有图/],
      nextPage: [/^下一页$/, /^查看更多/, /^加载更多/],
    },
    tmall: {
      name: "天猫/淘宝",
      kind: "shop",
      searchUrl: (kw) => `https://s.taobao.com/search?q=${enc(kw)}&tab=mall`,
      itemLink: /^https?:\/\/(detail\.tmall\.com|item\.taobao\.com)\/item\.htm\?.*\bid=(\d+)/,
      openReviews: [/^查看全部评价/, /^全部评价/, /^用户评价/, /^宝贝评价/, /^评价\s*[\d(（]/],
      reviewFilters: [/^追评/, /^差评/, /^中评/, /^图\/视频/, /^有图/],
      nextPage: [/^下一页$/, /^查看更多/, /^加载更多/],
    },
    xiaohongshu: {
      name: "小红书",
      kind: "social",
      searchUrl: (kw) => `https://www.xiaohongshu.com/search_result?keyword=${enc(kw)}&source=web_search_result_notes`,
      // don't record the home recommendation feed
      captureDeny: /homefeed|\/user\/|recommend/i,
      // post cards on the search page; clicking opens a modal that loads comments
      postCards: ["section.note-item a.cover", "section.note-item", "a[href*='/explore/']"],
      closePost: true,
    },
    zhihu: {
      name: "知乎",
      kind: "social",
      searchUrl: (kw) => `https://www.zhihu.com/search?type=content&q=${enc(kw)}`,
      captureDeny: /topstory|recommend|hot_list|\/me\b/i,
      // expand answers inline, comments are loaded by the comment button
      postCards: [],
      expandText: [/^阅读全文/, /^展开阅读全文/],
      commentText: [/^\d+\s*条评论$/, /^评论\s*\d*$/],
    },
    weibo: {
      name: "微博",
      kind: "social",
      searchUrl: (kw) => `https://m.weibo.cn/search?containerid=${enc("100103type=1&q=" + kw)}`,
      postCards: [],
    },
    douyin: {
      name: "抖音",
      kind: "social",
      searchUrl: (kw) => `https://www.douyin.com/search/${enc(kw)}?type=video`,
      // douyin page loads many unrelated feeds (favorites, collections, related); keep search + comments only
      captureAllow: /\/search\/|\/comment\/|\/aweme\/detail/i,
      captureDeny: /favorite|mix\/|listcollection|related|feed|follow/i,
      postCards: ["[data-e2e='search_video-item'] a", "a[href*='/video/']"],
      closePost: true,
    },
    // Overseas shops: English reviews, searched with the AI-verified English model name and
    // translated into Chinese on the server. Pages are read from the DOM (reviews are server-rendered).
    amazon: {
      name: "美国亚马逊",
      kind: "shop",
      lang: "en",
      intl: true,
      searchUrl: (kw) => `https://www.amazon.com/s?k=${enc(kw)}`,
      itemLink: /^https?:\/\/www\.amazon\.com\/(?:[^/?#]+\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/,
      productUrl: (id) => `https://www.amazon.com/dp/${id}`,
      // review list pages: the most helpful first, then the critical (1–3 star) ones
      reviewUrls: (id) => [
        { label: "全部评论", url: `https://www.amazon.com/product-reviews/${id}/?ie=UTF8&reviewerType=all_reviews&pageNumber=1` },
        { label: "差评", url: `https://www.amazon.com/product-reviews/${id}/?ie=UTF8&reviewerType=all_reviews&filterByStar=critical&pageNumber=1` },
      ],
      nextPage: [/^Next page/i, /^Show \d+ more reviews/i, /^See more reviews/i, /^Show more reviews/i],
    },
    ebay: {
      name: "eBay",
      kind: "shop",
      lang: "en",
      intl: true,
      // new items only: used listings carry seller feedback, not product reviews
      searchUrl: (kw) => `https://www.ebay.com/sch/i.html?_nkw=${enc(kw)}&LH_ItemCondition=1000`,
      itemLink: /^https?:\/\/www\.ebay\.com\/itm\/(?:[^/?#]+\/)?(\d{9,})/,
      productUrl: (id) => `https://www.ebay.com/itm/${id}`,
      nextPage: [/^Next page/i, /^Next$/i],
    },
  };

  // Which sites to use for a keyword language: Amazon/eBay need an English name.
  const isIntl = (k) => Boolean(SITES[k] && SITES[k].intl);

  // Things that mean "a human needs to step in" (captcha, login wall, risk control).
  const BLOCK_URL = /login|passport|verify|captcha|punish|risk|sec\.|_____tmd_____|website-login|\/ap\/signin|validateCaptcha|signin\.ebay|\/splashui\/captcha/i;
  const BLOCK_TEXT = /请完成安全验证|安全验证|滑动验证|拖动下方滑块|向右滑动|请拖动|验证码|请登录后|登录后查看|扫码登录|访问过于频繁|操作太频繁|亲，访问被拒绝|Enter the characters you see below|Type the characters you see in this image|Sorry, we just need to make sure you're not a robot|Please verify yourself to continue|Checking your browser before you access/i;

  // Pacing (milliseconds). Slow on purpose to look like a person reading.
  const PACE = {
    scrollMin: 1800,
    scrollMax: 4200,
    clickMin: 2500,
    clickMax: 5000,
    betweenPagesMin: 8000,
    betweenPagesMax: 18000,
  };

  // Should a response from this URL be recorded on this site?
  function shouldCapture(siteKey, url) {
    const cfg = SITES[siteKey === "taobao" ? "tmall" : siteKey];
    if (!cfg) return true;
    if (cfg.captureDeny && cfg.captureDeny.test(url)) return false;
    if (cfg.captureAllow && !cfg.captureAllow.test(url)) return false;
    return true;
  }

  // Social searches combine extra keywords with the category so "壁挂式" becomes "新风系统 壁挂式".
  function socialQuery(category, kw) {
    if (!kw || kw === category) return category;
    return kw.includes(category) ? kw : `${category} ${kw}`;
  }

  const api = { shouldCapture, socialQuery, isIntl, SITES, BLOCK_URL, BLOCK_TEXT, PACE };
  root.PurePickSites = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
