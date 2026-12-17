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

const STOP_REASONS = {
  manual: "你手动停止了采集",
  window: "采集窗口被关闭",
  crash: "浏览器关闭或扩展重启时采集被打断",
};

// same rule as canResume() in background.js
function canResume(job) {
  if (!job || job.phase !== "stopped" || job.deleted || !job.resumePhase) return false;
  if (job.resumePhase === "choosing") return true;
  if ((job.steps || []).some((s) => s.status === "pending" || s.status === "running")) return true;
  return Boolean(job.task) && job.resumePhase === "discovering";
}

function render(job) {
  if (!job) return;
  const steps = job.steps || [];
  const finished = steps.filter((s) => s.status === "done" || s.status === "failed").length;
  $("phase").textContent = (PHASES[job.phase] || job.phase) + (steps.length ? `（${finished}/${steps.length} 步）` : "");
  $("statusText").textContent = [job.status_text, job.uploaded ? `已上传网站 ${job.uploaded} 条` : ""]
    .filter(Boolean).map((t) => " · " + t).join("");
  const resumable = canResume(job);
  $("resumeBox").classList.toggle("hidden", !resumable);
  if (resumable) {
    $("resumeText").textContent = `${STOP_REASONS[job.stopReason] || "采集中断了"}。进度和已采集的内容都已保存，` +
      `点“继续采集”会从第 ${Math.min(finished + 1, steps.length || 1)} 步接着采，不会重头再来。`;
  }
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
  renderStop(job);
}

// The stop button only means something while a job runs; show what a click did.
const RUNNING = ["discovering", "collecting", "choosing"];
let stopping = null; // id of the job a stop was asked for, until the background confirms it
function renderStop(job) {
  const btn = $("stop");
  const msg = $("stopMsg");
  const running = Boolean(job) && RUNNING.includes(job.phase);
  if (running && stopping === job.id) {
    btn.disabled = true;
    btn.textContent = "正在停止…";
    msg.textContent = "已收到停止指令，正在保存进度…";
    return;
  }
  if (!running) stopping = null;
  btn.textContent = "停止";
  btn.disabled = !running;
  btn.classList.toggle("hidden", !running && !(job && job.phase === "stopped"));
  if (running) msg.textContent = "";
  else if (job && job.phase === "stopped") {
    msg.textContent = job.stopReason === "manual" ? "✓ 已停止。进度已保存。" : "采集已停止。";
  } else if (job && job.phase === "done") msg.textContent = "采集已完成，没有需要停止的任务。";
  else msg.textContent = "";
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

$("resume").addEventListener("click", async () => {
  $("resume").disabled = true;
  const r = await chrome.runtime.sendMessage({ type: "PP_JOB_RESUME" });
  $("resume").disabled = false;
  if (r && !r.ok) alert(r.error);
});

async function confirmDropUnfinished() {
  const { job } = await chrome.storage.local.get("job");
  if (!canResume(job)) return true;
  return confirm(`上次「${job.keyword}」的采集还没完成，可以点“继续采集”接着采。\n确定要开始新的采集吗？（上次已采集的内容不会删除，但它的进度不能再继续。）`);
}

$("start").addEventListener("click", async () => {
  const keyword = $("keyword").value.trim();
  if (!keyword) return $("keyword").focus();
  if (!(await confirmDropUnfinished())) return;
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

$("stop").addEventListener("click", async () => {
  const { job } = await chrome.storage.local.get("job");
  if (!job || !RUNNING.includes(job.phase)) {
    renderStop(job);
    $("stopMsg").textContent = "当前没有正在进行的采集。";
    return;
  }
  stopping = job.id;
  renderStop(job); // immediate feedback; the background may be finishing a page first
  let r;
  try {
    r = await chrome.runtime.sendMessage({ type: "PP_JOB_STOP" });
  } catch (e) {
    r = { ok: false, error: String(e && e.message || e) };
  }
  const { job: now } = await chrome.storage.local.get("job");
  if (!r || !r.ok) stopping = null;
  render(now);
  if (r && !r.ok) $("stopMsg").textContent = r.error || "停止失败，请再点一次。";
});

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
