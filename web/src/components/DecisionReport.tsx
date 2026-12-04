"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Plus,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { ScoreWeights, ShoppingSessionDetail } from "@/lib/types";
import { VerdictCard } from "./VerdictCard";

interface DecisionReportProps {
  session: ShoppingSessionDetail;
  onUpdateWeights: (next: ScoreWeights) => Promise<void>;
  onOpenWeightsModal: () => void;
  onOpenAddData: () => void;
  onInspectSku: (skuId: string, initialTab?: "evidence" | "curve" | "price") => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
}

const QUICK_PROFILES: { id: string; label: string; w: ScoreWeights }[] = [
  {
    id: "durable",
    label: "耐用省心",
    w: { long_term_satisfaction: 0.35, authenticity: 0.20, repeat_loyalty: 0.15, defect_safety: 0.25, value_for_price: 0.05 },
  },
  {
    id: "balanced",
    label: "均衡",
    w: { long_term_satisfaction: 0.30, authenticity: 0.20, repeat_loyalty: 0.15, defect_safety: 0.20, value_for_price: 0.15 },
  },
  {
    id: "value",
    label: "低价优先",
    w: { long_term_satisfaction: 0.22, authenticity: 0.18, repeat_loyalty: 0.10, defect_safety: 0.18, value_for_price: 0.32 },
  },
];

function detectActiveProfile(w: ScoreWeights): string {
  if (w.value_for_price >= 0.26) return "value";
  if (w.defect_safety >= 0.23 && w.value_for_price <= 0.09) return "durable";
  if (Math.abs(w.long_term_satisfaction - 0.30) <= 0.04 && Math.abs(w.value_for_price - 0.15) <= 0.04) {
    return "balanced";
  }
  return "custom";
}

export function DecisionReport({
  session,
  onUpdateWeights,
  onOpenWeightsModal,
  onOpenAddData,
  onInspectSku,
  onDeleteSession,
}: DecisionReportProps) {
  const [openSpecs, setOpenSpecs] = useState(false);
  const [openBrands, setOpenBrands] = useState(false);
  const [switchingProfile, setSwitchingProfile] = useState(false);

  const totalRaw = session.skus.reduce((acc, s) => acc + s.score.raw_review_count, 0);
  const totalNoise = session.skus.reduce((acc, s) => acc + s.score.filtered_noise_count, 0);
  const activeProfile = detectActiveProfile(session.weights);

  async function pickProfile(w: ScoreWeights) {
    setSwitchingProfile(true);
    try {
      await onUpdateWeights(w);
    } finally {
      setSwitchingProfile(false);
    }
  }

  return (
    <div className="stack-lg">
      {/* Clean Editorial Header */}
      <header className="report-header" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="pill pill-trust">{session.category_label}</span>
          {(session.budget_min || session.budget_max) && (
            <span className="pill pill-price mono">
              预算 ¥{session.budget_min?.toLocaleString() ?? "不限"}–¥{session.budget_max?.toLocaleString() ?? "不限"}
            </span>
          )}
          {totalRaw > 0 && (
            <span className="pill pill-noise mono">
              已洗去 {totalNoise}/{totalRaw} 条营销噪音 ({Math.round((totalNoise / totalRaw) * 100)}%)
            </span>
          )}
        </div>
        <h1 className="serif report-title">{session.title}</h1>
        <p className="report-query">{session.user_query}</p>
      </header>

      {/* Compact Single-Line Preference Switcher (5 sliders tucked inside modal!) */}
      <div className="pref-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink-secondary)" }}>排序偏好</span>
          <div className="seg-group" role="group" aria-label="排序偏好">
            {QUICK_PROFILES.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={switchingProfile}
                className={`seg-btn ${activeProfile === p.id ? "active" : ""}`}
                onClick={() => pickProfile(p.w)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            id="btn-open-weights"
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={onOpenWeightsModal}
          >
            <SlidersHorizontal size={12} />
            <span>{activeProfile === "custom" ? "自定义权重中" : "微调权重"}</span>
          </button>
        </div>

        <button
          id="btn-report-add-data"
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onOpenAddData}
        >
          <Plus size={14} />
          <span>补充商品 / 追评</span>
        </button>
      </div>

      {/* Centerpiece: Conclusion-First Verdict Cards */}
      {session.skus.length === 0 ? (
        <div
          style={{
            background: "var(--bg-surface)",
            border: "1px dashed var(--border-strong)",
            borderRadius: "var(--radius-lg)",
            padding: "36px 24px",
            textAlign: "center",
          }}
        >
          <h2 className="serif" style={{ fontSize: 18, marginBottom: 8 }}>
            还没有具体候选型号
          </h2>
          <p style={{ color: "var(--ink-secondary)", maxWidth: 480, margin: "0 auto 16px" }}>
            点击下方按钮补充你在京东/淘宝/拼多多看到的型号与追评，或使用 Chrome 扩展一键抓取，系统会自动去噪并给出「首选 / 备选 / 避雷」结论。
          </p>
          <button type="button" className="btn btn-trust" onClick={onOpenAddData}>
            <Plus size={15} />
            <span>补充商品或追评</span>
          </button>
        </div>
      ) : (
        <section className="verdict-stack" aria-label="选品结论卡片">
          {session.skus.map((sku, idx) => (
            <VerdictCard
              key={sku.id}
              sku={sku}
              rankIndex={idx}
              onInspectAudit={onInspectSku}
            />
          ))}
        </section>
      )}

      {/* Secondary Knowledge Accordions (Collapsed by Default!) */}
      <section className="stack-sm" aria-label="延伸选品指南">
        {/* Accordion 1: Specs & Marketing Traps */}
        <div className="accordion">
          <button
            id="acc-specs-trigger"
            type="button"
            className="accordion-trigger"
            onClick={() => setOpenSpecs((v) => !v)}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <ShieldCheck size={16} color="var(--trust-fg)" />
              <span>选购硬指标与常见营销避坑清单</span>
              <span className="pill pill-neutral mono">
                {session.parsed_requirements.must_have_specs.length +
                  session.parsed_requirements.marketing_traps.length}{" "}
                条
              </span>
            </span>
            {openSpecs ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {openSpecs && (
            <div className="accordion-body">
              <div className="grid-2" style={{ paddingTop: 14 }}>
                <div style={{ background: "var(--bg-inset)", padding: 14, borderRadius: "var(--radius-md)" }}>
                  <div style={{ fontWeight: 700, fontSize: 12.5, color: "var(--trust-fg)", marginBottom: 6 }}>
                    必须核验的硬指标
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--ink-secondary)", lineHeight: 1.75 }}>
                    {session.parsed_requirements.must_have_specs.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div style={{ background: "var(--noise-bg)", padding: 14, borderRadius: "var(--radius-md)" }}>
                  <div style={{ fontWeight: 700, fontSize: 12.5, color: "var(--noise-fg)", marginBottom: 6, display: "flex", alignItems: "center", gap: 5 }}>
                    <ShieldAlert size={13} /> 警惕中国社媒与直播间营销坑
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--ink-secondary)", lineHeight: 1.75 }}>
                    {session.parsed_requirements.marketing_traps.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Accordion 2: Brand & Series Landscape */}
        {session.brands.length > 0 && (
          <div className="accordion">
            <button
              id="acc-brands-trigger"
              type="button"
              className="accordion-trigger"
              onClick={() => setOpenBrands((v) => !v)}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <AlertTriangle size={16} color="var(--price-fg)" />
                <span>品牌阵营与产品系列去魅图谱</span>
                <span className="pill pill-neutral mono">{session.brands.length} 个阵营</span>
              </span>
              {openBrands ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {openBrands && (
              <div className="accordion-body">
                <div className="grid-2" style={{ paddingTop: 14 }}>
                  {session.brands.map((b) => {
                    const isWarn = b.tier === "oem_influencer" || b.tier === "caution";
                    return (
                      <div key={b.id} className="brand-card-lite stack-xs">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <strong style={{ fontSize: 14.5 }}>{b.brand_name}</strong>
                          <span className={`pill ${isWarn ? "pill-noise" : "pill-trust"}`}>
                            {b.tier_label} · 风险 {b.oem_risk_score}
                          </span>
                        </div>
                        {b.key_series.map((s) => (
                          <div key={s.series_name} style={{ fontSize: 12.5, color: "var(--ink-secondary)", paddingTop: 4 }}>
                            <strong style={{ color: "var(--ink-primary)" }}>{s.series_name}</strong>（{s.positioning}）：{s.pros}；短板：{s.cons}
                          </div>
                        ))}
                        <div style={{ fontSize: 12, color: "var(--ink-muted)", paddingTop: 4 }}>
                          售后：{b.aftersales_summary}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Quiet Footer Action */}
      <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 8 }}>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          style={{ color: "var(--ink-muted)" }}
          onClick={() => onDeleteSession(session.id)}
        >
          <Trash2 size={12} />
          <span>删除当前选品档案</span>
        </button>
      </div>
    </div>
  );
}
