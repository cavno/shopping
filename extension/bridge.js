// PurePick bridge (extension's isolated world).
// Receives what hook.js observed, parses it, and stores it locally in
// chrome.storage.local. Nothing is sent anywhere else.
(function () {
  const P = window.PurePickParser;
  const MSG = "__PUREPICK_CAPTURE__";
  const MAX_RAW_PER_PAGE = 6;
  const MAX_RAW_BYTES = 400000;
  let rawSaved = 0;
  const recentUrls = [];
  let flushTimer = null;

  function ctx() {
    return P.pageContext(location.href, document.title);
  }

  function getTopic() {
    return new Promise((res) => chrome.storage.local.get(["topic"], (r) => res(r.topic || "")));
  }

  // pageOverride: Amazon/eBay reviews are read from review-list pages; this ties them to the
  // product listing the collector opened (site + item id), whatever page they were read on.
  async function saveItems(items, source, url, pageOverride) {
    if (!items.length) return 0;
    const topic = await getTopic();
    const page = { ...ctx(), ...(pageOverride || {}) };
    const keys = items.map((it) => "item:" + it.id);
    const existing = await new Promise((res) => chrome.storage.local.get(keys, res));
    const toSet = {};
    let added = 0;
    for (const it of items) {
      const key = "item:" + it.id;
      if (existing[key]) continue; // keep first capture (and its topic)
      toSet[key] = {
        ...it,
        topic,
        page_site: page.site,
        page_item_id: page.item_id,
        page_keyword: page.keyword,
        page_title: page.title,
        page_url: location.href,
        source_url: String(url).slice(0, 500),
        capture_source: source,
        captured_at: new Date().toISOString(),
      };
      added++;
    }
    if (added) await new Promise((res) => chrome.storage.local.set(toSet, res));
    window.__ppAdded = (window.__ppAdded || 0) + added; // read by driver.js
    return added;
  }

  window.__ppSaveItems = saveItems; // used by driver.js for pages read from the DOM (Amazon, eBay)
  // a page that should have had reviews but none could be read: keep its HTML to fix the reader
  window.__ppSaveRawHtml = () => {
    const main = document.querySelector("#cm_cr-review_list, #cm-cr-dp-review-list, main, #mainContent, body");
    saveRaw(location.href, (main ? main.outerHTML : "").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/gi, ""), 0);
  };

  function saveRaw(url, payload, parsedCount) {
    if (rawSaved >= MAX_RAW_PER_PAGE) return;
    let text;
    try {
      text = JSON.stringify(payload);
    } catch (_) {
      return;
    }
    if (text.length > MAX_RAW_BYTES) text = text.slice(0, MAX_RAW_BYTES);
    rawSaved++;
    const key = "raw:" + Date.now() + ":" + Math.random().toString(36).slice(2, 6);
    chrome.storage.local.set({
      [key]: {
        site: ctx().site,
        page_url: location.href,
        url: String(url).slice(0, 1000),
        parsed_count: parsedCount,
        captured_at: new Date().toISOString(),
        body: text,
      },
    });
  }

  function rememberUrl(url) {
    recentUrls.push(String(url).slice(0, 300));
    if (recentUrls.length > 300) recentUrls.shift();
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      chrome.storage.local.set({ ["debug:urls:" + ctx().site]: recentUrls.slice(-300) });
    }, 2000);
  }

  window.addEventListener("message", async (e) => {
    if (e.source !== window || !e.data || e.data.source !== MSG) return;
    const { kind, url, payload } = e.data;
    if (kind === "url") {
      rememberUrl(url);
      return;
    }
    if (kind !== "json" && kind !== "state") return;
    if (/^(search\.jd\.com|s\.taobao\.com)$/.test(location.hostname)) {
      // product search pages: keep the JSON for driver.js to find candidates, never store as reviews
      (window.__ppSearchJson = window.__ppSearchJson || []).push(payload);
      return;
    }
    const site = ctx().site;
    if (kind === "json" && !window.PurePickSites.shouldCapture(site, String(url))) return;
    let items = [];
    try {
      items = P.parseItems(payload, site, url);
    } catch (err) {
      console.warn("[PurePick] parse failed", err);
    }
    // keep a few raw samples per page so the parser can be tuned on real data
    saveRaw(url, payload, items.length);
    const added = await saveItems(items, kind === "state" ? "page_state" : "network", url);
    if (added) console.debug(`[PurePick] +${added} 条 (${site})`);
  });

  // popup asks: what's on this page?
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "PUREPICK_PAGE_INFO") {
      sendResponse(ctx());
      return false;
    }
    if (msg && msg.type === "PUREPICK_GRAB_STATE") {
      window.postMessage({ source: "__PUREPICK_REQUEST_STATE__" }, "*");
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
})();
