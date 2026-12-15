// PurePick relevance check for social search results.
// When "品牌 型号" has few exact hits, 知乎/小红书/抖音/微博 fall back to broad
// matching and return posts about other products (a "壁挂式" search returns wall
// toilets and TVs). Before anything is stored or opened, each result's title and
// excerpt are checked against what the search was for:
//   model    the model name or an alias appears              -> keep
//   brand    the brand and the category both appear           -> keep
//   category only the category appears                        -> keep in category searches, drop in model searches
//   miss     none of the above                                -> drop
// Kept items still go through the AI judge on the server, which decides the rest.
(function (root) {
  const norm = (s) => String(s || "").toLowerCase().replace(/[^0-9a-z一-鿿]/g, "");

  // Generic suffixes: "新风系统" -> "新风", "扫地机器人" -> "扫地", "洗烘套装" -> "洗烘".
  const CATEGORY_SUFFIXES = ["机器人", "一体机", "套装", "系统", "设备", "家用", "机", "器"];

  function categoryTerms(names) {
    const out = new Set();
    for (const raw of names || []) {
      for (const part of String(raw || "").split(/[\s/、,，|()（）]+/)) {
        const n = norm(part);
        if (n.length < 2) continue;
        out.add(n);
        let core = n;
        for (let changed = true; changed; ) {
          changed = false;
          for (const suf of CATEGORY_SUFFIXES) {
            if (core.endsWith(suf) && core.length - suf.length >= 2) {
              core = core.slice(0, -suf.length);
              changed = true;
            }
          }
        }
        out.add(core);
      }
    }
    return [...out];
  }

  // "松下(Panasonic)" -> ["松下", "panasonic"]
  function brandTerms(brand) {
    return String(brand || "")
      .split(/[\s/、,，|()（）]+/)
      .map(norm)
      .filter((t) => t.length >= 2);
  }

  // "云溪376" should match "海尔 云溪 洗烘套装 精华洗 376": every letter/digit run and
  // every Chinese run of the model name must appear in the text. A long code such as
  // "FY-15ZJD2C" also matches when only "15ZJD2C" is written.
  function modelMatches(text, names) {
    const t = norm(text);
    return names.some((name) => {
      const m = norm(name);
      if (m.length < 3) return false;
      if (t.includes(m)) return true;
      const parts = m.match(/[0-9a-z]+|[一-鿿]+/g) || [];
      if (parts.length > 1 && parts.every((p) => t.includes(p))) return true;
      return parts.some((p) => /\d/.test(p) && /[a-z]/.test(p) && p.length >= 5 && t.includes(p));
    });
  }

  // ctx: { category, categoryNames?, brand?, model?, aliases? }
  function makeContext(ctx) {
    if (!ctx) return null;
    const models = [ctx.model, ...(ctx.aliases || [])].filter(Boolean);
    const cats = categoryTerms([ctx.category, ...(ctx.categoryNames || [])]);
    if (!cats.length && !models.length) return null;
    return {
      mode: models.length ? "model" : "category",
      cats,
      brands: brandTerms(ctx.brand),
      models,
      label: models.length ? `${ctx.brand || ""} ${ctx.model}`.trim() : ctx.category,
    };
  }

  function judge(text, rel) {
    if (!rel) return { level: "unchecked", keep: true };
    const t = norm(text);
    if (rel.models.length && modelMatches(t, rel.models)) return { level: "model", keep: true };
    const cat = rel.cats.some((c) => t.includes(c));
    const brand = rel.brands.some((b) => t.includes(b));
    if (brand && cat) return { level: "brand", keep: true };
    if (cat) return { level: "category", keep: rel.mode === "category" };
    return { level: brand ? "brand_only" : "miss", keep: false };
  }

  // Running tally for one search page; drives early stop.
  // Stop when the first screen has nothing relevant, or when a long run of
  // results in a row is irrelevant (the exact matches are used up and the
  // platform is padding with broad matches).
  const EARLY = { firstScreen: 12, streak: 15 };

  function newTally() {
    return { seen: 0, kept: 0, dropped: 0, streak: 0, dropped_samples: [] };
  }

  function count(tally, keep, text) {
    tally.seen++;
    if (keep) {
      tally.kept++;
      tally.streak = 0;
    } else {
      tally.dropped++;
      tally.streak++;
      if (tally.dropped_samples.length < 5) tally.dropped_samples.push(String(text || "").replace(/\s+/g, " ").slice(0, 40));
    }
  }

  function shouldStop(tally) {
    if (tally.kept === 0 && tally.seen >= EARLY.firstScreen) return `前 ${tally.seen} 条都不相关`;
    if (tally.streak >= EARLY.streak) return `连续 ${tally.streak} 条不相关`;
    return "";
  }

  const api = { norm, categoryTerms, brandTerms, modelMatches, makeContext, judge, newTally, count, shouldStop, EARLY };
  root.PurePickRelevance = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
