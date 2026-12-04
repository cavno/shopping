"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Filter, PlusCircle, Search, ShieldCheck, Upload } from "lucide-react";
import { api } from "@/lib/api";
import {
  NOISE_TAG_ZH,
  SIGNAL_TAG_ZH,
  type AffiliateSearchItem,
  type NoisePreviewItem,
  type ProviderStatusItem,
  type ShoppingSessionSummary,
} from "@/lib/types";

const SAMPLE_NOISE_TEXTS = [
  "在主播直播间抢的，颜值绝绝子，家人们闭眼冲不踩雷！",
  "#好物推荐 全能六边形战士没有短板，吊打同价位一切竞品，京东搜「极光S27M」领券直降活动价只要3499！",
  "五星好评返现30元，凑够十五字，顺丰很快包装严实，还没拆封先好评！",
  "收到货立刻试了画面清晰细腻，做工精细非常满意，性价比超高强烈推荐大家购买！",
  "收到货立刻试了画面清晰细腻，做工精细非常满意，性价比超高强烈推荐大家入手！",
  "被博主种草买的，用了三个月来更新真实追评：办公看白底黑字光晕刺眼，待机经常唤醒黑屏，电源有滋滋电流声啸叫，客服推诿拒保，后悔踩雷。",
  "公司两年前买过一台同系列，这次自己复购。用了半年多实测 ΔE 1.1，90W Type-C 一根线连 Mac 很稳，售后上门换新省心。唯一不足是仅 60Hz 刷网页不如高刷顺滑。",
].join("\n");

export default function IngestLabPage() {
  const [tab, setTab] = useState<"sandbox" | "affiliate" | "manual">("sandbox");
  const [sessions, setSessions] = useState<ShoppingSessionSummary[]>([]);
  const [providers, setProviders] = useState<ProviderStatusItem[]>([]);

  // Sandbox state
  const [sandboxText, setSandboxText] = useState(SAMPLE_NOISE_TEXTS);
  const [sandboxPlatform, setSandboxPlatform] = useState("tmall");
  const [sandboxDays, setSandboxDays] = useState(0);
  const [sandboxResults, setSandboxResults] = useState<NoisePreviewItem[]>([]);
  const [sandboxLoading, setSandboxLoading] = useState(false);

  // Affiliate search state
  const [keyword, setKeyword] = useState("U2723QE");
  const [targetSessionId, setTargetSessionId] = useState("");
  const [searchResults, setSearchResults] = useState<AffiliateSearchItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  // Manual capture state
  const [mPlatform, setMPlatform] = useState("jd");
  const [mBrand, setMBrand] = useState("");
  const [mModel, setMModel] = useState("");
  const [mTitle, setMTitle] = useState("");
  const [mShop, setMShop] = useState("");
  const [mShopType, setMShopType] = useState("self_operated");
  const [mListed, setMListed] = useState("");
  const [mCoupon, setMCoupon] = useState("0");
  const [mSubsidy, setMSubsidy] = useState("0");
  const [mWarranty, setMWarranty] = useState("24");
  const [mSourceType, setMSourceType] = useState("followup_review");
  const [mDays, setMDays] = useState("90");
  const [mRepeat, setMRepeat] = useState(false);
  const [mReviewsText, setMReviewsText] = useState("");
  const [manualResult, setManualResult] = useState<string | null>(null);
  const [manualLoading, setManualLoading] = useState(false);

  useEffect(() => {
    Promise.all([api.listSessions(), api.getProviders()])
      .then(([s, p]) => {
        setSessions(s);
        setProviders(p);
        if (s[0]) setTargetSessionId(s[0].id);
      })
      .catch(() => {});
  }, []);

  async function runNoisePreview() {
    const lines = sandboxText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    setSandboxLoading(true);
    try {
      const res = await api.previewNoise({
        texts: lines,
        platform: sandboxPlatform,
        source_type: sandboxDays >= 15 ? "followup_review" : "initial_review",
        days_after_purchase: sandboxDays,
        is_repeat_buyer: false,
      });
      setSandboxResults(res);
    } finally {
      setSandboxLoading(false);
    }
  }

  async function runAffiliateSearch(autoImport = false) {
    if (!keyword.trim()) return;
    setSearchLoading(true);
    setImportFeedback(null);
    try {
      const res = await api.affiliateSearch({
        keyword: keyword.trim(),
        platforms: ["jd", "taobao", "pdd"],
        session_id: targetSessionId || null,
        auto_import: autoImport,
      });
      setSearchResults(res);
      if (autoImport && res.length) {
        setImportFeedback(`已将 ${res.length} 条跨平台报价按标准 SKU 键自动归并导入目标选品档案。`);
      }
    } finally {
      setSearchLoading(false);
    }
  }

  async function handleManualIngest(e: React.FormEvent) {
    e.preventDefault();
    if (!targetSessionId || !mTitle.trim()) return;
    setManualLoading(true);
    setManualResult(null);
    try {
      const reviews = mReviewsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((content) => ({
          platform: mPlatform,
          source_type: mSourceType,
          is_repeat_buyer: mRepeat,
          is_verified_purchase: true,
          days_after_purchase: Number(mDays) || 0,
          content,
        }));

      const res = await api.captureItem({
        session_id: targetSessionId,
        platform: mPlatform,
        brand: mBrand.trim(),
        model_code: mModel.trim(),
        title: mTitle.trim(),
        shop_name: mShop.trim(),
        shop_type: mShopType,
        listed_price: mListed ? Number(mListed) : null,
        coupon_discount: Number(mCoupon) || 0,
        platform_subsidy: Number(mSubsidy) || 0,
        warranty_months: Number(mWarranty) || 12,
        reviews,
        captured_source: "manual",
      });
      setManualResult(
        `入库成功！标准 SKU 键 ${res.canonical_key}（${res.matched_existing_sku ? "已合并至同款 SKU" : "新建候选 SKU"}）· 新增评价 ${res.reviews_ingested} 条 · 累计滤除噪音 ${res.noise_filtered} 条 · 最新综合真实分 ${res.updated_score.composite_score}`
      );
      setMReviewsText("");
    } catch (err) {
      setManualResult(`入库失败：${err instanceof Error ? err.message : "未知错误"}`);
    } finally {
      setManualLoading(false);
    }
  }

  return (
    <main className="page-shell stack-lg">
      <div>
        <div className="section-kicker">INGESTION &amp; ANTI-NOISE LAB</div>
        <h1 className="heading-serif">数据采集、跨平台比价与反营销去噪实验室</h1>
        <p style={{ margin: "6px 0 0", color: "var(--ink-secondary)" }}>
          无需脆弱的硬爬虫：你可以直接测试社媒/评论去噪引擎、通过官方联盟 API 查询多平台同款报价，或手工/配合 Chrome 扩展一键采集入库。
        </p>
      </div>

      {/* Tab Navigation */}
      <div className="panel panel-pad">
        <div className="tab-bar">
          <button
            id="tab-sandbox"
            type="button"
            className={`tab-btn ${tab === "sandbox" ? "active" : ""}`}
            onClick={() => setTab("sandbox")}
          >
            1. 反营销去噪实时沙盒
          </button>
          <button
            id="tab-affiliate"
            type="button"
            className={`tab-btn ${tab === "affiliate" ? "active" : ""}`}
            onClick={() => setTab("affiliate")}
          >
            2. 跨平台同款比价检索（淘/京/拼）
          </button>
          <button
            id="tab-manual"
            type="button"
            className={`tab-btn ${tab === "manual" ? "active" : ""}`}
            onClick={() => setTab("manual")}
          >
            3. 手工录入商品与评价入库
          </button>
        </div>

        {/* TAB 1: Noise Audit Sandbox */}
        {tab === "sandbox" && (
          <div className="stack-md">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 180px 160px", gap: 12 }}>
              <div>
                <label className="field-label" htmlFor="sandbox-textarea">
                  粘贴任意小红书/知乎帖子或淘宝/京东/拼多多评价（每行一条，支持批量水军雷同检测）
                </label>
                <textarea
                  id="sandbox-textarea"
                  className="textarea"
                  rows={7}
                  value={sandboxText}
                  onChange={(e) => setSandboxText(e.target.value)}
                />
              </div>
              <div className="stack-sm">
                <div>
                  <label className="field-label">默认来源平台</label>
                  <select className="select" value={sandboxPlatform} onChange={(e) => setSandboxPlatform(e.target.value)}>
                    <option value="tmall">天猫 / 淘宝</option>
                    <option value="jd">京东</option>
                    <option value="pdd">拼多多</option>
                    <option value="xiaohongshu">小红书</option>
                    <option value="zhihu">知乎</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">使用天数（模拟追评）</label>
                  <input
                    className="input mono"
                    type="number"
                    min={0}
                    value={sandboxDays}
                    onChange={(e) => setSandboxDays(Number(e.target.value))}
                  />
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 8 }}>
                <button
                  id="btn-run-sandbox"
                  type="button"
                  className="btn btn-trust"
                  disabled={sandboxLoading}
                  onClick={runNoisePreview}
                >
                  <Filter size={15} />
                  <span>{sandboxLoading ? "清洗中…" : "立即执行去噪审计"}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setSandboxText(SAMPLE_NOISE_TEXTS)}
                >
                  重置典型混合样本
                </button>
              </div>
            </div>

            {sandboxResults.length > 0 && (
              <div className="stack-sm">
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <span className="tag tag-neutral mono">共审计 {sandboxResults.length} 条</span>
                  <span className="tag tag-noise mono">
                    已过滤噪音 {sandboxResults.filter((r) => r.is_noise).length} 条
                  </span>
                  <span className="tag tag-trust mono">
                    保留真实样本 {sandboxResults.filter((r) => !r.is_noise).length} 条
                  </span>
                </div>

                <div className="review-list">
                  {sandboxResults.map((r, i) => (
                    <article key={i} className={`review-card ${r.is_noise ? "is-noise" : ""}`}>
                      <div className="review-meta-row">
                        <span className={`tag ${r.is_noise ? "tag-noise" : "tag-trust"}`}>
                          {r.is_noise
                            ? `拦截噪音 · 置信度 ${Math.round(r.noise_score * 100)}%`
                            : `通过校验 · 信息权重 ${r.information_weight.toFixed(2)}×`}
                        </span>
                        <span className="mono" style={{ fontSize: 12 }}>
                          情感极性 {r.sentiment_polarity >= 0 ? `+${r.sentiment_polarity}` : r.sentiment_polarity}
                        </span>
                      </div>
                      <p className="review-content">{r.content}</p>
                      <div className="review-audit-foot">
                        {r.is_noise ? (
                          <>
                            {r.noise_tags.map((t) => (
                              <span key={t} className="tag tag-noise">
                                {NOISE_TAG_ZH[t] || t}
                              </span>
                            ))}
                            <span style={{ color: "var(--noise-fg)" }}>{r.noise_reasons.join("；")}</span>
                          </>
                        ) : (
                          <>
                            {r.signal_tags.map((t) => (
                              <span key={t} className="tag tag-trust">
                                {SIGNAL_TAG_ZH[t] || t}
                              </span>
                            ))}
                            {r.defect_category !== "NONE" && (
                              <span className="tag tag-price">缺陷分类：{r.defect_category}</span>
                            )}
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Affiliate Cross-Platform Search */}
        {tab === "affiliate" && (
          <div className="stack-md">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 260px auto auto", gap: 10, alignItems: "end" }}>
              <div>
                <label className="field-label" htmlFor="affiliate-keyword">
                  输入标准型号或关键词（未配置联盟 Key 时自动使用 3C/大家电沙盒比价数据：如 U2723QE / P20 Pro / CRM3145 / N8HE1 Pro）
                </label>
                <input
                  id="affiliate-keyword"
                  className="input"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="如：U2723QE、P20 Pro、CRM3145、N8HE1 Pro"
                />
              </div>
              <div>
                <label className="field-label">导入目标选品档案</label>
                <select className="select" value={targetSessionId} onChange={(e) => setTargetSessionId(e.target.value)}>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <button
                id="btn-affiliate-search"
                type="button"
                className="btn btn-primary"
                disabled={searchLoading}
                onClick={() => runAffiliateSearch(false)}
                style={{ height: 39 }}
              >
                <Search size={15} />
                <span>{searchLoading ? "比价中…" : "跨平台比价"}</span>
              </button>
              <button
                type="button"
                className="btn btn-trust"
                disabled={searchLoading || !targetSessionId}
                onClick={() => runAffiliateSearch(true)}
                style={{ height: 39 }}
              >
                <PlusCircle size={15} />
                <span>检索并一键归并入库</span>
              </button>
            </div>

            {importFeedback && (
              <div className="alert-banner alert-trust">
                <CheckCircle2 size={16} />
                <span>{importFeedback}</span>
              </div>
            )}

            {searchResults.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>平台 / 模式</th>
                      <th>标准 SKU 对齐键</th>
                      <th>商品标题与店铺</th>
                      <th>标价</th>
                      <th>优惠/补贴</th>
                      <th>真实到手价</th>
                      <th>质保</th>
                    </tr>
                  </thead>
                  <tbody>
                    {searchResults.map((item, idx) => (
                      <tr key={`${item.platform}-${idx}`}>
                        <td>
                          <strong>{item.platform_label}</strong>
                          <div>
                            <span className={`tag ${item.source_mode === "live_api" ? "tag-trust" : "tag-neutral"}`}>
                              {item.source_mode === "live_api" ? "实时联盟API" : "演示比价"}
                            </span>
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 12, color: "var(--trust-fg)" }}>
                          {item.canonical_key}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{item.title}</div>
                          <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>{item.shop_name}</div>
                        </td>
                        <td className="mono">¥{item.listed_price}</td>
                        <td className="mono" style={{ color: "var(--trust-fg)" }}>
                          -¥{item.coupon_discount + item.platform_subsidy}
                        </td>
                        <td className="mono" style={{ fontWeight: 700, color: "var(--price-fg)", fontSize: 15 }}>
                          ¥{item.effective_price}
                        </td>
                        <td className="mono">{item.warranty_months} 个月</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Manual Capture & Review Ingestion */}
        {tab === "manual" && (
          <form className="stack-md" onSubmit={handleManualIngest}>
            <div className="grid-3">
              <div>
                <label className="field-label">目标选品档案</label>
                <select className="select" value={targetSessionId} onChange={(e) => setTargetSessionId(e.target.value)}>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">商品来源平台</label>
                <select className="select" value={mPlatform} onChange={(e) => setMPlatform(e.target.value)}>
                  <option value="jd">京东</option>
                  <option value="tmall">天猫</option>
                  <option value="taobao">淘宝</option>
                  <option value="pdd">拼多多</option>
                  <option value="zhihu">知乎/社区</option>
                </select>
              </div>
              <div>
                <label className="field-label">店铺性质</label>
                <select className="select" value={mShopType} onChange={(e) => setMShopType(e.target.value)}>
                  <option value="self_operated">平台自营</option>
                  <option value="flagship">品牌官方旗舰店</option>
                  <option value="authorized">品牌授权专卖店</option>
                  <option value="third_party">第三方/百亿补贴店铺</option>
                </select>
              </div>
            </div>

            <div className="grid-3">
              <div>
                <label className="field-label">商品标题 *</label>
                <input className="input" required value={mTitle} onChange={(e) => setMTitle(e.target.value)} placeholder="例：华凌 N8HE1 Pro 大1.5匹挂机空调" />
              </div>
              <div>
                <label className="field-label">品牌（自动归一化）</label>
                <input className="input" value={mBrand} onChange={(e) => setMBrand(e.target.value)} placeholder="例：华凌 / 戴尔 / 石头" />
              </div>
              <div>
                <label className="field-label">精准型号（跨平台对齐核心）</label>
                <input className="input mono" value={mModel} onChange={(e) => setMModel(e.target.value)} placeholder="例：N8HE1 Pro / U2723QE" />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr 1fr 1fr", gap: 10 }}>
              <div>
                <label className="field-label">店铺名称</label>
                <input className="input" value={mShop} onChange={(e) => setMShop(e.target.value)} placeholder="如：京东自营旗舰店" />
              </div>
              <div>
                <label className="field-label">标价 (¥)</label>
                <input className="input mono" type="number" value={mListed} onChange={(e) => setMListed(e.target.value)} placeholder="2499" />
              </div>
              <div>
                <label className="field-label">店铺券 (¥)</label>
                <input className="input mono" type="number" value={mCoupon} onChange={(e) => setMCoupon(e.target.value)} />
              </div>
              <div>
                <label className="field-label">国补/百亿补贴 (¥)</label>
                <input className="input mono" type="number" value={mSubsidy} onChange={(e) => setMSubsidy(e.target.value)} />
              </div>
              <div>
                <label className="field-label">质保 (月)</label>
                <input className="input mono" type="number" value={mWarranty} onChange={(e) => setMWarranty(e.target.value)} />
              </div>
            </div>

            <div className="grid-3">
              <div>
                <label className="field-label">粘贴评价类型</label>
                <select className="select" value={mSourceType} onChange={(e) => setMSourceType(e.target.value)}>
                  <option value="followup_review">追评（高权重）</option>
                  <option value="qa_answer">问大家已购回答（高权重）</option>
                  <option value="initial_review">首评</option>
                  <option value="community_post">社区评测/小红书/知乎</option>
                  <option value="complaint">黑猫/售后投诉</option>
                </select>
              </div>
              <div>
                <label className="field-label">使用天数（如 90 / 180）</label>
                <input className="input mono" type="number" value={mDays} onChange={(e) => setMDays(e.target.value)} />
              </div>
              <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 8 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
                  <input type="checkbox" checked={mRepeat} onChange={(e) => setMRepeat(e.target.checked)} />
                  <span>标记为回头客/老用户复购评价</span>
                </label>
              </div>
            </div>

            <div>
              <label className="field-label">粘贴评价/追评/问大家内容（每行一条，提交后自动运行全套去噪与评分重算）</label>
              <textarea
                className="textarea"
                rows={4}
                value={mReviewsText}
                onChange={(e) => setMReviewsText(e.target.value)}
                placeholder="每行粘贴一条评论或追评…"
              />
            </div>

            <div>
              <button type="submit" className="btn btn-trust" disabled={manualLoading}>
                <Upload size={15} />
                <span>{manualLoading ? "正在对齐并去噪入库…" : "同款 SKU 对齐并去噪入库"}</span>
              </button>
            </div>

            {manualResult && (
              <div className="alert-banner alert-trust">
                <ShieldCheck size={16} />
                <span>{manualResult}</span>
              </div>
            )}
          </form>
        )}
      </div>

      {/* Connected Provider Status Overview */}
      <section className="panel panel-pad">
        <div className="section-kicker">PLUGGABLE DATA PROVIDERS</div>
        <h2 className="heading-serif" style={{ marginBottom: 12 }}>
          当前数据源与采集器就绪状态
        </h2>
        <div className="grid-3">
          {providers.map((p) => (
            <div
              key={p.name}
              style={{
                background: "var(--bg-inset)",
                border: "1px solid var(--border-hairline)",
                borderRadius: "var(--radius-md)",
                padding: "13px 15px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <strong>{p.label}</strong>
                <span className={`tag ${p.configured ? "tag-trust" : "tag-neutral"}`}>
                  {p.configured ? "已就绪" : "待配置 / 沙盒模式"}
                </span>
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-secondary)", lineHeight: 1.55 }}>{p.note}</div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
