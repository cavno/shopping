// PurePick driver (extension's isolated world).
// Only acts when the collector (background.js) tells it to, during a collection
// job the user started. It scrolls and clicks like a slow reader; hook.js and
// bridge.js record whatever the page loads as a result.
(function () {
  const S = window.PurePickSites;
  let stopped = false;
  let running = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const added = () => window.__ppAdded || 0;

  function progress(text, extra = {}) {
    chrome.runtime.sendMessage({ type: "PP_PROGRESS", text, added: added(), ...extra });
  }

  function isBlocked() {
    if (S.BLOCK_URL.test(location.href)) return true;
    const body = document.body ? document.body.innerText.slice(0, 5000) : "";
    if (!S.BLOCK_TEXT.test(body)) return false;
    // only treat as blocked when the challenge is visible as an overlay/iframe or the page is mostly the challenge
    const iframeChallenge = [...document.querySelectorAll("iframe")].some((f) =>
      /captcha|verify|punish|login|passport/i.test(f.src || "")
    );
    return iframeChallenge || body.length < 1500;
  }

  async function waitIfBlocked() {
    if (!isBlocked()) return;
    chrome.runtime.sendMessage({ type: "PP_BLOCKED", url: location.href });
    while (isBlocked() && !stopped) {
      chrome.runtime.sendMessage({ type: "PP_HEARTBEAT" });
      await sleep(3000);
    }
    if (!stopped) {
      chrome.runtime.sendMessage({ type: "PP_UNBLOCKED" });
      await sleep(rand(2000, 4000));
    }
  }

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0";
  }

  // Find a clickable element whose own visible text matches one of the patterns.
  function findByText(patterns, { exclude } = {}) {
    const nodes = document.querySelectorAll("a, button, span, div, li, p, [role='tab'], [role='button']");
    for (const re of patterns) {
      for (const el of nodes) {
        if (exclude && exclude.has(el)) continue;
        const t = (el.innerText || "").trim();
        if (!t || t.length > 24) continue;
        if (!re.test(t)) continue;
        // prefer the innermost match
        const child = [...el.children].find((c) => re.test((c.innerText || "").trim()));
        if (child) continue;
        if (visible(el)) return el;
      }
    }
    return null;
  }

  async function click(el) {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    await sleep(rand(600, 1200));
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    el.click();
    await sleep(rand(S.PACE.clickMin, S.PACE.clickMax));
  }

  // The element that scrolls the review list: a drawer/modal if one is open, else the window.
  function scrollTarget() {
    let best = null;
    let bestArea = 0;
    for (const el of document.querySelectorAll("div, section, ul, aside")) {
      if (el.scrollHeight <= el.clientHeight + 80 || el.clientHeight < 200) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy !== "auto" && oy !== "scroll") continue;
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        best = el;
        bestArea = area;
      }
    }
    return best;
  }

  async function scrollOnce() {
    const t = scrollTarget();
    const dy = window.innerHeight * rand(0.6, 0.95);
    if (t) t.scrollBy({ top: dy, behavior: "smooth" });
    else window.scrollBy({ top: dy, behavior: "smooth" });
    await sleep(rand(S.PACE.scrollMin, S.PACE.scrollMax));
    // occasionally pause longer, like reading
    if (Math.random() < 0.15) await sleep(rand(3000, 7000));
  }

  // Scroll / page through a list until nothing new arrives or the cap is hit.
  async function drainList(label, cfg, cap) {
    const start = added();
    let idle = 0;
    while (!stopped && idle < 4 && added() - start < cap) {
      await waitIfBlocked();
      const before = added();
      await scrollOnce();
      const next = cfg.nextPage && findByText(cfg.nextPage);
      if (next) await click(next);
      if (added() > before) idle = 0;
      else idle++;
      progress(`${label}：已记录 ${added() - start} 条`);
    }
    return added() - start;
  }

  // ---- commands ----

  // Candidates from the search API responses the page loaded (works even when
  // result cards have no plain links).
  const PID_KEYS = ["wareId", "skuId", "item_id", "itemId", "nid", "auctionId"];
  const PTITLE_KEYS = ["wareName", "title", "raw_title", "itemName", "name"];
  const PPRICE_KEYS = ["jdPrice", "realPrice", "price", "view_price", "priceShow", "finalPrice"];
  const PCOUNT_KEYS = ["commentFuzzy", "commentCount", "comment_count", "realSales", "view_sales", "sales"];
  const PSHOP_KEYS = ["shopName", "nick", "shop_name"];
  const strip = (s) => String(s).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  function pickKey(o, keys) {
    for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
    return undefined;
  }
  function candidatesFromJson(siteKey) {
    const out = [];
    const seen = new Set();
    const walk = (node, depth) => {
      if (!node || depth > 9) return;
      if (Array.isArray(node)) return node.forEach((x) => walk(x, depth + 1));
      if (typeof node !== "object") return;
      const id = pickKey(node, PID_KEYS);
      const title = pickKey(node, PTITLE_KEYS);
      if (id && typeof title === "string" && /^\d{5,}$/.test(String(id)) && strip(title).length >= 6) {
        const sid = String(id);
        if (!seen.has(sid)) {
          seen.add(sid);
          const price = pickKey(node, PPRICE_KEYS);
          const shopRaw = pickKey(node, PSHOP_KEYS) || (node.shopInfo && node.shopInfo.title) || "";
          out.push({
            site: siteKey,
            id: sid,
            url: siteKey === "jd" ? `https://item.jd.com/${sid}.html` : `https://detail.tmall.com/item.htm?id=${sid}`,
            title: strip(title).slice(0, 120),
            price: price !== undefined ? Number(String(price).replace(/[^\d.]/g, "")) || null : null,
            reviews: String(pickKey(node, PCOUNT_KEYS) || ""),
            shop: strip(typeof shopRaw === "string" ? shopRaw : ""),
            is_ad: Boolean(node.adFlag || node.isAd || node.is_p4p || node.p4p || node.isP4p),
          });
        }
        return;
      }
      for (const v of Object.values(node)) walk(v, depth + 1);
    };
    for (const j of window.__ppSearchJson || []) walk(j, 0);
    return out;
  }

  async function discover(siteKey, maxScrolls) {
    const cfg = S.SITES[siteKey];
    await waitIfBlocked();
    for (let i = 0; i < maxScrolls && !stopped; i++) {
      await scrollOnce();
      await waitIfBlocked();
    }
    const found = new Map();
    for (const a of document.querySelectorAll("a[href]")) {
      const href = a.href;
      const m = href.match(cfg.itemLink);
      if (!m) continue;
      const id = m[m.length - 1];
      if (found.has(id)) continue;
      const card = a.closest("li, [class*='item'], [class*='Card'], [class*='card']") || a;
      const text = (card.innerText || a.innerText || "").trim();
      const lines = text.split("\n").map((s) => s.trim()).filter(Boolean);
      const title = (a.title || lines.sort((x, y) => y.length - x.length)[0] || "").slice(0, 120);
      if (!title || title.length < 6) continue;
      const price = (text.match(/[¥￥]\s*([\d,]+(?:\.\d+)?)/) || [])[1];
      const reviews = (text.match(/([\d.]+\s*万?\+?)\s*(条评价|评价|人评价|人付款|人收货)/) || [])[0] || "";
      const isAd = /广告|推广/.test(text) || /simba|click\.|ccc-x\.jd/.test(href);
      const shop = lines.find((l) => /旗舰店|自营|专卖店|专营店/.test(l)) || "";
      found.set(id, {
        site: siteKey,
        id,
        url: siteKey === "jd" ? `https://item.jd.com/${id}.html` : href.split("#")[0],
        title,
        price: price ? Number(price.replace(/,/g, "")) : null,
        reviews,
        shop,
        is_ad: isAd,
      });
    }
    for (const c of candidatesFromJson(siteKey)) {
      if (!found.has(c.id)) found.set(c.id, c);
    }
    return { candidates: [...found.values()].slice(0, 40) };
  }

  async function shopReviews(siteKey, capPerList) {
    const cfg = S.SITES[siteKey];
    const stepStart = added();
    await sleep(rand(2000, 4000));
    await waitIfBlocked();
    if (window.__ppCapturePrice) {
      const pr = await window.__ppCapturePrice("collect");
      if (pr) progress(`记录价格：¥${pr.final_price}${pr.listed_price ? `（标价 ¥${pr.listed_price}）` : ""}`);
    }
    // reach the review area
    for (let i = 0; i < 3 && !findByText(cfg.openReviews); i++) await scrollOnce();
    const open = findByText(cfg.openReviews);
    if (open) await click(open);
    await drainList("全部评价", cfg, capPerList);
    const used = new Set();
    for (const re of cfg.reviewFilters) {
      if (stopped) break;
      const f = findByText([re], { exclude: used });
      if (!f) continue;
      used.add(f);
      progress(`切换到「${f.innerText.trim().slice(0, 10)}」`);
      await click(f);
      await drainList(f.innerText.trim().slice(0, 10), cfg, Math.round(capPerList / 2));
    }
    return { added: added() - stepStart };
  }

  // ---- relevance (see relevance.js) ----
  const R = window.PurePickRelevance;
  const tally = () => window.__ppRelTally || null; // kept up to date by bridge.js
  // The search-result card around a button, so we only expand/open relevant ones.
  // Most specific selectors first: closest() with one combined list would stop at any nearer <li>.
  const CARD_SELECTORS = [".SearchResult-Card", ".ContentItem", ".List-item", "section.note-item",
    "[data-e2e='search_video-item']", "article", "[class*='Card']", "[class*='card']", "li"];
  function cardText(el) {
    for (const sel of CARD_SELECTORS) {
      const card = el.closest(sel);
      if (card && (card.innerText || "").trim().length > 8) return card.innerText;
    }
    return "";
  }
  function relevantCard(el, relCtx) {
    if (!relCtx) return true;
    const text = cardText(el) || el.innerText || "";
    if (!text) return true;
    return R.judge(text, relCtx).keep;
  }

  async function social(siteKey, maxScrolls, openPosts, relRaw) {
    const cfg = S.SITES[siteKey];
    const rel = relRaw ? R.makeContext(relRaw) : null;
    await sleep(rand(2000, 4000));
    await waitIfBlocked();
    const start = added();
    let earlyStop = "";
    let skipped = 0;
    const checkEarly = () => {
      const t = tally();
      if (rel && t && !earlyStop) earlyStop = R.shouldStop(t);
      return earlyStop;
    };
    const status = () => {
      const t = tally();
      return `${cfg.name}搜索结果：已记录 ${added() - start} 条${t && t.dropped ? `，忽略 ${t.dropped} 条无关` : ""}`;
    };
    checkEarly(); // the first screen loaded before we were told to start
    for (let i = 0; i < maxScrolls && !stopped && !earlyStop; i++) {
      await scrollOnce();
      await waitIfBlocked();
      progress(status());
      checkEarly();
    }
    if (earlyStop) progress(`${earlyStop}（平台宽泛匹配），跳过「${rel.label}」`);
    window.scrollTo({ top: 0, behavior: "smooth" });
    await sleep(1500);
    const finish = () => {
      const t = tally();
      return {
        added: added() - start,
        ...(t ? { seen: t.seen, dropped: t.dropped, dropped_samples: t.dropped_samples } : {}),
        ...(earlyStop ? { early_stop: earlyStop } : {}),
        ...(skipped ? { skipped_cards: skipped } : {}),
      };
    };
    // nothing relevant on the page: don't open or expand anything
    if (earlyStop && (!tally() || tally().kept === 0)) return finish();

    // zhihu: expand answers and open comment lists in place
    if (cfg.expandText || cfg.commentText) {
      let n = 0;
      const used = new Set();
      while (n < openPosts && !stopped) {
        const btn = findByText([...(cfg.expandText || []), ...(cfg.commentText || [])], { exclude: used });
        if (!btn) break;
        used.add(btn);
        if (!relevantCard(btn, rel)) {
          skipped++;
          continue;
        }
        await click(btn);
        if ((cfg.commentText || []).some((re) => re.test(btn.innerText.trim()))) n++;
        await waitIfBlocked();
      }
    }

    // xiaohongshu/douyin: open top posts (opens a modal that loads full text + comments)
    if (cfg.postCards && cfg.postCards.length) {
      const seen = new Set();
      let opened = 0;
      for (const sel of cfg.postCards) {
        for (const card of document.querySelectorAll(sel)) {
          if (opened >= openPosts || stopped) break;
          if (seen.has(card) || !visible(card)) continue;
          seen.add(card);
          if (!relevantCard(card, rel)) {
            skipped++;
            continue;
          }
          const before = location.href;
          await click(card);
          await waitIfBlocked();
          opened++;
          progress(`${cfg.name}：打开第 ${opened} 篇`);
          await drainList(`${cfg.name}第 ${opened} 篇的评论`, {}, 60);
          if (cfg.closePost) {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
            await sleep(1200);
            if (location.href !== before) history.back();
            await sleep(rand(S.PACE.clickMin, S.PACE.clickMax));
          }
        }
        if (opened) break;
      }
    }
    return finish();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== "PP_CMD") return false;
    if (msg.cmd === "stop") {
      stopped = true;
      sendResponse({ ok: true });
      return false;
    }
    if (running) {
      sendResponse({ ok: false, busy: true });
      return false;
    }
    running = true;
    stopped = false;
    sendResponse({ ok: true });
    (async () => {
      let result = {};
      try {
        if (msg.cmd === "discover") result = await discover(msg.site, msg.maxScrolls || 3);
        else if (msg.cmd === "reviews") result = await shopReviews(msg.site, msg.cap || 120);
        else if (msg.cmd === "social") result = await social(msg.site, msg.maxScrolls || 8, msg.openPosts ?? 5, msg.rel || null);
      } catch (err) {
        result = { error: String(err) };
      }
      running = false;
      chrome.runtime.sendMessage({ type: "PP_DONE", stepId: msg.stepId, result: { ...result, stopped } });
    })();
    return false;
  });
})();
