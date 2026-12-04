"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, PlusCircle, Puzzle, Search, Upload, X } from "lucide-react";
import { api } from "@/lib/api";
import type { AffiliateSearchItem } from "@/lib/types";

interface AddDataModalProps {
  sessionId: string;
  sessionTitle: string;
  onImported: () => Promise<void>;
  onClose: () => void;
}

export function AddDataModal({
  sessionId,
  sessionTitle,
  onImported,
  onClose,
}: AddDataModalProps) {
  const [tab, setTab] = useState<"affiliate" | "manual" | "extension">("affiliate");

  // Affiliate search
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<AffiliateSearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  // Manual form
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
  const [mReviews, setMReviews] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function runSearch(autoImport: boolean) {
    if (!keyword.trim()) return;
    setSearching(true);
    setFeedback(null);
    try {
      const items = await api.affiliateSearch({
        keyword: keyword.trim(),
        platforms: ["jd", "taobao", "pdd"],
        session_id: sessionId,
        auto_import: autoImport,
      });
      setResults(items);
      if (autoImport && items.length > 0) {
        await onImported();
        setFeedback({ ok: true, text: `已自动将 ${items.length} 条跨平台报价归并导入当前选品报告。` });
      } else if (items.length === 0) {
        setFeedback({
          ok: false,
          text: "未检索到该关键词的联盟数据（未配联盟 API 时仅内置部分演示型号），可切换至「手工录入」或使用 Chrome 扩展抓取。",
        });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "检索失败" });
    } finally {
      setSearching(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mTitle.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const reviews = mReviews
        .split("\n")
        .map((l) => l.trim())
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
        session_id: sessionId,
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
      await onImported();
      setFeedback({
        ok: true,
        text: `已入库（${res.matched_existing_sku ? "合并至同款 SKU" : "新建候选 SKU"}）· 累计滤噪 ${res.noise_filtered} 条 · 最新综合分 ${res.updated_score.composite_score}`,
      });
      setMReviews("");
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "入库失败" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="overlay-backdrop centered"
      role="dialog"
      aria-modal="true"
      aria-label="补充商品或追评"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" id="add-data-modal">
        <div className="sheet-head">
          <div>
            <div className="eyebrow" style={{ marginBottom: 2 }}>SUPPLEMENT REAL DATA</div>
            <h2 className="serif" style={{ fontSize: 18 }}>
              为「{sessionTitle.slice(0, 26)}」补充商品或追评
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-tabs">
          <button
            type="button"
            className={`sheet-tab ${tab === "affiliate" ? "active" : ""}`}
            onClick={() => setTab("affiliate")}
          >
            跨平台比价导入
          </button>
          <button
            type="button"
            className={`sheet-tab ${tab === "manual" ? "active" : ""}`}
            onClick={() => setTab("manual")}
          >
            手工录入 / 粘贴追评
          </button>
          <button
            type="button"
            className={`sheet-tab ${tab === "extension" ? "active" : ""}`}
            onClick={() => setTab("extension")}
          >
            Chrome 扩展抓取
          </button>
        </div>

        <div className="sheet-body stack-md">
          {feedback && (
            <div className={`banner ${feedback.ok ? "banner-trust" : "banner-noise"}`}>
              <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{feedback.text}</span>
            </div>
          )}

          {tab === "affiliate" && (
            <div className="stack-md">
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="modal-affiliate-input"
                  className="input"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="输入型号，如 U2723QE / P20 Pro / CRM3145 / N8HE1 Pro"
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={searching}
                  onClick={() => runSearch(false)}
                >
                  <Search size={14} /> 查价
                </button>
                <button
                  type="button"
                  className="btn btn-trust"
                  disabled={searching}
                  onClick={() => runSearch(true)}
                >
                  <PlusCircle size={14} /> 查价并导入
                </button>
              </div>

              {results.length > 0 && (
                <div style={{ border: "1px solid var(--border-hairline)", borderRadius: "var(--radius-md)", overflowX: "auto" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>平台</th>
                        <th>店铺与型号</th>
                        <th>真实到手</th>
                        <th>质保</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((r, i) => (
                        <tr key={i}>
                          <td><strong>{r.platform_label}</strong></td>
                          <td>
                            <div>{r.brand} {r.model_code}</div>
                            <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>{r.shop_name}</div>
                          </td>
                          <td className="mono" style={{ fontWeight: 700, color: "var(--price-fg)" }}>¥{r.effective_price}</td>
                          <td className="mono">{r.warranty_months}月</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === "manual" && (
            <form className="stack-sm" onSubmit={handleManualSubmit}>
              <div className="grid-3">
                <div>
                  <label className="field-label">平台</label>
                  <select className="select" value={mPlatform} onChange={(e) => setMPlatform(e.target.value)}>
                    <option value="jd">京东</option>
                    <option value="tmall">天猫</option>
                    <option value="taobao">淘宝</option>
                    <option value="pdd">拼多多</option>
                    <option value="zhihu">知乎/小红书</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">品牌</label>
                  <input className="input" value={mBrand} onChange={(e) => setMBrand(e.target.value)} placeholder="如：戴尔 / 华凌" />
                </div>
                <div>
                  <label className="field-label">精准型号（同款对齐）</label>
                  <input className="input mono" value={mModel} onChange={(e) => setMModel(e.target.value)} placeholder="如：U2723QE" />
                </div>
              </div>

              <div>
                <label className="field-label">商品标题 *</label>
                <input className="input" required value={mTitle} onChange={(e) => setMTitle(e.target.value)} placeholder="粘贴商品标题" />
              </div>

              <div className="grid-3">
                <div>
                  <label className="field-label">店铺名称</label>
                  <input className="input" value={mShop} onChange={(e) => setMShop(e.target.value)} placeholder="京东自营旗舰店" />
                </div>
                <div>
                  <label className="field-label">店铺类型</label>
                  <select className="select" value={mShopType} onChange={(e) => setMShopType(e.target.value)}>
                    <option value="self_operated">平台自营</option>
                    <option value="flagship">品牌官旗</option>
                    <option value="authorized">授权专卖</option>
                    <option value="third_party">第三方/百亿补贴</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">质保 (月)</label>
                  <input className="input mono" type="number" value={mWarranty} onChange={(e) => setMWarranty(e.target.value)} />
                </div>
              </div>

              <div className="grid-3">
                <div>
                  <label className="field-label">标价 (¥)</label>
                  <input className="input mono" type="number" value={mListed} onChange={(e) => setMListed(e.target.value)} placeholder="3999" />
                </div>
                <div>
                  <label className="field-label">店铺券 (¥)</label>
                  <input className="input mono" type="number" value={mCoupon} onChange={(e) => setMCoupon(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">国补/平台补贴 (¥)</label>
                  <input className="input mono" type="number" value={mSubsidy} onChange={(e) => setMSubsidy(e.target.value)} />
                </div>
              </div>

              <div className="grid-3">
                <div>
                  <label className="field-label">评价类型</label>
                  <select className="select" value={mSourceType} onChange={(e) => setMSourceType(e.target.value)}>
                    <option value="followup_review">追评（高权重）</option>
                    <option value="qa_answer">问大家实答</option>
                    <option value="initial_review">首评</option>
                    <option value="community_post">小红书/知乎帖</option>
                    <option value="complaint">黑猫投诉</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">使用天数</label>
                  <input className="input mono" type="number" value={mDays} onChange={(e) => setMDays(e.target.value)} />
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 8 }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
                    <input type="checkbox" checked={mRepeat} onChange={(e) => setMRepeat(e.target.checked)} />
                    <span>回头客/复购</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="field-label">粘贴评价/追评（每行一条，提交后自动去噪重算）</label>
                <textarea className="textarea" rows={3} value={mReviews} onChange={(e) => setMReviews(e.target.value)} />
              </div>

              <div>
                <button type="submit" className="btn btn-trust" disabled={submitting}>
                  <Upload size={14} />
                  <span>{submitting ? "入库中…" : "对齐同款并去噪入库"}</span>
                </button>
              </div>
            </form>
          )}

          {tab === "extension" && (
            <div className="brand-card-lite stack-sm" style={{ fontSize: 13.5 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                <Puzzle size={17} color="var(--trust-fg)" />
                <span>逛京东 / 淘宝 / 拼多多时，用 Chrome 扩展一键丢进当前档案</span>
              </div>
              <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.85, color: "var(--ink-secondary)" }}>
                <li>打开任意京东 / 淘宝 / 天猫 / 拼多多商品页（滚到评价、追评或问大家区）或小红书/知乎评测页。</li>
                <li>点击浏览器右上角 <strong>「滤 · 清滤选品」</strong> 扩展图标，在「归入选购会话」下拉框选择 <strong>「{sessionTitle}」</strong>。</li>
                <li>点击「读取当前页面商品与评价」→「去噪入库」，回到本页刷新即可看到最新跨平台比价与去噪评分。</li>
              </ol>
              <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                尚未安装扩展？点击页面右上角「⚙ 设置与工具 → Chrome 扩展」查看 3 步加载指引。
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
