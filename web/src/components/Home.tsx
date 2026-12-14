"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, getToken, Research, ResearchRow, setToken, TopicRow } from "@/lib/api";
import { AISettingsButton } from "./AISettings";
import { DeleteTopicButton } from "./DeleteTopic";

const STATUS: Record<string, string> = { queued: "排队中", running: "调研中", done: "已完成", failed: "中断" };
const COLLECT: Record<string, string> = { none: "", pending: "等待采集评论", collecting: "正在采集评论", done: "评论已采集" };

export function Home() {
  const router = useRouter();
  const [rows, setRows] = useState<ResearchRow[] | null>(null);
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [category, setCategory] = useState("");
  const [error, setError] = useState("");
  const [needToken, setNeedToken] = useState(false);
  const [token, setTok] = useState("");
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<{ llm_configured: boolean; llm_model: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [r, t, c] = await Promise.all([
        api<ResearchRow[]>("/research"),
        api<TopicRow[]>("/topics"),
        api<{ llm_configured: boolean; llm_model: string }>("/config"),
      ]);
      setRows(r);
      setTopics(t);
      setAi(c);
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

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!category.trim()) return;
    setBusy(true);
    try {
      const r = await api<Research>("/research", { method: "POST", body: JSON.stringify({ category }) });
      router.push(`/?r=${r.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function upload(file: File) {
    try {
      const data = JSON.parse(await file.text());
      await api("/topics/import", { method: "POST", body: JSON.stringify(data) });
      load();
    } catch (e) {
      setError(e instanceof SyntaxError ? "文件不是有效的 JSON" : (e as Error).message);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  // topics that came from 严选 are shown through their research; the rest are older manual collections
  const linked = new Set((rows || []).map((r) => r.topic_id));
  const manual = topics.filter((t) => !linked.has(t.id));

  if (needToken) {
    return (
      <main className="wrap">
        <section className="card">
          <h2>需要访问令牌</h2>
          <div className="row">
            <input value={token} onChange={(e) => setTok(e.target.value)} placeholder="PUREPICK_ACCESS_TOKEN" type="password" />
            <button onClick={() => { setToken(token); load(); }}>确定</button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="wrap">
      <div className="top-actions"><AISettingsButton onSaved={load} /></div>
      <form className="hero" onSubmit={start}>
        <h1>想买什么？</h1>
        <p className="muted">只输入品类，AI 会查主流品牌、产品系列、型号代际，并到官网核对参数，选出候选型号；再用真实评论验证。</p>
        <div className="row">
          <input className="big" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="例如：新风系统、洗碗机、中央空调" autoFocus />
          <button disabled={busy || !category.trim()}>{busy ? "正在开始…" : "开始严选"}</button>
        </div>
        {ai && !ai.llm_configured && (
          <p className="warn">服务器上暂时没有可用的 AI，严选无法运行。<AISettingsButton onSaved={load} label="打开 AI 设置检查" /></p>
        )}
      </form>

      {error && <p className="error">{error}</p>}

      {rows && rows.length > 0 && (
        <section>
          <h2>最近的严选</h2>
          <div className="list">
            {rows.map((r) => (
              <Link key={r.id} href={`/?r=${r.id}`} className="list-row">
                <span className="list-name">{r.category}</span>
                <span className={`badge ${r.status}`}>{STATUS[r.status]}</span>
                <span className="muted small">
                  {r.status === "done" ? `${r.candidates} 个候选` : r.status_detail}
                  {COLLECT[r.collect_status] ? ` · ${COLLECT[r.collect_status]}` : ""}
                </span>
                <span className="muted small list-date">{r.created_at.slice(5, 10)}</span>
                <DeleteTopicButton researchId={r.id} name={r.category} onDeleted={load} className="link danger row-del" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {manual.length > 0 && (
        <section>
          <h2>手动采集的主题</h2>
          <div className="list">
            {manual.map((t) => (
              <Link key={t.id} href={`/?topic=${t.id}`} className="list-row">
                <span className="list-name">{t.name}</span>
                <span className="muted small">{t.products} 个商品 · 真实有用 {t.useful} 条 · 噪音 {t.noise} 条</span>
                <span className="list-date" />
                <DeleteTopicButton topicId={t.id} name={t.name} onDeleted={load} className="link danger row-del" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <p className="muted small footer-note">
        已经有导出文件？<button className="link" onClick={() => fileRef.current?.click()}>上传</button>
        <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </p>
    </main>
  );
}
