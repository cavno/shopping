"use client";

import { useEffect, useState } from "react";
import { api, Item, LABEL_NAMES, NOISE_NAMES, SITE_NAMES } from "@/lib/api";

export type EvidenceQuery = {
  title: string;
  ids?: string[];
  productKey?: string;
  label?: string;
  social?: boolean;
};

export function Evidence({ topicId, query, onClose }: { topicId: number; query: EvidenceQuery; onClose: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(50);

  useEffect(() => {
    const p = new URLSearchParams({ limit: String(limit) });
    if (query.ids) p.set("ids", query.ids.join(","));
    if (query.productKey) p.set("product_key", query.productKey);
    if (query.label) p.set("label", query.label);
    if (query.social) p.set("social", "true");
    api<{ total: number; items: Item[] }>(`/topics/${topicId}/items?${p}`).then((r) => {
      setItems(r.items);
      setTotal(r.total);
    });
  }, [topicId, query, limit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h3>{query.title}</h3>
          <button className="link" onClick={onClose}>关闭</button>
        </div>
        {items === null && <p className="muted">读取中…</p>}
        {items?.length === 0 && <p className="muted">没有内容。</p>}
        {items?.map((it) => (
          <div key={it.id} className={`item ${it.label}`}>
            <div className="item-meta">
              <span className={`chip ${it.label}`}>
                {LABEL_NAMES[it.label] || it.label}
                {it.label === "noise" && NOISE_NAMES[it.noise_type] ? `·${NOISE_NAMES[it.noise_type]}` : ""}
                {it.by_user ? "（你标的）" : ""}
              </span>
              <span>{SITE_NAMES[it.site] || it.site}</span>
              {it.user && <span>{it.user}</span>}
              {it.date && <span>{it.date.slice(0, 10)}</span>}
              {it.likes ? <span>赞 {it.likes}</span> : null}
              {it.sku && <span>{it.sku}</span>}
            </div>
            <p className="item-text">{it.content}</p>
            {it.append_content && (
              <p className="item-append"><b>追评{it.append_days ? `（${it.append_days} 天后）` : ""}：</b>{it.append_content}</p>
            )}
            {it.original_content && (
              <details className="small">
                <summary className="muted">AI 翻译，看英文原文</summary>
                <p className="item-text" lang="en">{it.original_content}</p>
                {it.original_append && <p className="item-append" lang="en">{it.original_append}</p>}
              </details>
            )}
            {it.reason && !it.by_user && <p className="item-reason">判断理由：{it.reason}</p>}
            {it.page_url && <a className="small" href={it.page_url} target="_blank" rel="noreferrer">来源页面</a>}
          </div>
        ))}
        {items && total > items.length && (
          <button className="link" onClick={() => setLimit(limit + 50)}>再看 50 条（共 {total} 条）</button>
        )}
      </aside>
    </div>
  );
}
