// PurePick collector (service worker).
// Runs a collection job the user starts from collect.html: opens pages one by
// one in a dedicated window and tells driver.js what to do there. State lives
// in chrome.storage.local so the job survives the service worker restarting.
importScripts("sites.js");
const S = self.PurePickSites;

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
    if (job.phase === "discovering") {
      job.phase = "choosing";
      await log(job, `找到 ${job.candidates.length} 个候选商品，请勾选要采集的型号。`);
    } else {
      job.phase = "done";
      job.current = null;
      await log(job, "采集完成。");
    }
    return;
  }
  step.status = "running";
  step.sent = false;
  job.current = step.id;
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
      await log(job, "采集窗口被关闭，已停止。");
    } else await setJob(job);
  }
});

function buildDiscoverSteps(keyword, sites) {
  return sites
    .filter((k) => S.SITES[k] && S.SITES[k].kind === "shop")
    .map((k) => ({
      id: `discover:${k}`,
      label: `${S.SITES[k].name}搜索「${keyword}」`,
      url: S.SITES[k].searchUrl(keyword),
      cmd: { cmd: "discover", site: k, maxScrolls: 4 },
      status: "pending",
    }));
}

function buildCollectSteps(job, selected) {
  const steps = [];
  for (const c of job.candidates.filter((c) => selected.includes(c.url))) {
    steps.push({
      id: `reviews:${c.site}:${c.id}`,
      label: `${S.SITES[c.site].name}评论：${c.title.slice(0, 30)}`,
      url: c.url,
      cmd: { cmd: "reviews", site: c.site, cap: job.settings.capPerList },
      status: "pending",
    });
  }
  const socialKeywords = [...new Set([job.keyword, ...(job.settings.extraKeywords || [])].map((kw) => S.socialQuery(job.keyword, kw)))];
  for (const k of job.sites.filter((k) => S.SITES[k] && S.SITES[k].kind === "social")) {
    for (const kw of socialKeywords) {
      steps.push({
        id: `social:${k}:${kw}`,
        label: `${S.SITES[k].name}搜索「${kw}」`,
        url: S.SITES[k].searchUrl(kw),
        cmd: { cmd: "social", site: k, maxScrolls: job.settings.maxScrolls, openPosts: job.settings.openPosts },
        status: "pending",
      });
    }
  }
  return steps;
}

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
        newJob.steps = shopSites.length ? buildDiscoverSteps(msg.keyword, shopSites) : buildCollectSteps(newJob, []);
        await chrome.storage.local.set({ topic: msg.keyword });
        await setJob(newJob);
        await advance();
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
        const summary = r.error
          ? `出错：${r.error}`
          : r.candidates
          ? `找到 ${r.candidates.length} 个商品`
          : `新增 ${r.added || 0} 条`;
        await log(job, `完成：${step.label}，${summary}`);
        if (job.phase !== "discovering" && job.phase !== "collecting") return;
        setTimeout(advance, rand(S.PACE.betweenPagesMin, S.PACE.betweenPagesMax));
        return;
      }
      default:
        return;
    }
  })();
  return msg && msg.type && msg.type.startsWith("PP_JOB_");
});

