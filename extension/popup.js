const $ = (id) => document.getElementById(id);
const SITE_NAMES = {
  jd: "京东", taobao: "淘宝", tmall: "天猫", xiaohongshu: "小红书",
  zhihu: "知乎", weibo: "微博", douyin: "抖音", amazon: "美国亚马逊", ebay: "eBay", other: "其他",
};

function allData() {
  return new Promise((res) => chrome.storage.local.get(null, res));
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function render() {
  const data = await allData();
  $("topic").value = data.topic || "";
  const items = Object.entries(data).filter(([k]) => k.startsWith("item:")).map(([, v]) => v);
  const labels = Object.keys(data).filter((k) => k.startsWith("label:")).length;

  const bySite = {};
  for (const it of items) bySite[it.site] = (bySite[it.site] || 0) + 1;
  const topic = data.topic || "";
  const inTopic = items.filter((i) => i.topic === topic).length;
  $("stats").innerHTML =
    `<div>共 <b>${items.length}</b> 条，已标注 <b>${labels}</b> 条</div>` +
    `<div>当前主题下 <b>${inTopic}</b> 条</div>` +
    `<div class="chips">${Object.entries(bySite)
      .map(([s, n]) => `<span class="chip">${SITE_NAMES[s] || s} ${n}</span>`)
      .join("")}</div>`;

  const tab = await activeTab();
  if (!tab) return;
  chrome.tabs.sendMessage(tab.id, { type: "PUREPICK_PAGE_INFO" }, (info) => {
    if (chrome.runtime.lastError || !info) {
      $("pageInfo").textContent = "此页面不在采集范围（支持京东、淘宝、天猫、美国亚马逊、eBay、小红书、知乎、微博、抖音）。如果是刚安装扩展，请刷新页面。";
      $("grabState").disabled = true;
      return;
    }
    const onPage = items.filter((i) => i.page_url === tab.url).length;
    const what = info.item_id ? `商品 ${info.item_id}` : info.keyword ? `搜索「${info.keyword}」` : "";
    $("pageInfo").innerHTML = `${SITE_NAMES[info.site] || info.site} ${what}<br/>本页已记录 <b>${onPage}</b> 条。向下滚动或翻页加载更多评论，扩展会自动记录。`;
  });
}

$("saveTopic").addEventListener("click", () => {
  chrome.storage.local.set({ topic: $("topic").value.trim() }, render);
});

$("grabState").addEventListener("click", async () => {
  const tab = await activeTab();
  chrome.tabs.sendMessage(tab.id, { type: "PUREPICK_GRAB_STATE" }, () => setTimeout(render, 800));
});

$("openCollect").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("collect.html") });
});

$("openLabel").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("label.html") });
});

render();

chrome.storage.local.get(["pendingTask", "job"], ({ pendingTask, job }) => {
  if (job && job.phase === "stopped" && job.resumePhase && !job.deleted) {
    const steps = job.steps || [];
    const finished = steps.filter((s) => s.status === "done" || s.status === "failed").length;
    $("taskHint").textContent = `「${job.keyword}」的采集中断了（已完成 ${finished}/${steps.length} 步），打开“自动采集”页点“继续采集”即可接着采。`;
  } else if (pendingTask) $("taskHint").textContent = `有严选任务：「${pendingTask.topic}」${pendingTask.candidates.length} 个型号待采集`;
});
