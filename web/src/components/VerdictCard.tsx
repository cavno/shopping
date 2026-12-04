"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ShieldAlert,
} from "lucide-react";
import type { ProductSku } from "@/lib/types";

interface VerdictCardProps {
  sku: ProductSku;
  rankIndex: number;
  onInspectAudit: (skuId: string, initialTab?: "evidence" | "curve" | "price") => void;
}

export function VerdictCard({ sku, rankIndex, onInspectAudit }: VerdictCardProps) {
  const [showPriceFormula, setShowPriceFormula] = useState(false);
  const sc = sku.score;

  const isAvoid =
    Boolean(sc.sales_hype_warning) ||
    sc.composite_score < 55 ||
    (sc.noise_ratio >= 0.45 && sc.long_term_satisfaction < 55);
  const isTop = rankIndex === 0 && !isAvoid;

  const roleClass = isTop ? "role-top" : isAvoid ? "role-avoid" : "";
  const scoreClass =
    sc.composite_score >= 75 ? "score-good" : sc.composite_score >= 55 ? "score-mid" : "score-bad";

  return (
    <article id={`verdict-card-${sku.model_code}`} className={`verdict-card ${roleClass}`}>
      {/* Top Row: Clear Role Badge + Brand/Model vs Score & Effective Price */}
      <div className="verdict-top">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {isTop ? (
              <span className="pill pill-trust">
                <Award size={12} /> 首选推荐
              </span>
            ) : isAvoid ? (
              <span className="pill pill-noise">
                <ShieldAlert size={12} /> 强烈避雷 · 高营销噪音
              </span>
            ) : (
              <span className="pill pill-neutral">
                <CheckCircle2 size={12} /> 值得备选 #{rankIndex + 1}
              </span>
            )}
            <span className="verdict-series">{sku.series}</span>
          </div>
          <h2 className="verdict-model">
            {sku.brand} <span className="mono">{sku.model_code}</span>
          </h2>
        </div>

        <div className="verdict-numbers">
          {sc.best_effective_price != null && (
            <div>
              <div style={{ fontSize: 11, color: "var(--ink-muted)", marginBottom: 2 }}>最低真实到手</div>
              <div className="big-price">¥{sc.best_effective_price.toLocaleString()}</div>
            </div>
          )}
          <div>
            <div style={{ fontSize: 11, color: "var(--ink-muted)", marginBottom: 2 }}>去噪真实分</div>
            <div className={`big-score ${scoreClass}`}>{sc.composite_score.toFixed(1)}</div>
          </div>
        </div>
      </div>

      {/* Plain-Language Conclusion */}
      <p className="verdict-summary">{sku.summary_verdict}</p>

      {/* Platform Hype vs Denoised Truth Contrast (immediately exposes traps!) */}
      {(isAvoid || sc.noise_ratio >= 0.35) && (
        <div className="truth-contrast">
          <div>
            <div className="truth-col-label">平台表面假象（易误导）</div>
            <div>
              {sku.recent_30d_claimed_sales >= 1000 && (
                <>
                  近30天展示销 <strong className="mono">{sku.recent_30d_claimed_sales.toLocaleString()}+</strong> ·{" "}
                </>
              )}
              原始均分 <strong className="mono">{sc.raw_avg_rating.toFixed(1)}★</strong>
            </div>
          </div>
          <ArrowRight size={15} color="var(--noise-fg)" />
          <div>
            <div className="truth-col-label" style={{ color: "var(--noise-fg)" }}>
              清洗噪音后的真实反馈
            </div>
            <div style={{ color: "var(--noise-fg)", fontWeight: 600 }}>
              滤除 {Math.round(sc.noise_ratio * 100)}% 水军/返现/带货评 → 长周期真实满意度{" "}
              <span className="mono">{sc.long_term_satisfaction.toFixed(0)}</span> 分
            </div>
          </div>
        </div>
      )}

      {/* One-Line Cross-Platform Prices (Click to expand formula details) */}
      {sku.offers.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <div className="price-strip" style={{ marginBottom: showPriceFormula ? 8 : 0 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-secondary)" }}>同款比价：</span>
            {sku.offers.map((o, i) => (
              <span key={o.id} className={`price-chip ${i === 0 ? "best" : ""}`}>
                <span>{o.platform_label}</span>
                <strong className="mono">¥{o.effective_price.toLocaleString()}</strong>
                {o.shop_type === "self_operated" && (
                  <span style={{ fontSize: 11, color: "var(--trust-fg)" }}>自营</span>
                )}
                {o.price_inflation_flag && (
                  <span title="疑似先涨后降或偏贵" style={{ color: "var(--noise-fg)", display: "inline-flex" }}>
                    <AlertTriangle size={12} />
                  </span>
                )}
              </span>
            ))}
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              style={{ marginLeft: "auto" }}
              onClick={() => setShowPriceFormula((v) => !v)}
            >
              <span>{showPriceFormula ? "收起拆解" : "价格与质保拆解"}</span>
              {showPriceFormula ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>

          {showPriceFormula && (
            <div style={{ overflowX: "auto", border: "1px solid var(--border-hairline)", borderRadius: "var(--radius-md)" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>渠道与店铺</th>
                    <th>标价</th>
                    <th>券+补贴</th>
                    <th>真实到手</th>
                    <th>质保与保障</th>
                    <th>历史低价</th>
                  </tr>
                </thead>
                <tbody>
                  {sku.offers.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <strong>{o.platform_label}</strong> · {o.shop_name}
                        {o.item_url && (
                          <a
                            href={o.item_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ marginLeft: 6, color: "var(--trust-fg)" }}
                          >
                            <ExternalLink size={11} style={{ verticalAlign: "-1px" }} />
                          </a>
                        )}
                      </td>
                      <td className="mono">¥{o.listed_price.toLocaleString()}</td>
                      <td className="mono" style={{ color: "var(--trust-fg)" }}>
                        -¥{(o.coupon_discount + o.platform_subsidy).toLocaleString()}
                      </td>
                      <td className="mono" style={{ fontWeight: 700, color: "var(--price-fg)" }}>
                        ¥{o.effective_price.toLocaleString()}
                        {o.price_inflation_flag && (
                          <div style={{ fontSize: 11, color: "var(--noise-fg)", fontWeight: 500 }}>疑似先涨后降</div>
                        )}
                      </td>
                      <td className="mono">{o.warranty_months} 个月 · 可靠度 {o.channel_reliability}</td>
                      <td className="mono" style={{ color: "var(--ink-muted)" }}>
                        {o.historical_low_price ? `¥${o.historical_low_price.toLocaleString()}` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Compact Pros & Cons / Pitfalls */}
      {(sku.pros.length > 0 || sku.cons.length > 0 || sku.pitfalls.length > 0) && (
        <div className="procon-grid">
          {sku.pros.length > 0 && (
            <div>
              <strong style={{ color: "var(--trust-fg)" }}>为什么买：</strong>
              {sku.pros.slice(0, 2).join("；")}
            </div>
          )}
          {(sku.cons.length > 0 || sku.pitfalls.length > 0) && (
            <div>
              <strong style={{ color: isAvoid ? "var(--noise-fg)" : "var(--price-fg)" }}>
                {isAvoid ? "踩雷原因：" : "需要注意："}
              </strong>
              {(sku.cons.length ? sku.cons.slice(0, 2) : sku.pitfalls.slice(0, 1)).join("；")}
            </div>
          )}
        </div>
      )}

      {/* Footer: Quiet Signal Numbers + Single Primary Drill-Down */}
      <div className="verdict-foot">
        <div className="signal-metrics mono">
          <span>长测满意 {sc.long_term_satisfaction.toFixed(0)}</span>
          <span>含真率 {sc.authenticity_score.toFixed(0)}</span>
          <span>
            {sku.repeat_buyer_rate != null
              ? `复购 ${Math.round(sku.repeat_buyer_rate * 100)}%`
              : `回头客 ${sc.repeat_buyer_mentions}`}
          </span>
          <span style={{ color: sc.filtered_noise_count > 0 ? "var(--noise-fg)" : undefined }}>
            已滤除 {sc.filtered_noise_count}/{sc.raw_review_count} 条噪音
          </span>
        </div>

        <button
          id={`inspect-sku-${sku.model_code}`}
          type="button"
          className={`btn btn-sm ${isTop ? "btn-trust" : "btn-secondary"}`}
          onClick={() => onInspectAudit(sku.id, "evidence")}
        >
          <span>查看去噪证据与追评走势</span>
          <ArrowRight size={13} />
        </button>
      </div>
    </article>
  );
}
