"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, BrandLine, Candidate, Report, Research } from "@/lib/api";
import { AISettingsButton } from "./AISettings";
import { DeleteTopicButton } from "./DeleteTopic";

const CONF: Record<string, string> = { high: "证据充分", medium: "证据一般", low: "证据较弱" };

function steps(r: Research, report: Report | null) {
  const d = r.data || {};
  const brands = (d.brands || []).slice(0, 6).map((b) => b.brand);
  const doneBrands = brands.filter((b) => d.lines?.[b] && !d.lines[b].error).length;
  const analyzed = !!report?.summary;
  return [
    { name: "品类要点与主流品牌", done: !!d.brands },
    { name: `系列、型号与官网核验${brands.length ? `（${doneBrands}/${brands.length}）` : ""}`, done: !!d.selection || (brands.length > 0 && doneBrands === brands.length) },
    { name: "严选候选型号", done: !!d.selection },
    { name: "核对海外英文名", done: !!d.selection?.candidates?.length && d.selection.candidates.every((c) => !!c.en) },
    { name: "插件采集真实评论", done: r.collect_status === "done" },
    { name: "去噪并给出结论", done: analyzed },
  ];
}

function CandidateCard({ c, i }: { c: Candidate; i: number }) {
  return (
    <article className="card cand">
      <div className="cand-head">
        <span className="rank">{i + 1}</span>
        <b>{c.brand} {c.model}</b>
        {c.series && <span className="muted small">{c.series}</span>}
        {c.price_band && <span className="tag">{c.price_band}</span>}
      </div>
      {c.positioning && <div className="muted small">{c.positioning}</div>}
      {c.why && <p className="why">{c.why}</p>}
      {c.watch && c.watch.length > 0 && (
        <div className="small"><span className="muted">要用评论验证：</span>{c.watch.join("；")}</div>
      )}
      {c.en && (
        <div className="small">
          <span className="muted">海外（Amazon/eBay）：</span>
          {c.en.search ? (
            <>
              <b>{c.en.search}</b>
              {c.en.same_hardware === "different" && <span className="warn">（与国内版不同{c.en.differences ? `：${c.en.differences}` : ""}）</span>}
              {c.en.confidence && <span className="muted"> · {CONF[c.en.confidence] || c.en.confidence}</span>}
              {(c.en.evidence || []).map((e, k) => e.url ? <a key={k} href={e.url} target="_blank" rel="noreferrer" className="src">{e.source || `来源${k + 1}`}</a> : null)}
            </>
          ) : <span className="muted">没查到海外在售的同款，不采集英文评论</span>}
        </div>
      )}
    </article>
  );
}

function BrandDetail({ line }: { line: BrandLine }) {
  if (line.error) return <p className="warn">这个品牌调研失败：{line.error}</p>;
  return (
    <div>
      {line.official_site && <p className="small">官网：<a href={line.official_site} target="_blank" rel="noreferrer">{line.official_site}</a></p>}
      {(line.series || []).map((s) => (
        <div key={s.series} className="series">
          <h4>{s.series} <span className="muted">{[s.positioning, s.price_band].filter(Boolean).join(" · ")}</span></h4>
          {s.generations && s.generations.length > 0 && (
            <ul className="small gens">
              {s.generations.map((g, i) => <li key={i}><b>{g.gen}</b>{g.year ? `（${g.year}）` : ""}：{g.changes}</li>)}
            </ul>
          )}
          <table className="models small">
            <thead><tr><th>型号</th><th>年份</th><th>状态</th><th>关键参数</th><th>官网核验</th></tr></thead>
            <tbody>
              {(s.models || []).map((m) => (
                <tr key={m.model}>
                  <td><b>{m.model}</b>{m.aliases?.length ? <div className="muted">同款：{m.aliases.join("、")}</div> : null}</td>
                  <td>{m.year}</td>
                  <td>{m.status}</td>
                  <td>{Object.entries(m.params || {}).map(([k, v]) => `${k} ${v}`).join("；")}</td>
                  <td>
                    {m.verified ? <span className="good">已核对</span> : <span className="warn">未核实</span>}
                    {(m.verify_urls || []).slice(0, 2).map((u, i) => <a key={i} href={u} target="_blank" rel="noreferrer" className="src">来源{i + 1}</a>)}
                    {m.conflicts?.map((c, i) => <div key={i} className="warn">宣传“{c.claim}”，官方“{c.official}”</div>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {line.notes && <p className="small muted">{line.notes}</p>}
    </div>
  );
}

function fmtWait(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`;
}

function RunLog({ r }: { r: Research }) {
  const entries = r.data?.log || [];
  const running = r.status === "running" || r.status === "queued";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  if (!entries.length) return null;
  const last = entries[entries.length - 1];
  const waiting = running ? now - new Date(last.at).getTime() : 0;
  const isErr = (m: string) => /失败|中断|超时：|跳过|不是 JSON/.test(m);
  return (
    <details className="card runlog" open={running || r.status === "failed"}>
      <summary>
        运行日志（{entries.length}）
        {running && <span className="muted small">　最近一步已进行 {fmtWait(waiting)}，联网调研单步常需 3–15 分钟</span>}
      </summary>
      <ol className="log-lines">
        {[...entries].reverse().map((e, i) => (
          <li key={entries.length - i} className={isErr(e.msg) ? "bad" : ""}>
            <span className="muted">{new Date(e.at).toLocaleTimeString("zh-CN", { hour12: false })}</span> {e.msg}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function ResearchView({ id }: { id: number }) {
  const [r, setR] = useState<Research | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await api<Research>(`/research/${id}`);
      setR(res);
      if (res.topic_id) {
        try { setReport(await api<Report>(`/topics/${res.topic_id}/report`)); } catch {}
      }
      setError("");
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? "需要访问令牌，请回首页输入。" : (e as Error).message);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const active = r && (r.status === "queued" || r.status === "running" || r.collect_status === "collecting"
    || r.collect_status === "pending" || report?.topic.status === "running");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [active, load]);

  async function resume() {
    await api(`/research/${id}/resume`, { method: "POST" });
    load();
  }
  async function fresh() {
    if (!r || !confirm(`重新调研「${r.category}」？大约需要几十分钟。`)) return;
    const n = await api<Research>("/research", { method: "POST", body: JSON.stringify({ category: r.category, fresh: true }) });
    location.search = `?r=${n.id}`;
  }

  if (error) return <main className="wrap"><p className="error">{error}</p><Link href="/">返回首页</Link></main>;
  if (!r) return <main className="wrap"><p className="muted">读取中…</p></main>;

  const d = r.data || {};
  const sel = d.selection;
  const st = steps(r, report);
  const conclusion = report?.summary?.conclusion;

  return (
    <main className="wrap">
      <div className="row small" style={{ justifyContent: "space-between" }}><Link href="/">← 首页</Link><AISettingsButton /></div>
      <h1>{d.definition?.name || r.category}</h1>
      <div className="muted small">
        {r.status === "done" ? `调研于 ${r.updated_at.slice(0, 10)}` : r.status_detail}
        {r.model ? ` · ${r.model}` : ""}
        {r.status === "failed" && <> · <button className="link" onClick={resume}>继续调研</button></>}
        {r.status === "done" && !!sel?.candidates?.length && sel.candidates.some((c) => !c.en) && (
          <> · <button className="link" onClick={resume}>查海外英文名并采集 Amazon/eBay 评论</button></>
        )}
        {r.status === "done" && <> · <button className="link muted" onClick={fresh}>重新调研</button></>}
        {r.status !== "queued" && r.status !== "running" && (
          <> · <DeleteTopicButton researchId={r.id} name={r.category} onDeleted={() => { location.href = location.pathname; }} label="删除主题" /></>
        )}
      </div>

      <ol className="stepper">
        {st.map((s, i) => {
          const current = !s.done && st.slice(0, i).every((x) => x.done);
          return <li key={i} className={s.done ? "done" : current ? "current" : ""}>{s.name}</li>;
        })}
      </ol>
      <RunLog r={r} />
      {r.status === "failed" && (
        <p className="status failed">{r.status_detail}<br />可以先在 <AISettingsButton label="AI 设置" /> 里点“测试连接”，确认可用后再点“继续调研”。</p>
      )}

      {conclusion && (
        <section className="card conclusion">
          <p>{conclusion}</p>
          <p className="small"><Link href={`/?topic=${r.topic_id}`}>看各候选的真实评论和价格 →</Link></p>
        </section>
      )}

      {sel?.candidates && sel.candidates.length > 0 && (
        <section>
          <h2>候选型号</h2>
          {sel.summary && <p>{sel.summary}</p>}
          {r.collect_status === "pending" && (
            <p className="status running">下一步：打开装了 PurePick 插件的 Chrome 或 Firefox，插件会自动领取这些型号，去京东、天猫、社交媒体{sel.candidates.some((c) => c.en?.search) ? "，以及 Amazon、eBay（英文评论会自动翻译成中文）" : ""}采集评论（遇到验证码或登录会提醒你）。</p>
          )}
          {r.collect_status === "collecting" && <p className="status running">插件正在采集：{r.collect_detail}</p>}
          {r.collect_status === "done" && !conclusion && <p className="status running">评论已采集（{r.collect_detail}），正在去噪分析。</p>}
          {sel.candidates.map((c, i) => <CandidateCard key={c.model + i} c={c} i={i} />)}
          {sel.excluded && sel.excluded.length > 0 && (
            <details className="card">
              <summary>没入选的型号（{sel.excluded.length}）</summary>
              <ul className="small">{sel.excluded.map((x, i) => <li key={i}><b>{x.model}</b>：{x.why}</li>)}</ul>
            </details>
          )}
        </section>
      )}

      {d.definition?.key_params && (
        <details className="card" open={!sel}>
          <summary>这个品类该看什么</summary>
          <table className="models small">
            <thead><tr><th>参数</th><th>为什么重要</th><th>怎么看</th><th>常见话术</th></tr></thead>
            <tbody>
              {d.definition.key_params.map((p) => (
                <tr key={p.param}><td><b>{p.param}</b></td><td>{p.why}</td><td>{p.how_to_read}</td><td>{p.hype}</td></tr>
              ))}
            </tbody>
          </table>
          {d.definition.forms && d.definition.forms.length > 0 && (
            <p className="small">形态：{d.definition.forms.map((f) => `${f.form}（${f.fit}）`).join("；")}</p>
          )}
          {d.definition.long_term_costs && d.definition.long_term_costs.length > 0 && (
            <p className="small">长期成本：{d.definition.long_term_costs.join("；")}</p>
          )}
        </details>
      )}

      {d.brands && d.brands.length > 0 && (
        <details className="card" open={!sel}>
          <summary>主流品牌（{d.brands.length}）</summary>
          {d.brands.map((b) => (
            <div key={b.brand} className="brand">
              <div><b>{b.brand}</b> <span className="tag">{b.position}</span> <span className="muted small">{CONF[b.confidence || ""] || ""}</span></div>
              <div className="small">{b.strengths}{b.weaknesses ? `；短板：${b.weaknesses}` : ""}</div>
              <div className="small muted">
                {(b.evidence || []).map((e, i) => (
                  <a key={i} href={e.url} target="_blank" rel="noreferrer" className="src" title={e.quote}>{e.source || `来源${i + 1}`}</a>
                ))}
              </div>
              {d.lines?.[b.brand] && (
                <details className="sub">
                  <summary className="small">系列、型号与代际</summary>
                  <BrandDetail line={d.lines[b.brand]} />
                </details>
              )}
            </div>
          ))}
        </details>
      )}

      {d.marketing_sources && d.marketing_sources.length > 0 && (
        <details className="card watch">
          <summary>调研中发现的营销来源</summary>
          <ul className="small">{d.marketing_sources.map((m, i) => <li key={i}><b>{m.source}</b>：{m.pattern}</li>)}</ul>
        </details>
      )}
    </main>
  );
}
