"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";

type Preview = { names: string[]; research: number; topics: number; items: number; products: number; prices: number; running: string };

/** Delete a topic: either an AI 严选 run (researchId) or a manually collected topic (topicId).
 *  The dialog shows exactly what will be removed and is the second confirmation. */
export function DeleteTopicButton({ researchId, topicId, name, onDeleted, className = "link danger", label = "删除" }: {
  researchId?: number; topicId?: number; name: string; onDeleted: () => void; className?: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
      >{label}</button>
      {open && createPortal(
        <DeleteDialog researchId={researchId} topicId={topicId} name={name}
          onClose={() => setOpen(false)} onDeleted={() => { setOpen(false); onDeleted(); }} />,
        document.body,
      )}
    </>
  );
}

function DeleteDialog({ researchId, topicId, name, onClose, onDeleted }: {
  researchId?: number; topicId?: number; name: string; onClose: () => void; onDeleted: () => void;
}) {
  const base = researchId !== undefined ? `/research/${researchId}` : `/topics/${topicId}`;
  const [pv, setPv] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Preview>(`${base}/delete-preview`).then(setPv).catch((e) => setError((e as Error).message));
  }, [base]);

  async function confirmDelete() {
    setBusy(true);
    setError("");
    try {
      await api(base, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const names = pv?.names.length ? pv.names : [name];
  return (
    <div className="modal-backdrop" onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (!busy) onClose(); }}>
      <div className="modal narrow" role="dialog" aria-label="删除主题" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
        <div className="modal-head"><h2>删除主题「{names.join("、")}」</h2></div>
        {!pv && !error && <p className="muted">正在统计要删除的数据…</p>}
        {pv && (
          <>
            <p>将从服务器上彻底删除以下数据，删除后无法恢复：</p>
            <ul className="small">
              {pv.research > 0 && <li>AI 严选调研 {pv.research} 次（品牌、型号、候选结论和运行日志）</li>}
              <li>采集的评论和帖子 {pv.items} 条，以及每条的去噪判断</li>
              <li>商品 {pv.products} 个及各商品的口碑总结{pv.prices > 0 ? `，价格记录 ${pv.prices} 条` : ""}</li>
              {pv.topics > 0 && <li>选购结论</li>}
            </ul>
            <p className="small muted">浏览器插件下次联网时会一并清掉本机缓存的这些采集内容，并停止该主题的采集任务。</p>
            {pv.running && <p className="status failed">{pv.running}</p>}
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="danger" onClick={confirmDelete}
            disabled={busy || !pv || !!pv.running}>
            {busy ? "正在删除…" : "永久删除"}
          </button>
        </div>
      </div>
    </div>
  );
}
