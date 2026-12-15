// PurePick readers for Amazon (amazon.com) and eBay (ebay.com).
// These sites render reviews into the page instead of loading JSON, so we read
// what the page is SHOWING: search result cards and review cards. Pure DOM reads,
// no requests of our own. Every function takes the document so it can be tested.
(function (root) {
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const text = (el) => (el ? clean(el.textContent) : "");
  const q = (el, sels) => {
    for (const s of sels) {
      const f = el.querySelector(s);
      if (f) return f;
    }
    return null;
  };

  function hashText(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return "h" + (h >>> 0).toString(36);
  }

  const money = (s) => {
    const m = String(s || "").replace(/,/g, "").match(/\$\s*(\d+(?:\.\d{1,2})?)/);
    return m ? Number(m[1]) : null;
  };
  const stars = (s) => {
    const m = String(s || "").match(/(\d(?:\.\d)?)\s*(?:out of|of|\/)\s*5/i);
    return m ? Number(m[1]) : null;
  };
  const count = (s) => {
    const m = String(s || "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(k|K)?/);
    if (!m) return null;
    return Math.round(Number(m[1]) * (m[2] ? 1000 : 1));
  };
  function isoDate(s) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? clean(s) : new Date(t).toISOString().slice(0, 10);
  }
  // English unless it is mostly something else (Amazon also shows "reviews from other countries")
  function langOf(s) {
    if (/[぀-ヿ一-鿿가-힯]/.test(s)) return "";
    if (/[äöüßàâçéèêëîïôûùÿñ¿¡]/i.test(s) && !/\b(the|and|it|is|was|this)\b/i.test(s)) return "";
    return "en";
  }

  // ---------------------------------------------------------------- matching
  // A listing matches a candidate when every word of the English brand AND every word of
  // one of its English model names appear as whole words in the title. Accessories
  // ("Replacement filter for ...", "Compatible with ...") are never the product itself.
  const ACCESSORY = /\b(replacement|compatible|for use with|fits?\b|filters? for|cover for|case for|protector|accessor(y|ies) for|parts? for|remote for|stand for|mount for)\b/i;
  const words = (s) => String(s || "").toLowerCase().split(/[^0-9a-z]+/).filter(Boolean);
  // "AC-M15-SC", "ACM15SC" and "AC M15 SC" are the same model code: true when the
  // model's letters/digits equal a run of consecutive whole words of the title
  function compactRun(titleWords, name) {
    const target = words(name).join("");
    if (target.length < 4) return false;
    for (let i = 0; i < titleWords.length; i++) {
      let acc = "";
      for (let j = i; j < titleWords.length && acc.length < target.length; j++) {
        acc += titleWords[j];
        if (acc === target) return true;
      }
    }
    return false;
  }
  function englishMatches(title, en) {
    if (!en || !title || ACCESSORY.test(title)) return false;
    const tw = words(title);
    const have = new Set(tw);
    const brand = words(en.brand);
    if (brand.length && !brand.every((w) => have.has(w)) && !compactRun(tw, en.brand)) return false;
    return [en.model, ...(en.aliases || [])].some((name) => {
      const ws = words(name).filter((w) => !brand.includes(w));
      // a model name needs something specific: a digit or at least two words
      if (!ws.length || !(ws.some((w) => /\d/.test(w)) || ws.length >= 2)) return false;
      return ws.every((w) => have.has(w)) || compactRun(tw, ws.join(" "));
    });
  }

  // ---------------------------------------------------------------- search results
  function amazonSearch(doc) {
    const out = [];
    const seen = new Set();
    for (const card of doc.querySelectorAll("[data-component-type='s-search-result'][data-asin]")) {
      const asin = card.getAttribute("data-asin");
      if (!/^[A-Z0-9]{10}$/.test(asin || "") || seen.has(asin)) continue;
      const h2 = card.querySelector("h2");
      const title = clean((h2 && (h2.getAttribute("aria-label") || h2.textContent)) || "").replace(/^Sponsored Ad - /i, "");
      if (title.length < 6) continue;
      seen.add(asin);
      const ratingEl = card.querySelector("[aria-label*='out of 5 stars'], .a-icon-alt");
      const countEl = q(card, ["[aria-label$='ratings']", "a[href*='customerReviews'] span", "[data-csa-c-content-id*='ratings-count']"]);
      out.push({
        site: "amazon",
        id: asin,
        url: `https://www.amazon.com/dp/${asin}`,
        title: title.slice(0, 160),
        price: money(text(card.querySelector(".a-price .a-offscreen"))),
        currency: "USD",
        rating: stars(ratingEl ? ratingEl.getAttribute("aria-label") || ratingEl.textContent : ""),
        reviews: countEl ? String(count(countEl.getAttribute("aria-label") || countEl.textContent) || "") : "",
        shop: "",
        is_ad: /\bSponsored\b/.test(text(q(card, [".puis-sponsored-label-text", ".s-sponsored-label-text", ".puis-label-popover"]))) ||
          /^Sponsored Ad/i.test((h2 && h2.getAttribute("aria-label")) || ""),
      });
    }
    return out;
  }

  function ebaySearch(doc) {
    const out = [];
    const seen = new Set();
    const cards = doc.querySelectorAll("li.s-item, li.s-card, .srp-results li[data-listingid], ul.srp-results > li");
    for (const card of cards) {
      const a = card.querySelector("a[href*='/itm/']");
      if (!a) continue;
      const m = a.href.match(/\/itm\/(?:[^/?#]+\/)?(\d{9,})/);
      if (!m || seen.has(m[1])) continue;
      const title = text(q(card, [".s-item__title", ".s-card__title", "[role='heading']", "h3"]))
        .replace(/^New Listing\s*/i, "").replace(/Opens in a new window or tab$/i, "").trim();
      if (title.length < 6 || /^Shop on eBay$/i.test(title)) continue;
      seen.add(m[1]);
      const all = text(card);
      const rc = text(q(card, [".s-item__reviews-count", "[class*='reviews-count']", "[class*='product-ratings']"]));
      const ratings = (rc || all).match(/(?:^|[^\d.,$])([\d,]+)\s*product ratings?/i);
      out.push({
        site: "ebay",
        id: m[1],
        url: `https://www.ebay.com/itm/${m[1]}`,
        title: title.slice(0, 160),
        price: money(text(q(card, [".s-item__price", ".s-card__price", "[class*='price']"]))),
        currency: "USD",
        rating: stars(all),
        // only catalog products have product reviews; the count is shown as "N product ratings"
        reviews: ratings ? ratings[1].replace(/,/g, "") : "",
        shop: "",
        is_ad: false,
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- reviews
  function amazonReviews(doc) {
    const out = [];
    for (const r of doc.querySelectorAll("[data-hook='review']")) {
      const bodyEl = r.querySelector("[data-hook='review-body']");
      // collapsed bodies keep the full text in the same node; drop the "Read more" link text
      const body = text(bodyEl).replace(/\s*Read more$/i, "");
      if (!body) continue;
      const titleEl = r.querySelector("[data-hook='review-title'], [data-hook='review-title-content']");
      let title = "";
      if (titleEl) {
        const spans = [...titleEl.querySelectorAll("span")].map(text).filter((t) => t && !/out of 5 stars/i.test(t));
        title = spans.length ? spans[spans.length - 1] : text(titleEl).replace(/^[\d.]+ out of 5 stars\s*/i, "");
      }
      const dateRaw = text(r.querySelector("[data-hook='review-date']"));
      const dm = dateRaw.match(/Reviewed in (.+?) on (.+)$/i);
      const starEl = r.querySelector("[data-hook='review-star-rating'], [data-hook='cmps-review-star-rating']");
      const helpful = text(r.querySelector("[data-hook='helpful-vote-statement']"));
      const all = text(r);
      const rid = r.getAttribute("id") || "";
      const content = title && !body.startsWith(title) ? `${title}\n${body}` : body;
      out.push({
        id: `amazon:${/^R[A-Z0-9]{6,}$/.test(rid) ? rid : hashText(text(r.querySelector(".a-profile-name")) + "|" + dateRaw + "|" + body)}`,
        site: "amazon",
        kind: "review",
        lang: langOf(body),
        content,
        title,
        date: dm ? isoDate(dm[2]) : isoDate(dateRaw),
        reviewed_in: dm ? dm[1] : "",
        score: stars(starEl ? text(starEl) : ""),
        sku: text(r.querySelector("[data-hook='format-strip']")).slice(0, 200),
        user: text(r.querySelector(".a-profile-name")),
        user_verified: false,
        likes: /^One person/i.test(helpful) ? 1 : helpful ? count(helpful) : null,
        image_count: r.querySelectorAll("[data-hook='review-image-tile'], img.review-image-tile").length,
        verified_purchase: Boolean(r.querySelector("[data-hook='avp-badge'], [data-hook='avp-badge-linkless']")),
        vine: /Vine Customer Review of Free Product|Vine Voice/i.test(all),
        platform_ad_flag: false,
        append_content: "",
      });
    }
    return out;
  }

  function ebayReviews(doc) {
    const out = [];
    const cards = doc.querySelectorAll(".ebay-review-section, [class*='review-item'][class*='card'], .x-review-section .review");
    for (const r of cards) {
      const body = text(q(r, [".review-item-content", "[class*='review-item-content']", "[itemprop='reviewBody']", "p"]));
      if (!body) continue;
      const title = text(q(r, [".review-item-title", "[class*='review-item-title']", "h3", "h4"]));
      const user = text(q(r, [".review-item-author", "[class*='review-item-author']", "[itemprop='author']"]));
      const date = text(q(r, [".review-item-date", "[class*='review-item-date']", "[itemprop='datePublished']"]));
      const starEl = q(r, ["[aria-label*='out of 5']", ".star-rating", "[class*='star-rating']"]);
      const attrs = text(q(r, [".review-attr", "[class*='review-attr']"]));
      const helpful = text(q(r, [".positive-h-c", "[class*='helpful'] [class*='count']"]));
      const content = title && !body.startsWith(title) ? `${title}\n${body}` : body;
      out.push({
        id: `ebay:${hashText(user + "|" + date + "|" + body)}`,
        site: "ebay",
        kind: "review",
        lang: langOf(body),
        content,
        title,
        date: isoDate(date),
        score: stars(starEl ? starEl.getAttribute("aria-label") || text(starEl) : ""),
        sku: (attrs.match(/Condition:\s*([^|]+)/i) || [])[1] ? `Condition: ${clean(attrs.match(/Condition:\s*([^|]+)/i)[1])}` : "",
        user,
        user_verified: false,
        likes: helpful ? count(helpful) : null,
        image_count: r.querySelectorAll("img").length,
        verified_purchase: /Verified purchase:\s*Yes/i.test(attrs),
        vine: false,
        platform_ad_flag: false,
        append_content: "",
      });
    }
    return out;
  }

  // On an eBay item page: the link to the product's full review list, if the item has one.
  function ebayAllReviewsLink(doc) {
    for (const a of doc.querySelectorAll("a[href*='/urw/'], a[href*='product-reviews']")) {
      if (/product-reviews/.test(a.href)) return a.href;
    }
    return null;
  }

  function ebayNextPage(doc) {
    const a = doc.querySelector("a.pagination__next, a[rel='next'], a[aria-label='Next page'], a[aria-label='Go to next page']");
    return a && a.href && a.getAttribute("aria-disabled") !== "true" ? a.href : null;
  }

  const api = {
    englishMatches, amazonSearch, ebaySearch, amazonReviews, ebayReviews, ebayAllReviewsLink, ebayNextPage,
    searchCandidates: (site, doc) => (site === "amazon" ? amazonSearch(doc) : site === "ebay" ? ebaySearch(doc) : []),
    reviews: (site, doc) => (site === "amazon" ? amazonReviews(doc) : site === "ebay" ? ebayReviews(doc) : []),
  };
  root.PurePickIntl = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
