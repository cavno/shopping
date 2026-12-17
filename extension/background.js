// PurePick collector (Chrome service worker / Firefox event page).
// Runs a collection job the user starts from collect.html: opens pages one by
// one in a dedicated window and tells driver.js what to do there. State lives
// in chrome.storage.local so the job survives the service worker restarting.
//
// Resuming: every step's status is saved as it changes, and the items a page
// loads are saved the moment they arrive (bridge.js). When a job is cut short
// (window closed, browser closed, page frozen, extension reloaded) it is kept as
// "stopped" with resumePhase set, and "继续采集" picks it up at the first step
// that did not finish. A watchdog alarm reloads a page that went quiet and
// restarts the pacing timer if the service worker was killed while waiting.
// Chrome runs this file as a service worker and loads the helpers here. Firefox
// has no extension service workers: its manifest lists the helpers before this
// file under background.scripts (see scripts/build-extension.mjs).
if (typeof importScripts === "function") importScripts("sites.js", "relevance.js", "intl.js");
const S = self.PurePickSites;
const R = self.PurePickRelevance;
const I = self.PurePickIntl;

const rand = (a, b) => Math.round(a + Math.random() * (b - a));
const ACTIVE = ["discovering", "collecting"];
const STALE_MS = 5 * 60 * 1000; // a page that has said nothing for this long is treated as stuck
const MAX_RETRIES = 2; // reload a stuck page this many times, then skip it

async function getJob() {
  const { job } = await chrome.storage.local.get("job");
  return job || null;
}

async function setJob(job) {
  await chrome.storage.local.set({ job });
}

async function log(job, text) {
  job.log = [...(job.log || []), { at: new Date().toISOString(), text }].slice(-200);
  await setJob(job);
}

// Every read-modify-write of the job goes through here, one at a time, so the
// watchdog, page messages and timers never overwrite each other's changes.
// Functions named _x assume they already run inside serial(); never call
// serial() (or anything that does) from inside one and await it.
let chain = Promise.resolve();
function serial(fn) {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

const touch = (job) => {
  job.lastActivity = Date.now();
};

const isTask = (job) => Boolean(job && job.task);
const jobTopic = (job) => (job.task ? job.task.topic : job.keyword);

function canResume(job) {
  if (!job || job.phase !== "stopped" || job.deleted || !job.resumePhase) return false;
  if (job.resumePhase === "choosing") return true;
  if (job.steps.some((s) => s.status === "pending" || s.status === "running")) return true;
  // all searches done but the product pages were never queued
  return isTask(job) && job.resumePhase === "discovering";
}

function stepCounts(job) {
  const done = job.steps.filter((s) => s.status === "done" || s.status === "failed").length;
  return { done, total: job.steps.length };
}

async function setBadge(job) {
  if (canResume(job)) {
    chrome.action.setBadgeText({ text: "续" });
    chrome.action.setBadgeBackgroundColor({ color: "#d97706" });
    return;
  }
  const { pendingTask } = await chrome.storage.local.get("pendingTask");
  chrome.action.setBadgeText({ text: pendingTask ? "1" : "" });
  if (pendingTask) chrome.action.setBadgeBackgroundColor({ color: "#0b6bcb" });
}

// Keep the job and everything collected so far; it can be resumed later.
function stopJob(job, reason) {
  if (ACTIVE.includes(job.phase) || job.phase === "choosing") job.resumePhase = job.phase;
  job.phase = "stopped";
  job.stopReason = reason;
  chrome.storage.local.set({ relCtx: null });
  job.blocked = false;
  job.nextAt = null;
  job.current = null;
  for (const s of job.steps) {
    if (s.status === "running") {
      s.status = "pending"; // redo the interrupted page; items it already gave are kept and deduplicated
      s.sent = false;
    }
  }
}

async function tabAlive(job) {
  if (!job.tabId) return false;
  try {
    const tab = await chrome.tabs.get(job.tabId);
    return !job.windowId || tab.windowId === job.windowId;
  } catch (_) {
    return false;
  }
}

async function ensureTab(job, url) {
  if (job.tabId && (await tabAlive(job))) {
    try {
      await chrome.tabs.update(job.tabId, { url });
      return job.tabId;
    } catch (_) {}
  }
  job.tabId = null;
  const win = await chrome.windows.create({ url, focused: true, width: 1280, height: 900 });
  job.tabId = win.tabs[0].id;
  job.windowId = win.id;
  return job.tabId;
}

function scheduleAdvance(job, ms) {
  job.nextAt = Date.now() + ms;
  setTimeout(advance, ms);
}

const advance = () => serial(_advance);

async function _advance() {
  const job = await getJob();
  if (!job || !ACTIVE.includes(job.phase)) return;
  if (job.steps.some((s) => s.status === "running")) return; // a page is already being worked on
  job.nextAt = null;
  const step = job.steps.find((s) => s.status === "pending");
  if (!step) {
    if (job.phase === "discovering" && job.task) {
      const picked = autoChoose(job);
      job.steps = [...job.steps, ...buildTaskCollectSteps(job, picked)];
      job.phase = "collecting";
      await log(job, `按严选型号匹配到 ${picked.length} 个商品页，开始采集评论和社媒内容。`);
      reportTask(job, "collecting", `已匹配 ${picked.length} 个商品页，正在采集`);
      await setJob(job);
      return _advance();
    }
    if (job.phase === "discovering") {
      job.phase = "choosing";
      await log(job, `找到 ${job.candidates.length} 个候选商品，请勾选要采集的型号。`);
    } else {
      job.phase = "done";
      job.current = null;
      job.resumePhase = null;
      await chrome.storage.local.set({ relCtx: null });
      await log(job, "采集完成。");
      if (job.task) finishTask(job.id); // network: runs outside this lock
    }
    await setBadge(job);
    return;
  }
  step.status = "running";
  step.sent = false;
  step.startedAt = Date.now();
  job.current = step.id;
  touch(job);
  // bridge.js drops broad-match search results that don't fit this step (see relevance.js)
  await chrome.storage.local.set({ relCtx: step.cmd.rel ? { ...step.cmd.rel, site: step.cmd.site, stepId: step.id } : null });
  await log(job, `打开：${step.label}`);
  try {
    await ensureTab(job, step.url);
  } catch (err) {
    step.status = "pending";
    stopJob(job, "window");
    await log(job, `打不开采集窗口（${String(err).slice(0, 80)}），已暂停，进度已保存。`);
  }
  await setJob(job);
}

async function sendCurrent(tabId) {
  const step = await serial(async () => {
    const job = await getJob();
    if (!job || job.tabId !== tabId || !job.current || !ACTIVE.includes(job.phase)) return null;
    const st = job.steps.find((s) => s.id === job.current);
    if (!st || st.status !== "running") return null;
    st.sent = true;
    touch(job);
    await setJob(job);
    return st;
  });
  if (!step) return;
  await new Promise((r) => setTimeout(r, rand(2500, 4500)));
  // the content script may not be ready yet right after "complete": retry for a while
  let lastErr = null;
  for (let i = 0; i < 15; i++) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: "PP_CMD", stepId: step.id, ...step.cmd });
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!lastErr) return;
  // content script not there (unsupported page or redirected): skip the step
  await serial(async () => {
    const j = await getJob();
    const st = j && j.steps.find((s) => s.id === step.id);
    if (!st || st.status !== "running" || !ACTIVE.includes(j.phase)) return;
    st.status = "failed";
    st.result = { error: "页面未加载采集脚本：" + String(lastErr).slice(0, 100) };
    await log(j, `跳过：${step.label}（${st.result.error}）`);
    scheduleAdvance(j, 1000);
    await setJob(j);
  });
}

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== "complete") return;
  // first load of the step, or a reload after the user solved a captcha: (re)send the command
  await sendCurrent(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) =>
  serial(async () => {
    const job = await getJob();
    if (!job || job.tabId !== tabId) return;
    job.tabId = null;
    job.windowId = null;
    if (ACTIVE.includes(job.phase)) {
      stopJob(job, "window");
      const { done, total } = stepCounts(job);
      await log(job, `采集窗口被关闭，已暂停。进度已保存（${done}/${total} 步），已采集的内容都在；点「继续采集」会从中断处接着采。`);
      await setBadge(job);
    } else await setJob(job);
  })
);

async function _resume(why) {
  const job = await getJob();
  if (!canResume(job)) return false;
  if (!(await tabAlive(job))) {
    job.tabId = null;
    job.windowId = null;
  }
  job.phase = job.resumePhase;
  job.stopReason = null;
  job.status_text = "";
  job.blocked = false;
  job.resumes = (job.resumes || 0) + 1;
  touch(job);
  // items captured from here on must land in this job's topic again
  await chrome.storage.local.set({ topic: jobTopic(job) });
  const { done, total } = stepCounts(job);
  await log(job, `${why}：从中断处继续（已完成 ${done}/${total} 步，之前采集的内容都保留）。`);
  if (job.task) reportTask(job, "collecting", `从中断处继续采集（${done}/${total} 步）`);
  await setBadge(job);
  if (ACTIVE.includes(job.phase)) await _advance();
  return true;
}

// Watchdog: runs every minute while the browser is open.
async function _tick() {
  const job = await getJob();
  if (!job) return;
  const now = Date.now();
  if (job.phase === "done" && job.task && job.startedAt && !job.uploaded_final && !job.deleted) {
    // the last upload failed (server down, network): try again every 10 minutes
    if (now - (job.lastUploadTry || 0) > 10 * 60 * 1000) finishTask(job.id);
    return;
  }
  if (!ACTIVE.includes(job.phase)) return;
  const step = job.steps.find((s) => s.status === "running");
  if (!step) {
    // the pause between pages was lost (service worker restarted)
    if (!job.nextAt || now > job.nextAt + 30000) await _advance();
    return;
  }
  if (job.blocked) return; // waiting for the user to solve a captcha or log in
  const alive = await tabAlive(job);
  const quiet = now - Math.max(job.lastActivity || 0, step.startedAt || 0);
  if (alive && quiet < STALE_MS) return;
  const retries = step.retries || 0;
  if (!alive) {
    job.tabId = null;
    job.windowId = null;
  }
  if (retries < MAX_RETRIES) {
    step.retries = retries + 1;
    step.status = "pending";
    await log(job, alive
      ? `「${step.label}」${Math.round(quiet / 60000)} 分钟没有动静，可能卡住了，重新打开（第 ${step.retries} 次重试）。`
      : `采集页面不见了，重新打开「${step.label}」。`);
  } else {
    step.status = "failed";
    step.result = { error: "页面多次长时间无响应，已跳过" };
    await log(job, `跳过：${step.label}（重试 ${retries} 次仍无响应）`);
  }
  await setJob(job);
  await _advance();
}

// Browser started again: a job that was running when it closed is now interrupted.
async function _recoverAfterRestart() {
  const job = await getJob();
  if (!job) return;
  job.tabId = null; // tab ids restart from scratch: never drive a tab of a new session
  job.windowId = null;
  if (ACTIVE.includes(job.phase)) {
    stopJob(job, "crash");
    const { done, total } = stepCounts(job);
    await log(job, `浏览器关闭时采集还没完成，进度已保存（${done}/${total} 步）。`);
  } else await setJob(job);
  await setBadge(job);
}

// Extension reloaded or updated mid-job: the page's old content script is gone, so redo its step.
async function _recoverAfterUpdate() {
  const job = await getJob();
  if (!job || !ACTIVE.includes(job.phase)) return;
  const step = job.steps.find((s) => s.status === "running");
  if (step) {
    step.status = "pending";
    await log(job, `扩展已更新，重新打开「${step.label}」继续。`);
  }
  await setJob(job);
  await _advance();
}

// Amazon/eBay are searched with the English keyword (manual jobs) or the AI-verified
// English model name (严选 tasks); without one they are skipped.
function buildDiscoverSteps(keyword, sites, keywordEn) {
  return sites
    .filter((k) => S.SITES[k] && S.SITES[k].kind === "shop" && (!S.isIntl(k) || keywordEn))
    .map((k) => {
      const kw = S.isIntl(k) ? keywordEn : keyword;
      return {
        id: `discover:${k}`,
        label: `${S.SITES[k].name}搜索「${kw}」`,
        url: S.SITES[k].searchUrl(kw),
        cmd: { cmd: "discover", site: k, maxScrolls: 4 },
        status: "pending",
      };
    });
}

// Review steps for one product listing. Amazon: the review list, then the critical ones.
// eBay: the item page, which leads to the product's review list.
function reviewSteps(c, label, cap) {
  const cfg = S.SITES[c.site];
  if (c.site === "amazon") {
    return cfg.reviewUrls(c.id).map((r, i) => ({
      id: `reviews:amazon:${c.id}:${i}`,
      label: `${cfg.name}${r.label}：${label}`,
      url: r.url,
      cmd: { cmd: "intlReviews", site: "amazon", productId: c.id, cap: i ? Math.round(cap / 2) : cap, listLabel: r.label },
      status: "pending",
    }));
  }
  if (c.site === "ebay") {
    return [{
      id: `reviews:ebay:${c.id}`,
      label: `${cfg.name}评论：${label}`,
      url: cfg.productUrl(c.id),
      cmd: { cmd: "intlReviews", site: "ebay", productId: c.id, cap, maxPages: 10 },
      status: "pending",
    }];
  }
  return [{
    id: `reviews:${c.site}:${c.id}`,
    label: `${cfg.name}评论：${label}`,
    url: c.url,
    cmd: { cmd: "reviews", site: c.site, cap },
    status: "pending",
  }];
}

function buildCollectSteps(job, selected) {
  const steps = [];
  for (const c of job.candidates.filter((c) => selected.includes(c.url))) {
    steps.push(...reviewSteps(c, c.title.slice(0, 30), job.settings.capPerList));
  }
  const socialKeywords = [...new Set([job.keyword, ...(job.settings.extraKeywords || [])].map((kw) => S.socialQuery(job.keyword, kw)))];
  const rel = job.settings.filterBroad === false ? null : { category: job.keyword };
  for (const k of job.sites.filter((k) => S.SITES[k] && S.SITES[k].kind === "social")) {
    for (const kw of socialKeywords) {
      steps.push({
        id: `social:${k}:${kw}`,
        label: `${S.SITES[k].name}搜索「${kw}」`,
        url: S.SITES[k].searchUrl(kw),
        cmd: { cmd: "social", site: k, maxScrolls: job.settings.maxScrolls, openPosts: job.settings.openPosts, rel },
        status: "pending",
      });
    }
  }
  return steps;
}

// ---------------------------------------------------------------- 严选任务
// The website's AI 严选 picks candidate models; the extension collects their reviews here.


const DEFAULT_SERVER = "https://cavno.org/projects/shopping";

async function server() {
  const r = await chrome.storage.local.get(["serverUrl", "serverToken"]);
  return { base: (r.serverUrl || DEFAULT_SERVER).replace(/\/+$/, ""), token: r.serverToken || "" };
}

async function serverFetch(path, init = {}) {
  const { base, token } = await server();
  const res = await fetch(`${base}/api/v1${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { "X-PurePick-Token": token } : {}) },
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(j.detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return j;
}

// ---------------------------------------------------------------- 删除同步
// Topics deleted on the website: drop this browser's copy of what was collected for
// them (items, their labels, prices) and stop a collection job still working on one.

const ts = (v) => {
  const t = Date.parse(v || "");
  return Number.isNaN(t) ? 0 : t;
};

async function _purgeDeleted(deleted) {
  const job = await getJob();
  const cutoffs = new Map();
  for (const d of deleted) {
    let cutoff = ts(d.deleted_at);
    // a job started before the delete keeps capturing under the old name until it stops
    if (job && job.task && job.task.topic === d.name && job.id <= cutoff) cutoff = Date.now();
    cutoffs.set(d.name, Math.max(cutoffs.get(d.name) || 0, cutoff));
  }
  const data = await chrome.storage.local.get(null);
  const remove = [];
  for (const [k, v] of Object.entries(data)) {
    if (!v || typeof v !== "object" || !(k.startsWith("item:") || k.startsWith("price:"))) continue;
    const cutoff = cutoffs.get(v.topic);
    if (cutoff === undefined || ts(v.captured_at) > cutoff) continue;
    remove.push(k);
    if (k.startsWith("item:")) remove.push("label:" + v.id);
  }
  if (remove.length) await chrome.storage.local.remove(remove);

  // a job of a deleted topic is never resumed (its progress would only bring the topic back)
  if (job && job.task && cutoffs.has(job.task.topic) && job.id <= cutoffs.get(job.task.topic) && !job.deleted) {
    job.deleted = true;
    job.resumePhase = null;
    if (["discovering", "choosing", "collecting"].includes(job.phase)) {
      job.phase = "stopped";
      job.current = null;
      await chrome.storage.local.set({ relCtx: null });
      if (job.tabId) chrome.tabs.sendMessage(job.tabId, { type: "PP_CMD", cmd: "stop" }).catch(() => {});
    }
    await log(job, `主题「${job.task.topic}」已在网站上删除：已停止采集，并清除了本机缓存的 ${remove.filter((k) => k.startsWith("item:")).length} 条内容。`);
    await setBadge(job);
  }
  const { pendingTask } = await chrome.storage.local.get("pendingTask");
  if (pendingTask && cutoffs.has(pendingTask.topic)) {
    await chrome.storage.local.set({ pendingTask: null });
    await setBadge(job);
  }
  return remove.length;
}

async function syncDeletions() {
  const { deletionsSince } = await chrome.storage.local.get("deletionsSince");
  const q = deletionsSince ? `?since=${encodeURIComponent(deletionsSince)}` : "";
  const { deleted, now } = await serverFetch(`/deleted-topics${q}`);
  if (deleted && deleted.length) {
    await serial(() => _purgeDeleted(deleted));
    await chrome.storage.local.set({ deletionsSince: deleted[deleted.length - 1].deleted_at });
  }
  return now || null;
}

async function checkTask() {
  try {
    await syncDeletions().catch(() => {});
    const { task } = await serverFetch("/tasks/next");
    await chrome.storage.local.set({ pendingTask: task || null });
    const job = await getJob();
    await setBadge(job);
    const { autoStartTasks } = await chrome.storage.local.get("autoStartTasks");
    if (autoStartTasks && job && job.stopReason === "crash" && canResume(job)) {
      // the browser closed mid-collection: carry on where it stopped
      await serial(() => _resume("浏览器重新打开"));
      return task || null;
    }
    const busy = job && ["discovering", "choosing", "collecting"].includes(job.phase);
    if (task && autoStartTasks && !busy && !(job && job.task && job.task.research_id === task.research_id)) {
      await startTask(task);
    }
    return task || null;
  } catch (err) {
    return null;
  }
}

function autoChoose(job) {
  const picked = [];
  const seen = new Set();
  for (const step of job.steps.filter((s) => s.id.startsWith("discover:") && s.candidate !== undefined)) {
    const cand = job.task.candidates[step.candidate];
    const site = step.cmd.site;
    let found = ((step.result && step.result.candidates) || []).filter((c) =>
      S.isIntl(site) ? I.englishMatches(c.title, cand.en) : R.modelMatches(c.title, [cand.model, ...(cand.aliases || [])]));
    // eBay: only catalog products ("N product ratings") have product reviews
    if (site === "ebay") found = found.filter((c) => Number(c.reviews) > 0);
    // prefer organic results over ads, then the listing with the most reviews; one listing per site per model
    const n = (c) => Number(String(c.reviews || "").replace(/[^\d]/g, "")) || 0;
    found.sort((a, b) => (a.is_ad ? 1 : 0) - (b.is_ad ? 1 : 0) || (S.isIntl(site) ? n(b) - n(a) : 0));
    const best = found.find((c) => !seen.has(c.url));
    if (best) {
      seen.add(best.url);
      picked.push({ ...best, model: cand.model });
    }
  }
  return picked;
}

function buildTaskDiscoverSteps(task, sites) {
  const steps = [];
  task.candidates.forEach((c, i) => {
    for (const k of sites.filter((k) => S.SITES[k] && S.SITES[k].kind === "shop")) {
      // Amazon/eBay only for candidates the AI found an overseas English name for
      const kw = S.isIntl(k) ? c.en && c.en.search : c.search;
      if (!kw) continue;
      steps.push({
        id: `discover:${k}:${i}`,
        candidate: i,
        label: `${S.SITES[k].name}搜索「${kw}」`,
        url: S.SITES[k].searchUrl(kw),
        cmd: { cmd: "discover", site: k, maxScrolls: 2 },
        status: "pending",
      });
    }
  });
  return steps;
}

function buildTaskCollectSteps(job, picked) {
  const steps = picked.flatMap((c) => reviewSteps(c, c.model, job.settings.capPerList));
  for (const k of job.sites.filter((k) => S.SITES[k] && S.SITES[k].kind === "social")) {
    for (const c of job.task.candidates) {
      const rel = job.settings.filterBroad === false ? null : {
        category: job.task.topic,
        categoryNames: job.task.category_names || [],
        brand: c.brand,
        model: c.model,
        aliases: c.aliases || [],
      };
      steps.push({
        id: `social:${k}:${c.search}`,
        label: `${S.SITES[k].name}搜索「${c.search}」`,
        url: S.SITES[k].searchUrl(c.search),
        cmd: { cmd: "social", site: k, maxScrolls: job.settings.maxScrolls, openPosts: job.settings.openPosts, rel },
        status: "pending",
      });
    }
  }
  return steps;
}


async function startTask(task, sites) {
  // server clock, so the website can tell whether the topic was deleted after this job began
  const serverNow = await syncDeletions().catch(() => null);
  return serial(() => _startTask(task, sites, serverNow));
}

async function _startTask(task, sites, serverNow) {
  const old = await getJob();
  const { filterBroad } = await chrome.storage.local.get("filterBroad");
  if (old && old.task && old.task.research_id === task.research_id && canResume(old)) {
    return _resume("继续上次没采完的严选任务");
  }
  const job = {
    id: Date.now(),
    startedAt: serverNow || new Date().toISOString(),
    keyword: task.topic,
    task,
    // the Chinese sites were collected before the English names existed: only Amazon/eBay are left
    sites: (sites || Object.keys(S.SITES)).filter((k) => !task.english_only || S.isIntl(k)),
    settings: { capPerList: 120, maxScrolls: 4, openPosts: 3, extraKeywords: [], filterBroad: filterBroad !== false },
    phase: "discovering",
    steps: [],
    candidates: [],
    log: [],
    tabId: old && old.tabId ? old.tabId : null,
    windowId: old && old.tabId ? old.windowId : null,
  };
  job.steps = buildTaskDiscoverSteps(task, job.sites);
  await chrome.storage.local.set({ topic: task.topic });
  await setJob(job);
  const en = task.candidates.filter((c) => c.en && c.en.search).length;
  await log(job, `开始严选任务「${task.topic}」：${task.candidates.length} 个候选型号` +
    (job.sites.some((k) => S.isIntl(k)) ? `，其中 ${en} 个有海外英文名，会去 Amazon/eBay 采集英文评论。` : "。") +
    (task.english_only ? "（中文平台之前已采集，这次只采集 Amazon/eBay。）" : ""));
  reportTask(job, "collecting", "插件正在搜索候选型号的商品页");
  await setBadge(job);
  await _advance();
  return true;
}

function reportTask(job, status, detail) {
  if (!job.task) return;
  serverFetch(`/research/${job.task.research_id}/collect`, {
    method: "POST",
    body: JSON.stringify({ status, detail }),
  }).catch(() => {});
}

// What this browser holds for a topic. With `since`, only items captured at or after it.
async function topicPayload(topic, since) {
  const data = await chrome.storage.local.get(null);
  const items = [];
  let cursor = since || "";
  for (const [k, v] of Object.entries(data)) {
    if (!k.startsWith("item:") || !v || v.topic !== topic) continue;
    const at = v.captured_at || "";
    if (since && at < since) continue;
    if (at > cursor) cursor = at;
    const { raw, ...rest } = v;
    items.push({ ...rest, label: data["label:" + v.id] || null });
  }
  const prices = Object.entries(data)
    .filter(([k, v]) => k.startsWith("price:") && v && (!v.topic || v.topic === topic) && (!since || (v.captured_at || "") >= since))
    .map(([, v]) => v);
  return { items, prices, cursor };
}

async function importToServer(job, payload, analyze) {
  const q = new URLSearchParams({ analyze: String(analyze), topic: job.task.topic });
  if (job.startedAt) q.set("started_at", job.startedAt);
  return serverFetch(`/topics/import?${q}`, {
    method: "POST",
    body: JSON.stringify({ format: "purepick-dataset/v1", exported_at: new Date().toISOString(), ...payload, candidates: job.candidates }),
  });
}

async function logFor(jobId, text, patch = {}) {
  await serial(async () => {
    const j = await getJob();
    if (!j || j.id !== jobId) return;
    Object.assign(j, typeof patch === "function" ? patch(j) : patch);
    if (text) await log(j, text);
    else await setJob(j);
  });
}

// Upload what was collected so far after each finished page, so an interruption
// never leaves the website empty-handed. Not analyzed yet: that happens once at the end.
let uploading = null;
async function uploadPartial(jobId) {
  if (uploading) return;
  uploading = (async () => {
    const job = await getJob();
    if (!job || job.id !== jobId || !job.task || job.deleted) return;
    const { items, prices, cursor } = await topicPayload(job.task.topic, job.uploadCursor);
    if (!items.length && !prices.length) return;
    try {
      await importToServer(job, { items, prices }, false);
    } catch (err) {
      if (err.status === 409) await syncDeletions().catch(() => {});
      return; // the next page or the final upload tries again
    }
    let total = 0;
    await logFor(jobId, null, (j) => {
      total = (j.uploaded || 0) + items.length;
      return { uploadCursor: cursor, uploaded: total };
    });
    const { done, total: steps } = stepCounts(job);
    reportTask(job, "collecting", `已采集 ${done}/${steps} 个页面，已上传 ${total} 条`);
  })().finally(() => {
    uploading = null;
  });
  return uploading;
}

async function finishTask(jobId) {
  if (uploading) await uploading.catch(() => {});
  // the topic may have been deleted on the website while we were collecting
  await syncDeletions().catch(() => {});
  const job = await getJob();
  if (!job || job.id !== jobId || job.deleted || !job.task || job.uploaded_final) return;
  await logFor(jobId, null, { lastUploadTry: Date.now() });
  const { items, prices } = await topicPayload(job.task.topic, null);
  try {
    await importToServer(job, { items, prices }, true);
    reportTask(job, "done", `${items.length} 条内容已上传`);
    await logFor(jobId, `已上传 ${items.length} 条到 PurePick，网站正在去噪分析。`, { uploaded_final: true, uploaded: items.length });
    await chrome.storage.local.set({ pendingTask: null });
    await setBadge(await getJob());
  } catch (err) {
    if (err.status === 409) {
      await syncDeletions().catch(() => {});
      await logFor(jobId, `没有上传：${err.message}`, { uploaded_final: true });
      return;
    }
    await logFor(jobId, `上传失败：${err.message}。之后每 10 分钟自动重试，也可以在标注页手动上传。`);
    reportTask(job, "pending", `上传失败：${err.message}`);
  }
}

function ensureAlarm(name, periodInMinutes) {
  // create() would restart the countdown each time the service worker wakes up
  chrome.alarms.get(name, (a) => {
    if (!a || a.periodInMinutes !== periodInMinutes) chrome.alarms.create(name, { periodInMinutes });
  });
}
ensureAlarm("pp-task", 10);
ensureAlarm("pp-watchdog", 1);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "pp-task") checkTask();
  if (a.name === "pp-watchdog") serial(_tick);
});
chrome.runtime.onStartup.addListener(async () => {
  await serial(_recoverAfterRestart);
  checkTask();
});
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "update") await serial(_recoverAfterUpdate);
  checkTask();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case "PP_TASK_CHECK": {
        sendResponse({ task: await checkTask() });
        return;
      }
      case "PP_TASK_START": {
        const { pendingTask } = await chrome.storage.local.get("pendingTask");
        const task = pendingTask || (await checkTask());
        if (!task) return sendResponse({ ok: false, error: "没有待采集的严选任务" });
        await startTask(task, msg.sites);
        sendResponse({ ok: true });
        return;
      }
      case "PP_JOB_RESUME": {
        // a topic deleted on the website meanwhile must not be resumed
        await syncDeletions().catch(() => {});
        const ok = await serial(() => _resume("手动继续"));
        sendResponse(ok ? { ok: true } : { ok: false, error: "没有可以继续的采集（可能已完成，或主题已在网站上删除）" });
        return;
      }
    }

    // everything below changes the job: one at a time
    await serial(async () => {
      const job = await getJob();
      const fromJobTab = sender.tab && job && sender.tab.id === job.tabId;

      switch (msg.type) {
        case "PP_JOB_START": {
          const shopSites = msg.sites.filter((k) => S.SITES[k] && S.SITES[k].kind === "shop");
          const newJob = {
            id: Date.now(),
            keyword: msg.keyword,
            sites: msg.sites,
            settings: msg.settings,
            phase: shopSites.length ? "discovering" : "collecting",
            steps: [],
            candidates: [],
            log: [],
            tabId: job && job.tabId ? job.tabId : null,
            windowId: job && job.tabId ? job.windowId : null,
          };
          newJob.steps = shopSites.length
            ? buildDiscoverSteps(msg.keyword, shopSites, (msg.settings && msg.settings.keywordEn) || "")
            : buildCollectSteps(newJob, []);
          if (shopSites.length && !newJob.steps.length) {
            newJob.phase = "collecting";
            newJob.steps = buildCollectSteps(newJob, []);
          }
          await chrome.storage.local.set({ topic: msg.keyword });
          await setJob(newJob);
          await setBadge(newJob);
          await _advance();
          sendResponse({ ok: true });
          return;
        }
        case "PP_JOB_COLLECT": {
          if (!job || job.phase !== "choosing") return sendResponse({ ok: false });
          job.steps = [...job.steps, ...buildCollectSteps(job, msg.selected)];
          job.phase = "collecting";
          await setJob(job);
          await _advance();
          sendResponse({ ok: true });
          return;
        }
        case "PP_JOB_STOP": {
          if (job && (ACTIVE.includes(job.phase) || job.phase === "choosing")) {
            if (job.tabId) chrome.tabs.sendMessage(job.tabId, { type: "PP_CMD", cmd: "stop" }).catch(() => {});
            stopJob(job, "manual");
            job.status_text = "已手动停止";
            const { done, total } = stepCounts(job);
            await log(job, `已手动停止。进度已保存（${done}/${total} 步），随时可以点「继续采集」。`);
            await setBadge(job);
            sendResponse({ ok: true, stopped: true });
            return;
          }
          sendResponse({ ok: false, error: job && job.phase === "done" ? "采集已经完成，没有需要停止的任务。" : "当前没有正在进行的采集。" });
          return;
        }
        case "PP_PROGRESS":
        case "PP_HEARTBEAT": {
          if (!fromJobTab) return;
          if (msg.type === "PP_PROGRESS") job.status_text = msg.text;
          touch(job);
          await setJob(job);
          return;
        }
        case "PP_BLOCKED": {
          if (!fromJobTab) return;
          job.blocked = true;
          touch(job);
          await log(job, "遇到验证码或登录页，已暂停。请在采集窗口里完成验证或登录，完成后会自动继续。");
          if (job.windowId) chrome.windows.update(job.windowId, { focused: true, drawAttention: true }).catch(() => {});
          return;
        }
        case "PP_UNBLOCKED": {
          if (!fromJobTab) return;
          job.blocked = false;
          touch(job);
          await log(job, "验证已通过，继续采集。");
          return;
        }
        case "PP_DONE": {
          if (!fromJobTab) return;
          const step = job.steps.find((s) => s.id === msg.stepId);
          if (!step || step.status !== "running") return;
          step.status = msg.result && msg.result.error ? "failed" : "done";
          step.result = msg.result;
          touch(job);
          if (msg.result && msg.result.candidates) {
            const have = new Set(job.candidates.map((c) => c.url));
            for (const c of msg.result.candidates) if (!have.has(c.url)) job.candidates.push(c);
          }
          const r = msg.result || {};
          let summary = r.error
            ? `出错：${r.error}`
            : r.note
            ? `新增 ${r.added || 0} 条（${r.note}）`
            : r.candidates
            ? `找到 ${r.candidates.length} 个商品`
            : `新增 ${r.added || 0} 条`;
          if (r.dropped) summary += `，忽略 ${r.dropped} 条无关结果（平台宽泛匹配）`;
          if (r.early_stop) summary += `；${r.early_stop}，提前结束这个关键词`;
          await log(job, `完成：${step.label}，${summary}`);
          if (!ACTIVE.includes(job.phase)) return;
          scheduleAdvance(job, rand(S.PACE.betweenPagesMin, S.PACE.betweenPagesMax));
          await setJob(job);
          if (job.task && job.phase === "collecting") uploadPartial(job.id); // not awaited: network
          return;
        }
        default:
          return;
      }
    });
  })();
  return msg && msg.type && (msg.type.startsWith("PP_JOB_") || msg.type.startsWith("PP_TASK_"));
});
