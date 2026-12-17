// Run: node --test extension/tests/*.test.js
// Drives background.js with a fake chrome.* API to check that an interrupted
// collection job keeps its progress and resumes where it stopped.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const DIR = path.join(__dirname, "..");

function makeWorld({ fetchImpl, backgroundScripts } = {}) {
  const store = {};
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => (listeners[name] = listeners[name] || []).push(fn) });
  const fire = async (name, ...args) => Promise.all((listeners[name] || []).map((fn) => fn(...args)));
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  let clock = Date.parse("2026-12-15T10:00:00Z");
  let timers = [];
  let nextTab = 100;
  const tabs = new Map(); // id -> { windowId, url }
  const sentToTabs = [];
  const fetches = [];
  const alarms = {};

  const chrome = {
    storage: {
      local: {
        async get(keys) {
          if (keys === null) return clone(store);
          const out = {};
          for (const k of [].concat(keys)) if (k in store) out[k] = clone(store[k]);
          return out;
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) store[k] = clone(v);
        },
        async remove(keys) {
          for (const k of [].concat(keys)) delete store[k];
        },
      },
    },
    tabs: {
      async update(id, { url }) {
        if (!tabs.has(id)) throw new Error("No tab with id");
        tabs.get(id).url = url;
        return { id };
      },
      async get(id) {
        if (!tabs.has(id)) throw new Error("No tab with id");
        return { id, ...tabs.get(id) };
      },
      async sendMessage(id, msg) {
        if (!tabs.has(id)) throw new Error("No tab");
        sentToTabs.push({ id, msg });
        return { ok: true };
      },
      onUpdated: on("tabs.onUpdated"),
      onRemoved: on("tabs.onRemoved"),
    },
    windows: {
      async create({ url }) {
        const id = nextTab++;
        const wid = 1000 + id;
        tabs.set(id, { windowId: wid, url });
        return { id: wid, tabs: [{ id }] };
      },
      async update() {},
    },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
    alarms: {
      get(name, cb) {
        cb(alarms[name]);
      },
      create(name, info) {
        alarms[name] = { name, ...info };
      },
      onAlarm: on("alarms.onAlarm"),
    },
    runtime: {
      onMessage: on("runtime.onMessage"),
      onStartup: on("runtime.onStartup"),
      onInstalled: on("runtime.onInstalled"),
    },
  };

  const ctx = {
    chrome,
    console,
    URLSearchParams,
    Date: class extends Date {
      constructor(...a) {
        super(...(a.length ? a : [clock]));
      }
      static now() {
        return clock;
      }
    },
    setTimeout: (fn, ms) => timers.push({ at: clock + ms, fn }),
    fetch: async (url, init = {}) => {
      fetches.push({ url, init });
      const r = fetchImpl ? await fetchImpl(url, init) : null;
      const body = r || (url.includes("/deleted-topics") ? { deleted: [], now: new Date(clock).toISOString() } : url.includes("/tasks/next") ? { task: null } : {});
      const status = body.__status || 200;
      return { ok: status < 400, status, json: async () => body };
    },
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  if (backgroundScripts) {
    // Firefox event page: no importScripts, the manifest lists every file in order
    for (const f of backgroundScripts) vm.runInContext(fs.readFileSync(path.join(DIR, f), "utf8"), ctx);
  } else {
    ctx.importScripts = (f) => vm.runInContext(fs.readFileSync(path.join(DIR, f), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(DIR, "background.js"), "utf8"), ctx);
  }

  const settle = () => new Promise((r) => setImmediate(r)).then(() => new Promise((r) => setImmediate(r)));
  const world = {
    store,
    tabs,
    fetches,
    sentToTabs,
    ctx,
    get job() {
      return store.job;
    },
    async idle() {
      for (let i = 0; i < 30; i++) await settle();
    },
    // advance the fake clock, running due timers
    async wait(ms) {
      const until = clock + ms;
      for (;;) {
        await world.idle();
        timers.sort((a, b) => a.at - b.at);
        const t = timers[0];
        if (!t || t.at > until) break;
        timers.shift();
        clock = Math.max(clock, t.at);
        t.fn();
      }
      clock = until;
      await world.idle();
    },
    dropTimers() {
      timers = []; // what a service worker restart does to pending setTimeouts
    },
    async send(msg, sender = {}) {
      let resp;
      await fire("runtime.onMessage", msg, sender, (r) => (resp = r));
      await world.idle();
      return resp;
    },
    // the page finished loading: background sends the command
    async loaded() {
      fire("tabs.onUpdated", world.job.tabId, { status: "complete" }); // resolves only after the fake pause
      await world.wait(5000);
    },
    // the driver reports the current step finished
    async finish(result = { added: 3 }) {
      const job = world.job;
      await world.send({ type: "PP_DONE", stepId: job.current, result }, { tab: { id: job.tabId } });
    },
    async closeWindow() {
      const id = world.job.tabId;
      tabs.delete(id);
      await fire("tabs.onRemoved", id);
      await world.idle();
    },
    fire,
    alarm: (name) => fire("alarms.onAlarm", { name }).then(() => world.idle()),
    addItem(id, topic, at) {
      store["item:" + id] = { id, site: "tmall", topic, content: "x", captured_at: at || new Date(clock).toISOString() };
    },
  };
  return world;
}

const TASK = {
  research_id: 7,
  topic: "新风系统",
  candidates: [
    { brand: "远大", model: "SF250", search: "远大 SF250", aliases: [] },
    { brand: "松下", model: "FY-50", search: "松下 FY-50", aliases: [] },
  ],
};

async function startedTask(opts) {
  const w = makeWorld(opts);
  await w.ctx.startTask(TASK, ["jd", "zhihu"]);
  await w.idle();
  return w;
}

const statuses = (w) => w.job.steps.map((s) => s.status);

test("closing the window keeps progress; resume continues at the unfinished step", async () => {
  const w = await startedTask();
  assert.deepStrictEqual(statuses(w), ["running", "pending"]);
  await w.loaded();
  await w.finish({ candidates: [] });
  await w.wait(20000);
  assert.deepStrictEqual(statuses(w), ["done", "running"]);

  await w.closeWindow();
  assert.strictEqual(w.job.phase, "stopped");
  assert.strictEqual(w.job.stopReason, "window");
  assert.deepStrictEqual(statuses(w), ["done", "pending"]);
  assert.ok(w.ctx.canResume(w.job));

  const r = await w.send({ type: "PP_JOB_RESUME" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(w.job.phase, "discovering");
  assert.deepStrictEqual(statuses(w), ["done", "running"]);
  assert.ok(w.tabs.has(w.job.tabId), "a new window is opened");
  assert.strictEqual(w.store.topic, "新风系统");
});

test("starting the same task again resumes instead of starting over", async () => {
  const w = await startedTask();
  await w.loaded();
  await w.finish({ candidates: [] });
  await w.wait(20000);
  await w.send({ type: "PP_JOB_STOP" });
  const id = w.job.id;
  await w.ctx.startTask(TASK, ["jd", "zhihu"]);
  await w.idle();
  assert.strictEqual(w.job.id, id);
  assert.deepStrictEqual(statuses(w), ["done", "running"]);
});

test("a page that goes quiet is reloaded, then skipped", async () => {
  const w = await startedTask();
  await w.loaded();
  const first = w.job.steps[0];
  await w.wait(6 * 60 * 1000);
  await w.alarm("pp-watchdog");
  assert.strictEqual(w.job.steps[0].retries, 1);
  assert.strictEqual(w.job.steps[0].status, "running");
  await w.wait(6 * 60 * 1000);
  await w.alarm("pp-watchdog");
  assert.strictEqual(w.job.steps[0].retries, 2);
  await w.wait(6 * 60 * 1000);
  await w.alarm("pp-watchdog");
  assert.strictEqual(w.job.steps[0].status, "failed");
  assert.strictEqual(w.job.steps[1].status, "running");
  assert.strictEqual(w.job.steps[0].id, first.id);
});

test("progress messages keep a slow page from being treated as stuck", async () => {
  const w = await startedTask();
  await w.loaded();
  for (let i = 0; i < 4; i++) {
    await w.wait(3 * 60 * 1000);
    await w.send({ type: "PP_PROGRESS", text: "滚动中" }, { tab: { id: w.job.tabId } });
    await w.alarm("pp-watchdog");
  }
  assert.strictEqual(w.job.steps[0].retries, undefined);
});

test("the pause between pages survives a service worker restart", async () => {
  const w = await startedTask();
  await w.loaded();
  await w.finish({ candidates: [] });
  w.dropTimers();
  await w.wait(60 * 1000);
  assert.deepStrictEqual(statuses(w), ["done", "pending"]);
  await w.alarm("pp-watchdog");
  assert.deepStrictEqual(statuses(w), ["done", "running"]);
});

test("browser restart: job is kept, and resumed automatically when auto-start is on", async () => {
  const w = await startedTask();
  await w.loaded();
  w.store.autoStartTasks = true;
  w.tabs.clear(); // the browser went away with its windows
  await w.fire("runtime.onStartup");
  await w.idle();
  assert.strictEqual(w.job.phase, "discovering");
  assert.strictEqual(w.job.steps[0].status, "running");
  assert.ok(w.job.log.some((l) => l.text.includes("浏览器关闭时采集还没完成")));
});

test("collected items are uploaded after each page, only new ones, tied to the job start", async () => {
  const w = await startedTask();
  // skip discovery: pretend both searches matched nothing so only social steps remain
  await w.loaded();
  await w.finish({ candidates: [] });
  await w.wait(20000);
  await w.loaded();
  await w.finish({ candidates: [] });
  await w.wait(20000);
  assert.strictEqual(w.job.phase, "collecting");
  w.addItem("zhihu:1", "新风系统");
  w.addItem("zhihu:2", "洗碗机");
  await w.loaded();
  await w.finish({ added: 1 });
  const ups = () => w.fetches.filter((f) => f.url.includes("/topics/import"));
  assert.strictEqual(ups().length, 1);
  const u = new URL(ups()[0].url);
  assert.strictEqual(u.searchParams.get("analyze"), "false");
  assert.strictEqual(u.searchParams.get("topic"), "新风系统");
  assert.ok(u.searchParams.get("started_at"));
  assert.deepStrictEqual(JSON.parse(ups()[0].init.body).items.map((i) => i.id), ["zhihu:1"]);
  assert.strictEqual(w.job.uploaded, 1);

  await w.wait(20000);
  await w.wait(60 * 1000);
  w.addItem("zhihu:3", "新风系统");
  await w.loaded();
  await w.finish({ added: 1 });
  await w.wait(20000); // last step: the job finishes and does the full upload
  const bodies = ups().map((f) => JSON.parse(f.init.body).items.map((i) => i.id).sort());
  assert.ok(bodies[1].includes("zhihu:3") && !bodies[1].includes("zhihu:2"));
  const final = ups().at(-1);
  assert.strictEqual(new URL(final.url).searchParams.get("analyze"), "true");
  assert.deepStrictEqual(JSON.parse(final.init.body).items.map((i) => i.id).sort(), ["zhihu:1", "zhihu:3"]);
  assert.strictEqual(w.job.phase, "done");
  assert.strictEqual(w.job.uploaded_final, true);
});

test("a topic deleted on the website is not resumed", async () => {
  let deleted = [];
  const w = await startedTask({
    fetchImpl: (url) => (url.includes("/deleted-topics") ? { deleted } : null),
  });
  await w.loaded();
  await w.closeWindow();
  assert.ok(w.ctx.canResume(w.job));
  w.addItem("zhihu:1", "新风系统");
  deleted = [{ name: "新风系统", deleted_at: new Date(w.ctx.Date.now() + 1000).toISOString() }];
  const r = await w.send({ type: "PP_JOB_RESUME" });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(w.job.deleted, true);
  assert.strictEqual(w.ctx.canResume(w.job), false);
  assert.strictEqual(w.store["item:zhihu:1"], undefined);
});

test("Firefox build: background runs as an event page from manifest scripts", async () => {
  const { firefoxManifest, GECKO_ID } = await import("../../scripts/build-extension.mjs");
  const chromeManifest = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8"));
  const m = firefoxManifest(chromeManifest);
  assert.strictEqual(m.background.service_worker, undefined);
  assert.deepStrictEqual(m.background.scripts, ["sites.js", "relevance.js", "intl.js", "background.js"]);
  assert.strictEqual(m.browser_specific_settings.gecko.id, GECKO_ID);
  assert.strictEqual(m.version, chromeManifest.version);
  for (const f of m.background.scripts) assert.ok(fs.existsSync(path.join(DIR, f)), f);

  const w = await startedTask({ backgroundScripts: m.background.scripts });
  assert.deepStrictEqual(statuses(w), ["running", "pending"]);
  await w.closeWindow();
  assert.strictEqual(w.job.phase, "stopped");
  const r = await w.send({ type: "PP_JOB_RESUME" });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(statuses(w), ["running", "pending"]);
});
