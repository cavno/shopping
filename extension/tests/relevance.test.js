// Run: node --test extension/tests/
const test = require("node:test");
const assert = require("node:assert");
const R = require("../relevance.js");

test("category terms drop generic suffixes", () => {
  assert.deepEqual(R.categoryTerms(["新风系统"]), ["新风系统", "新风"]);
  assert.ok(R.categoryTerms(["扫地机器人"]).includes("扫地"));
  assert.ok(R.categoryTerms(["洗烘套装"]).includes("洗烘"));
  assert.ok(R.categoryTerms(["新风机 / 新风系统"]).includes("新风"));
});

test("category search: broad matches about other products are dropped", () => {
  const rel = R.makeContext({ category: "新风系统" });
  assert.equal(rel.mode, "category");
  assert.equal(R.judge("壁挂式马桶跟传统马桶比较哪个好？", rel).keep, false);
  assert.equal(R.judge("壁挂式空调怎么安装才能隐藏管线？", rel).keep, false);
  assert.equal(R.judge("家用壁挂式新风机，有哪些推荐？", rel).keep, true);
});

test("model search: model or brand+category kept, the rest dropped", () => {
  const rel = R.makeContext({ category: "新风系统", brand: "松下(Panasonic)", model: "FY-15ZJD2C", aliases: ["松下壁挂新风15ZJD2C"] });
  assert.equal(rel.mode, "model");
  assert.deepEqual(R.judge("松下FY15ZJD2C用了半年，噪音不大", rel), { level: "model", keep: true });
  assert.equal(R.judge("panasonic 15ZJD2C 滤网多久换", rel).level, "model");
  assert.equal(R.judge("松下的新风机售后怎么样", rel).level, "brand");
  assert.equal(R.judge("松下的新风机售后怎么样", rel).keep, true);
  // broad matches the platforms add when the exact search has few hits
  assert.equal(R.judge("2026年新风机推荐，十大品牌排行", rel).keep, false); // category only
  assert.equal(R.judge("松下电视 65 寸值得买吗", rel).keep, false); // brand only
  assert.equal(R.judge("壁挂式马桶跟传统马桶比较哪个好？", rel).keep, false);
});

test("Chinese model names split into runs", () => {
  assert.ok(R.modelMatches("海尔 云溪 洗烘套装 精华洗 376", ["云溪376"]));
  assert.ok(!R.modelMatches("海尔 洗烘套装 376", ["云溪376"]));
  assert.ok(!R.modelMatches("任何东西", ["C8"])); // too short to trust
});

test("early stop: empty first screen or a long irrelevant run", () => {
  let t = R.newTally();
  for (let i = 0; i < R.EARLY.firstScreen - 1; i++) R.count(t, false, "x");
  assert.equal(R.shouldStop(t), "");
  R.count(t, false, "x");
  assert.match(R.shouldStop(t), /都不相关/);

  t = R.newTally();
  R.count(t, true, "ok");
  for (let i = 0; i < R.EARLY.streak - 1; i++) R.count(t, false, "x");
  assert.equal(R.shouldStop(t), "");
  R.count(t, false, "x");
  assert.match(R.shouldStop(t), /连续/);
  assert.equal(t.dropped_samples.length, 5);
});

test("no context means no filtering", () => {
  assert.equal(R.makeContext(null), null);
  assert.deepEqual(R.judge("anything", null), { level: "unchecked", keep: true });
});
