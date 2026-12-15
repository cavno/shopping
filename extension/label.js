const $ = (id) => document.getElementById(id);
const SITE_NAMES = {
  jd: "京东", taobao: "淘宝", tmall: "天猫", xiaohongshu: "小红书",
  zhihu: "知乎", weibo: "微博", douyin: "抖音", amazon: "美国亚马逊", ebay: "eBay", other: "其他",
};
const KIND_NAMES = { review: "电商评论", post: "社媒帖子", comment: "社媒评论" };
const LABELS = [
  { key: "1", id: "genuine_useful", name: "真实·有信息量" },
  { key: "2", id: "genuine_thin", name: "真实·信息量低" },
  { key: "3", id: "fake", name: "刷单/水军/返现" },
  { key: "4", id: "promo", name: "软广/导流" },
  { key: "5", id: "official", name: "官方/商家营销" },
  { key: "6", id: "irrelevant", name: "无关" },
  { key: "7", id: "unsure", name: "不确定" },
];
const LABEL_NAME = Object.fromEntries(LABELS.map((l) => [l.id, l.name]));

let items = [];
let labels = {};
let view = [];
let pos = 0;

const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function load() {
  return new Promise((res) =>
    chrome.storage.local.get(null, (data) => {
      items = Object.entries(data).filter(([k]) => k.startsWith("item:")).map(([, v]) => v);
      items.sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1));
      labels = {};
      for (const [k, v] of Object.entries(data)) if (k.startsWith("label:")) labels[k.slice(6)] = v;
      res(data);
    })
  );
}

function fillSelect(sel, values, allText, names = {}) {
  const cur = sel.value;
  sel.innerHTML =
    `<option value="">${allText}</option>` +
    values.map((v) => `<option value="${esc(v)}">${esc(names[v] || v)}</option>`).join("");
  if (values.includes(cur)) sel.value = cur;
}

function applyFilters(keepId) {
  const t = $("fTopic").value, s = $("fSite").value, k = $("fKind").value, un = $("fUnlabeled").checked;
  const rv = $("fReview").checked;
  view = items.filter(
    (i) =>
      (!rv || i.needs_review || i.id === keepId) &&
      (t === "" || (i.topic || "__none__") === t) &&
      (s === "" || i.site === s) &&
      (k === "" || i.kind === k) &&
      (rv || !un || !labels[i.id] || i.id === keepId)
  );
  if (keepId) {
    const idx = view.findIndex((i) => i.id === keepId);
    pos = idx >= 0 ? idx : Math.min(pos, view.length - 1);
  }
  pos = Math.max(0, Math.min(pos, view.length - 1));
}

function fmt(n) {
  if (n === null || n === undefined) return "";
  return n >= 10000 ? (n / 10000).toFixed(1) + "万" : String(n);
}

function renderCard() {
  const it = view[pos];
  $("progress").textContent = view.length ? `第 ${pos + 1} / ${view.length} 条` : "";
  if (!it) {
    $("card").innerHTML = `<p class="muted">没有符合条件的内容。去电商或社媒页面浏览一下，或者取消“只看未标注”。</p>`;
    $("labels").innerHTML = "";
    $("note").value = "";
    return;
  }
  const lab = labels[it.id];
  const meta = [
    `<span class="chip">${SITE_NAMES[it.site] || it.site}</span>`,
    `<span class="chip">${KIND_NAMES[it.kind] || it.kind}</span>`,
    it.user ? `<span>${esc(it.user)}</span>` : "",
    it.user_verified ? `<span class="chip warn">认证${it.user_verified_reason ? "：" + esc(it.user_verified_reason) : ""}</span>` : "",
    it.user_followers !== null && it.user_followers !== undefined ? `<span>粉丝 ${fmt(it.user_followers)}</span>` : "",
    it.user_level ? `<span>等级 ${esc(it.user_level)}</span>` : "",
    it.date ? `<span>${esc(it.date)}</span>` : "",
    it.score !== null && it.score !== undefined ? `<span>评分 ${it.score}</span>` : "",
    it.likes !== null && it.likes !== undefined ? `<span>赞 ${fmt(it.likes)}</span>` : "",
    it.comments_count !== null && it.comments_count !== undefined ? `<span>评论 ${fmt(it.comments_count)}</span>` : "",
    it.image_count ? `<span>图/视频 ${it.image_count}</span>` : "",
    it.repeat_buyer ? `<span class="chip">复购</span>` : "",
    it.platform_ad_flag ? `<span class="chip warn">平台标记广告</span>` : "",
  ].filter(Boolean).join(" ");
  $("card").innerHTML = `
    <div class="meta">${meta}</div>
    ${it.sku ? `<div class="muted">规格：${esc(it.sku)}</div>` : ""}
    <div class="content">${esc(it.content)}</div>
    ${it.append_content ? `<div class="append"><b>追评${it.append_days ? `（${it.append_days} 天后）` : ""}${it.append_image_count ? `，${it.append_image_count} 张图` : ""}：</b>${esc(it.append_content)}</div>` : ""}
    <div class="muted small">主题：${esc(it.topic || "（未设）")} · 来源页：<a href="${esc(it.page_url)}" target="_blank">${esc(it.page_title || it.page_url)}</a></div>
    ${it.needs_review ? `<div class="chip warn">解析器更新后补出了追评，请按完整内容重新判断</div>` : ""}
    ${lab ? `<div class="current">已标注：<b>${LABEL_NAME[lab.label] || lab.label}</b></div>` : ""}
  `;
  $("labels").innerHTML = LABELS.map(
    (l) => `<button data-label="${l.id}" class="${lab && lab.label === l.id ? "active" : ""}"><kbd>${l.key}</kbd> ${l.name}</button>`
  ).join("");
  $("note").value = lab ? lab.note || "" : "";
}

function renderStats() {
  const rows = {};
  for (const it of items) {
    const t = it.topic || "（未设主题）";
    rows[t] = rows[t] || { total: 0, labeled: 0, counts: {} };
    rows[t].total++;
    const l = labels[it.id];
    if (l) {
      rows[t].labeled++;
      rows[t].counts[l.label] = (rows[t].counts[l.label] || 0) + 1;
    }
  }
  $("stats").innerHTML = Object.entries(rows)
    .map(
      ([t, r]) => `<div class="stat"><b>${esc(t)}</b><div>${r.labeled} / ${r.total} 已标注</div>
      <div class="small">${Object.entries(r.counts).map(([k, n]) => `${LABEL_NAME[k] || k} ${n}`).join("，")}</div></div>`
    )
    .join("") || `<p class="muted">还没有数据。</p>`;
}

// After a parser fix, re-derive fields from each item's kept raw copy.
// Content is kept (raw text was trimmed); follow-ups and counts are refreshed.
async function upgradeItems() {
  const P = window.PurePickParser;
  const { parser_version } = await chrome.storage.local.get("parser_version");
  if (parser_version === P.PARSER_VERSION) return;
  const toSet = { parser_version: P.PARSER_VERSION };
  for (const it of items) {
    const r = P.reparseRaw(it.raw, it.site, it.kind);
    if (!r) continue;
    const gotAppend = r.append_content && !it.append_content;
    const fields = ["append_content", "append_date", "append_days", "append_image_count", "image_count",
      "likes", "comments_count", "collects", "repeat_buyer", "sku", "user_verified", "user_followers"];
    const next = { ...it };
    for (const f of fields) if (r[f] !== undefined && r[f] !== null && r[f] !== "") next[f] = r[f];
    if (!it.content && r.content) next.content = r.content;
    if (gotAppend && labels[it.id]) next.needs_review = true;
    toSet["item:" + it.id] = next;
  }
  await chrome.storage.local.set(toSet);
  await load();
}

async function refresh(keepId) {
  await load();
  await upgradeItems();
  $("reviewCount").textContent = `(${items.filter((i) => i.needs_review).length})`;
  fillSelect($("fTopic"), [...new Set(items.map((i) => i.topic || "__none__"))], "全部主题", { __none__: "（未设主题）" });
  fillSelect($("fSite"), [...new Set(items.map((i) => i.site))], "全部来源", SITE_NAMES);
  applyFilters(keepId);
  renderCard();
  renderStats();
}

function setLabel(labelId) {
  const it = view[pos];
  if (!it) return;
  const rec = { label: labelId, note: $("note").value.trim(), labeled_at: new Date().toISOString() };
  labels[it.id] = rec;
  const toSet = { ["label:" + it.id]: rec };
  if (it.needs_review) {
    it.needs_review = false;
    toSet["item:" + it.id] = it;
  }
  chrome.storage.local.set(toSet, () => {
    const removeFromView = $("fReview").checked || $("fUnlabeled").checked;
    if (removeFromView) {
      view.splice(pos, 1);
      pos = Math.min(pos, view.length - 1);
    } else if (pos < view.length - 1) pos++;
    renderCard();
    renderStats();
  });
}

function download(name, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

$("labels").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-label]");
  if (b) setLabel(b.dataset.label);
});
$("prev").addEventListener("click", () => { pos = Math.max(0, pos - 1); renderCard(); });
$("next").addEventListener("click", () => { pos = Math.min(view.length - 1, pos + 1); renderCard(); });
for (const id of ["fTopic", "fSite", "fKind", "fUnlabeled", "fReview"]) {
  $(id).addEventListener("change", () => { pos = 0; applyFilters(); renderCard(); });
}
$("note").addEventListener("change", () => {
  const it = view[pos];
  if (it && labels[it.id]) {
    labels[it.id].note = $("note").value.trim();
    chrome.storage.local.set({ ["label:" + it.id]: labels[it.id] });
  }
});
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  const l = LABELS.find((x) => x.key === e.key);
  if (l) setLabel(l.id);
  else if (e.key === "ArrowLeft") $("prev").click();
  else if (e.key === "ArrowRight") $("next").click();
});

async function buildExport() {
  const data = await load();
  // candidate products from the collector carry price/shop/title for the report
  const candidates = (data.job && data.job.candidates) || [];
  const prices = Object.entries(data).filter(([k]) => k.startsWith("price:")).map(([, v]) => v);
  return {
    prices,
    format: "purepick-dataset/v1",
    exported_at: new Date().toISOString(),
    items: items.map((it) => ({ ...it, label: labels[it.id] || null })),
    candidates,
  };
}

$("export").addEventListener("click", async () => {
  download(`purepick-dataset-${stamp()}.json`, await buildExport());
});

chrome.storage.local.get(["serverUrl", "serverToken"], (r) => {
  $("serverUrl").value = r.serverUrl || "https://cavno.org/projects/shopping";
  $("serverToken").value = r.serverToken || "";
});

$("upload").addEventListener("click", async () => {
  const base = $("serverUrl").value.trim().replace(/\/+$/, "");
  const token = $("serverToken").value.trim();
  chrome.storage.local.set({ serverUrl: base, serverToken: token });
  $("uploadMsg").textContent = "上传中…";
  try {
    const body = await buildExport();
    // the raw copies are only for parser debugging; leave them out to keep the upload small
    body.items = body.items.map(({ raw, ...rest }) => rest);
    const res = await fetch(`${base}/api/v1/topics/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { "X-PurePick-Token": token } : {}) },
      body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.detail || `HTTP ${res.status}`);
    const parts = Object.entries(j.imported || {}).map(([n, r]) => `「${n}」新增 ${r.added}，更新 ${r.updated}`);
    $("uploadMsg").innerHTML = `${esc(parts.join("；"))}。已开始分析，<a href="${esc(base)}/" target="_blank">去网站查看</a>。`;
  } catch (err) {
    $("uploadMsg").textContent = "上传失败：" + err.message;
  }
});

$("exportRaw").addEventListener("click", async () => {
  const data = await load();
  const raw = Object.entries(data).filter(([k]) => k.startsWith("raw:")).map(([, v]) => v);
  const urls = Object.fromEntries(Object.entries(data).filter(([k]) => k.startsWith("debug:urls:")));
  download(`purepick-raw-${stamp()}.json`, { format: "purepick-raw/v1", raw, request_urls: urls });
});

$("import").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const obj = JSON.parse(await f.text());
  const toSet = {};
  for (const it of obj.items || []) {
    const { label, ...rest } = it;
    toSet["item:" + it.id] = rest;
    if (label) toSet["label:" + it.id] = label;
  }
  toSet.parser_version = 0; // re-run field upgrade on imported items
  chrome.storage.local.set(toSet, () => refresh());
});

$("clear").addEventListener("click", () => {
  if (!confirm("确定清空所有采集数据和标注吗？建议先导出备份。")) return;
  chrome.storage.local.get(null, (data) => {
    const keys = Object.keys(data).filter((k) => k !== "topic");
    chrome.storage.local.remove(keys, () => refresh());
  });
});

refresh();
