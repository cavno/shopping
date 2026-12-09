// PurePick price reader (extension's isolated world, product pages only).
// Reads the prices the page is SHOWING to you (logged in, with your coupons and
// subsidies), so it reflects what you'd actually pay. Purely reads the DOM.
(function () {
  const P = window.PurePickParser;
  const FINAL = /到手价|券后|优惠后|折后|补贴后|国补价|预估|最终/;
  const LISTED = /京东价|原价|标价|划线|日常价|专柜价|优惠前|券前|价格/;
  const NOT_PRICE = /运费|定金|分期|每期|月供|满\d|减\d|赠|积分|返/;
  const PRICE_RE = /[¥￥]\s*([\d,]+(?:\.\d{1,2})?)/;

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none";
  }

  // Text around a price node, used to tell 到手价 from 标价.
  function context(el) {
    // the nearest ancestor whose text is still short enough to be one price block
    let node = el;
    for (let i = 0; i < 3 && node.parentElement; i++) {
      if (FINAL.test(node.innerText || "") || LISTED.test(node.innerText || "")) break; // found its label
      const pt = (node.parentElement.innerText || "").trim();
      if (pt.length > 40) break;
      node = node.parentElement;
    }
    let t = (node.innerText || "").trim();
    if (node === el && el.previousElementSibling) t = (el.previousElementSibling.innerText || "").slice(-12) + " " + t;
    return t;
  }

  function readPrices() {
    const found = [];
    const seen = new Set();
    // Only the top of the page: prices in recommendation lists further down are other products.
    const maxY = window.scrollY + Math.min(1400, document.documentElement.scrollHeight);
    for (const el of document.querySelectorAll("span, em, strong, b, div, p, i")) {
      if (el.children.length > 3) continue;
      const text = (el.innerText || "").trim();
      if (!text || text.length > 30) continue;
      let m = text.match(PRICE_RE);
      let value = m ? Number(m[1].replace(/,/g, "")) : null;
      // price split across nodes: "¥" in one span, digits in the next
      if (!value && /^[\d,]+(\.\d{1,2})?$/.test(text)) {
        const prev = el.previousElementSibling;
        if (prev && /^[¥￥]$/.test((prev.innerText || "").trim())) value = Number(text.replace(/,/g, ""));
      }
      if (!value || value < 10 || value > 500000) continue;
      if (!visible(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top + window.scrollY > maxY) continue;
      const ctx = context(el);
      if (NOT_PRICE.test(text) || (NOT_PRICE.test(ctx) && !FINAL.test(ctx))) continue;
      const key = value + "|" + Math.round(rect.top);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({
        value,
        size: parseFloat(getComputedStyle(el).fontSize) || 0,
        final: FINAL.test(ctx),
        listed: LISTED.test(ctx) && !FINAL.test(ctx),
        struck: /line-through/.test(getComputedStyle(el).textDecorationLine || ""),
        label: (ctx.match(FINAL) || ctx.match(LISTED) || [""])[0],
      });
    }
    if (!found.length) return null;
    const biggest = [...found].sort((a, b) => b.size - a.size)[0];
    const finalP = found.filter((f) => f.final).sort((a, b) => b.size - a.size)[0] || biggest;
    const listedCandidates = found.filter((f) => (f.listed || f.struck) && f.value >= finalP.value);
    const listedP = listedCandidates.sort((a, b) => b.value - a.value)[0] || null;
    return {
      final_price: finalP.value,
      final_label: finalP.label || (finalP === biggest ? "页面主价格" : ""),
      listed_price: listedP && listedP.value !== finalP.value ? listedP.value : null,
    };
  }

  function selectedSpec() {
    const sel = document.querySelectorAll(
      "[class*='selected'], [class*='Selected'], [class*='isSelected'], [aria-checked='true'], [aria-selected='true']"
    );
    const parts = [];
    for (const el of sel) {
      const t = (el.innerText || el.getAttribute("title") || "").trim();
      if (t && t.length <= 40 && !parts.includes(t)) parts.push(t);
      if (parts.length >= 4) break;
    }
    return parts.join(" / ");
  }

  async function capture(reason) {
    const ctx = P.pageContext(location.href, document.title);
    if (!ctx.item_id || !["jd", "tmall", "taobao"].includes(ctx.site)) return null;
    const prices = readPrices();
    if (!prices) return null;
    const { topic } = await chrome.storage.local.get("topic");
    const rec = {
      site: ctx.site,
      item_id: ctx.item_id,
      product_key: `${ctx.site}:${ctx.item_id}`,
      title: document.title.replace(/\s*[-_|]\s*(京东|天猫|淘宝|tmall|jd)[^-_|]*$/i, "").trim().slice(0, 200),
      url: location.href.split("#")[0].slice(0, 500),
      spec: selectedSpec(),
      ...prices,
      topic: topic || "",
      reason,
      captured_at: new Date().toISOString(),
    };
    const day = rec.captured_at.slice(0, 10);
    // one record per product per day (latest wins)
    await chrome.storage.local.set({ [`price:${rec.product_key}:${day}`]: rec });
    return rec;
  }

  window.__ppCapturePrice = capture;
  window.addEventListener("load", () => setTimeout(() => capture("page_load"), 4000));
  chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
    if (msg && msg.type === "PUREPICK_CAPTURE_PRICE") {
      capture("manual").then((r) => sendResponse(r));
      return true;
    }
    return false;
  });
})();
