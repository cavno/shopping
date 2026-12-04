// PurePick background service worker (Manifest V3)
// Relays requests from popup to local PurePick FastAPI backend only upon explicit user action.

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(["backendUrl"], (res) => {
    if (!res.backendUrl) {
      chrome.storage.local.set({ backendUrl: "https://cavno.org/projects/shopping" });
    }
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "PUREPICK_API_FETCH") {
    const { url, method = "GET", body, token = "" } = message;
    const headers = { "Content-Type": "application/json" };
    if (token) {
      headers["X-PurePick-Token"] = token;
    }
    const init = {
      method,
      headers,
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }
    fetch(url, init)
      .then(async (resp) => {
        const text = await resp.text();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          data = { raw: text };
        }
        sendResponse({ ok: resp.ok, status: resp.status, data });
      })
      .catch((err) => {
        sendResponse({ ok: false, status: 0, error: String(err) });
      });
    return true;
  }
});
