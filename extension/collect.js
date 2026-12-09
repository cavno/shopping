const $ = (id) => document.getElementById(id);
const S = window.PurePickSites;
const PHASES = {
  discovering: "正在搜索候选商品…",
  choosing: "请勾选商品",
  collecting: "正在采集…",
  done: "采集完成",
  stopped: "已停止",
};
const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

$("sites").innerHTML = Object.entries(S.SITES)
  .map(([k, v]) => `<label class="inline"><input type="checkbox" value="${k}" checked /> ${v.name}</label>`)
  .join(" ");

function render(job) {
  if (!job) return;
  $("phase").textContent = PHASES[job.phase] || job.phase;
  $("statusText").textContent = job.status_text ? " · " + job.status_text : "";
  $("blocked").classList.toggle("hidden", !job.blocked);
  $("choose").classList.toggle("hidden", job.phase !== "choosing");
  const icon = { pending: "○", running: "✱", done: "✓", failed: "✗" };
  $("steps").innerHTML = (job.steps || [])
    .map((s) => `<div class="step ${s.status}">${icon[s.status] || ""} ${esc(s.label)}${
      s.result && s.result.added !== undefined ? ` <span class="muted">+${s.result.added}</span>` : ""}</div>`)
    .join("");
  $("log").innerHTML = (job.log || []).slice(-30).reverse()
    .map((l) => `<li><span class="muted">${l.at.slice(11, 19)}</span> ${esc(l.text)}</li>`).join("");
  if (job.phase === "choosing") renderCandidates(job);
}

function renderCandidates(job) {
  if ($("candidates").dataset.jobId === String(job.id)) return;
  $("candidates").dataset.jobId = String(job.id);
  $("candidates").innerHTML = job.candidates
    .map((c) => `<label class="cand">
      <input type="checkbox" value="${esc(c.url)}" />
      <span class="chip">${esc(S.SITES[c.site].name)}</span>
      ${c.is_ad ? '<span class="chip warn">广告</span>' : ""}
      <a href="${esc(c.url)}" target="_blank">${esc(c.title)}</a>
      <span class="muted">${c.price ? "¥" + c.price : ""} ${esc(c.reviews)} ${esc(c.shop)}</span>
    </label>`)
    .join("") || `<p class="muted">没有找到商品，可能是搜索页要求登录或改版了。可以在采集窗口里手动打开商品页，扩展仍会记录评论。</p>`;
}

$("start").addEventListener("click", async () => {
  const keyword = $("keyword").value.trim();
  if (!keyword) return $("keyword").focus();
  const sites = [...document.querySelectorAll("#sites input:checked")].map((i) => i.value);
  const extra = $("extra").value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  delete $("candidates").dataset.jobId;
  await chrome.runtime.sendMessage({
    type: "PP_JOB_START",
    keyword,
    sites,
    settings: {
      capPerList: Number($("capPerList").value) || 120,
      maxScrolls: Number($("maxScrolls").value) || 8,
      openPosts: Number($("openPosts").value) || 0,
      extraKeywords: extra,
    },
  });
});

$("collect").addEventListener("click", async () => {
  const selected = [...document.querySelectorAll("#candidates input:checked")].map((i) => i.value);
  await chrome.runtime.sendMessage({ type: "PP_JOB_COLLECT", selected });
});

$("stop").addEventListener("click", () => chrome.runtime.sendMessage({ type: "PP_JOB_STOP" }));

chrome.storage.onChanged.addListener((changes) => {
  if (changes.job) render(changes.job.newValue);
});
chrome.storage.local.get("job", ({ job }) => render(job));
