"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import type { ScoreWeights } from "@/lib/types";

interface WeightSlidersProps {
  weights: ScoreWeights;
  onApply: (next: ScoreWeights) => Promise<void>;
}

const WEIGHT_FIELDS: { key: keyof ScoreWeights; label: string; hint: string }[] = [
  { key: "long_term_satisfaction", label: "长周期真实满意度", hint: "30/90/180天追评主导" },
  { key: "authenticity", label: "口碑含真率", hint: "过滤水军/软广/返现占比" },
  { key: "repeat_loyalty", label: "回头客与问大家", hint: "老客复购与已购实答" },
  { key: "defect_safety", label: "品控与通病安全", hint: "排除快递偶发，聚焦硬伤" },
  { key: "value_for_price", label: "跨平台真实性价比", hint: "到手价 + 质保与渠道可靠度" },
];

const PRESET_PROFILES: { label: string; w: ScoreWeights }[] = [
  {
    label: "均衡理性",
    w: { long_term_satisfaction: 0.30, authenticity: 0.20, repeat_loyalty: 0.15, defect_safety: 0.20, value_for_price: 0.15 },
  },
  {
    label: "耐用避坑优先",
    w: { long_term_satisfaction: 0.35, authenticity: 0.20, repeat_loyalty: 0.15, defect_safety: 0.25, value_for_price: 0.05 },
  },
  {
    label: "到手低价优先",
    w: { long_term_satisfaction: 0.22, authenticity: 0.18, repeat_loyalty: 0.10, defect_safety: 0.18, value_for_price: 0.32 },
  },
];

export function WeightSliders({ weights, onApply }: WeightSlidersProps) {
  const [draft, setDraft] = useState<ScoreWeights>(weights);
  const [saving, setSaving] = useState(false);

  const total =
    draft.long_term_satisfaction +
    draft.authenticity +
    draft.repeat_loyalty +
    draft.defect_safety +
    draft.value_for_price;

  function pct(val: number) {
    return total > 0 ? Math.round((val / total) * 100) : 20;
  }

  async function commit(next: ScoreWeights) {
    setSaving(true);
    try {
      await onApply(next);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel panel-pad">
      <div className="panel-header" style={{ marginBottom: 12 }}>
        <div>
          <div className="section-kicker">CUSTOM SCORING FORMULA · 摒弃可刷的近30天销量</div>
          <h3 className="heading-serif">动态调整你的选购权重（拖动后实时重排候选榜单）</h3>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {PRESET_PROFILES.map((p) => (
            <button
              key={p.label}
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={saving}
              onClick={() => {
                setDraft(p.w);
                commit(p.w);
              }}
            >
              {p.label}
            </button>
          ))}
          <button
            id="btn-apply-weights"
            type="button"
            className="btn btn-primary btn-sm"
            disabled={saving}
            onClick={() => commit(draft)}
          >
            <RotateCcw size={13} />
            <span>{saving ? "重算中…" : "应用并重排"}</span>
          </button>
        </div>
      </div>

      <div className="weight-grid">
        {WEIGHT_FIELDS.map((f) => (
          <div key={f.key} className="weight-item">
            <label htmlFor={`weight-${f.key}`}>
              <span>{f.label}</span>
              <span className="mono" style={{ color: "var(--trust-fg)" }}>
                {pct(draft[f.key])}%
              </span>
            </label>
            <input
              id={`weight-${f.key}`}
              type="range"
              min={0}
              max={60}
              step={5}
              value={Math.round(draft[f.key] * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                setDraft((prev) => ({ ...prev, [f.key]: v }));
              }}
            />
            <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>{f.hint}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
