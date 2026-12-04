"use client";

import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import type { BrandProfile } from "@/lib/types";

interface BrandLandscapeProps {
  brands: BrandProfile[];
}

export function BrandLandscape({ brands }: BrandLandscapeProps) {
  if (!brands.length) return null;

  return (
    <section className="panel panel-pad">
      <div className="panel-header">
        <div>
          <div className="section-kicker">BRAND &amp; SERIES DECONSTRUCTION</div>
          <h2 className="heading-serif">品牌阵营与产品系列去魅图谱</h2>
        </div>
        <span className="tag tag-neutral">区分自研品控实力派 vs 贴牌网红溢价款</span>
      </div>

      <div className="brand-grid">
        {brands.map((brand) => {
          const isWarn = brand.tier === "oem_influencer" || brand.tier === "caution";
          return (
            <article key={brand.id} className="brand-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div>
                  <h3 className="heading-serif" style={{ fontSize: 16 }}>
                    {brand.brand_name}
                  </h3>
                  <div style={{ marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <span className={`tag ${isWarn ? "tag-noise" : "tag-trust"}`}>
                      {isWarn ? <AlertTriangle size={12} /> : <ShieldCheck size={12} />}
                      {brand.tier_label}
                    </span>
                    <span className="tag tag-neutral mono">贴牌/营销风险 {brand.oem_risk_score}/100</span>
                  </div>
                </div>
              </div>

              <div className="meter-track" style={{ marginTop: 10 }}>
                <div
                  className="meter-fill"
                  style={{
                    width: `${brand.oem_risk_score}%`,
                    background:
                      brand.oem_risk_score >= 60
                        ? "var(--noise-fg)"
                        : brand.oem_risk_score >= 30
                          ? "var(--price-fg)"
                          : "var(--trust-fg)",
                  }}
                />
              </div>

              <div className="series-list">
                {brand.key_series.map((s) => (
                  <div key={s.series_name} className="series-row">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 4 }}>
                      <strong>{s.series_name}</strong>
                      <span className={`tag ${s.recommended ? "tag-trust" : "tag-noise"}`}>
                        {s.recommended ? <CheckCircle2 size={11} /> : <AlertTriangle size={11} />}
                        {s.recommended ? "建议优先关注" : "建议谨慎避开"}
                      </span>
                    </div>
                    <div style={{ color: "var(--ink-muted)", fontSize: 12, marginBottom: 3 }}>
                      定位：{s.positioning}
                    </div>
                    <div>
                      <span style={{ color: "var(--trust-fg)", fontWeight: 600 }}>长处：</span>
                      {s.pros}
                    </div>
                    <div>
                      <span style={{ color: "var(--noise-fg)", fontWeight: 600 }}>短板：</span>
                      {s.cons}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ fontSize: 12, color: "var(--ink-secondary)", display: "flex", flexDirection: "column", gap: 4 }}>
                <div>
                  <strong>营销噪音提示：</strong>
                  {brand.marketing_noise_notes}
                </div>
                <div>
                  <strong>售后与质保：</strong>
                  {brand.aftersales_summary}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
