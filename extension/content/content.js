chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "PUREPICK_EXTRACT_PAGE") {
    try {
      if (typeof window.__PUREPICK_EXTRACT__ === "function") {
        const extracted = window.__PUREPICK_EXTRACT__();
        sendResponse({ ok: true, payload: extracted });
      } else {
        sendResponse({ ok: false, error: "当前页面未加载提取器" });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  }
});
