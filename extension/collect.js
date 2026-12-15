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
      <span class="muted">${c.price ? (c.currency === "USD" ? "$" : "¥") + c.price : ""} ${esc(c.reviews)}${S.isIntl(c.site) && c.reviews ? " 条评分" : ""} ${esc(c.shop)}</span>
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
      filterBroad: $("filterBroad").checked,
      extraKeywords: extra,
      keywordEn: $("keywordEn").value.trim(),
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

// ---- 严选任务 ----
function renderTask(task) {
  $("taskStart").classList.toggle("hidden", !task);
  $("task").innerHTML = task
    ? `<p><b>${esc(task.topic)}</b>：${task.candidates.length} 个候选型号${task.english_only ? "（只差 Amazon/eBay 的英文评论）" : ""}</p><ul class="small">${task.candidates
        .map((c) => `<li>${esc(c.brand)} ${esc(c.model)}${c.aliases && c.aliases.length ? ` <span class="muted">（${esc(c.aliases.join("、"))}）</span>` : ""}${
          c.en && c.en.search ? ` <span class="chip">Amazon/eBay：${esc(c.en.search)}</span>` : ""}</li>`)
        .join("")}</ul>`
    : `<p class="muted">暂时没有待采集的任务。</p>`;
}

$("taskCheck").addEventListener("click", async () => {
  $("task").innerHTML = `<p class="muted">检查中…</p>`;
  const r = await chrome.runtime.sendMessage({ type: "PP_TASK_CHECK" });
  renderTask(r && r.task);
  if (!r || !r.task) $("task").innerHTML += `<p class="muted small">如果网站上明明有任务，检查一下下面的服务器网址和访问令牌。</p>`;
});

$("taskStart").addEventListener("click", async () => {
  const sites = [...document.querySelectorAll("#sites input:checked")].map((i) => i.value);
  const r = await chrome.runtime.sendMessage({ type: "PP_TASK_START", sites });
  if (r && !r.ok) alert(r.error);
});

$("autoStart").addEventListener("change", (e) => chrome.storage.local.set({ autoStartTasks: e.target.checked }));
$("filterBroad").addEventListener("change", (e) => chrome.storage.local.set({ filterBroad: e.target.checked }));

$("saveServer").addEventListener("click", () => {
  chrome.storage.local.set(
    { serverUrl: $("serverUrl").value.trim().replace(/\/+$/, ""), serverToken: $("serverToken").value.trim() },
    () => ($("serverMsg").textContent = "已保存"),
  );
});

chrome.storage.local.get(["pendingTask", "autoStartTasks", "filterBroad", "serverUrl", "serverToken"], (r) => {
  renderTask(r.pendingTask);
  $("autoStart").checked = !!r.autoStartTasks;
  $("filterBroad").checked = r.filterBroad !== false;
  $("serverUrl").value = r.serverUrl || "https://cavno.org/projects/shopping";
  $("serverToken").value = r.serverToken || "";
});
chrome.storage.onChanged.addListener((c) => c.pendingTask && renderTask(c.pendingTask.newValue));
