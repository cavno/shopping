// PurePick DOM Extractors
// Strictly reads ONLY currently visible DOM elements on the page the user has opened.
// Never crawls background links, never bypasses login walls or anti-bot challenges.

(function () {
  function firstText(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent && el.textContent.trim()) {
        return el.textContent.trim().replace(/\s+/g, " ");
      }
    }
    return "";
  }

  function parsePrice(text) {
    if (!text) return null;
    const m = text.replace(/,/g, "").match(/(\d+(?:\.\d{1,2})?)/);
    return m ? parseFloat(m[1]) : null;
  }

  function parseFollowupDays(text) {
    if (!text) return 0;
    const mDay = text.match(/(\d+)\s*天后/);
    if (mDay) return parseInt(mDay[1], 10);
    const mMonth = text.match(/(\d+)\s*个月后/);
    if (mMonth) return parseInt(mMonth[1], 10) * 30;
    if (/半年后/.test(text)) return 180;
    if (/一年后|1年后/.test(text)) return 365;
    if (/追评|追加/.test(text)) return 30;
    return 0;
  }

  function detectPlatform(hostname) {
    if (hostname.includes("jd.com") || hostname.includes("jd.hk")) return "jd";
    if (hostname.includes("tmall.com") || hostname.includes("tmall.hk")) return "tmall";
    if (hostname.includes("taobao.com")) return "taobao";
    if (hostname.includes("yangkeduo.com")) return "pdd";
    if (hostname.includes("zhihu.com")) return "zhihu";
    if (hostname.includes("xiaohongshu.com")) return "xiaohongshu";
    if (hostname.includes("smzdm.com")) return "smzdm";
    if (hostname.includes("tousu.sina.com.cn")) return "heimao";
    return "other";
  }

  function collectReviews(platform, itemSelectors, contentSelectors, metaSelectors, maxItems = 40) {
    const reviews = [];
    const seen = new Set();
    for (const itemSel of itemSelectors) {
      const nodes = document.querySelectorAll(itemSel);
      if (!nodes.length) continue;
      for (const node of nodes) {
        if (reviews.length >= maxItems) break;
        let content = "";
        for (const cSel of contentSelectors) {
          const cEl = node.querySelector(cSel);
          if (cEl && cEl.textContent.trim()) {
            content = cEl.textContent.trim().replace(/\s+/g, " ");
            break;
          }
        }
        if (!content) {
          content = (node.textContent || "").trim().replace(/\s+/g, " ");
        }
        if (!content || content.length < 3 || seen.has(content)) continue;
        seen.add(content);

        let metaText = "";
        for (const mSel of metaSelectors) {
          const mEl = node.querySelector(mSel);
          if (mEl && mEl.textContent) metaText += " " + mEl.textContent.trim();
        }
        const fullText = node.textContent || "";
        const daysAfter = parseFollowupDays(metaText + " " + fullText);
        const isRepeat = /回头客|复购|多次购买|老顾客|老用户/.test(fullText);
        const isFollowup = daysAfter > 0 || /追评|追加评论/.test(fullText);
        const isQa = /问大家|已购.*回答/.test(fullText);
        const hasMedia = Boolean(node.querySelector("img[src*='comment'], img[src*='rate'], video"));

        reviews.push({
          platform,
          source_type: isQa ? "qa_answer" : isFollowup ? "followup_review" : "initial_review",
          author_tag: isRepeat ? "回头客" : /PLUS/i.test(fullText) ? "PLUS会员" : "",
          is_repeat_buyer: isRepeat,
          is_verified_purchase: true,
          days_after_purchase: daysAfter,
          rating: null,
          content: content.slice(0, 800),
          has_media: hasMedia,
        });
      }
      if (reviews.length > 0) break;
    }
    return reviews;
  }

  function extractJD() {
    const title = firstText([".sku-name", "#itemName", "h1"]) || document.title;
    const priceText = firstText([".p-price .price", ".J-p-price", "[class*='price'] .num"]);
    const shopName = firstText([".J-hove-wrap .name a", ".shopName", "[class*='shop-name']"]) || "京东店铺";
    const isSelf = /自营/.test(shopName) || Boolean(document.querySelector(".u-jd, [class*='self-operated']"));
    const skuSpec = firstText(["#choose-attrs .selected", "[class*='sku-selected']"]);
    const reviews = collectReviews(
      "jd",
      [".comment-item", "[class*='comment-item']", ".askAnswer-item"],
      [".comment-con", ".append-comment .comment-con", "[class*='comment-content']", ".answer-con"],
      [".order-info", ".comment-time", ".append-time", ".user-level"]
    );
    return {
      platform: "jd",
      title,
      shop_name: shopName,
      shop_type: isSelf ? "self_operated" : /旗舰店/.test(shopName) ? "flagship" : "authorized",
      listed_price: parsePrice(priceText),
      sku_spec_text: skuSpec,
      warranty_months: isSelf ? 24 : 12,
      reviews,
    };
  }

  function extractTaobaoTmall(platform) {
    const title =
      firstText(["h1[class*='mainTitle']", ".tb-main-title", ".tb-detail-hd h1", "h1"]) || document.title;
    const priceText = firstText([
      "[class*='priceText']",
      "[class*='originPrice']",
      ".tm-price",
      ".tb-rmb-num",
    ]);
    const shopName =
      firstText(["[class*='shopName']", ".slogo-shopname", ".tb-shop-name a"]) ||
      (platform === "tmall" ? "天猫店铺" : "淘宝店铺");
    const skuSpec = firstText(["[class*='isSelected']", ".tb-selected a"]);
    const reviews = collectReviews(
      platform,
      ["[class*='Comment--']", ".rate-grid tr", "[class*='review-item']"],
      ["[class*='content--']", ".tm-rate-fulltxt", ".tb-tbcr-content"],
      ["[class*='meta--']", ".tm-rate-date", "[class*='append']"]
    );
    return {
      platform,
      title,
      shop_name: shopName,
      shop_type: /官方旗舰店|旗舰店/.test(shopName) ? "flagship" : "third_party",
      listed_price: parsePrice(priceText),
      sku_spec_text: skuSpec,
      warranty_months: /旗舰店/.test(shopName) ? 24 : 12,
      reviews,
    };
  }

  function extractPdd() {
    const title = firstText(["h1", "[class*='goods-name']", "[class*='title']"]) || document.title;
    const priceText = firstText(["[class*='price-num']", "[class*='group-price']", "[class*='price']"]);
    const shopName = firstText(["[class*='mall-name']", "[class*='shop-name']"]) || "拼多多店铺";
    const isSubsidy = /百亿补贴/.test(document.body.innerText.slice(0, 2000));
    const reviews = collectReviews(
      "pdd",
      ["[class*='review-item']", "[class*='comment-item']"],
      ["[class*='review-content']", "[class*='comment-text']"],
      ["[class*='review-time']", "[class*='append']"]
    );
    return {
      platform: "pdd",
      title,
      shop_name: isSubsidy && !shopName.includes("百亿补贴") ? `${shopName} (百亿补贴)` : shopName,
      shop_type: /旗舰店/.test(shopName) ? "flagship" : "third_party",
      listed_price: parsePrice(priceText),
      sku_spec_text: "",
      warranty_months: 12,
      reviews,
    };
  }

  function extractCommunityPost(platform) {
    const title = firstText(["h1", ".QuestionHeader-title", "#detail-title", ".title"]) || document.title;
    const bodyEl =
      document.querySelector(".RichContent-inner, #detail-desc, .note-text, article, .article-content") ||
      document.body;
    const text = (bodyEl.textContent || "").trim().replace(/\s+/g, " ").slice(0, 1200);
    const reviews = text
      ? [
          {
            platform,
            source_type: platform === "heimao" ? "complaint" : "community_post",
            author_tag: platform === "heimao" ? "黑猫投诉用户" : "社区发帖",
            is_repeat_buyer: false,
            is_verified_purchase: platform === "heimao",
            days_after_purchase: 0,
            rating: platform === "heimao" ? 1.5 : null,
            content: text,
            has_media: false,
          },
        ]
      : [];
    return {
      platform,
      title,
      shop_name: "",
      shop_type: "third_party",
      listed_price: null,
      sku_spec_text: "",
      warranty_months: 12,
      reviews,
    };
  }

  window.__PUREPICK_EXTRACT__ = function () {
    const platform = detectPlatform(window.location.hostname);
    let data;
    if (platform === "jd") {
      data = extractJD();
    } else if (platform === "tmall" || platform === "taobao") {
      data = extractTaobaoTmall(platform);
    } else if (platform === "pdd") {
      data = extractPdd();
    } else {
      data = extractCommunityPost(platform);
    }
    return {
      ...data,
      page_url: window.location.href,
      captured_source: "extension",
    };
  };
})();
