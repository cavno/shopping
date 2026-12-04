"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  FlaskConical,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  ScoreWeights,
  ShoppingSessionDetail,
  ShoppingSessionSummary,
  SkuDetail,
} from "@/lib/types";
import { BrandLandscape } from "@/components/BrandLandscape";
import { ExportReportModal } from "@/components/ExportReportModal";
import { SessionCreator } from "@/components/SessionCreator";
import { SkuDetailPanel } from "@/components/SkuDetailPanel";
import { SkuRankingTable } from "@/components/SkuRankingTable";
import { WeightSliders } from "@/components/WeightSliders";

export default function WorkbenchPage() {
  const [sessions, setSessions] = useState<ShoppingSessionSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sessionDetail, setSessionDetail] = useState<ShoppingSessionDetail | null>(null);
  const [selectedSkuId, setSelectedSkuId] = useState<string | null>(null);
  const [skuDetail, setSkuDetail] = useState<SkuDetail | null>(null);

  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingSku, setLoadingSku] = useState(false);
  const [showBriefDetails, setShowBriefDetails] = useState(true);
  const [reportMarkdown, setReportMarkdown] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSku = useCallback(async (skuId: string) => {
    setSelectedSkuId(skuId);
    setLoadingSku(true);
    try {
      const detail = await api.getSkuDetail(skuId);
      setSkuDetail(detail);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载 SKU 详情失败");
    } finally {
      setLoadingSku(false);
    }
  }, []);

  const loadSessionDetail = useCallback(
    async (id: string, preserveSkuId?: string | null) => {
      setActiveId(id);
      setErrorMsg(null);
      try {
        const detail = await api.getSession(id);
        setSessionDetail(detail);
        const nextSkuId =
          preserveSkuId && detail.skus.some((s) => s.id === preserveSkuId)
            ? preserveSkuId
            : detail.skus[0]?.id ?? null;
        if (nextSkuId) {
          await loadSku(nextSkuId);
        } else {
          setSelectedSkuId(null);
          setSkuDetail(null);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "加载会话失败");
      }
    },
    [loadSku]
  );

  const refreshSessionList = useCallback(
    async (preferId?: string) => {
      setLoadingSessions(true);
      try {
        const list = await api.listSessions();
        setSessions(list);
        const target = preferId || activeId || list[0]?.id || null;
        if (target && list.some((s) => s.id === target)) {
          await loadSessionDetail(target);
        } else if (list[0]) {
          await loadSessionDetail(list[0].id);
        } else {
          setSessionDetail(null);
          setSkuDetail(null);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `无法连接分析后端：${err.message}`
            : "无法连接后端服务，请确认 FastAPI 已在 8000 端口启动。"
        );
      } finally {
        setLoadingSessions(false);
      }
    },
    [activeId, loadSessionDetail]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await api.listSessions();
        if (cancelled) return;
        setSessions(list);
        if (list[0]) {
          const detail = await api.getSession(list[0].id);
          if (cancelled) return;
          setActiveId(list[0].id);
          setSessionDetail(detail);
          if (detail.skus[0]) {
            setSelectedSkuId(detail.skus[0].id);
            const sku = await api.getSkuDetail(detail.skus[0].id);
            if (!cancelled) setSkuDetail(sku);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? `无法连接分析后端：${err.message}`
              : "无法连接后端服务，请确认 FastAPI 已在 8000 端口启动。"
          );
        }
      } finally {
        if (!cancelled) setLoadingSessions(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateSession(payload: {
    user_query: string;
    budget_min: number | null;
    budget_max: number | null;
    use_llm: boolean;
  }) {
    const created = await api.createSession(payload);
    await refreshSessionList(created.id);
  }

  async function handleApplyWeights(next: ScoreWeights) {
    if (!sessionDetail) return;
    const updated = await api.updateWeights(sessionDetail.id, next);
    setSessionDetail(updated);
    if (selectedSkuId) {
      await loadSku(selectedSkuId);
    }
  }

  async function handleExportReport() {
    if (!sessionDetail) return;
    try {
      const md = await api.exportReport(sessionDetail.id);
      setReportMarkdown(md);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "导出失败");
    }
  }

  async function handleDeleteSession(id: string) {
    await api.deleteSession(id);
    await refreshSessionList();
  }

  const totalRaw = sessionDetail?.skus.reduce((s, k) => s + k.score.raw_review_count, 0) ?? 0;
  const totalNoise = sessionDetail?.skus.reduce((s, k) => s + k.score.filtered_noise_count, 0) ?? 0;
  const topSku = sessionDetail?.skus[0] ?? null;

  return (
    <main className="page-shell">
      <div className="workbench-grid">
        {/* Left Sidebar: Shopping Research Sessions */}
        <aside className="session-sidebar">
          <div className="panel panel-pad">
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <div>
                <div className="section-kicker">RESEARCH SESSIONS</div>
                <h2 className="heading-serif" style={{ fontSize: 16 }}>
                  选品档案库
                </h2>
              </div>
              <span className="tag tag-neutral mono">{sessions.length}</span>
            </div>

            {loadingSessions && !sessions.length ? (
              <div style={{ color: "var(--ink-muted)", fontSize: 12.5, padding: "12px 0" }}>
                载入中…
              </div>
            ) : (
              <div className="stack-sm">
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    id={`session-btn-${s.id}`}
                    type="button"
                    className={`session-item ${s.id === activeId ? "active" : ""}`}
                    onClick={() => loadSessionDetail(s.id)}
                  >
                    <div className="session-item-title">{s.title}</div>
                    <div className="session-item-meta">
                      <span className="tag tag-neutral">{s.category_label}</span>
                      <span className="mono">{s.sku_count} SKU</span>
                      {s.filtered_noise_count > 0 && (
                        <span style={{ color: "var(--noise-fg)" }}>
                          滤噪 {s.filtered_noise_count}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--border-hairline)" }}>
              <Link href="/ingest" className="btn btn-secondary" style={{ width: "100%" }}>
                <FlaskConical size={14} />
                <span>导入商品 / 评测去噪</span>
              </Link>
            </div>
          </div>

          <div className="panel panel-pad" style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
            <div className="section-kicker">WHY NO RAW CRAWLER?</div>
            <p style={{ margin: "4px 0 0", lineHeight: 1.6 }}>
              针对淘/京/拼强风控与验证码，本系统采用<strong>联盟比价 API + Chrome 扩展用户态采集追评/回头客/问大家 + 公开评测去噪</strong>混合方案，稳定合规且直击高价值真实反馈。
            </p>
          </div>
        </aside>

        {/* Main Analytical Desk */}
        <div className="stack-lg">
          <SessionCreator onCreate={handleCreateSession} />

          {errorMsg && (
            <div className="alert-banner alert-noise">
              <ShieldAlert size={17} style={{ flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {sessionDetail && (
            <>
              {/* Active Session Header & Brief */}
              <section className="panel panel-pad">
                <div className="panel-header" style={{ alignItems: "flex-start" }}>
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
                      <span className="tag tag-trust">{sessionDetail.category_label}</span>
                      {(sessionDetail.budget_min || sessionDetail.budget_max) && (
                        <span className="tag tag-price mono">
                          预算 ¥{sessionDetail.budget_min?.toLocaleString() ?? "不限"} – ¥
                          {sessionDetail.budget_max?.toLocaleString() ?? "不限"}
                        </span>
                      )}
                      <span className="tag tag-neutral">
                        {sessionDetail.parsed_requirements.llm_powered ? "LLM 深度拆解" : "3C 专家规则库拆解"}
                      </span>
                    </div>
                    <h1 className="heading-serif">{sessionDetail.title}</h1>
                    <p style={{ margin: "6px 0 0", color: "var(--ink-secondary)", fontSize: 13.5 }}>
                      原始需求：{sessionDetail.user_query}
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                    <button
                      id="btn-export-report"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleExportReport}
                    >
                      <FileText size={14} />
                      <span>导出报告</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="删除当前档案"
                      onClick={() => handleDeleteSession(sessionDetail.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* High-Signal Summary Strip */}
                <div className="metric-strip">
                  <div className="metric-cell">
                    <div className="metric-label">去噪首选推荐</div>
                    <div className="metric-value" style={{ fontSize: 16, fontFamily: "var(--font-sans)" }}>
                      {topSku ? `${topSku.brand} ${topSku.model_code}` : "待采集 SKU"}
                    </div>
                    <div className="metric-sub">
                      {topSku
                        ? `综合真实分 ${topSku.score.composite_score.toFixed(1)} · 含真率 ${topSku.score.authenticity_score.toFixed(0)}`
                        : "点击左侧「导入商品」添加候选"}
                    </div>
                  </div>
                  <div className="metric-cell">
                    <div className="metric-label">首选跨平台最优到手价</div>
                    <div className="metric-value" style={{ color: "var(--price-fg)" }}>
                      {topSku?.score.best_effective_price != null
                        ? `¥${topSku.score.best_effective_price.toLocaleString()}`
                        : "—"}
                    </div>
                    <div className="metric-sub">
                      {topSku?.score.best_platform
                        ? `${topSku.score.best_platform} · ${topSku.score.best_shop_name ?? ""}`
                        : "暂无多平台报价"}
                    </div>
                  </div>
                  <div className="metric-cell">
                    <div className="metric-label">已洗去营销与水军噪音</div>
                    <div className="metric-value" style={{ color: "var(--noise-fg)" }}>
                      {totalNoise} <span style={{ fontSize: 13, fontWeight: 500 }}>/ {totalRaw} 条</span>
                    </div>
                    <div className="metric-sub">
                      总噪音滤除率 {totalRaw > 0 ? Math.round((totalNoise / totalRaw) * 100) : 0}%（返现/导流/刷评）
                    </div>
                  </div>
                  <div className="metric-cell">
                    <div className="metric-label">对齐候选 SKU / 品牌阵营</div>
                    <div className="metric-value">
                      {sessionDetail.skus.length} / {sessionDetail.brands.length}
                    </div>
                    <div className="metric-sub">同型号自动归并淘/京/拼比价</div>
                  </div>
                </div>

                {/* Collapsible Requirement Breakdown & Anti-Hype Traps */}
                <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--border-hairline)" }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ paddingLeft: 0 }}
                    onClick={() => setShowBriefDetails((v) => !v)}
                  >
                    {showBriefDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    <span>{showBriefDetails ? "收起品类硬指标与反营销避坑清单" : "展开品类硬指标与反营销避坑清单"}</span>
                  </button>

                  {showBriefDetails && (
                    <div className="grid-2" style={{ marginTop: 10 }}>
                      <div style={{ background: "var(--bg-inset)", padding: "12px 14px", borderRadius: "var(--radius-md)" }}>
                        <div style={{ fontWeight: 700, fontSize: 12.5, color: "var(--trust-fg)", marginBottom: 6, display: "flex", alignItems: "center", gap: 5 }}>
                          <ShieldCheck size={14} /> 必须核验的硬指标
                        </div>
                        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "var(--ink-secondary)", lineHeight: 1.7 }}>
                          {sessionDetail.parsed_requirements.must_have_specs.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div style={{ background: "var(--noise-bg)", padding: "12px 14px", borderRadius: "var(--radius-md)" }}>
                        <div style={{ fontWeight: 700, fontSize: 12.5, color: "var(--noise-fg)", marginBottom: 6, display: "flex", alignItems: "center", gap: 5 }}>
                          <ShieldAlert size={14} /> 警惕中国社媒 / 直播间营销坑
                        </div>
                        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "var(--ink-secondary)", lineHeight: 1.7 }}>
                          {sessionDetail.parsed_requirements.marketing_traps.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Dynamic Weight Sliders */}
              {sessionDetail.skus.length > 0 && (
                <WeightSliders
                  key={`${sessionDetail.id}-${JSON.stringify(sessionDetail.weights)}`}
                  weights={sessionDetail.weights}
                  onApply={handleApplyWeights}
                />
              )}

              {/* Cross-Platform SKU Ranking Matrix */}
              <SkuRankingTable
                skus={sessionDetail.skus}
                selectedSkuId={selectedSkuId}
                onSelectSku={(skuId) => loadSku(skuId)}
              />

              {/* Deep Audit Inspector for Selected SKU */}
              <SkuDetailPanel sku={skuDetail} loading={loadingSku} />

              {/* Brand & Series Deconstruction */}
              <BrandLandscape brands={sessionDetail.brands} />
            </>
          )}
        </div>
      </div>

      {reportMarkdown && sessionDetail && (
        <ExportReportModal
          title={sessionDetail.title}
          markdown={reportMarkdown}
          onClose={() => setReportMarkdown(null)}
        />
      )}
    </main>
  );
}
