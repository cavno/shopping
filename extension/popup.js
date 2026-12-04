const els = {
  backendUrl: document.getElementById("backendUrl"),
  accessToken: document.getElementById("accessToken"),
  presetProd: document.getElementById("presetProd"),
  presetLocal: document.getElementById("presetLocal"),
  openWorkbench: document.getElementById("openWorkbench"),
  btnRefresh: document.getElementById("btnRefresh"),
  connBadge: document.getElementById("connBadge"),
  sessionSelect: document.getElementById("sessionSelect"),
  btnExtract: document.getElementById("btnExtract"),
  previewCard: document.getElementById("previewCard"),
  detectedPlatform: document.getElementById("detectedPlatform"),
  reviewStats: document.getElementById("reviewStats"),
  fTitle: document.getElementById("fTitle"),
  fBrand: document.getElementById("fBrand"),
  fModel: document.getElementById("fModel"),
  fListed: document.getElementById("fListed"),
  fCoupon: document.getElementById("fCoupon"),
  fSubsidy: document.getElementById("fSubsidy"),
  fShop: document.getElementById("fShop"),
  fWarranty: document.getElementById("fWarranty"),
  btnSubmit: document.getElementById("btnSubmit"),
  resultBox: document.getElementById("resultBox"),
};

let lastExtracted = null;

function syncWorkbenchLink() {
  const base = els.backendUrl.value.trim().replace(/\/+$/, "");
  if (base.includes("localhost:8000") || base.includes("127.0.0.1:8000")) {
    els.openWorkbench.href = "http://localhost:3000";
  } else {
    els.openWorkbench.href = `${base}/`;
  }
}

function apiFetch(path, method = "GET", body = undefined) {
  const base = els.backendUrl.value.trim().replace(/\/+$/, "");
  const token = (els.accessToken?.value || "").trim();
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "PUREPICK_API_FETCH", url: `${base}${path}`, method, body, token },
      (resp) => resolve(resp || { ok: false, error: "无响应" })
    );
  });
}

function showResult(html, isError = false) {
  els.resultBox.innerHTML = html;
  els.resultBox.classList.remove("hidden", "error");
  if (isError) els.resultBox.classList.add("error");
}

async function loadSessions() {
  syncWorkbenchLink();
  els.connBadge.textContent = "连接中…";
  els.connBadge.className = "badge badge-muted";
  const res = await apiFetch("/api/v1/sessions");
  if (!res.ok || !Array.isArray(res.data)) {
    els.connBadge.textContent = "未连接后端";
    els.connBadge.className = "badge badge-err";
    els.sessionSelect.innerHTML = `<option value="">请检查服务地址或访问令牌</option>`;
    return;
  }
  els.connBadge.textContent = "已连接";
  els.connBadge.className = "badge badge-ok";
  els.sessionSelect.innerHTML = res.data
    .map((s) => `<option value="${s.id}">${s.title} (${s.sku_count} SKU)</option>`)
    .join("");
}

function persistAndReload() {
  chrome.storage.local.set({
    backendUrl: els.backendUrl.value.trim(),
    accessToken: (els.accessToken?.value || "").trim(),
  });
  loadSessions();
}

els.btnRefresh.addEventListener("click", persistAndReload);
els.presetProd?.addEventListener("click", () => {
  els.backendUrl.value = "https://cavno.org/projects/shopping";
  persistAndReload();
});
els.presetLocal?.addEventListener("click", () => {
  els.backendUrl.value = "http://localhost:8000";
  persistAndReload();
});

els.btnExtract.addEventListener("click", async () => {
  els.resultBox.classList.add("hidden");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    showResult("无法获取当前标签页", true);
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: "PUREPICK_EXTRACT_PAGE" }, (resp) => {
    if (chrome.runtime.lastError || !resp || !resp.ok) {
      showResult(
        "当前页面不是受支持的电商/评测站点，或页面尚未刷新。支持：京东、淘宝/天猫、拼多多、知乎、小红书、什么值得买、黑猫投诉。",
        true
      );
      return;
    }
    const d = resp.payload;
    lastExtracted = d;
    els.previewCard.classList.remove("hidden");
    els.detectedPlatform.textContent = `来源：${d.platform.toUpperCase()}`;
    const followups = (d.reviews || []).filter((r) => r.source_type === "followup_review").length;
    const repeats = (d.reviews || []).filter((r) => r.is_repeat_buyer).length;
    els.reviewStats.textContent = `抓到 ${(d.reviews || []).length} 条评价（追评 ${followups} / 回头客 ${repeats}）`;
    els.fTitle.value = d.title || "";
    els.fBrand.value = "";
    els.fModel.value = "";
    els.fListed.value = d.listed_price || "";
    els.fCoupon.value = "0";
    els.fSubsidy.value = "0";
    els.fShop.value = d.shop_name || "";
    els.fWarranty.value = String(d.warranty_months || 12);
  });
});

els.btnSubmit.addEventListener("click", async () => {
  const sessionId = els.sessionSelect.value;
  if (!sessionId) {
    showResult("请先选择一个选购会话", true);
    return;
  }
  if (!lastExtracted) return;

  els.btnSubmit.disabled = true;
  els.btnSubmit.textContent = "去噪分析并入库中…";

  const payload = {
    session_id: sessionId,
    platform: lastExtracted.platform,
    page_url: lastExtracted.page_url || "",
    brand: els.fBrand.value.trim(),
    model_code: els.fModel.value.trim(),
    title: els.fTitle.value.trim() || lastExtracted.title,
    sku_spec_text: lastExtracted.sku_spec_text || "",
    shop_name: els.fShop.value.trim(),
    shop_type: lastExtracted.shop_type || "flagship",
    listed_price: els.fListed.value ? parseFloat(els.fListed.value) : null,
    coupon_discount: parseFloat(els.fCoupon.value || "0") || 0,
    platform_subsidy: parseFloat(els.fSubsidy.value || "0") || 0,
    warranty_months: parseInt(els.fWarranty.value || "12", 10) || 12,
    reviews: lastExtracted.reviews || [],
    captured_source: "extension",
  };

  const res = await apiFetch("/api/v1/ingest/capture", "POST", payload);
  els.btnSubmit.disabled = false;
  els.btnSubmit.textContent = "去噪入库并更新跨平台比价";

  if (!res.ok) {
    showResult(`入库失败：${res.data?.detail || res.error || res.status}`, true);
    return;
  }
  const r = res.data;
  showResult(
    `<strong>入库成功！</strong>（${r.matched_existing_sku ? "已自动合并到同款 SKU 跨平台比价" : "已新建候选 SKU"}）<br/>` +
      `标准 SKU 键：<code>${r.canonical_key}</code><br/>` +
      `本次新增评价 ${r.reviews_ingested} 条 · 累计过滤噪音 <strong>${r.noise_filtered}</strong> 条 · 保留真实 <strong>${r.clean_kept}</strong> 条<br/>` +
      `最新综合真实分：<strong>${r.updated_score.composite_score}</strong> / 100`
  );
});

chrome.storage.local.get(["backendUrl", "accessToken"], (res) => {
  if (res.backendUrl) els.backendUrl.value = res.backendUrl;
  if (res.accessToken && els.accessToken) els.accessToken.value = res.accessToken;
  loadSessions();
});
