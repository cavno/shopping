"use client";

import { useState } from "react";
import { RotateCcw, X } from "lucide-react";
import type { ScoreWeights } from "@/lib/types";

interface WeightsModalProps {
  weights: ScoreWeights;
  onApply: (next: ScoreWeights) => Promise<void>;
  onClose: () => void;
}

const FIELDS: { key: keyof ScoreWeights; label: string; hint: string }[] = [
  { key: "long_term_satisfaction", label: "长周期真实满意度", hint: "30/90/180天追评加权主导" },
  { key: "authenticity", label: "口碑含真率", hint: "过滤水军、返现与带货软广后的干净度" },
  { key: "repeat_loyalty", label: "回头客与问大家", hint: "老客复购与已购用户实答推荐率" },
  { key: "defect_safety", label: "品控与通病安全", hint: "分离快递偶发，严扣硬件故障与设计缺陷" },
  { key: "value_for_price", label: "跨平台真实性价比", hint: "最优到手价 + 质保与渠道可靠度" },
];

export function WeightsModal({ weights, onApply, onClose }: WeightsModalProps) {
  const [draft, setDraft] = useState<ScoreWeights>(weights);
  const [saving, setSaving] = useState(false);

  const total =
    draft.long_term_satisfaction +
    draft.authenticity +
    draft.repeat_loyalty +
    draft.defect_safety +
    draft.value_for_price;

  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 20);

  async function handleSave() {
    setSaving(true);
    try {
      await onApply(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="overlay-backdrop centered"
      role="dialog"
      aria-modal="true"
      aria-label="自定义评估权重"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" style={{ maxWidth: 480 }}>
        <div className="sheet-head">
          <div>
            <div className="eyebrow" style={{ marginBottom: 2 }}>CUSTOM WEIGHTS · 摒弃可刷的近30天销量</div>
            <h2 className="serif" style={{ fontSize: 17 }}>微调 5 项评估权重</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body stack-md">
          {FIELDS.map((f) => (
            <div key={f.key} className="weight-row">
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <strong>{f.label}</strong>
                <span className="mono" style={{ color: "var(--trust-fg)", fontWeight: 700 }}>
                  {pct(draft[f.key])}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                step={5}
                value={Math.round(draft[f.key] * 100)}
                onChange={(e) => setDraft((prev) => ({ ...prev, [f.key]: Number(e.target.value) / 100 }))}
              />
              <span style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>{f.hint}</span>
            </div>
          ))}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 6 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              取消
            </button>
            <button type="button" className="btn btn-trust btn-sm" disabled={saving} onClick={handleSave}>
              <RotateCcw size={13} />
              <span>{saving ? "重算中…" : "应用并重排"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
