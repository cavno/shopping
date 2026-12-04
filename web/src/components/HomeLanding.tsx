"use client";

import { useState } from "react";
import { ArrowRight, SlidersHorizontal, Sparkles } from "lucide-react";
import type { ShoppingSessionSummary } from "@/lib/types";

interface HomeLandingProps {
  sessions: ShoppingSessionSummary[];
  loading: boolean;
  onSelectSession: (id: string) => void;
  onCreateSession: (payload: {
    user_query: string;
    budget_min: number | null;
    budget_max: number | null;
    use_llm: boolean;
  }) => Promise<void>;
}

const QUICK_EXAMPLES = [
  { label: "大1.5匹卧室静音空调", query: "卧室买一台大1.5匹静音空调，预算 2200-3500，要双排铜管电子膨胀阀，售后省心", min: "2200", max: "3500" },
  { label: "养宠热泵洗烘套装", query: "家里养猫想买独立热泵洗烘套装，预算 6000-8500，正反转防缠绕、除猫毛强", min: "6000", max: "8500" },
  { label: "27寸 4K 修图显示器", query: "预算 3500-4500，27寸 4K 办公修图护眼显示器，Type-C一线连，不要网红贴牌", min: "3500", max: "4500" },
  { label: "养猫防缠绕扫拖机器人", query: "家里养猫，预算 3500-5000 扫拖一体机器人，不缠毛发、基站不发臭、避障稳", min: "3500", max: "5000" },
];

export function HomeLanding({
  sessions,
  loading,
  onSelectSession,
  onCreateSession,
}: HomeLandingProps) {
  const [query, setQuery] = useState("");
  const [showBudget, setShowBudget] = useState(false);
  const [budgetMin, setBudgetMin] = useState("");
  const [budgetMax, setBudgetMax] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setSubmitting(true);
    setErr(null);
    try {
      await onCreateSession({
        user_query: query.trim(),
        budget_min: budgetMin ? Number(budgetMin) : null,
        budget_max: budgetMax ? Number(budgetMax) : null,
        use_llm: true,
      });
      setQuery("");
      setBudgetMin("");
      setBudgetMax("");
      setShowBudget(false);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "创建失败，如启用了令牌保护请在右上角设置中填写访问令牌。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <section className="hero-block">
        <div className="eyebrow">PurePick · 去噪理性选品</div>
        <h1 className="serif hero-title">
          洗去营销噪音，直接找到最该买的那一款<span className="cavno-dot">。</span>
        </h1>
        <p className="hero-sub">
          过滤水军刷评、返现好评与带货软广，基于长周期追评与同款跨平台到手价给出直白结论。
        </p>
      </section>

      <form className="ask-box" onSubmit={handleSubmit}>
        <div className="ask-row">
          <input
            id="home-ask-input"
            className="ask-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="你想买什么？例如：预算 3000 卧室静音大 1.5 匹空调，不要网红减配款…"
          />
          <button
            id="btn-start-research"
            type="submit"
            className="btn btn-primary"
            disabled={submitting || !query.trim()}
          >
            <span>{submitting ? "生成中…" : "开始选品"}</span>
            <ArrowRight size={15} />
          </button>
        </div>

        <div className="ask-extras">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => setShowBudget((v) => !v)}
          >
            <SlidersHorizontal size={12} />
            <span>{showBudget ? "收起预算限定" : "限定预算区间（可选）"}</span>
          </button>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            自动生成主流候选与避坑清单，进入后可随时用插件或链接补充校准
          </span>
        </div>

        {showBudget && (
          <div className="grid-2" style={{ marginTop: 10 }}>
            <div>
              <label className="field-label" htmlFor="home-bmin">最低预算 (¥)</label>
              <input
                id="home-bmin"
                className="input mono"
                type="number"
                min={0}
                value={budgetMin}
                onChange={(e) => setBudgetMin(e.target.value)}
                placeholder="如 2000"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="home-bmax">最高预算 (¥)</label>
              <input
                id="home-bmax"
                className="input mono"
                type="number"
                min={0}
                value={budgetMax}
                onChange={(e) => setBudgetMax(e.target.value)}
                placeholder="如 4500"
              />
            </div>
          </div>
        )}

        {err && (
          <div className="banner banner-noise" style={{ marginTop: 10 }}>
            {err}
          </div>
        )}
      </form>

      <div className="chip-row">
        <span style={{ fontSize: 12, color: "var(--ink-muted)", display: "inline-flex", alignItems: "center", gap: 4 }}>
          <Sparkles size={12} /> 试试看：
        </span>
        {QUICK_EXAMPLES.map((ex) => (
          <button
            key={ex.label}
            type="button"
            className="chip"
            onClick={() => {
              setQuery(ex.query);
              setBudgetMin(ex.min);
              setBudgetMax(ex.max);
            }}
          >
            {ex.label}
          </button>
        ))}
      </div>

      {/* Saved Research Archive Grid */}
      <section>
        <div className="section-head">
          <div>
            <div className="eyebrow" style={{ marginBottom: 2 }}>SAVED RESEARCH</div>
            <h2 className="serif" style={{ fontSize: 18 }}>
              已分析的选品档案
            </h2>
          </div>
          <span style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
            点击任意卡片直接看「首选 / 备选 / 避雷」结论
          </span>
        </div>

        {loading && !sessions.length ? (
          <div style={{ color: "var(--ink-muted)", padding: "28px 0", textAlign: "center" }}>
            正在载入选品档案…
          </div>
        ) : sessions.length === 0 ? (
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px dashed var(--border-strong)",
              borderRadius: "var(--radius-lg)",
              padding: "32px 20px",
              textAlign: "center",
              color: "var(--ink-muted)",
            }}
          >
            还没有选品档案，在上方输入你想买的商品即可开始。
          </div>
        ) : (
          <div className="session-grid">
            {sessions.map((s) => (
              <button
                key={s.id}
                id={`home-card-${s.id}`}
                type="button"
                className="session-card"
                onClick={() => onSelectSession(s.id)}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <span className="pill pill-neutral">{s.category_label}</span>
                    {s.budget_max && (
                      <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                        ¥{s.budget_min?.toLocaleString() ?? 0}–{s.budget_max.toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div className="session-card-title">{s.title}</div>
                  {s.top_pick_title && (
                    <div className="session-card-pick">
                      <span style={{ color: "var(--trust-fg)", fontWeight: 600 }}>首选：</span>
                      {s.top_pick_title.slice(0, 32)}
                      {s.top_pick_title.length > 32 ? "…" : ""}
                      {s.top_pick_score != null && (
                        <span className="mono" style={{ color: "var(--trust-fg)", fontWeight: 700, marginLeft: 4 }}>
                          ({s.top_pick_score.toFixed(1)})
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="session-card-foot">
                  <span>
                    {s.sku_count} 款对比
                    {s.filtered_noise_count > 0 && (
                      <>
                        {" · "}
                        <span style={{ color: "var(--noise-fg)" }}>洗噪 {s.filtered_noise_count} 条</span>
                      </>
                    )}
                  </span>
                  <span style={{ color: "var(--ink-primary)", fontWeight: 600 }}>看结论 →</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
