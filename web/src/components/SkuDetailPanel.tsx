"use client";

import { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Filter,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import {
  NOISE_TAG_ZH,
  SIGNAL_TAG_ZH,
  type FollowupCurvePoint,
  type SkuDetail,
} from "@/lib/types";

interface SkuDetailPanelProps {
  sku: SkuDetail | null;
  loading: boolean;
}

function FollowupCurveChart({ points }: { points: FollowupCurvePoint[] }) {
  const valid = points.filter((p) => p.count > 0);
  if (!valid.length) {
    return (
      <div style={{ fontSize: 12.5, color: "var(--ink-muted)", padding: "18px 0" }}>
        暂无足够的时间轴样本，建议通过 Chrome 扩展采集 30 天 / 90 天追评。
      </div>
    );
  }

  const width = 420;
  const height = 148;
  const padX = 44;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const coords = points.map((p, idx) => {
    const x = padX + (points.length === 1 ? plotW / 2 : (idx / (points.length - 1)) * plotW);
    const y = p.count > 0 ? padTop + plotH * (1 - p.avg_satisfaction / 100) : null;
    return { ...p, x, y };
  });

  const activeCoords = coords.filter((c) => c.y !== null) as (FollowupCurvePoint & { x: number; y: number })[];
  const pathD = activeCoords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");

  const firstVal = activeCoords[0]?.avg_satisfaction ?? 0;
  const lastVal = activeCoords[activeCoords.length - 1]?.avg_satisfaction ?? firstVal;
  const drop = firstVal - lastVal;
  const strokeColor = drop >= 18 ? "var(--noise-fg)" : "var(--trust-fg)";

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="追评时间轴满意度变化曲线"
      >
        {[0, 50, 100].map((v) => {
          const y = padTop + plotH * (1 - v / 100);
          return (
            <g key={v}>
              <line
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="hsl(36, 16%, 86%)"
                strokeDasharray={v === 50 ? "3 3" : undefined}
              />
              <text x={padX - 8} y={y + 4} textAnchor="end" fontSize="10" fill="hsl(32, 7%, 52%)">
                {v}
              </text>
            </g>
          );
        })}

        {activeCoords.length >= 2 && (
          <path d={pathD} fill="none" stroke={strokeColor} strokeWidth="2.5" strokeLinecap="round" />
        )}

        {coords.map((c) => (
          <g key={c.bucket}>
            <text
              x={c.x}
              y={height - 8}
              textAnchor="middle"
              fontSize="10.5"
              fill="hsl(30, 8%, 36%)"
            >
              {c.days_label}
            </text>
            {c.y !== null ? (
              <>
                <circle cx={c.x} cy={c.y} r="4.5" fill="var(--bg-surface)" stroke={strokeColor} strokeWidth="2.5" />
                <text
                  x={c.x}
                  y={c.y - 9}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill={strokeColor}
                >
                  {Math.round(c.avg_satisfaction)}
                </text>
              </>
            ) : (
              <circle cx={c.x} cy={padTop + plotH} r="2.5" fill="hsl(36, 14%, 78%)" />
            )}
          </g>
        ))}
      </svg>
      <div style={{ fontSize: 12, color: "var(--ink-secondary)", marginTop: 4 }}>
        {drop >= 18 ? (
          <span style={{ color: "var(--noise-fg)", fontWeight: 600 }}>
            <TrendingDown size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            长测断崖警示：满意度从初期 {Math.round(firstVal)} 跌至后期 {Math.round(lastVal)}，疑似首评虚高/长期翻车。
          </span>
        ) : (
          <span>
            使用周期满意度走势平稳（清洗后保留 {valid.reduce((acc, v) => acc + v.count, 0)} 条时间维度有效样本）。
          </span>
        )}
      </div>
    </div>
  );
}

export function SkuDetailPanel({ sku, loading }: SkuDetailPanelProps) {
  const [reviewFilter, setReviewFilter] = useState<"all" | "clean" | "noise">("all");

  if (loading) {
    return (
      <section className="panel panel-pad">
        <div style={{ color: "var(--ink-muted)", padding: "24px 0" }}>正在载入该型号的跨平台比价与评价去噪证据链…</div>
      </section>
    );
  }

  if (!sku) return null;

  const sc = sku.score;
  const filteredReviews = sku.reviews.filter((r) => {
    if (reviewFilter === "clean") return !r.is_noise;
    if (reviewFilter === "noise") return r.is_noise;
    return true;
  });

  return (
    <section className="panel panel-pad stack-lg" id="sku-detail-inspector">
      {/* Header & Verdict */}
      <div>
        <div className="panel-header" style={{ marginBottom: 8 }}>
          <div>
            <div className="section-kicker">
              SKU DEEP AUDIT · 标准对齐键 <span className="mono">{sku.canonical_key}</span>
            </div>
            <h2 className="heading-serif" style={{ fontSize: 20 }}>
              {sku.title}
            </h2>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="section-kicker">综合真实分</div>
            <div
              className={`score-pill ${
                sc.composite_score >= 75 ? "score-good" : sc.composite_score >= 55 ? "score-mid" : "score-bad"
              }`}
              style={{ fontSize: 28 }}
            >
              {sc.composite_score.toFixed(1)}
            </div>
          </div>
        </div>

        {sc.sales_hype_warning && (
          <div className="alert-banner alert-noise" style={{ marginBottom: 12 }}>
            <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>反销量泡沫预警：</strong>
              {sc.sales_hype_warning}
            </div>
          </div>
        )}

        <div className="alert-banner alert-trust" style={{ marginBottom: 12 }}>
          <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>综合选品结论：</strong>
            {sku.summary_verdict}
          </div>
        </div>

        {/* Key Specs */}
        {Object.keys(sku.key_specs).length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {Object.entries(sku.key_specs).map(([k, v]) => (
              <span key={k} className="tag tag-neutral" style={{ fontWeight: 500 }}>
                <strong style={{ color: "var(--ink-primary)" }}>{k}：</strong>
                {v}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Cross-Platform Price Comparison Table */}
      <div>
        <div className="panel-header" style={{ marginBottom: 10 }}>
          <div>
            <div className="section-kicker">SAME-SKU CROSS-PLATFORM PRICE ALIGNMENT</div>
            <h3 className="heading-serif">同款 SKU 全网跨平台真实到手价拆解（含质保折算与虚标核验）</h3>
          </div>
          {sc.price_spread > 0 && (
            <span className="tag tag-price mono">全网同款最大价差 ¥{Math.round(sc.price_spread)}</span>
          )}
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>平台与店铺</th>
                <th>标价</th>
                <th>券 + 补贴/国补</th>
                <th>真实到手价</th>
                <th>质保与服务折算</th>
                <th>历史低价锚点</th>
                <th>渠道可靠度</th>
              </tr>
            </thead>
            <tbody>
              {sku.offers.map((o, i) => (
                <tr key={o.id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong>{o.platform_label}</strong>
                      <span className={`tag ${o.shop_type === "self_operated" || o.shop_type === "flagship" ? "tag-trust" : "tag-neutral"}`}>
                        {o.shop_type_label}
                      </span>
                      {i === 0 && <span className="tag tag-price">综合最优渠道</span>}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--ink-secondary)", marginTop: 2 }}>
                      {o.shop_name}
                      {o.item_url && (
                        <a
                          href={o.item_url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ marginLeft: 8, color: "var(--trust-fg)", display: "inline-flex", alignItems: "center", gap: 2 }}
                        >
                          查看原页 <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="mono">¥{o.listed_price.toLocaleString()}</td>
                  <td className="mono" style={{ color: "var(--trust-fg)" }}>
                    -¥{(o.coupon_discount + o.platform_subsidy).toLocaleString()}
                    <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                      券 ¥{o.coupon_discount} / 补 ¥{o.platform_subsidy}
                    </div>
                  </td>
                  <td>
                    <div className="mono" style={{ fontWeight: 700, fontSize: 15, color: "var(--price-fg)" }}>
                      ¥{o.effective_price.toLocaleString()}
                    </div>
                    {o.price_inflation_flag && (
                      <span className="tag tag-noise" style={{ marginTop: 3 }}>
                        <AlertTriangle size={11} /> 疑似先涨后降/偏贵
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="mono">{o.warranty_months} 个月质保</div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      服务折算价 ¥{Math.round(o.service_adjusted_price).toLocaleString()}
                    </div>
                  </td>
                  <td className="mono" style={{ color: "var(--ink-secondary)" }}>
                    {o.historical_low_price ? `¥${o.historical_low_price.toLocaleString()}` : "—"}
                  </td>
                  <td>
                    <span className={`mono ${o.channel_reliability >= 90 ? "score-good" : o.channel_reliability >= 78 ? "score-mid" : "score-bad"}`} style={{ fontWeight: 700 }}>
                      {o.channel_reliability}/100
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Follow-up Curve + Defect Root Cause + Pros/Cons */}
      <div className="grid-2">
        <div style={{ background: "var(--bg-inset)", border: "1px solid var(--border-hairline)", borderRadius: "var(--radius-md)", padding: "14px 16px" }}>
          <div className="section-kicker">LONG-TERM SATISFACTION TRAJECTORY</div>
          <h3 className="heading-serif" style={{ marginBottom: 8 }}>
            首评 vs 30/90/180天追评满意度走势
          </h3>
          <FollowupCurveChart points={sc.followup_curve} />
        </div>

        <div style={{ background: "var(--bg-inset)", border: "1px solid var(--border-hairline)", borderRadius: "var(--radius-md)", padding: "14px 16px" }}>
          <div className="section-kicker">DEFECT ROOT-CAUSE ISOLATION</div>
          <h3 className="heading-serif" style={{ marginBottom: 8 }}>
            中差评根因拆解（自动分离物流偶发 vs 产品硬伤）
          </h3>
          {sc.defect_breakdown.length === 0 ? (
            <div style={{ color: "var(--trust-fg)", fontSize: 13, padding: "12px 0", display: "flex", alignItems: "center", gap: 6 }}>
              <CheckCircle2 size={16} /> 清洗后真实样本中未发现集中的设计缺陷或品控故障。
            </div>
          ) : (
            <div className="stack-sm" style={{ marginTop: 10 }}>
              {sc.defect_breakdown.map((d) => (
                <div key={d.category} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                    <AlertOctagon
                      size={14}
                      color={d.severity === "high" ? "var(--noise-fg)" : d.severity === "medium" ? "var(--price-fg)" : "var(--ink-muted)"}
                    />
                    <span>{d.label}</span>
                  </div>
                  <span className={`tag mono ${d.severity === "high" ? "tag-noise" : d.severity === "medium" ? "tag-price" : "tag-neutral"}`}>
                    {d.count} 条提及
                  </span>
                </div>
              ))}
            </div>
          )}

          {(sku.pros.length > 0 || sku.cons.length > 0 || sku.pitfalls.length > 0) && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--border-hairline)", fontSize: 12.5 }} className="stack-sm">
              {sku.pros.length > 0 && (
                <div>
                  <strong style={{ color: "var(--trust-fg)" }}>真实优点：</strong>
                  {sku.pros.join("；")}
                </div>
              )}
              {sku.cons.length > 0 && (
                <div>
                  <strong style={{ color: "var(--noise-fg)" }}>客观短板：</strong>
                  {sku.cons.join("；")}
                </div>
              )}
              {sku.pitfalls.length > 0 && (
                <div>
                  <strong style={{ color: "var(--price-fg)" }}>下单避坑：</strong>
                  {sku.pitfalls.join("；")}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Anti-Noise Evidence Chain Inspector */}
      <div>
        <div className="panel-header" style={{ marginBottom: 10 }}>
          <div>
            <div className="section-kicker">TRANSPARENT NOISE AUDIT EVIDENCE CHAIN</div>
            <h3 className="heading-serif">逐条评价清洗证据链（每条过滤均有可追溯理由）</h3>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              id="filter-reviews-all"
              type="button"
              className={`btn btn-sm ${reviewFilter === "all" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setReviewFilter("all")}
            >
              <Filter size={12} /> 全部 ({sc.raw_review_count})
            </button>
            <button
              id="filter-reviews-clean"
              type="button"
              className={`btn btn-sm ${reviewFilter === "clean" ? "btn-trust" : "btn-secondary"}`}
              onClick={() => setReviewFilter("clean")}
            >
              仅看真实保留 ({sc.clean_review_count})
            </button>
            <button
              id="filter-reviews-noise"
              type="button"
              className={`btn btn-sm ${reviewFilter === "noise" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setReviewFilter("noise")}
            >
              已过滤噪音 ({sc.filtered_noise_count})
            </button>
          </div>
        </div>

        <div className="review-list">
          {filteredReviews.map((rev) => (
            <article key={rev.id} className={`review-card ${rev.is_noise ? "is-noise" : ""}`}>
              <div className="review-meta-row">
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span className={`tag ${rev.is_noise ? "tag-noise" : "tag-trust"}`}>
                    {rev.is_noise ? `已过滤噪音 (${Math.round(rev.noise_score * 100)}%)` : `真实保留 · 权重 ${rev.information_weight.toFixed(2)}×`}
                  </span>
                  <span className="tag tag-neutral">{rev.platform.toUpperCase()} · {rev.source_type_label}</span>
                  {rev.days_after_purchase > 0 && (
                    <span className="tag tag-info mono">使用 {rev.days_after_purchase} 天后</span>
                  )}
                  {rev.is_repeat_buyer && <span className="tag tag-trust">回头客/复购</span>}
                  {rev.author_tag && <span>{rev.author_tag}</span>}
                </div>
                {rev.rating != null && (
                  <span className="mono" style={{ fontWeight: 600 }}>
                    原始评分 {rev.rating.toFixed(1)}★
                  </span>
                )}
              </div>

              <p className="review-content">{rev.content}</p>

              <div className="review-audit-foot">
                {rev.is_noise ? (
                  <>
                    {rev.noise_tags.map((t) => (
                      <span key={t} className="tag tag-noise">
                        {NOISE_TAG_ZH[t] || t}
                      </span>
                    ))}
                    {rev.noise_reasons.length > 0 && (
                      <span style={{ color: "var(--noise-fg)" }}>
                        判定理由：{rev.noise_reasons.join("；")}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    {rev.signal_tags.map((t) => (
                      <span key={t} className="tag tag-trust">
                        {SIGNAL_TAG_ZH[t] || t}
                      </span>
                    ))}
                    {rev.defect_category !== "NONE" && (
                      <span className="tag tag-price">缺陷分类：{rev.defect_category}</span>
                    )}
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
