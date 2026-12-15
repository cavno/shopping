// PurePick collector (service worker).
// Runs a collection job the user starts from collect.html: opens pages one by
// one in a dedicated window and tells driver.js what to do there. State lives
// in chrome.storage.local so the job survives the service worker restarting.
importScripts("sites.js", "relevance.js", "intl.js");
const S = self.PurePickSites;
const R = self.PurePickRelevance;
const I = self.PurePickIntl;

const rand = (a, b) => Math.round(a + Math.random() * (b - a));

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

async function ensureTab(job, url) {
  if (job.tabId) {
    try {
      await chrome.tabs.update(job.tabId, { url });
      return job.tabId;
    } catch (_) {
      job.tabId = null;
    }
  }
  const win = await chrome.windows.create({ url, focused: true, width: 1280, height: 900 });
  job.tabId = win.tabs[0].id;
  job.windowId = win.id;
  return job.tabId;
}

async function advance() {
  const job = await getJob();
  if (!job || !["discovering", "collecting"].includes(job.phase)) return;
  const step = job.steps.find((s) => s.status === "pending");
  if (!step) {
    if (job.phase === "discovering" && job.task) {
      const picked = autoChoose(job);
      job.steps = [...job.steps, ...buildTaskCollectSteps(job, picked)];
      job.phase = "collecting";
      await log(job, `按严选型号匹配到 ${picked.length} 个商品页，开始采集评论和社媒内容。`);
      reportTask(job, "collecting", `已匹配 ${picked.length} 个商品页，正在采集`);
      await setJob(job);
      return advance();
    }
    if (job.phase === "discovering") {
      job.phase = "choosing";
      await log(job, `找到 ${job.candidates.length} 个候选商品，请勾选要采集的型号。`);
    } else {
      job.phase = "done";
      job.current = null;
      await chrome.storage.local.set({ relCtx: null });
      await log(job, "采集完成。");
      if (job.task) await finishTask(job);
    }
    return;
  }
  step.status = "running";
  step.sent = false;
  job.current = step.id;
  // bridge.js drops broad-match search results that don't fit this step (see relevance.js)
  await chrome.storage.local.set({ relCtx: step.cmd.rel ? { ...step.cmd.rel, site: step.cmd.site, stepId: step.id } : null });
  await log(job, `打开：${step.label}`);
  await ensureTab(job, step.url);
  await setJob(job);
}

async function sendCurrent(job) {
  const step = job.steps.find((s) => s.id === job.current);
  if (!step || step.status !== "running") return;
  step.sent = true;
  await setJob(job);
  await new Promise((r) => setTimeout(r, rand(2500, 4500)));
  // the content script may not be ready yet right after "complete": retry for a while
  let lastErr = null;
  for (let i = 0; i < 15; i++) {
    try {
      await chrome.tabs.sendMessage(job.tabId, { type: "PP_CMD", stepId: step.id, ...step.cmd });
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (lastErr) {
    const err = lastErr;
    // content script not there (unsupported page or redirected): skip the step
    const j = await getJob();
    const st = j.steps.find((s) => s.id === step.id);
    st.status = "failed";
    st.result = { error: "页面未加载采集脚本：" + String(err).slice(0, 100) };
    await log(j, `跳过：${step.label}（${st.result.error}）`);
    setTimeout(advance, 1000);
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== "complete") return;
  const job = await getJob();
  if (!job || job.tabId !== tabId || !job.current) return;
  if (!["discovering", "collecting"].includes(job.phase)) return;
  // first load of the step, or a reload after the user solved a captcha: (re)send the command
  await sendCurrent(job);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const job = await getJob();
  if (job && job.tabId === tabId) {
    job.tabId = null;
    if (["discovering", "collecting"].includes(job.phase)) {
      job.phase = "stopped";
      await chrome.storage.local.set({ relCtx: null });
      await log(job, "采集窗口被关闭，已停止。");
    } else await setJob(job);
  }
});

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
  if (!res.ok) throw new Error(j.detail || `HTTP ${res.status}`);
  return j;
}

// ---------------------------------------------------------------- 删除同步
// Topics deleted on the website: drop this browser's copy of what was collected for
// them (items, their labels, prices) and stop a collection job still working on one.

const ts = (v) => {
  const t = Date.parse(v || "");
  return Number.isNaN(t) ? 0 : t;
};

async function purgeDeleted(deleted) {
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

  if (job && job.task && cutoffs.has(job.task.topic) && !job.deleted) {
    job.deleted = true;
    if (["discovering", "choosing", "collecting"].includes(job.phase)) {
      job.phase = "stopped";
      if (job.tabId) chrome.tabs.sendMessage(job.tabId, { type: "PP_CMD", cmd: "stop" }).catch(() => {});
    }
    await log(job, `主题「${job.task.topic}」已在网站上删除：已停止采集，并清除了本机缓存的 ${remove.filter((k) => k.startsWith("item:")).length} 条内容。`);
  }
  const { pendingTask } = await chrome.storage.local.get("pendingTask");
  if (pendingTask && cutoffs.has(pendingTask.topic)) {
    await chrome.storage.local.set({ pendingTask: null });
    chrome.action.setBadgeText({ text: "" });
  }
  return remove.length;
}

async function syncDeletions() {
  const { deletionsSince } = await chrome.storage.local.get("deletionsSince");
  const q = deletionsSince ? `?since=${encodeURIComponent(deletionsSince)}` : "";
  const { deleted } = await serverFetch(`/deleted-topics${q}`);
  if (!deleted || !deleted.length) return;
  await purgeDeleted(deleted);
  await chrome.storage.local.set({ deletionsSince: deleted[deleted.length - 1].deleted_at });
}

async function checkTask() {
  try {
    await syncDeletions().catch(() => {});
    const { task } = await serverFetch("/tasks/next");
    await chrome.storage.local.set({ pendingTask: task || null });
    chrome.action.setBadgeText({ text: task ? "1" : "" });
    if (task) chrome.action.setBadgeBackgroundColor({ color: "#0b6bcb" });
    const job = await getJob();
    const busy = job && ["discovering", "choosing", "collecting"].includes(job.phase);
    const { autoStartTasks } = await chrome.storage.local.get("autoStartTasks");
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
  const old = await getJob();
  let use = sites || Object.keys(S.SITES);
  // the Chinese sites were collected before the English names existed: only Amazon/eBay are left
  if (task.english_only) use = use.filter((k) => S.isIntl(k));
  const { filterBroad } = await chrome.storage.local.get("filterBroad");
  const job = {
    id: Date.now(),
    keyword: task.topic,
    task,
    sites: use,
    settings: { capPerList: 120, maxScrolls: 4, openPosts: 3, extraKeywords: [], filterBroad: filterBroad !== false },
    phase: "discovering",
    steps: [],
    candidates: [],
    log: [],
    tabId: old && old.tabId ? old.tabId : null,
  };
  job.steps = buildTaskDiscoverSteps(task, job.sites);
  await chrome.storage.local.set({ topic: task.topic });
  await setJob(job);
  const en = task.candidates.filter((c) => c.en && c.en.search).length;
  await log(job, `开始严选任务「${task.topic}」：${task.candidates.length} 个候选型号` +
    (job.sites.some((k) => S.isIntl(k)) ? `，其中 ${en} 个有海外英文名，会去 Amazon/eBay 采集英文评论。` : "。") +
    (task.english_only ? "（中文平台之前已采集，这次只采集 Amazon/eBay。）" : ""));
  reportTask(job, "collecting", "插件正在搜索候选型号的商品页");
  await advance();
}

function reportTask(job, status, detail) {
  if (!job.task) return;
  serverFetch(`/research/${job.task.research_id}/collect`, {
    method: "POST",
    body: JSON.stringify({ status, detail }),
  }).catch(() => {});
}

async function finishTask(job) {
  // the topic may have been deleted on the website while we were collecting
  await syncDeletions().catch(() => {});
  const cur = await getJob();
  if (cur && cur.id === job.id && cur.deleted) return;
  const data = await chrome.storage.local.get(null);
  const items = Object.entries(data)
    .filter(([k, v]) => k.startsWith("item:") && v.topic === job.task.topic)
    .map(([k, v]) => {
      const { raw, ...rest } = v;
      return { ...rest, label: data["label:" + v.id] || null };
    });
  const prices = Object.entries(data).filter(([k]) => k.startsWith("price:")).map(([, v]) => v);
  try {
    await serverFetch(`/topics/import?analyze=true&topic=${encodeURIComponent(job.task.topic)}`, {
      method: "POST",
      body: JSON.stringify({ format: "purepick-dataset/v1", exported_at: new Date().toISOString(), items, prices, candidates: job.candidates }),
    });
    reportTask(job, "done", `${items.length} 条内容已上传`);
    await log(job, `已上传 ${items.length} 条到 PurePick，网站正在去噪分析。`);
    chrome.action.setBadgeText({ text: "" });
    await chrome.storage.local.set({ pendingTask: null });
  } catch (err) {
    await log(job, `上传失败：${err.message}。可以在标注页手动上传。`);
    reportTask(job, "pending", `上传失败：${err.message}`);
  }
}

chrome.alarms.create("pp-task", { periodInMinutes: 10 });
chrome.alarms.onAlarm.addListener((a) => a.name === "pp-task" && checkTask());
chrome.runtime.onStartup.addListener(checkTask);
chrome.runtime.onInstalled.addListener(checkTask);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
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
        await advance();
        sendResponse({ ok: true });
        return;
      }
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
      case "PP_JOB_COLLECT": {
        if (!job || job.phase !== "choosing") return sendResponse({ ok: false });
        job.steps = [...job.steps, ...buildCollectSteps(job, msg.selected)];
        job.phase = "collecting";
        await setJob(job);
        await advance();
        sendResponse({ ok: true });
        return;
      }
      case "PP_JOB_STOP": {
        if (job) {
          job.phase = "stopped";
          if (job.tabId) chrome.tabs.sendMessage(job.tabId, { type: "PP_CMD", cmd: "stop" }).catch(() => {});
          await chrome.storage.local.set({ relCtx: null });
          await log(job, "已手动停止。");
        }
        sendResponse({ ok: true });
        return;
      }
      case "PP_PROGRESS":
      case "PP_HEARTBEAT": {
        if (fromJobTab && msg.type === "PP_PROGRESS") {
          job.status_text = msg.text;
          await setJob(job);
        }
        return;
      }
      case "PP_BLOCKED": {
        if (!fromJobTab) return;
        job.blocked = true;
        await log(job, "遇到验证码或登录页，已暂停。请在采集窗口里完成验证或登录，完成后会自动继续。");
        if (job.windowId) chrome.windows.update(job.windowId, { focused: true, drawAttention: true }).catch(() => {});
        return;
      }
      case "PP_UNBLOCKED": {
        if (!fromJobTab) return;
        job.blocked = false;
        await log(job, "验证已通过，继续采集。");
        return;
      }
      case "PP_DONE": {
        if (!fromJobTab) return;
        const step = job.steps.find((s) => s.id === msg.stepId);
        if (!step || step.status !== "running") return;
        step.status = msg.result && msg.result.error ? "failed" : "done";
        step.result = msg.result;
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
        if (job.phase !== "discovering" && job.phase !== "collecting") return;
        setTimeout(advance, rand(S.PACE.betweenPagesMin, S.PACE.betweenPagesMax));
        return;
      }
      default:
        return;
    }
  })();
  return msg && msg.type && (msg.type.startsWith("PP_JOB_") || msg.type.startsWith("PP_TASK_"));
});

