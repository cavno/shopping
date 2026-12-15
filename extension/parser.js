// PurePick generic parser for e-commerce reviews and social-media posts/comments.
// Response formats change often, so instead of hard-coding one shape we walk the
// JSON and pick out arrays whose items look like user-written content.
// A trimmed copy of each raw item is kept so the parser can be tuned on real samples.
(function (root) {
  const TEXT_KEYS = [
    // e-commerce
    "content", "reviewWordContent", "rateContent", "commentData", "commentContent",
    "reviewContent", "feedback", "evaluation",
    // social
    "desc", "text_raw", "text", "excerpt", "display_title", "title", "comment",
    // follow-up objects
    "appendedFeedback", "appendFeedback", "appendContent", "appendedWordContent",
  ];
  const TITLE_KEYS = ["title", "display_title", "question_title"];
  const ID_KEYS = [
    "id", "guid", "reviewId", "commentId", "rateId", "feedId", "evaluationId",
    "note_id", "aweme_id", "cid", "mid", "idstr",
  ];
  const DATE_KEYS = [
    "creationTime", "commentDate", "reviewDate", "rateDate", "date", "createTime",
    "created", "gmtCreate", "feedbackDate", "create_time", "created_at",
    "created_time", "time", "publish_time", "updated_time",
  ];
  const SCORE_KEYS = ["score", "commentScore", "star", "rating", "rateStar", "goldStar"];
  const SKU_KEYS = [
    "skuText", "productColor", "productSize", "auctionSku", "skuInfo", "wareAttribute",
    "skuValueStr", "skuMap", "skuDesc",
  ];
  const USER_OBJ_KEYS = ["user", "author", "user_info", "userInfo"];
  const USER_NAME_KEYS = [
    "nickname", "userNickName", "userNick", "displayUserNick", "userName",
    "screen_name", "name", "nick_name",
  ];
  const LEVEL_KEYS = ["userLevelName", "userLevel", "plusAvailable", "userVipLevel", "userStar", "tmallSweetLevel"];
  const LIKE_KEYS = ["likeCount", "liked_count", "digg_count", "voteup_count", "attitudes_count", "like_count", "usefulVoteCount", "praiseCnt"];
  const COMMENT_COUNT_KEYS = ["commentCount", "comment_count", "comments_count", "sub_comment_count", "replyCount", "replyCnt"];
  const COLLECT_KEYS = ["collected_count", "collect_count", "favorite_count"];
  const IMAGE_KEYS = [
    "images", "pictureInfoList", "pics", "picUrls", "reviewPicPathList", "imageList",
    "photos", "largePicUrls", "image_list", "pic_ids", "feedPicPathList", "feedPicList",
  ];
  // wrapper objects that hold the real post (search results etc.)
  const UNWRAP_KEYS = ["note_card", "aweme_info", "mblog", "object", "target", "note", "comment_info"];
  const APPEND_OBJ = /append|after|followup|addition|again/i;
  const DAYS_KEYS = ["afterDays", "intervalDay", "appendDays", "dayAfterConfirm"];
  const MAX_DEPTH = 9;

  const ECOMMERCE = new Set(["jd", "taobao", "tmall"]);

  function maybeParseString(v) {
    if (typeof v === "string") {
      const t = v.trim();
      if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
        try {
          return JSON.parse(t);
        } catch (_) {}
      }
    }
    return v;
  }

  function stripHtml(s) {
    return String(s)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function isObj(v) {
    return v && typeof v === "object" && !Array.isArray(v);
  }

  function pick(obj, keys) {
    for (const k of keys) {
      const v = obj[k];
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  }

  function unwrap(obj) {
    for (const k of UNWRAP_KEYS) {
      if (isObj(obj[k]) && textOf(obj[k])) return { ...obj[k], __wrapper: k };
    }
    return obj;
  }

  function textOf(obj) {
    // prefer the longest candidate text field (title + desc both exist on posts)
    let best = "";
    for (const k of TEXT_KEYS) {
      let v = obj[k];
      if (isObj(v)) v = pick(v, TEXT_KEYS);
      if (typeof v === "string") {
        const t = stripHtml(v);
        if (t.length > best.length) best = t;
      }
    }
    return best;
  }

  function nested(obj, objKeys, keys) {
    for (const ok of objKeys) {
      if (isObj(obj[ok])) {
        const v = pick(obj[ok], keys);
        if (v !== undefined) return v;
      }
    }
    return undefined;
  }

  function pickDeep(obj, keys) {
    // look on the item itself, then one level down (interact_info, statistics, ...)
    const v = pick(obj, keys);
    if (v !== undefined) return v;
    for (const val of Object.values(obj)) {
      if (isObj(val)) {
        const w = pick(val, keys);
        if (w !== undefined && typeof w !== "object") return w;
      }
    }
    return undefined;
  }

  function looksLikeItem(obj) {
    if (!isObj(obj)) return false;
    const o = unwrap(obj);
    const t = textOf(o);
    if (!t || t.length < 2) return false;
    return (
      pick(o, ID_KEYS) !== undefined ||
      pick(o, DATE_KEYS) !== undefined ||
      pick(o, SCORE_KEYS) !== undefined ||
      pick(o, USER_NAME_KEYS) !== undefined ||
      USER_OBJ_KEYS.some((k) => isObj(o[k]))
    );
  }

  function toNumber(v) {
    if (v === undefined || v === null || v === "") return null;
    if (typeof v === "number") return v;
    const s = String(v).trim();
    const m = s.match(/^([\d.]+)\s*(万|w|k|千)?/i);
    if (!m) return null;
    let n = parseFloat(m[1]);
    if (m[2] === "万" || /w/i.test(m[2] || "")) n *= 10000;
    else if (m[2] === "千" || /k/i.test(m[2] || "")) n *= 1000;
    return Number.isFinite(n) ? n : null;
  }

  function normDate(v) {
    if (v === undefined || v === null || v === "") return null;
    if (typeof v === "number" || /^\d{10,13}$/.test(String(v))) {
      const n = Number(v);
      const ms = n < 1e12 ? n * 1000 : n;
      return new Date(ms).toISOString();
    }
    return String(v);
  }

  function findAppend(obj) {
    for (const k of Object.keys(obj)) {
      if (!APPEND_OBJ.test(k)) continue;
      let v = maybeParseString(obj[k]);
      if (Array.isArray(v)) v = v[0];
      if (isObj(v)) {
        const t = textOf(v) || (typeof v.appendedWordContent === "string" ? v.appendedWordContent : "");
        if (t) {
          return {
            images: Math.max(...["appendFeedPicPathList", "appendFeedPicList", "pics", "images"].map((k) => (Array.isArray(v[k]) ? v[k].length : 0))),
            content: t.trim(),
            date: normDate(pick(v, DATE_KEYS)),
            days: toNumber(pick(v, DAYS_KEYS)),
          };
        }
      } else if (typeof v === "string" && v.trim().length >= 2 && /content|text|word/i.test(k)) {
        return { content: v.trim(), date: null, days: null };
      }
    }
    return null;
  }

  function skuText(obj) {
    if (typeof obj.skuValueStr === "string" && obj.skuValueStr.trim()) return obj.skuValueStr.trim().slice(0, 200);
    const parts = [];
    for (const k of SKU_KEYS) {
      const v = obj[k];
      if (typeof v === "string" && v.trim()) parts.push(v.trim());
      else if (isObj(v)) parts.push(Object.entries(v).map(([a, b]) => `${a}:${b}`).join(" "));
    }
    return parts.join(" ").slice(0, 200);
  }

  function imageCount(obj) {
    let n = 0;
    for (const k of IMAGE_KEYS) {
      const v = maybeParseString(obj[k]);
      if (Array.isArray(v)) n = Math.max(n, v.length);
    }
    if (Array.isArray(obj.videos)) n += obj.videos.length;
    return n;
  }

  function trimRaw(obj, depth = 0) {
    if (depth > 4) return undefined;
    if (Array.isArray(obj)) return obj.slice(0, 10).map((x) => trimRaw(x, depth + 1));
    if (isObj(obj)) {
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string" && /^https?:\/\//.test(v)) continue; // drop media urls
        out[k] = trimRaw(v, depth + 1);
      }
      return out;
    }
    if (typeof obj === "string") return obj.slice(0, 3000);
    return obj;
  }

  function userInfo(o) {
    let name = pick(o, ["nickname", "userNickName", "userNick", "displayUserNick", "userName", "screen_name"]);
    if (name === undefined) name = nested(o, USER_OBJ_KEYS, USER_NAME_KEYS);
    let verified = false;
    let followers = null;
    let verifiedReason = "";
    for (const k of USER_OBJ_KEYS) {
      const u = o[k];
      if (!isObj(u)) continue;
      if (u.verified === true || u.is_verified === true || (u.verified_type !== undefined && u.verified_type >= 0)) verified = true;
      if (u.custom_verify || u.enterprise_verify_reason || u.verified_reason) {
        verified = true;
        verifiedReason = String(u.custom_verify || u.enterprise_verify_reason || u.verified_reason);
      }
      if (Array.isArray(u.badge) && u.badge.length) verified = true;
      const f = toNumber(pick(u, ["followers_count", "follower_count", "fans", "fansCount"]));
      if (f !== null) followers = f;
    }
    return {
      user: typeof name === "string" ? name : "",
      user_verified: verified,
      user_verified_reason: verifiedReason.slice(0, 100),
      user_followers: followers,
    };
  }

  function repeatBuyer(o) {
    if (o.isRepeatBuyer === true || o.repurchase === true) return true;
    const ex = o.extraInfoMap;
    if (isObj(ex) && typeof ex.repurchaseCountOneTip === "string" && /买过\s*[2-9]|买过\s*\d{2,}/.test(ex.repurchaseCountOneTip)) return true;
    return false;
  }

  function normalize(item, site, kindHint) {
    const o = unwrap(item);
    const append = ECOMMERCE.has(site) ? findAppend(o) : null;
    const id = pick(o, ID_KEYS);
    const levelRaw = pick(o, LEVEL_KEYS);
    const titleRaw = pick(o, TITLE_KEYS);
    const title = typeof titleRaw === "string" ? stripHtml(titleRaw) : "";
    let content = textOf(o);
    if (title && content !== title && !content.startsWith(title)) content = `${title}\n${content}`;
    let kind = kindHint;
    if (ECOMMERCE.has(site)) kind = "review";
    const ad = o.is_ad === true || o.isAd === true || o.ad !== undefined && o.ad !== null && o.ad !== false;
    return {
      id: id !== undefined ? String(id) : null,
      site,
      kind,
      content,
      date: normDate(pick(o, DATE_KEYS)),
      score: toNumber(pick(o, SCORE_KEYS)),
      sku: skuText(o),
      ...userInfo(o),
      user_level: levelRaw === undefined ? "" : String(levelRaw),
      likes: toNumber(pickDeep(o, LIKE_KEYS)),
      comments_count: toNumber(pickDeep(o, COMMENT_COUNT_KEYS)),
      collects: toNumber(pickDeep(o, COLLECT_KEYS)),
      image_count: imageCount(o),
      platform_ad_flag: Boolean(ad),
      repeat_buyer: repeatBuyer(o),
      append_content: append ? append.content : "",
      append_date: append ? append.date : null,
      append_days: append ? append.days : toNumber(pick(o, DAYS_KEYS)),
      append_image_count: append && append.images ? append.images : 0,
      raw: trimRaw(item),
    };
  }

  function walk(node, depth, out, seen) {
    if (depth > MAX_DEPTH || node === null || node === undefined) return;
    node = maybeParseString(node);
    if (Array.isArray(node)) {
      if (seen.has(node)) return;
      seen.add(node);
      const objs = node.filter(isObj);
      if (objs.length) {
        const hits = objs.filter(looksLikeItem);
        if (hits.length && hits.length >= Math.ceil(objs.length / 2)) {
          out.push(...hits);
          // still descend for nested comment lists (e.g. sub_comments), but not into text
          for (const h of hits) {
            for (const [k, v] of Object.entries(h)) {
              if (Array.isArray(v) && /comment|repl/i.test(k)) walk(v, depth + 1, out, seen);
            }
          }
          return;
        }
      }
      for (const x of node) walk(x, depth + 1, out, seen);
      return;
    }
    if (typeof node === "object") {
      for (const v of Object.values(node)) walk(v, depth + 1, out, seen);
    }
  }

  function hashText(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return "h" + (h >>> 0).toString(36);
  }

  function parseItems(json, site, url) {
    const items = [];
    walk(json, 0, items, new Set());
    const kindHint = /comment|reply|replies/i.test(url || "") ? "comment" : "post";
    return items.map((it) => {
      const r = normalize(it, site, kindHint);
      r.id = `${site}:${r.id || hashText((r.user || "") + "|" + (r.date || "") + "|" + r.content)}`;
      return r;
    });
  }

  function siteFromHost(host) {
    if (/(^|\.)jd\.(com|hk)$/.test(host)) return "jd";
    if (/(^|\.)tmall\.(com|hk)$/.test(host)) return "tmall";
    if (/(^|\.)taobao\.com$/.test(host)) return "taobao";
    if (/(^|\.)xiaohongshu\.com$/.test(host)) return "xiaohongshu";
    if (/(^|\.)zhihu\.com$/.test(host)) return "zhihu";
    if (/(^|\.)weibo\.(com|cn)$/.test(host)) return "weibo";
    if (/(^|\.)douyin\.com$/.test(host)) return "douyin";
    if (/(^|\.)amazon\.com$/.test(host)) return "amazon";
    if (/(^|\.)ebay\.com$/.test(host)) return "ebay";
    return "other";
  }

  // Page context: product id on shop pages, search keyword on social pages.
  function pageContext(href, title) {
    let u;
    try {
      u = new URL(href);
    } catch (_) {
      return { site: "other", item_id: null, keyword: "", title: title || "" };
    }
    const site = siteFromHost(u.hostname);
    let itemId = null;
    if (site === "jd") {
      const m = u.pathname.match(/(\d+)\.html/);
      itemId = m ? m[1] : null;
    } else if (site === "tmall" || site === "taobao") {
      itemId = u.searchParams.get("id");
    } else if (site === "amazon") {
      const m = u.pathname.match(/\/(?:dp|gp\/product|product-reviews)\/([A-Z0-9]{10})/);
      itemId = m ? m[1] : null;
    } else if (site === "ebay") {
      const m = u.pathname.match(/\/itm\/(?:[^/]+\/)?(\d{9,})/);
      itemId = m ? m[1] : null;
    }
    const keyword =
      u.searchParams.get("keyword") || u.searchParams.get("q") || u.searchParams.get("query") ||
      u.searchParams.get("search_keyword") || u.searchParams.get("k") || u.searchParams.get("_nkw") || "";
    return { site, item_id: itemId, keyword, title: title || "", url: href };
  }

  // Re-normalize one stored item from its kept raw copy (after parser fixes).
  function reparseRaw(raw, site, kind) {
    if (!raw) return null;
    const r = normalize(raw, site, kind === "comment" ? "comment" : "post");
    return r;
  }

  const PARSER_VERSION = 2;
  const api = { PARSER_VERSION, parseItems, reparseRaw, pageContext, siteFromHost, ECOMMERCE: [...ECOMMERCE] };
  root.PurePickParser = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
