"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Lock, PlugZap, Puzzle, Save, ShieldAlert } from "lucide-react";
import { api, getStoredAccessToken, setStoredAccessToken } from "@/lib/api";
import type { RuntimeSettings } from "@/lib/types";

const LLM_PRESETS = [
  { label: "DeepSeek", base: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { label: "通义千问 DashScope", base: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  { label: "OpenAI", base: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "Gemini (OpenAI兼容)", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  { label: "本地 Ollama", base: "http://localhost:11434/v1", model: "qwen2.5:14b" },
];

export default function SettingsPage() {
  const [current, setCurrent] = useState<RuntimeSettings | null>(null);
  const [authProtected, setAuthProtected] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [llmBase, setLlmBase] = useState("");
  const [llmModel, setLlmModel] = useState("");
  const [llmKey, setLlmKey] = useState("");

  const [tbKey, setTbKey] = useState("");
  const [tbSecret, setTbSecret] = useState("");
  const [tbAdzone, setTbAdzone] = useState("");

  const [jdKey, setJdKey] = useState("");
  const [jdSecret, setJdSecret] = useState("");
  const [jdSite, setJdSite] = useState("");

  const [pddId, setPddId] = useState("");
  const [pddSecret, setPddSecret] = useState("");
  const [pddPid, setPddPid] = useState("");

  const [searxngUrl, setSearxngUrl] = useState("");
  const [tavilyKey, setTavilyKey] = useState("");

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    Promise.all([api.health(), api.getSettings()])
      .then(([h, s]) => {
        setAuthProtected(Boolean(h.auth_protected));
        setAccessToken(getStoredAccessToken());
        setCurrent(s);
        setLlmBase(s.llm_api_base_url);
        setLlmModel(s.llm_model);
        setSearxngUrl(s.searxng_base_url);
      })
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const payload: Record<string, string> = {
        llm_api_base_url: llmBase,
        llm_model: llmModel,
        searxng_base_url: searxngUrl,
      };
      if (llmKey.trim()) payload.llm_api_key = llmKey.trim();
      if (tbKey.trim()) payload.taobao_app_key = tbKey.trim();
      if (tbSecret.trim()) payload.taobao_app_secret = tbSecret.trim();
      if (tbAdzone.trim()) payload.taobao_adzone_id = tbAdzone.trim();
      if (jdKey.trim()) payload.jd_app_key = jdKey.trim();
      if (jdSecret.trim()) payload.jd_app_secret = jdSecret.trim();
      if (jdSite.trim()) payload.jd_site_id = jdSite.trim();
      if (pddId.trim()) payload.pdd_client_id = pddId.trim();
      if (pddSecret.trim()) payload.pdd_client_secret = pddSecret.trim();
      if (pddPid.trim()) payload.pdd_pid = pddPid.trim();
      if (tavilyKey.trim()) payload.tavily_api_key = tavilyKey.trim();

      const updated = await api.updateSettings(payload);
      setCurrent(updated);
      setLlmKey("");
      setTbSecret("");
      setJdSecret("");
      setPddSecret("");
      setTavilyKey("");
      setNotice({ ok: true, text: "配置已持久化保存至本地 SQLite 数据库，即时生效。" });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "保存失败" });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestLlm() {
    setTesting(true);
    setNotice(null);
    try {
      const res = await api.testLlm();
      setNotice({ ok: res.ok, text: res.message });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "测试失败" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <main className="page-shell stack-lg">
      <div>
        <div className="section-kicker">MODEL &amp; CONNECTOR CONFIGURATION</div>
        <h1 className="heading-serif">大模型、联盟比价 API 与 Chrome 扩展配置中心</h1>
        <p style={{ margin: "6px 0 0", color: "var(--ink-secondary)" }}>
          即使不填任何 API Key，系统也能使用内置 3C/大家电专家规则引擎与 Chrome 扩展完整运行；填入大模型或联盟凭证后可解锁任意新品类的深度实时拆解与全网自动化比价。
        </p>
      </div>

      {notice && (
        <div className={`alert-banner ${notice.ok ? "alert-trust" : "alert-noise"}`}>
          {notice.ok ? <CheckCircle2 size={17} /> : <ShieldAlert size={17} />}
          <span>{notice.text}</span>
        </div>
      )}

      <section className="panel panel-pad stack-sm">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <div className="section-kicker">PUBLIC DEPLOYMENT ACCESS GUARD</div>
            <h2 className="heading-serif" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Lock size={17} color="var(--trust-fg)" />
              <span>站点写操作访问令牌（仅公网部署启用保护时填写）</span>
            </h2>
          </div>
          <span className={`tag ${authProtected ? "tag-price" : "tag-neutral"}`}>
            {authProtected ? "当前服务端已开启令牌保护" : "当前为开放/内网模式"}
          </span>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <input
            className="input mono"
            type="password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder="对应服务器 .env 中的 PUREPICK_ACCESS_TOKEN（保存在当前浏览器本地）"
          />
          <button
            type="button"
            className="btn btn-secondary"
            style={{ whiteSpace: "nowrap" }}
            onClick={() => {
              setStoredAccessToken(accessToken);
              setNotice({ ok: true, text: accessToken.trim() ? "访问令牌已保存在本地浏览器。" : "已清除本地访问令牌。" });
            }}
          >
            保存令牌
          </button>
        </div>
      </section>

      <form className="stack-lg" onSubmit={handleSave}>
        {/* OpenAI Compatible LLM */}
        <section className="panel panel-pad stack-md">
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div>
              <div className="section-kicker">OPENAI-COMPATIBLE LLM ADAPTER</div>
              <h2 className="heading-serif">大模型接入（支持 DeepSeek / 通义千问 / OpenAI / Gemini / Ollama）</h2>
            </div>
            <span className={`tag ${current?.llm_api_key_set ? "tag-trust" : "tag-neutral"}`}>
              <KeyRound size={12} />
              {current?.llm_api_key_set ? `已保存 Key (${current.llm_api_key_masked})` : "未设置 Key（离线规则模式）"}
            </span>
          </div>

          <div className="quick-chips" style={{ marginTop: 0 }}>
            {LLM_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="quick-chip"
                onClick={() => {
                  setLlmBase(p.base);
                  setLlmModel(p.model);
                }}
              >
                填入 {p.label}
              </button>
            ))}
          </div>

          <div className="grid-3">
            <div>
              <label className="field-label">API Base URL</label>
              <input className="input mono" value={llmBase} onChange={(e) => setLlmBase(e.target.value)} placeholder="https://api.deepseek.com/v1" />
            </div>
            <div>
              <label className="field-label">Model 名称</label>
              <input className="input mono" value={llmModel} onChange={(e) => setLlmModel(e.target.value)} placeholder="deepseek-chat" />
            </div>
            <div>
              <label className="field-label">API Key（留空表示保持原值不变）</label>
              <input
                className="input mono"
                type="password"
                value={llmKey}
                onChange={(e) => setLlmKey(e.target.value)}
                placeholder={current?.llm_api_key_set ? "已配置，如需更换请重新输入" : "sk-..."}
              />
            </div>
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            <button type="submit" className="btn btn-trust" disabled={saving}>
              <Save size={15} />
              <span>{saving ? "保存中…" : "保存全部配置"}</span>
            </button>
            <button type="button" className="btn btn-secondary" disabled={testing} onClick={handleTestLlm}>
              <PlugZap size={15} />
              <span>{testing ? "测试连通性…" : "测试大模型连通性"}</span>
            </button>
          </div>
        </section>

        {/* Chinese E-commerce Affiliate APIs */}
        <section className="panel panel-pad stack-md">
          <div>
            <div className="section-kicker">OFFICIAL E-COMMERCE UNION APIS</div>
            <h2 className="heading-serif">官方联盟比价接口（可选，完全合规零验证码）</h2>
          </div>

          <div className="grid-3">
            <div style={{ background: "var(--bg-inset)", padding: 14, borderRadius: "var(--radius-md)" }} className="stack-sm">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>淘宝客 / 天猫联盟</strong>
                <span className={`tag ${current?.taobao_configured ? "tag-trust" : "tag-neutral"}`}>
                  {current?.taobao_configured ? "已配置" : "未配置"}
                </span>
              </div>
              <input className="input mono" value={tbKey} onChange={(e) => setTbKey(e.target.value)} placeholder="TAOBAO_APP_KEY" />
              <input className="input mono" type="password" value={tbSecret} onChange={(e) => setTbSecret(e.target.value)} placeholder="TAOBAO_APP_SECRET" />
              <input className="input mono" value={tbAdzone} onChange={(e) => setTbAdzone(e.target.value)} placeholder="TAOBAO_ADZONE_ID" />
            </div>

            <div style={{ background: "var(--bg-inset)", padding: 14, borderRadius: "var(--radius-md)" }} className="stack-sm">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>京东联盟 Open API</strong>
                <span className={`tag ${current?.jd_configured ? "tag-trust" : "tag-neutral"}`}>
                  {current?.jd_configured ? "已配置" : "未配置"}
                </span>
              </div>
              <input className="input mono" value={jdKey} onChange={(e) => setJdKey(e.target.value)} placeholder="JD_APP_KEY" />
              <input className="input mono" type="password" value={jdSecret} onChange={(e) => setJdSecret(e.target.value)} placeholder="JD_APP_SECRET" />
              <input className="input mono" value={jdSite} onChange={(e) => setJdSite(e.target.value)} placeholder="JD_SITE_ID (可选)" />
            </div>

            <div style={{ background: "var(--bg-inset)", padding: 14, borderRadius: "var(--radius-md)" }} className="stack-sm">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>拼多多多多进宝 API</strong>
                <span className={`tag ${current?.pdd_configured ? "tag-trust" : "tag-neutral"}`}>
                  {current?.pdd_configured ? "已配置" : "未配置"}
                </span>
              </div>
              <input className="input mono" value={pddId} onChange={(e) => setPddId(e.target.value)} placeholder="PDD_CLIENT_ID" />
              <input className="input mono" type="password" value={pddSecret} onChange={(e) => setPddSecret(e.target.value)} placeholder="PDD_CLIENT_SECRET" />
              <input className="input mono" value={pddPid} onChange={(e) => setPddPid(e.target.value)} placeholder="PDD_PID (推广位)" />
            </div>
          </div>

          <div className="grid-2">
            <div>
              <label className="field-label">公开避坑检索：自托管 SearXNG 地址（可选）</label>
              <input className="input mono" value={searxngUrl} onChange={(e) => setSearxngUrl(e.target.value)} placeholder="http://localhost:8888" />
            </div>
            <div>
              <label className="field-label">公开避坑检索：Tavily API Key（可选）</label>
              <input
                className="input mono"
                type="password"
                value={tavilyKey}
                onChange={(e) => setTavilyKey(e.target.value)}
                placeholder={current?.tavily_configured ? "已配置" : "tvly-..."}
              />
            </div>
          </div>
        </section>
      </form>

      {/* Chrome Extension Setup Guide */}
      <section className="panel panel-pad">
        <div className="panel-header">
          <div>
            <div className="section-kicker">USER-ASSISTED CAPTURE EXTENSION</div>
            <h2 className="heading-serif" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Puzzle size={20} color="var(--trust-fg)" />
              <span>配套 Chrome 扩展安装指南（替代传统硬爬虫）</span>
            </h2>
          </div>
          <span className="tag tag-trust">位于仓库 extension/ 目录</span>
        </div>

        <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9, color: "var(--ink-secondary)" }}>
          <li>
            在 Chrome 地址栏打开 <code className="mono">chrome://extensions/</code>，开启右上角<strong>「开发者模式」</strong>。
          </li>
          <li>
            点击<strong>「加载已解压的扩展程序」</strong>，选择本项目中的 <code className="mono">extension/</code> 文件夹即可安装完成（无需额外打包编译）。
          </li>
          <li>
            在京东、淘宝/天猫、拼多多商品页（滚动浏览到评价、追评或问大家区域），或知乎/小红书/什么值得买评测页，点击浏览器右上角<strong>「滤 · 清滤选品」</strong>图标，选择目标选品档案并点击「去噪入库」，系统将自动对齐同款 SKU、过滤营销水军并重算真实排名。
          </li>
        </ol>
      </section>
    </main>
  );
}
