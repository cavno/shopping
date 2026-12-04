"use client";

import { useEffect, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Filter,
  TrendingDown,
  X,
} from "lucide-react";
import {
  NOISE_TAG_ZH,
  SIGNAL_TAG_ZH,
  type FollowupCurvePoint,
  type SkuDetail,
} from "@/lib/types";

interface SkuAuditDrawerProps {
  sku: SkuDetail | null;
  loading: boolean;
  initialTab?: "evidence" | "curve" | "price";
  onClose: () => void;
}

function FollowupCurveSvg({ points }: { points: FollowupCurvePoint[] }) {
  const valid = points.filter((p) => p.count > 0);
  if (!valid.length) {
    return (
      <div style={{ fontSize: 13, color: "var(--ink-muted)", padding: "14px 0" }}>
        暂无足够的时间轴样本，可通过「+ 补充商品/追评」或 Chrome 扩展补充 30/90 天追评。
      </div>
    );
  }
  const width = 460;
  const height = 152;
  const padX = 44;
  const padTop = 20;
  const padBottom = 30;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const coords = points.map((p, idx) => {
    const x = padX + (points.length === 1 ? plotW / 2 : (idx / (points.length - 1)) * plotW);
    const y = p.count > 0 ? padTop + plotH * (1 - p.avg_satisfaction / 100) : null;
    return { ...p, x, y };
  });
  const active = coords.filter((c) => c.y !== null) as (FollowupCurvePoint & { x: number; y: number })[];
  const pathD = active.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
  const firstVal = active[0]?.avg_satisfaction ?? 0;
  const lastVal = active[active.length - 1]?.avg_satisfaction ?? firstVal;
  const drop = firstVal - lastVal;
  const color = drop >= 18 ? "var(--noise-fg)" : "var(--trust-fg)";

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
        {[0, 50, 100].map((v) => {
          const y = padTop + plotH * (1 - v / 100);
          return (
            <g key={v}>
              <line x1={padX} x2={width - padX} y1={y} y2={y} stroke="#e5e2d8" strokeDasharray={v === 50 ? "3 3" : undefined} />
              <text x={padX - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#848179">{v}</text>
            </g>
          );
        })}
        {active.length >= 2 && <path d={pathD} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" />}
        {coords.map((c) => (
          <g key={c.bucket}>
            <text x={c.x} y={height - 8} textAnchor="middle" fontSize="10.5" fill="#52504a">{c.days_label}</text>
            {c.y !== null ? (
              <>
                <circle cx={c.x} cy={c.y} r="4.5" fill="#fff" stroke={color} strokeWidth="2.5" />
                <text x={c.x} y={c.y - 9} textAnchor="middle" fontSize="11" fontWeight="700" fill={color}>
                  {Math.round(c.avg_satisfaction)}
                </text>
              </>
            ) : (
              <circle cx={c.x} cy={padTop + plotH} r="2.5" fill="#d3cfc2" />
            )}
          </g>
        ))}
      </svg>
      <div style={{ fontSize: 12.5, color: "var(--ink-secondary)", marginTop: 6 }}>
        {drop >= 18 ? (
          <span style={{ color: "var(--noise-fg)", fontWeight: 600 }}>
            <TrendingDown size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            长测断崖警示：满意度从初期 {Math.round(firstVal)} 跌至后期 {Math.round(lastVal)}。
          </span>
        ) : (
          <span>各周期满意度平稳（共 {valid.reduce((a, b) => a + b.count, 0)} 条有效时间轴样本）。</span>
        )}
      </div>
    </div>
  );
}

export function SkuAuditDrawer({
  sku,
  loading,
  initialTab = "evidence",
  onClose,
}: SkuAuditDrawerProps) {
  const [tab, setTab] = useState<"evidence" | "curve" | "price">(initialTab);
  const [reviewFilter, setReviewFilter] = useState<"all" | "clean" | "noise">("all");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sc = sku?.score;
  const filteredReviews = (sku?.reviews ?? []).filter((r) => {
    if (reviewFilter === "clean") return !r.is_noise;
    if (reviewFilter === "noise") return r.is_noise;
    return true;
  });

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="商品去噪证据与深入拆解"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel" id="sku-audit-drawer">
        <div className="sheet-head">
          <div>
            <div className="eyebrow" style={{ marginBottom: 3 }}>
              DEEP AUDIT · {sku ? sku.canonical_key : "载入中"}
            </div>
            <h2 className="serif" style={{ fontSize: 18 }}>
              {sku ? `${sku.brand} ${sku.model_code}` : "正在载入详情…"}
            </h2>
            {sku && (
              <div style={{ fontSize: 12.5, color: "var(--ink-secondary)", marginTop: 2 }}>
                {sku.title}
              </div>
            )}
          </div>
          <button
            id="btn-close-audit-drawer"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="关闭抽屉"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sheet-tabs">
          <button
            id="drawer-tab-evidence"
            type="button"
            className={`sheet-tab ${tab === "evidence" ? "active" : ""}`}
            onClick={() => setTab("evidence")}
          >
            去噪证据链 {sc ? `(${sc.raw_review_count})` : ""}
          </button>
          <button
            id="drawer-tab-curve"
            type="button"
            className={`sheet-tab ${tab === "curve" ? "active" : ""}`}
            onClick={() => setTab("curve")}
          >
            追评走势与缺陷拆解
          </button>
          <button
            id="drawer-tab-price"
            type="button"
            className={`sheet-tab ${tab === "price" ? "active" : ""}`}
            onClick={() => setTab("price")}
          >
            三平台比价与规格 {sku ? `(${sku.offers.length})` : ""}
          </button>
        </div>

        <div className="sheet-body">
          {loading || !sku || !sc ? (
            <div style={{ color: "var(--ink-muted)", padding: "24px 0" }}>正在载入去噪证据链…</div>
          ) : (
            <>
              {/* Tab 1: Noise Audit Evidence Chain */}
              {tab === "evidence" && (
                <div className="stack-md">
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      id="drawer-filter-all"
                      type="button"
                      className={`btn btn-xs ${reviewFilter === "all" ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => setReviewFilter("all")}
                    >
                      <Filter size={11} /> 全部 ({sc.raw_review_count})
                    </button>
                    <button
                      id="drawer-filter-clean"
                      type="button"
                      className={`btn btn-xs ${reviewFilter === "clean" ? "btn-trust" : "btn-secondary"}`}
                      onClick={() => setReviewFilter("clean")}
                    >
                      真实保留 ({sc.clean_review_count})
                    </button>
                    <button
                      id="drawer-filter-noise"
                      type="button"
                      className={`btn btn-xs ${reviewFilter === "noise" ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => setReviewFilter("noise")}
                    >
                      已过滤噪音 ({sc.filtered_noise_count})
                    </button>
                  </div>

                  {filteredReviews.length === 0 ? (
                    <div style={{ color: "var(--ink-muted)", fontSize: 13 }}>当前筛选条件下暂无评价样本。</div>
                  ) : (
                    <div className="stack-sm">
                      {filteredReviews.map((rev) => (
                        <article key={rev.id} className={`review-card ${rev.is_noise ? "is-noise" : ""}`}>
                          <div className="review-meta">
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                              <span className={`pill ${rev.is_noise ? "pill-noise" : "pill-trust"}`}>
                                {rev.is_noise
                                  ? `已过滤 (${Math.round(rev.noise_score * 100)}%)`
                                  : `保留 · 权重 ${rev.information_weight.toFixed(2)}×`}
                              </span>
                              <span className="pill pill-neutral">
                                {rev.platform.toUpperCase()} · {rev.source_type_label}
                              </span>
                              {rev.days_after_purchase > 0 && (
                                <span className="pill pill-info mono">使用 {rev.days_after_purchase} 天</span>
                              )}
                              {rev.is_repeat_buyer && <span className="pill pill-trust">回头客</span>}
                            </div>
                            {rev.rating != null && (
                              <span className="mono" style={{ fontWeight: 600 }}>
                                {rev.rating.toFixed(1)}★
                              </span>
                            )}
                          </div>
                          <p style={{ margin: "0 0 8px", fontSize: 13.5, lineHeight: 1.6 }}>{rev.content}</p>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, fontSize: 11.5 }}>
                            {rev.is_noise ? (
                              <>
                                {rev.noise_tags.map((t) => (
                                  <span key={t} className="pill pill-noise">
                                    {NOISE_TAG_ZH[t] || t}
                                  </span>
                                ))}
                                {rev.noise_reasons.length > 0 && (
                                  <span style={{ color: "var(--noise-fg)" }}>
                                    理由：{rev.noise_reasons.join("；")}
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                {rev.signal_tags.map((t) => (
                                  <span key={t} className="pill pill-trust">
                                    {SIGNAL_TAG_ZH[t] || t}
                                  </span>
                                ))}
                                {rev.defect_category !== "NONE" && (
                                  <span className="pill pill-price">缺陷：{rev.defect_category}</span>
                                )}
                              </>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Follow-up Curve & Defect Breakdown */}
              {tab === "curve" && (
                <div className="stack-md">
                  <div className="brand-card-lite">
                    <div className="eyebrow">LONG-TERM TRAJECTORY</div>
                    <h3 className="serif" style={{ fontSize: 15.5, marginBottom: 8 }}>
                      首评 vs 30 / 90 / 180 天追评满意度曲线
                    </h3>
                    <FollowupCurveSvg points={sc.followup_curve} />
                  </div>

                  <div className="brand-card-lite">
                    <div className="eyebrow">DEFECT ROOT-CAUSE ISOLATION</div>
                    <h3 className="serif" style={{ fontSize: 15.5, marginBottom: 8 }}>
                      中差评根因拆解（自动分离快递偶发 vs 产品硬伤）
                    </h3>
                    {sc.defect_breakdown.length === 0 ? (
                      <div style={{ color: "var(--trust-fg)", fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
                        <CheckCircle2 size={15} /> 清洗后真实样本中未发现集中硬件故障或设计通病。
                      </div>
                    ) : (
                      <div className="stack-xs">
                        {sc.defect_breakdown.map((d) => (
                          <div key={d.category} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                              <AlertOctagon
                                size={14}
                                color={d.severity === "high" ? "var(--noise-fg)" : "var(--price-fg)"}
                              />
                              {d.label}
                            </span>
                            <span className={`pill mono ${d.severity === "high" ? "pill-noise" : "pill-price"}`}>
                              {d.count} 条
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="brand-card-lite stack-xs" style={{ fontSize: 13 }}>
                    <div className="eyebrow">5-DIMENSION SCORE BREAKDOWN</div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>长周期真实满意度</span>
                      <strong className="mono">{sc.long_term_satisfaction.toFixed(1)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>口碑含真率</span>
                      <strong className="mono">{sc.authenticity_score.toFixed(1)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>回头客与问大家</span>
                      <strong className="mono">{sc.repeat_loyalty_score.toFixed(1)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>品控与通病安全分</span>
                      <strong className="mono">{sc.defect_safety_score.toFixed(1)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>跨平台真实性价比</span>
                      <strong className="mono">{sc.value_for_price_score.toFixed(1)}</strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 3: Price Formula & Specs */}
              {tab === "price" && (
                <div className="stack-md">
                  <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-hairline)", borderRadius: "var(--radius-md)", overflowX: "auto" }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>平台与店铺</th>
                          <th>标价</th>
                          <th>券+补贴</th>
                          <th>真实到手</th>
                          <th>质保/可靠度</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sku.offers.map((o) => (
                          <tr key={o.id}>
                            <td>
                              <strong>{o.platform_label}</strong> · {o.shop_type_label}
                              <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                                {o.shop_name}
                                {o.item_url && (
                                  <a href={o.item_url} target="_blank" rel="noreferrer" style={{ marginLeft: 6, color: "var(--trust-fg)" }}>
                                    原页 <ExternalLink size={10} />
                                  </a>
                                )}
                              </div>
                            </td>
                            <td className="mono">¥{o.listed_price.toLocaleString()}</td>
                            <td className="mono" style={{ color: "var(--trust-fg)" }}>
                              -¥{(o.coupon_discount + o.platform_subsidy).toLocaleString()}
                            </td>
                            <td className="mono" style={{ fontWeight: 700, color: "var(--price-fg)" }}>
                              ¥{o.effective_price.toLocaleString()}
                              {o.price_inflation_flag && (
                                <div style={{ fontSize: 11, color: "var(--noise-fg)", fontWeight: 500 }}>
                                  <AlertTriangle size={10} /> 疑似虚标
                                </div>
                              )}
                            </td>
                            <td className="mono">
                              {o.warranty_months}月 · {o.channel_reliability}/100
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {Object.keys(sku.key_specs).length > 0 && (
                    <div className="brand-card-lite stack-xs">
                      <div className="eyebrow">KEY SPECIFICATIONS</div>
                      {Object.entries(sku.key_specs).map(([k, v]) => (
                        <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13 }}>
                          <span style={{ color: "var(--ink-muted)" }}>{k}</span>
                          <span style={{ textAlign: "right", fontWeight: 500 }}>{v}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
