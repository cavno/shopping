"use client";

import { useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";

interface ExportReportModalProps {
  title: string;
  markdown: string;
  onClose: () => void;
}

export function ExportReportModal({ title, markdown, onClose }: ExportReportModalProps) {
  const [copied, setCopied] = useState(false);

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
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="选购决策报告">
      <div className="modal-card">
        <div className="modal-head">
          <div>
            <div className="section-kicker">EXPORT DECISION DOSSIER</div>
            <h3 className="heading-serif">Markdown 理性选购报告</h3>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? "已复制" : "复制全文"}</span>
            </button>
            <button type="button" className="btn btn-trust btn-sm" onClick={handleDownload}>
              <Download size={14} />
              <span>下载 .md</span>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="modal-body">
          <pre className="report-pre">{markdown}</pre>
        </div>
      </div>
    </div>
  );
}
