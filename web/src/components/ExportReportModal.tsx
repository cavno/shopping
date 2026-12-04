"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";

interface ExportReportModalProps {
  title: string;
  markdown: string;
  onClose: () => void;
}

export function ExportReportModal({ title, markdown, onClose }: ExportReportModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleCopy() {
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function handleDownload() {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `清滤选品报告-${title.slice(0, 20)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="overlay-backdrop centered"
      role="dialog"
      aria-modal="true"
      aria-label="导出 Markdown 报告"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" style={{ maxWidth: 780 }}>
        <div className="sheet-head">
          <div>
            <div className="eyebrow" style={{ marginBottom: 2 }}>EXPORT MARKDOWN REPORT</div>
            <h3 className="serif" style={{ fontSize: 17 }}>理性选购报告</h3>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="btn btn-secondary btn-xs" onClick={handleCopy}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? "已复制" : "复制"}</span>
            </button>
            <button type="button" className="btn btn-trust btn-xs" onClick={handleDownload}>
              <Download size={13} />
              <span>下载 .md</span>
            </button>
            <button type="button" className="btn btn-ghost btn-xs" onClick={onClose} aria-label="关闭">
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="sheet-body">
          <pre className="report-pre">{markdown}</pre>
        </div>
      </div>
    </div>
  );
}
