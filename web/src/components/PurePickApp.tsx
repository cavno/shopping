"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, FileText, Settings, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api";
import type {
  ScoreWeights,
  ShoppingSessionDetail,
  ShoppingSessionSummary,
  SkuDetail,
} from "@/lib/types";
import { AddDataModal } from "./AddDataModal";
import { DecisionReport } from "./DecisionReport";
import { ExportReportModal } from "./ExportReportModal";
import { HomeLanding } from "./HomeLanding";
import { SkuAuditDrawer } from "./SkuAuditDrawer";
import { ToolsSettingsDrawer } from "./ToolsSettingsDrawer";
import { WeightsModal } from "./WeightsModal";

interface PurePickAppProps {
  initialToolsTab?: "llm" | "providers" | "sandbox" | "extension" | null;
}

export function PurePickApp({ initialToolsTab = null }: PurePickAppProps) {
  const [healthy, setHealthy] = useState<boolean | null>(null);
  const [sessions, setSessions] = useState<ShoppingSessionSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  // Active report view (null = Minimalist Home Landing!)
  const [activeSession, setActiveSession] = useState<ShoppingSessionDetail | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);

  // Progressive-disclosure overlays
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditTab, setAuditTab] = useState<"evidence" | "curve" | "price">("evidence");
  const [auditSku, setAuditSku] = useState<SkuDetail | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [addDataOpen, setAddDataOpen] = useState(false);
  const [weightsOpen, setWeightsOpen] = useState(false);
  const [toolsTab, setToolsTab] = useState<"llm" | "providers" | "sandbox" | "extension" | null>(
    initialToolsTab
  );
  const [reportMarkdown, setReportMarkdown] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [, list] = await Promise.all([api.health(), api.listSessions()]);
        if (cancelled) return;
        setHealthy(true);
        setSessions(list);
      } catch (err) {
        if (!cancelled) {
          setHealthy(false);
          setErrorMsg(err instanceof Error ? err.message : "无法连接分析引擎");
        }
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshList = useCallback(async () => {
    const list = await api.listSessions();
    setSessions(list);
  }, []);

  const openSession = useCallback(async (id: string) => {
    setLoadingSession(true);
    setErrorMsg(null);
    try {
      const detail = await api.getSession(id);
      setActiveSession(detail);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载选品报告失败");
    } finally {
      setLoadingSession(false);
    }
  }, []);

  async function handleCreateSession(payload: {
    user_query: string;
    budget_min: number | null;
    budget_max: number | null;
    use_llm: boolean;
  }) {
    const created = await api.createSession(payload);
    setActiveSession(created);
    await refreshList();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleUpdateWeights(next: ScoreWeights) {
    if (!activeSession) return;
    setErrorMsg(null);
    try {
      const updated = await api.updateWeights(activeSession.id, next);
      setActiveSession(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "更新权重失败（如已启用写保护请在设置中填写访问令牌）");
    }
  }

  async function handleInspectSku(skuId: string, tab: "evidence" | "curve" | "price" = "evidence") {
    setAuditTab(tab);
    setAuditOpen(true);
    setLoadingAudit(true);
    setAuditSku(null);
    try {
      const detail = await api.getSkuDetail(skuId);
      setAuditSku(detail);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载证据链失败");
      setAuditOpen(false);
    } finally {
      setLoadingAudit(false);
    }
  }

  async function handleExport() {
    if (!activeSession) return;
    try {
      const md = await api.exportReport(activeSession.id);
      setReportMarkdown(md);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "导出失败");
    }
  }

  async function handleDeleteSession(id: string) {
    setErrorMsg(null);
    try {
      await api.deleteSession(id);
      setActiveSession(null);
      await refreshList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "删除失败（请检查访问令牌）");
    }
  }

  return (
    <main className="editorial-shell">
      {/* Whisper-light single in-page strip (zero double-navbar clutter!) */}
      <div className="app-strip">
        <div className="app-strip-left">
          {activeSession ? (
            <button
              id="btn-back-home"
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ paddingLeft: 4 }}
              onClick={() => setActiveSession(null)}
            >
              <ArrowLeft size={15} />
              <span>返回全部选品</span>
            </button>
          ) : (
            <button
              type="button"
              className="brand-mark"
              onClick={() => setActiveSession(null)}
            >
              <span className="brand-seal-sm" aria-hidden="true">滤</span>
              <span>清滤选品 PurePick</span>
            </button>
          )}
        </div>

        <div className="app-strip-right">
          {activeSession && (
            <button
              id="btn-export-report"
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleExport}
            >
              <FileText size={14} />
              <span>导出报告</span>
            </button>
          )}

          <button
            id="btn-open-settings"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setToolsTab("llm")}
            title="大模型、写保护令牌、联盟 API、去噪测试沙盒与 Chrome 扩展"
          >
            <span
              className={`engine-dot ${healthy === true ? "ok" : healthy === false ? "err" : ""}`}
              aria-hidden="true"
            />
            <Settings size={14} />
            <span>设置与工具</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="banner banner-noise" style={{ marginBottom: 18 }}>
          <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {loadingSession ? (
        <div style={{ padding: "48px 0", textAlign: "center", color: "var(--ink-muted)" }}>
          正在整理去噪结论与跨平台比价…
        </div>
      ) : activeSession ? (
        <DecisionReport
          session={activeSession}
          onUpdateWeights={handleUpdateWeights}
          onOpenWeightsModal={() => setWeightsOpen(true)}
          onOpenAddData={() => setAddDataOpen(true)}
          onInspectSku={handleInspectSku}
          onDeleteSession={handleDeleteSession}
        />
      ) : (
        <HomeLanding
          sessions={sessions}
          loading={loadingList}
          onSelectSession={openSession}
          onCreateSession={handleCreateSession}
        />
      )}

      {/* Progressive Disclosure Drawers & Modals */}
      {auditOpen && (
        <SkuAuditDrawer
          key={`${auditSku?.id ?? "loading"}-${auditTab}`}
          sku={auditSku}
          loading={loadingAudit}
          initialTab={auditTab}
          onClose={() => setAuditOpen(false)}
        />
      )}

      {addDataOpen && activeSession && (
        <AddDataModal
          sessionId={activeSession.id}
          sessionTitle={activeSession.title}
          onImported={async () => {
            await openSession(activeSession.id);
            await refreshList();
          }}
          onClose={() => setAddDataOpen(false)}
        />
      )}

      {weightsOpen && activeSession && (
        <WeightsModal
          weights={activeSession.weights}
          onApply={handleUpdateWeights}
          onClose={() => setWeightsOpen(false)}
        />
      )}

      {toolsTab && (
        <ToolsSettingsDrawer
          key={toolsTab}
          initialTab={toolsTab}
          onClose={() => setToolsTab(null)}
        />
      )}

      {reportMarkdown && activeSession && (
        <ExportReportModal
          title={activeSession.title}
          markdown={reportMarkdown}
          onClose={() => setReportMarkdown(null)}
        />
      )}
    </main>
  );
}
