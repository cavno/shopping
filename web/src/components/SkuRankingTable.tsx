"use client";

import { AlertTriangle, ChevronRight, ShieldAlert, ShieldCheck } from "lucide-react";
import type { ProductSku } from "@/lib/types";

interface SkuRankingTableProps {
  skus: ProductSku[];
  selectedSkuId: string | null;
  onSelectSku: (skuId: string) => void;
}

function scoreColorClass(val: number): string {
  if (val >= 75) return "score-good";
  if (val >= 55) return "score-mid";
  return "score-bad";
}

export function SkuRankingTable({ skus, selectedSkuId, onSelectSku }: SkuRankingTableProps) {
  if (!skus.length) {
    return (
      <section className="panel panel-pad">
        <div className="section-kicker">CROSS-PLATFORM SKU RANKING</div>
        <h2 className="heading-serif" style={{ marginBottom: 8 }}>
          尚无候选商品 SKU
        </h2>
        <p style={{ color: "var(--ink-secondary)", margin: 0 }}>
          前往「采集与去噪实验室」搜索跨平台比价、手工录入，或使用 Chrome 扩展在京东/淘宝/拼多多商品页一键采集入库，系统会自动对齐同款 SKU 并完成去噪评分。
        </p>
      </section>
    );
  }

  return (
    <section className="panel panel-pad">
      <div className="panel-header">
        <div>
          <div className="section-kicker">DENOISED CANDIDATE MATRIX · 点击任意型号展开完整证据链与跨平台比价</div>
          <h2 className="heading-serif">同款 SKU 去噪真实排行（已剔除水军、返现、直播间导流噪音）</h2>
        </div>
        <span className="tag tag-trust">
          <ShieldCheck size={13} /> 共 {skus.length} 个对齐 SKU
        </span>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>排名</th>
              <th>品牌与标准型号</th>
              <th>综合真实分</th>
              <th>长周期满意度</th>
              <th>含真率 / 过滤噪音</th>
              <th>回头客 &amp; 问大家</th>
              <th>品控安全</th>
              <th>全网最优到手价</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {skus.map((sku, idx) => {
              const sc = sku.score;
              const selected = sku.id === selectedSkuId;
              return (
                <tr
                  key={sku.id}
                  id={`sku-row-${sku.model_code}`}
                  className={`clickable ${selected ? "selected-row" : ""}`}
                  onClick={() => onSelectSku(sku.id)}
                >
                  <td>
                    <span
                      className={`tag mono ${idx === 0 ? "tag-trust" : sc.sales_hype_warning ? "tag-noise" : "tag-neutral"}`}
                    >
                      #{idx + 1}
                    </span>
                  </td>

                  <td style={{ maxWidth: 320 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: "var(--ink-primary)" }}>
                      {sku.brand} · <span className="mono">{sku.model_code}</span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--ink-secondary)", marginTop: 2 }}>
                      {sku.series}
                    </div>
                    {sc.sales_hype_warning ? (
                      <div
                        style={{
                          marginTop: 6,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          fontSize: 11.5,
                          color: "var(--noise-fg)",
                          background: "var(--noise-bg)",
                          padding: "3px 7px",
                          borderRadius: 4,
                        }}
                      >
                        <ShieldAlert size={13} style={{ flexShrink: 0 }} />
                        <span>
                          近30天展示销 {sku.recent_30d_claimed_sales.toLocaleString()} 件，但噪音率{" "}
                          {Math.round(sc.noise_ratio * 100)}%
                        </span>
                      </div>
                    ) : (
                      <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginTop: 4 }}>
                        原始均分 {sc.raw_avg_rating.toFixed(2)}★ · 跨 {sku.offers.length} 渠道对齐
                      </div>
                    )}
                  </td>

                  <td>
                    <div className={`score-pill ${scoreColorClass(sc.composite_score)}`}>
                      {sc.composite_score.toFixed(1)}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 2 }}>/ 100</div>
                  </td>

                  <td>
                    <div className={`mono ${scoreColorClass(sc.long_term_satisfaction)}`} style={{ fontWeight: 700 }}>
                      {sc.long_term_satisfaction.toFixed(1)}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      追评 {sc.followup_count} 条
                    </div>
                  </td>

                  <td>
                    <div className={`mono ${scoreColorClass(sc.authenticity_score)}`} style={{ fontWeight: 700 }}>
                      {sc.authenticity_score.toFixed(1)}
                    </div>
                    <div style={{ fontSize: 11.5, color: sc.noise_ratio >= 0.4 ? "var(--noise-fg)" : "var(--ink-muted)" }}>
                      滤除 {sc.filtered_noise_count}/{sc.raw_review_count} ({Math.round(sc.noise_ratio * 100)}%)
                    </div>
                  </td>

                  <td>
                    <div className={`mono ${scoreColorClass(sc.repeat_loyalty_score)}`} style={{ fontWeight: 700 }}>
                      {sc.repeat_loyalty_score.toFixed(1)}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      {sku.repeat_buyer_rate != null
                        ? `复购约 ${Math.round(sku.repeat_buyer_rate * 100)}%`
                        : `回头客 ${sc.repeat_buyer_mentions} 条`}
                    </div>
                  </td>

                  <td>
                    <div className={`mono ${scoreColorClass(sc.defect_safety_score)}`} style={{ fontWeight: 700 }}>
                      {sc.defect_safety_score.toFixed(1)}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      {sc.defect_breakdown.filter((d) => d.severity === "high").length > 0 ? (
                        <span style={{ color: "var(--noise-fg)", display: "inline-flex", alignItems: "center", gap: 3 }}>
                          <AlertTriangle size={11} /> 有硬伤反馈
                        </span>
                      ) : (
                        "无集中硬伤"
                      )}
                    </div>
                  </td>

                  <td>
                    {sc.best_effective_price != null ? (
                      <>
                        <div className="mono" style={{ fontWeight: 700, fontSize: 15, color: "var(--price-fg)" }}>
                          ¥{sc.best_effective_price.toLocaleString()}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                          {sc.best_platform}
                          {sc.price_spread > 0 && (
                            <span className="mono" style={{ color: "var(--ink-muted)" }}>
                              {" "}
                              · 价差 ¥{Math.round(sc.price_spread)}
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <span style={{ color: "var(--ink-muted)", fontSize: 12 }}>待采集报价</span>
                    )}
                  </td>

                  <td style={{ verticalAlign: "middle" }}>
                    <ChevronRight size={16} color={selected ? "var(--trust-fg)" : "var(--ink-muted)"} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
