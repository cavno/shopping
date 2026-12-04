"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Filter,
  KeyRound,
  Lock,
  PlugZap,
  Puzzle,
  Save,
  ShieldAlert,
  X,
} from "lucide-react";
import { api, getStoredAccessToken, setStoredAccessToken } from "@/lib/api";
import {
  NOISE_TAG_ZH,
  SIGNAL_TAG_ZH,
  type NoisePreviewItem,
  type ProviderStatusItem,
  type RuntimeSettings,
} from "@/lib/types";

interface ToolsSettingsDrawerProps {
  initialTab?: "llm" | "providers" | "sandbox" | "extension";
  onClose: () => void;
}

const LLM_PRESETS = [
  { label: "DeepSeek", base: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { label: "通义千问", base: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  { label: "OpenAI", base: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "Gemini 兼容", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  { label: "本地 Ollama", base: "http://localhost:11434/v1", model: "qwen2.5:14b" },
];

const SAMPLE_SANDBOX = [
  "在主播直播间抢的，颜值绝绝子，家人们闭眼冲不踩雷！",
  "#好物推荐 全能六边形战士吊打同价位，戳下方链接活动价只要3499！",
  "五星好评返现30元，凑够十五字，顺丰很快包装严实，还没拆封先好评！",
  "被博主种草买的，三个月追评：办公白底黑字光晕刺眼，待机经常唤醒黑屏，电源电流声啸叫，客服推诿拒保。",
  "两年前买过一台同系列，这次复购用了半年实测 ΔE 1.1，90W Type-C 一线连 Mac 很稳，唯一不足是仅 60Hz。",
].join("\n");

export function ToolsSettingsDrawer({
  initialTab = "llm",
  onClose,
}: ToolsSettingsDrawerProps) {
  const [tab, setTab] = useState<"llm" | "providers" | "sandbox" | "extension">(initialTab);
  const [current, setCurrent] = useState<RuntimeSettings | null>(null);
  const [providers, setProviders] = useState<ProviderStatusItem[]>([]);
  const [authProtected, setAuthProtected] = useState(false);
  const [accessToken, setAccessToken] = useState("");

  // LLM & API form fields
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

  // Noise sandbox state
  const [sandboxText, setSandboxText] = useState(SAMPLE_SANDBOX);
  const [sandboxPlatform, setSandboxPlatform] = useState("tmall");
  const [sandboxResults, setSandboxResults] = useState<NoisePreviewItem[]>([]);
  const [sandboxLoading, setSandboxLoading] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.health(), api.getSettings(), api.getProviders()])
      .then(([h, s, p]) => {
        if (cancelled) return;
        setAuthProtected(Boolean(h.auth_protected));
        setAccessToken(getStoredAccessToken());
        setCurrent(s);
        setProviders(p);
        setLlmBase(s.llm_api_base_url);
        setLlmModel(s.llm_model);
        setSearxngUrl(s.searxng_base_url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveSettings(e: React.FormEvent) {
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
      setNotice({ ok: true, text: "配置已持久化保存，立即生效。" });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "保存失败" });
    } finally {
      setSaving(false);
    }
  }

  async function testLlm() {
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

  async function runSandbox() {
    const lines = sandboxText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    setSandboxLoading(true);
    try {
      const res = await api.previewNoise({
        texts: lines,
        platform: sandboxPlatform,
        source_type: "initial_review",
        days_after_purchase: 0,
        is_repeat_buyer: false,
      });
      setSandboxResults(res);
    } finally {
      setSandboxLoading(false);
    }
  }

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="设置与工具"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel" id="tools-settings-drawer">
        <div className="sheet-head">
          <div>
            <div className="eyebrow" style={{ marginBottom: 2 }}>SETTINGS &amp; TOOLS</div>
            <h2 className="serif" style={{ fontSize: 18 }}>设置与进阶工具</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-tabs">
          <button
            id="tools-tab-llm"
            type="button"
            className={`sheet-tab ${tab === "llm" ? "active" : ""}`}
            onClick={() => setTab("llm")}
          >
            令牌与大模型
          </button>
          <button
            id="tools-tab-providers"
            type="button"
            className={`sheet-tab ${tab === "providers" ? "active" : ""}`}
            onClick={() => setTab("providers")}
          >
            联盟与检索 API
          </button>
          <button
            id="tools-tab-sandbox"
            type="button"
            className={`sheet-tab ${tab === "sandbox" ? "active" : ""}`}
            onClick={() => setTab("sandbox")}
          >
            去噪测试沙盒
          </button>
          <button
            id="tools-tab-extension"
            type="button"
            className={`sheet-tab ${tab === "extension" ? "active" : ""}`}
            onClick={() => setTab("extension")}
          >
            Chrome 扩展
          </button>
        </div>

        <div className="sheet-body stack-md">
          {notice && (
            <div className={`banner ${notice.ok ? "banner-trust" : "banner-noise"}`}>
              {notice.ok ? <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 2 }} /> : <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />}
              <span>{notice.text}</span>
            </div>
          )}

          {/* Tab 1: Access Token & LLM */}
          {tab === "llm" && (
            <div className="stack-md">
              <div className="brand-card-lite stack-sm">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Lock size={14} color="var(--trust-fg)" /> 写操作访问令牌
                  </strong>
                  <span className={`pill ${authProtected ? "pill-price" : "pill-neutral"}`}>
                    {authProtected ? "服务端已开启写保护" : "开放模式"}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="input mono"
                    type="password"
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder="填入 PUREPICK_ACCESS_TOKEN 解锁建档/入库/修改配置"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setStoredAccessToken(accessToken);
                      setNotice({ ok: true, text: accessToken.trim() ? "访问令牌已保存在当前浏览器。" : "已清除本地访问令牌。" });
                    }}
                  >
                    保存
                  </button>
                </div>
              </div>

              <form className="brand-card-lite stack-sm" onSubmit={saveSettings}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <KeyRound size={14} color="var(--trust-fg)" /> OpenAI 兼容大模型（可选）
                  </strong>
                  <span className={`pill ${current?.llm_api_key_set ? "pill-trust" : "pill-neutral"}`}>
                    {current?.llm_api_key_set ? `已配置 ${current.llm_api_key_masked}` : "未配置（使用内置专家库）"}
                  </span>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {LLM_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="chip"
                      style={{ padding: "3px 10px", fontSize: 12 }}
                      onClick={() => {
                        setLlmBase(p.base);
                        setLlmModel(p.model);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="field-label">API Base URL</label>
                  <input className="input mono" value={llmBase} onChange={(e) => setLlmBase(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">Model</label>
                  <input className="input mono" value={llmModel} onChange={(e) => setLlmModel(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">API Key（留空保持原值）</label>
                  <input className="input mono" type="password" value={llmKey} onChange={(e) => setLlmKey(e.target.value)} placeholder="sk-..." />
                </div>

                <div style={{ display: "flex", gap: 8, paddingTop: 4 }}>
                  <button type="submit" className="btn btn-trust btn-sm" disabled={saving}>
                    <Save size={14} /> {saving ? "保存中…" : "保存配置"}
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={testing} onClick={testLlm}>
                    <PlugZap size={14} /> {testing ? "测试中…" : "测试连通性"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Tab 2: Affiliate & Search APIs */}
          {tab === "providers" && (
            <form className="stack-md" onSubmit={saveSettings}>
              <div className="stack-xs">
                {providers.map((p) => (
                  <div key={p.name} className="brand-card-lite" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                    <div>
                      <strong style={{ fontSize: 13.5 }}>{p.label}</strong>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>{p.note}</div>
                    </div>
                    <span className={`pill ${p.configured ? "pill-trust" : "pill-neutral"}`}>
                      {p.configured ? "已就绪" : "演示/未配"}
                    </span>
                  </div>
                ))}
              </div>

              <div className="brand-card-lite stack-sm">
                <strong>淘宝客 / 天猫联盟</strong>
                <div className="grid-3">
                  <input className="input mono" value={tbKey} onChange={(e) => setTbKey(e.target.value)} placeholder="APP_KEY" />
                  <input className="input mono" type="password" value={tbSecret} onChange={(e) => setTbSecret(e.target.value)} placeholder="APP_SECRET" />
                  <input className="input mono" value={tbAdzone} onChange={(e) => setTbAdzone(e.target.value)} placeholder="ADZONE_ID" />
                </div>
                <strong>京东联盟 Open API</strong>
                <div className="grid-3">
                  <input className="input mono" value={jdKey} onChange={(e) => setJdKey(e.target.value)} placeholder="APP_KEY" />
                  <input className="input mono" type="password" value={jdSecret} onChange={(e) => setJdSecret(e.target.value)} placeholder="APP_SECRET" />
                  <input className="input mono" value={jdSite} onChange={(e) => setJdSite(e.target.value)} placeholder="SITE_ID" />
                </div>
                <strong>拼多多多多进宝 API</strong>
                <div className="grid-3">
                  <input className="input mono" value={pddId} onChange={(e) => setPddId(e.target.value)} placeholder="CLIENT_ID" />
                  <input className="input mono" type="password" value={pddSecret} onChange={(e) => setPddSecret(e.target.value)} placeholder="CLIENT_SECRET" />
                  <input className="input mono" value={pddPid} onChange={(e) => setPddPid(e.target.value)} placeholder="PID" />
                </div>
                <div className="grid-2">
                  <div>
                    <label className="field-label">SearXNG 地址（可选）</label>
                    <input className="input mono" value={searxngUrl} onChange={(e) => setSearxngUrl(e.target.value)} placeholder="http://localhost:8888" />
                  </div>
                  <div>
                    <label className="field-label">Tavily API Key（可选）</label>
                    <input className="input mono" type="password" value={tavilyKey} onChange={(e) => setTavilyKey(e.target.value)} placeholder="tvly-..." />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-trust btn-sm" disabled={saving}>
                    <Save size={14} /> {saving ? "保存中…" : "保存接口凭据"}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Tab 3: Anti-Noise Test Sandbox */}
          {tab === "sandbox" && (
            <div className="stack-md">
              <div>
                <label className="field-label">粘贴任意小红书/知乎/淘宝/京东评价（每行一条）实时测试去噪</label>
                <textarea className="textarea" rows={6} value={sandboxText} onChange={(e) => setSandboxText(e.target.value)} />
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select className="select" style={{ width: 150 }} value={sandboxPlatform} onChange={(e) => setSandboxPlatform(e.target.value)}>
                  <option value="tmall">天猫/淘宝</option>
                  <option value="jd">京东</option>
                  <option value="pdd">拼多多</option>
                  <option value="xiaohongshu">小红书</option>
                  <option value="zhihu">知乎</option>
                </select>
                <button id="drawer-run-sandbox" type="button" className="btn btn-trust btn-sm" disabled={sandboxLoading} onClick={runSandbox}>
                  <Filter size={14} /> {sandboxLoading ? "清洗中…" : "执行去噪审计"}
                </button>
              </div>

              {sandboxResults.length > 0 && (
                <div className="stack-sm">
                  <div style={{ display: "flex", gap: 8 }}>
                    <span className="pill pill-noise mono">拦截噪音 {sandboxResults.filter((r) => r.is_noise).length}</span>
                    <span className="pill pill-trust mono">保留真实 {sandboxResults.filter((r) => !r.is_noise).length}</span>
                  </div>
                  {sandboxResults.map((r, i) => (
                    <article key={i} className={`review-card ${r.is_noise ? "is-noise" : ""}`}>
                      <div className="review-meta">
                        <span className={`pill ${r.is_noise ? "pill-noise" : "pill-trust"}`}>
                          {r.is_noise ? `拦截噪音 (${Math.round(r.noise_score * 100)}%)` : `保留 · 权重 ${r.information_weight.toFixed(2)}×`}
                        </span>
                      </div>
                      <p style={{ margin: "0 0 6px", fontSize: 13 }}>{r.content}</p>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, fontSize: 11.5 }}>
                        {r.is_noise
                          ? r.noise_tags.map((t) => <span key={t} className="pill pill-noise">{NOISE_TAG_ZH[t] || t}</span>)
                          : r.signal_tags.map((t) => <span key={t} className="pill pill-trust">{SIGNAL_TAG_ZH[t] || t}</span>)}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Chrome Extension Guide */}
          {tab === "extension" && (
            <div className="brand-card-lite stack-sm" style={{ fontSize: 13.5 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                <Puzzle size={17} color="var(--trust-fg)" />
                <span>安装 Chrome 扩展（用户态采集追评 / 回头客 / 问大家）</span>
              </div>
              <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9, color: "var(--ink-secondary)" }}>
                <li>在 Chrome 地址栏打开 <code className="mono">chrome://extensions/</code>，开启右上角<strong>「开发者模式」</strong>。</li>
                <li>点击<strong>「加载已解压的扩展程序」</strong>，选择仓库内的 <code className="mono">extension/</code> 文件夹。</li>
                <li>点击扩展图标，服务地址选择 <strong>cavno.org</strong>（<code className="mono">https://cavno.org/projects/shopping</code>），填入写保护令牌即可直连线上工作台。</li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
