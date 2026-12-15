// Run: node --test extension/tests/
// Fixtures approximate each site's response shape; real samples exported from
// the extension ("导出原始接口样本") should be added here as they come in.
const test = require("node:test");
const assert = require("node:assert");
const { parseItems, pageContext } = require("../parser.js");

test("JD PC comments with follow-up", () => {
  const json = {
    productCommentSummary: { goodRateShow: 97 },
    comments: [
      {
        id: 1001, content: "用了一个月，烘干后衣服不皱，噪音50分贝左右", creationTime: "2026-10-01 10:00:00",
        score: 5, nickname: "j***1", productColor: "白色", productSize: "10kg",
        images: [{ imgUrl: "//a.jpg" }, { imgUrl: "//b.jpg" }], plusAvailable: 201,
        afterUserComment: { content: "三个月后排水泵有异响，售后上门换了", created: "2027-01-02", afterDays: 92 },
      },
      { id: 1002, content: "此用户未填写评价内容", creationTime: "2026-10-02", score: 5, nickname: "x***2" },
    ],
  };
  const r = parseItems(json, "jd", "https://api.m.jd.com/?functionId=pc_club_productPageComments");
  assert.equal(r.length, 2);
  assert.equal(r[0].id, "jd:1001");
  assert.equal(r[0].kind, "review");
  assert.equal(r[0].score, 5);
  assert.equal(r[0].image_count, 2);
  assert.match(r[0].sku, /白色/);
  assert.match(r[0].append_content, /排水泵/);
  assert.equal(r[0].append_days, 92);
});

test("Taobao mtop review list (JSONP-style nesting)", () => {
  const json = {
    api: "mtop.alibaba.review.list.for.new.pc.detail", ret: ["SUCCESS::调用成功"],
    data: { module: { reviewVOList: [
      { id: "r1", reviewWordContent: "安装师傅很专业，制冷快", reviewDate: "2026-11-01", userNick: "t**9",
        skuText: { 颜色分类: "1.5匹" }, reviewPicPathList: ["//x.jpg"],
        appendedFeed: { appendedWordContent: "用了两个月电费比旧的省", intervalDay: 60 } },
    ] } },
  };
  const r = parseItems(json, "tmall", "https://h5api.m.taobao.com/h5/mtop.alibaba.review.list.for.new.pc.detail/1.0/");
  assert.equal(r.length, 1);
  assert.equal(r[0].content, "安装师傅很专业，制冷快");
  assert.equal(r[0].user, "t**9");
  assert.match(r[0].append_content, /电费/);
  assert.equal(r[0].append_days, 60);
});

test("Xiaohongshu search notes (wrapped in note_card)", () => {
  const json = { code: 0, data: { has_more: true, items: [
    { id: "n1", model_type: "note", note_card: { display_title: "小天鹅本色洗烘套装真实使用半年", type: "normal",
      user: { nickname: "居家小王", user_id: "u1" }, interact_info: { liked_count: "1.2万", collected_count: "3000" } } },
    { id: "n2", model_type: "note", note_card: { display_title: "闭眼入！这套洗烘绝了", user: { nickname: "好物推荐官" },
      interact_info: { liked_count: "85" } } },
  ] } };
  const r = parseItems(json, "xiaohongshu", "https://edith.xiaohongshu.com/api/sns/web/v1/search/notes");
  assert.equal(r.length, 2);
  assert.equal(r[0].kind, "post");
  assert.equal(r[0].user, "居家小王");
  assert.equal(r[0].likes, 12000);
  assert.match(r[0].content, /半年/);
});

test("Xiaohongshu comments with sub comments", () => {
  const json = { data: { comments: [
    { id: "c1", content: "我家也是这款，烘干有点慢", create_time: 1730000000000, user_info: { nickname: "a" }, like_count: "12",
      sub_comments: [{ id: "c2", content: "同感，要两个半小时", create_time: 1730000100000, user_info: { nickname: "b" } }] },
  ] } };
  const r = parseItems(json, "xiaohongshu", "https://edith.xiaohongshu.com/api/sns/web/v2/comment/page");
  assert.equal(r.length, 2);
  assert.equal(r[0].kind, "comment");
  assert.equal(r[0].likes, 12);
  assert.ok(r[0].date.startsWith("2024-"));
});

test("Zhihu search answers (object wrapper, html content)", () => {
  const json = { data: [
    { type: "search_result", object: { type: "answer", id: 555, excerpt: "<em>洗烘套装</em>怎么选",
      content: "<p>先说结论：热泵烘干机<b>更省电</b>。</p><p>缺点是贵。</p>",
      author: { name: "家电工程师", badge: [{ type: "identity" }], follower_count: 20000 },
      voteup_count: 830, comment_count: 50, created_time: 1700000000 } },
  ] };
  const r = parseItems(json, "zhihu", "https://www.zhihu.com/api/v4/search_v3?q=洗烘套装");
  assert.equal(r.length, 1);
  assert.match(r[0].content, /热泵烘干机更省电/);
  assert.ok(!/<p>/.test(r[0].content));
  assert.equal(r[0].user_verified, true);
  assert.equal(r[0].likes, 830);
});

test("Weibo mobile search cards", () => {
  const json = { data: { cards: [
    { card_type: 9, mblog: { id: "m1", mid: "m1", text: "新买的洗烘套装<a href='x'>#好物#</a>真不错 领券链接",
      created_at: "Tue Dec 08 10:00:00 +0800 2026", attitudes_count: 3, comments_count: 1,
      user: { screen_name: "某品牌官方微博", verified: true, verified_reason: "某品牌官方微博", followers_count: "52万" } } },
  ] } };
  const r = parseItems(json, "weibo", "https://m.weibo.cn/api/container/getIndex");
  assert.equal(r.length, 1);
  assert.equal(r[0].user_verified, true);
  assert.equal(r[0].user_followers, 520000);
  assert.ok(!/<a/.test(r[0].content));
});

test("Douyin search and comments", () => {
  const search = { data: [
    { type: 1, aweme_info: { aweme_id: "a1", desc: "洗烘套装避坑指南 #家电", create_time: 1733000000,
      author: { nickname: "测评君", enterprise_verify_reason: "" }, statistics: { digg_count: 4000, comment_count: 90 } } },
  ] };
  const r = parseItems(search, "douyin", "https://www.douyin.com/aweme/v1/web/general/search/single/");
  assert.equal(r.length, 1);
  assert.equal(r[0].likes, 4000);
  const comments = { comments: [{ cid: "x1", text: "用了一年，滚筒有异味", create_time: 1733000500, digg_count: 22, user: { nickname: "u" } }] };
  const c = parseItems(comments, "douyin", "https://www.douyin.com/aweme/v1/web/comment/list/");
  assert.equal(c[0].kind, "comment");
  assert.equal(c[0].id, "douyin:x1");
});

test("ignores non-content arrays", () => {
  const json = { data: { tags: [{ name: "a" }, { name: "b" }], hotList: ["x", "y"] } };
  assert.equal(parseItems(json, "zhihu", "u").length, 0);
});

test("page context", () => {
  assert.deepEqual(
    (({ site, item_id }) => ({ site, item_id }))(pageContext("https://item.jd.com/100012345678.html", "t")),
    { site: "jd", item_id: "100012345678" }
  );
  assert.equal(pageContext("https://detail.tmall.com/item.htm?id=6789", "").item_id, "6789");
  assert.equal(pageContext("https://www.xiaohongshu.com/search_result?keyword=洗烘套装", "").keyword, "洗烘套装");
});

test("Tmall rate.detaillist (real shape): follow-up, images, likes, sku", () => {
  const json = { data: { rateList: [
    { id: "1289647093406", feedback: "该用户未填写评价内容", feedbackDate: "2025年1月31日", reduceUserNick: "k**a",
      userNick: "k**a", skuValueStr: "SF250-Z（无风管直吹）", feedPicPathList: ["//a.jpg", "//b.jpg"],
      interactInfo: { likeCount: "8", commentCount: "0" }, repeatBusiness: "true",
      extraInfoMap: { repurchaseCountOneTip: "TA近两年买过1次该商品" },
      appendedFeed: { appendedFeedback: "不吊顶走管又想要热交换，只有这台满足要求", intervalDay: "88",
        appendFeedPicPathList: ["//c.jpg"], createTime: "2025年4月14日" } },
  ] } };
  const [r] = parseItems(json, "tmall", "https://h5api.m.tmall.com/h5/mtop.taobao.rate.detaillist.get/6.0/");
  assert.equal(r.content, "该用户未填写评价内容");
  assert.match(r.append_content, /热交换/);
  assert.equal(r.append_days, 88);
  assert.equal(r.append_image_count, 1);
  assert.equal(r.image_count, 2);
  assert.equal(r.likes, 8);
  assert.equal(r.sku, "SF250-Z（无风管直吹）");
  assert.equal(r.repeat_buyer, false);
});

test("page context for Amazon and eBay", () => {
  const a = pageContext("https://www.amazon.com/product-reviews/B0ABCDE123/?pageNumber=2", "t");
  assert.equal(a.site, "amazon");
  assert.equal(a.item_id, "B0ABCDE123");
  assert.equal(pageContext("https://www.amazon.com/Some-Name/dp/B0ABCDE123/ref=x", "").item_id, "B0ABCDE123");
  assert.equal(pageContext("https://www.amazon.com/s?k=dyson+tp07", "").keyword, "dyson tp07");
  const e = pageContext("https://www.ebay.com/itm/Dyson-TP07/234567890123?x=1", "");
  assert.equal(e.site, "ebay");
  assert.equal(e.item_id, "234567890123");
});
