"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, getToken, setToken, TopicRow } from "@/lib/api";

export function Home() {
  const [topics, setTopics] = useState<TopicRow[] | null>(null);
  const [error, setError] = useState("");
  const [needToken, setNeedToken] = useState(false);
  const [token, setTok] = useState("");
  const [busy, setBusy] = useState("");
  const [llm, setLlm] = useState<{ llm_configured: boolean; llm_model: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setTopics(await api<TopicRow[]>("/topics"));
      setLlm(await api("/config"));
      setNeedToken(false);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setNeedToken(true);
      else setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    setTok(getToken());
    load();
  }, [load]);

  useEffect(() => {
    if (!topics?.some((t) => t.status === "running")) return;
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [topics, load]);

  async function upload(file: File) {
    setBusy("正在上传…");
    try {
      const data = JSON.parse(await file.text());
      const res = await api<{ imported: Record<string, { added: number; updated: number }> }>("/topics/import", {
        method: "POST",
        body: JSON.stringify(data),
      });
      const parts = Object.entries(res.imported).map(([n, r]) => `「${n}」新增 ${r.added} 条，更新 ${r.updated} 条`);
      setBusy(`${parts.join("；")}。已开始分析，大约需要几分钟。`);
      load();
    } catch (e) {
      setBusy("");
      setError(e instanceof SyntaxError ? "文件不是有效的 JSON" : (e as Error).message);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(t: TopicRow) {
    if (!confirm(`删除「${t.name}」及其全部数据？`)) return;
    await api(`/topics/${t.id}`, { method: "DELETE" });
    load();
  }

  return (
    <main className="wrap">
      <header className="page-head">
        <h1>PurePick 去噪选购</h1>
        <p className="muted">把刷单、软广和官方营销过滤掉，只看真实用户怎么说。</p>
      </header>

      {needToken && (
        <section className="card">
          <h2>需要访问令牌</h2>
          <div className="row">
            <input value={token} onChange={(e) => setTok(e.target.value)} placeholder="PUREPICK_ACCESS_TOKEN" type="password" />
            <button onClick={() => { setToken(token); load(); }}>确定</button>
          </div>
        </section>
      )}

      {!needToken && (
        <>
          <section className="card">
            <h2>导入采集数据</h2>
            <ol className="steps">
              <li>用 Chrome 扩展“自动采集”收集一个品类的评论和社媒内容（标注可选，你标过的会优先采用）。</li>
              <li>在扩展的标注页点“上传到 PurePick”，或者点“导出”后在这里上传文件。</li>
              <li>网站会逐条判断真伪，并按商品汇总结论。</li>
            </ol>
            <div className="row">
              <button onClick={() => fileRef.current?.click()}>上传导出文件</button>
              <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              {llm && !llm.llm_configured && <span className="warn">服务器还没配置大模型 Key，导入后无法分析。</span>}
            </div>
            {busy && <p className="muted">{busy}</p>}
          </section>

          {error && <p className="error">{error}</p>}

          <section>
            <h2>选购主题</h2>
            {topics === null && <p className="muted">读取中…</p>}
            {topics?.length === 0 && <p className="muted">还没有数据。</p>}
            <div className="topic-list">
              {topics?.map((t) => (
                <div key={t.id} className="card topic">
                  <Link href={`/?topic=${t.id}`} className="topic-name">{t.name}</Link>
                  <div className="muted small">
                    {t.total} 条内容 · {t.products} 个商品 · 真实有用 {t.useful} 条 · 营销噪音 {t.noise} 条
                  </div>
                  {t.status === "running" && <div className="status running">分析中：{t.status_detail}</div>}
                  {t.status === "failed" && <div className="status failed">{t.status_detail}</div>}
                  <button className="link danger small" onClick={() => remove(t)}>删除</button>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
