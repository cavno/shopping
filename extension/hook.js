// PurePick hook (runs in the page's own JS world).
// Passively observes responses the page ITSELF requests while the user browses
// (fetch, XHR and JSONP). It never sends requests of its own.
(function () {
  if (window.__PUREPICK_HOOKED__) return;
  window.__PUREPICK_HOOKED__ = true;

  const REVIEW_URL = /comment|review|rate|evaluat|feedback|club\.jd|ugc|api\/sns\/web|\/api\/v[34]\/|search_v3|\/ajax\/(statuses|side|feed|search)|api\/container|aweme\/v1|api\/statuses|mtop\.taobao\.rate|searchWare|pc_search|wirelessrecommend|wsearch/i;
  const MSG = "__PUREPICK_CAPTURE__";

  function post(kind, url, payload) {
    try {
      window.postMessage({ source: MSG, kind, url: String(url || ""), payload }, "*");
    } catch (_) {
      /* payload not cloneable: ignore */
    }
  }

  function tryJson(text) {
    if (typeof text !== "string") return null;
    const t = text.trim();
    if (!t) return null;
    try {
      return JSON.parse(t);
    } catch (_) {
      // JSONP body such as cb({...}) or cb && cb({...})
      const m = t.match(/^[\w$.&\s]*?\(\s*([\s\S]*)\)\s*;?\s*$/);
      if (m) {
        try {
          return JSON.parse(m[1]);
        } catch (_) {}
      }
    }
    return null;
  }

  function handle(url, text) {
    post("url", url, null);
    if (!REVIEW_URL.test(String(url))) return;
    const data = tryJson(text);
    if (data) post("json", url, data);
  }

  // fetch
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      const p = origFetch.apply(this, arguments);
      p.then((res) => {
        if (!REVIEW_URL.test(url)) {
          post("url", url, null);
          return;
        }
        res
          .clone()
          .text()
          .then((t) => handle(url, t))
          .catch(() => {});
      }).catch(() => {});
      return p;
    };
  }

  // XHR
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__pp_url = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener("load", () => {
      const url = this.__pp_url || "";
      try {
        if (this.responseType === "" || this.responseType === "text") {
          handle(url, this.responseText);
        } else if (this.responseType === "json") {
          post("url", url, null);
          if (REVIEW_URL.test(url) && this.response) post("json", url, this.response);
        } else {
          post("url", url, null);
        }
      } catch (_) {}
    });
    return origSend.apply(this, arguments);
  };

  // JSONP: wrap the callback before the injected <script> finishes loading.
  function wrapJsonp(script) {
    const src = script.src || "";
    if (!src) return;
    post("url", src, null);
    if (!REVIEW_URL.test(src) && !/mtop/i.test(src)) return;
    let cbName = null;
    try {
      const u = new URL(src, location.href);
      cbName = u.searchParams.get("callback") || u.searchParams.get("jsonp") || u.searchParams.get("cb");
    } catch (_) {}
    if (!cbName || cbName.includes(".")) return;
    const wrapIfReady = () => {
      const fn = window[cbName];
      if (typeof fn !== "function" || fn.__pp_wrapped) return false;
      const wrapped = function (data) {
        if (REVIEW_URL.test(src)) post("json", src, data);
        return fn.apply(this, arguments);
      };
      wrapped.__pp_wrapped = true;
      window[cbName] = wrapped;
      return true;
    };
    if (!wrapIfReady()) {
      // callback may be defined right after insertion
      Promise.resolve().then(wrapIfReady);
      setTimeout(wrapIfReady, 0);
    }
  }

  // Server-rendered page state (note/answer/post detail pages often embed data
  // here instead of fetching it). Read only, posted once after load.
  function postPageState() {
    const states = {};
    try {
      if (window.__INITIAL_STATE__) states.initial_state = JSON.parse(JSON.stringify(window.__INITIAL_STATE__));
    } catch (_) {}
    try {
      const z = document.getElementById("js-initialData");
      if (z) states.zhihu = JSON.parse(z.textContent);
    } catch (_) {}
    try {
      const d = document.getElementById("RENDER_DATA");
      if (d) states.douyin = JSON.parse(decodeURIComponent(d.textContent));
    } catch (_) {}
    if (Object.keys(states).length) post("state", location.href, states);
  }
  window.addEventListener("load", () => setTimeout(postPageState, 1500));
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.source === "__PUREPICK_REQUEST_STATE__") postPageState();
  });

  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n && n.tagName === "SCRIPT" && n.src) wrapJsonp(n);
      }
    }
  });
  mo.observe(document.documentElement || document, { childList: true, subtree: true });
})();
