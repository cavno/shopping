"use client";

import { useState } from "react";
import { PlusCircle, Sparkles } from "lucide-react";

interface SessionCreatorProps {
  onCreate: (payload: {
    user_query: string;
    budget_min: number | null;
    budget_max: number | null;
    use_llm: boolean;
  }) => Promise<void>;
}

const PRESETS = [
  {
    label: "大1.5匹卧室静音空调",
    query: "卧室买一台大1.5匹静音空调，预算 2200-3500，要求双排铜管+电子膨胀阀，售后省心，避开线上减配特供款",
    min: "2200",
    max: "3500",
  },
  {
    label: "独立热泵洗烘套装",
    query: "家里空间够放洗烘套装，预算 6000-8500，想要独立热泵正反转防缠绕、除猫毛能力强，不要虚标除菌噱头",
    min: "6000",
    max: "8500",
  },
  {
    label: "32寸 4K 办公修图显示器",
    query: "预算 4000-6000，买一台 32寸 4K 护眼办公与摄影修图显示器，色准要稳、Type-C 一线连、3年保修",
    min: "4000",
    max: "6000",
  },
];

export function SessionCreator({ onCreate }: SessionCreatorProps) {
  const [query, setQuery] = useState("");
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
      await onCreate({
        user_query: query.trim(),
        budget_min: budgetMin ? Number(budgetMin) : null,
        budget_max: budgetMax ? Number(budgetMax) : null,
        use_llm: true,
      });
      setQuery("");
      setBudgetMin("");
      setBudgetMax("");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "创建失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="composer-box" onSubmit={handleSubmit}>
      <div className="panel-header" style={{ marginBottom: 10 }}>
        <div>
          <div className="section-kicker">NEW RESEARCH BRIEF</div>
          <h2 className="heading-serif">发起新的高客单价理性选品研究</h2>
        </div>
        <span className="tag tag-neutral">自动拆解硬指标 · 识别网红贴牌阵营</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 110px 110px auto", gap: 10, alignItems: "end" }}>
        <div>
          <label className="field-label" htmlFor="new-query-input">
            描述你要买的商品、使用场景与顾虑
          </label>
          <input
            id="new-query-input"
            className="input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="例如：预算 3000-4500，养猫家庭防缠绕扫拖机器人，不要直播间贴牌款…"
          />
        </div>
        <div>
          <label className="field-label" htmlFor="budget-min-input">
            最低预算 (¥)
          </label>
          <input
            id="budget-min-input"
            className="input mono"
            type="number"
            min={0}
            value={budgetMin}
            onChange={(e) => setBudgetMin(e.target.value)}
            placeholder="可选"
          />
        </div>
        <div>
          <label className="field-label" htmlFor="budget-max-input">
            最高预算 (¥)
          </label>
          <input
            id="budget-max-input"
            className="input mono"
            type="number"
            min={0}
            value={budgetMax}
            onChange={(e) => setBudgetMax(e.target.value)}
            placeholder="可选"
          />
        </div>
        <button
          id="btn-create-session"
          type="submit"
          className="btn btn-trust"
          disabled={submitting || !query.trim()}
          style={{ height: 39 }}
        >
          <PlusCircle size={15} />
          <span>{submitting ? "拆解中…" : "拆解并建档"}</span>
        </button>
      </div>

      <div className="quick-chips">
        <span style={{ fontSize: 12, color: "var(--ink-muted)", display: "inline-flex", alignItems: "center", gap: 4 }}>
          <Sparkles size={13} /> 快速填入 3C/大家电模板：
        </span>
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className="quick-chip"
            onClick={() => {
              setQuery(p.query);
              setBudgetMin(p.min);
              setBudgetMax(p.max);
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      {err && (
        <div className="alert-banner alert-noise" style={{ marginTop: 10 }}>
          {err}
        </div>
      )}
    </form>
  );
}
