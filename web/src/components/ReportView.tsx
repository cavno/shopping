"use client";

import Link from "next/link";
import { DeleteTopicButton } from "./DeleteTopic";
import { useCallback, useEffect, useState } from "react";
import { api, NOISE_NAMES, Point, Product, Report } from "@/lib/api";
import { Evidence, EvidenceQuery } from "./Evidence";

function pct(n: number, d: number) {
  return d ? `${Math.round((n / d) * 100)}%` : "-";
}

function Points({ title, points, tone, onCite }: { title: string; points?: Point[]; tone?: string; onCite: (q: EvidenceQuery) => void }) {
  if (!points?.length) return null;
  return (
    <div className={`points ${tone || ""}`}>
      <h4>{title}</h4>
      <ul>
        {points.map((p, i) => (
          <li key={i}>
            {p.point}
            {p.ids && p.ids.length > 0 && (
              <button className="cite" onClick={() => onCite({ title: p.point, ids: p.ids })}>
                原文 {p.ids.length}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProductCard({ p, rank, why, onCite }: { p: Product; rank?: number; why?: string; onCite: (q: EvidenceQuery) => void }) {
  const s = p.summary || {};
  const thin = p.useful < 3;
  return (
    <article className="card product">
      <div className="product-head">
        <div>
          {rank !== undefined && <span className="rank">#{rank + 1}</span>}
          <a href={p.url || undefined} target="_blank" rel="noreferrer" className="product-title">{p.title || p.key}</a>
          <div className="muted small">
            {p.site_name}
            {p.shop ? ` · ${p.shop}` : ""}
            {!p.price_info && p.price ? ` · 搜索页价格 ${p.currency === "USD" ? "$" : "¥"}${p.price}` : ""}
          </div>
          {p.price_info && (
            <div className="price small">
              <b>¥{p.price_info.final}</b>
              <span className="muted">
                {p.price_info.final_label ? ` ${p.price_info.final_label}` : ""}
                {p.price_info.listed ? `，标价 ¥${p.price_info.listed}` : ""}
                {p.price_info.spec ? `，${p.price_info.spec}` : ""}
                {`（${p.price_info.day.slice(5)} 你看到的价格`}
                {p.price_info.count > 1 ? `；记录 ${p.price_info.count} 天，最低 ¥${p.price_info.min}，最高 ¥${p.price_info.max}` : ""}
                {"）"}
              </span>
            </div>
          )}
        </div>
        <div className="metrics">
          <div><b>{p.useful}</b><span>真实有用</span></div>
          <div><b>{p.noise_ratio === null ? "-" : `${Math.round(p.noise_ratio * 100)}%`}</b><span>噪音占比</span></div>
          <div><b>{p.followups}</b><span>追评</span></div>
        </div>
      </div>
      {why && <p className="why">{why}</p>}
      {s.verdict && <p className={`verdict ${thin ? "weak" : ""}`}>{s.verdict}</p>}
      <div className="points-grid">
        <Points title="优点" points={s.pros} tone="good" onCite={onCite} />
        <Points title="缺点和问题" points={s.cons} tone="bad" onCite={onCite} />
        <Points title="用了一段时间后" points={s.long_term} onCite={onCite} />
        <Points title="安装" points={s.install} onCite={onCite} />
      </div>
      <div className="row small">
        <button className="link" onClick={() => onCite({ title: `${p.title}：真实有用的评论`, productKey: p.key, label: "useful" })}>
          看全部真实评论（{p.useful}）
        </button>
        <button className="link muted" onClick={() => onCite({ title: `${p.title}：被过滤的营销噪音`, productKey: p.key, label: "noise" })}>
          看被过滤的噪音（{p.noise}）
        </button>
      </div>
    </article>
  );
}

export function ReportView({ topicId }: { topicId: number }) {
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState<EvidenceQuery | null>(null);

  const load = useCallback(async () => {
    try {
      setRep(await api<Report>(`/topics/${topicId}/report`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [topicId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (rep?.topic.status !== "running") return;
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [rep?.topic.status, load]);

  async function reanalyze(rejudge: boolean) {
    await api(`/topics/${topicId}/analyze?rejudge=${rejudge}`, { method: "POST" });
    load();
  }

  if (error) return <main className="wrap"><p className="error">{error}</p><Link href="/">返回</Link></main>;
  if (!rep) return <main className="wrap"><p className="muted">读取中…</p></main>;

  const c = rep.counts;
  const sum = rep.summary || {};
  const byKey = Object.fromEntries(rep.products.map((p) => [p.key, p]));
  const ranked = (sum.ranking || []).filter((r) => byKey[r.product_key] && byKey[r.product_key].useful >= 3);
  const rankedKeys = new Set(ranked.map((r) => r.product_key));
  const others = rep.products.filter((p) => !rankedKeys.has(p.key) && p.useful > 0);
  const empty = rep.products.filter((p) => !rankedKeys.has(p.key) && p.useful === 0);
  const nt = c.noise_types || {};

  return (
    <main className="wrap">
      <nav className="row" style={{ justifyContent: "space-between" }}>
        <Link href="/">← 全部主题</Link>
        {rep.topic.status !== "running" && (
          <DeleteTopicButton topicId={rep.topic.id} name={rep.topic.name} label="删除主题"
            onDeleted={() => { location.href = location.pathname; }} />
        )}
      </nav>
      <header className="page-head">
        <h1>{rep.topic.name}</h1>
        <p className="funnel">
          共 <b>{c.total}</b> 条内容，过滤掉营销噪音 <b>{c.noise}</b> 条
          （{Object.entries(nt).filter(([k]) => NOISE_NAMES[k]).map(([k, n]) => `${NOISE_NAMES[k]} ${n}`).join("，")}），
          无关或信息量低 <b>{c.irrelevant + c.thin}</b> 条，剩下真实有用 <b className="good">{c.useful}</b> 条（{pct(c.useful, c.total)}）。
          {c.pending > 0 && <> 还有 {c.pending} 条待判断。</>}
        </p>
        {rep.topic.status === "running" && <div className="status running">分析中：{rep.topic.status_detail}</div>}
        {rep.topic.status === "failed" && <div className="status failed">{rep.topic.status_detail}</div>}
        {rep.topic.status !== "running" && (
          <div className="row small">
            <button className="link" onClick={() => reanalyze(false)}>判断新内容并更新结论</button>
            <button className="link muted" onClick={() => reanalyze(true)}>全部重新判断</button>
          </div>
        )}
      </header>

      {sum.conclusion && (
        <section className="card conclusion">
          <h2>结论</h2>
          <p>{sum.conclusion}</p>
        </section>
      )}

      {rep.products.length > 0 && (
        <section>
          <h2>候选商品</h2>
          {ranked.map((r, i) => (
            <ProductCard key={r.product_key} p={byKey[r.product_key]} rank={i} why={r.why} onCite={setQuery} />
          ))}
          {others.length > 0 && ranked.length > 0 && <h3 className="muted">证据不足、未排名的商品</h3>}
          {others.map((p) => <ProductCard key={p.key} p={p} onCite={setQuery} />)}
          {empty.length > 0 && (
            <p className="small muted">
              没有找到真实有用评论的商品：
              {empty.map((p, i) => (
                <span key={p.key}>
                  {i > 0 && "、"}
                  <button className="link muted" onClick={() => setQuery({ title: `${p.title}：被过滤的内容`, productKey: p.key })}>
                    {p.title.slice(0, 24)}（{p.total} 条，噪音 {p.noise}）
                  </button>
                </span>
              ))}
            </p>
          )}
        </section>
      )}

      {(sum.common_issues?.length || sum.buying_tips?.length) ? (
        <section className="card">
          <h2>真实用户的经验</h2>
          <div className="points-grid">
            <Points title="这个品类普遍要注意的问题" points={sum.common_issues} tone="bad" onCite={setQuery} />
            <Points title="选购和安装建议" points={sum.buying_tips} tone="good" onCite={setQuery} />
          </div>
          <button className="link small" onClick={() => setQuery({ title: "社交媒体上的真实内容", social: true, label: "useful" })}>
            看社交媒体上的全部真实内容
          </button>
        </section>
      ) : null}

      {(sum.marketing_watch || rep.noise.噪音最多的账号.length > 0) && (
        <section className="card watch">
          <h2>营销提醒</h2>
          {sum.marketing_watch && <p>{sum.marketing_watch}</p>}
          {rep.noise.噪音最多的账号.length > 0 && (
            <p className="small muted">
              发营销内容最多的账号：{rep.noise.噪音最多的账号.map((a) => `${a.账号}（${a.条数}）`).join("、")}
            </p>
          )}
          <button className="link small" onClick={() => setQuery({ title: "全部被过滤的营销噪音", label: "noise" })}>
            看全部被过滤的噪音
          </button>
        </section>
      )}

      {query && <Evidence topicId={topicId} query={query} onClose={() => setQuery(null)} />}
    </main>
  );
}
