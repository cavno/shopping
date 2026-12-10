"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type CliName = "agy" | "claude" | "codex";
type Conf = {
  backend: "cli" | "api";
  cli_order: CliName[];
  cli: Record<CliName, { path: string; model: string }>;
  cli_timeout: number;
  runner_socket: string;
  agy_commands: string;
  agy_skip_permissions: boolean;
  api: { provider: string; base_url: string; model: string; timeout: number; api_key_set: boolean; api_key_hint: string };
};
type Result = { name: string; ok: boolean; detail: string };

const CLI_LABEL: Record<CliName, string> = { agy: "Antigravity（agy）", claude: "Claude Code（claude）", codex: "Codex（codex）" };
const ALL: CliName[] = ["agy", "claude", "codex"];
const AGY_FALLBACK_MODELS: string[] = [
  "gemini-4-neon-xhigh",
  "gemini-4-neon-high",
  "gemini-4-neon-medium",
  "gemini-4-neon-low",
  "gemini-4-carbon-high",
  "gemini-4-carbon-medium",
  "gemini-4-carbon-low",
  "gemini-4-hydrogen-xhigh",
  "gemini-4-hydrogen-high",
  "gemini-4-hydrogen-medium",
  "gemini-4-hydrogen-low",
  "claude-opus-5-5-high",
  "claude-opus-5-5-medium",
  "claude-opus-5-5-low",
  "claude-sonnet-5-5-high",
  "claude-sonnet-5-5-medium",
  "claude-sonnet-5-5-low",
  "gemini-pro-orchestrator-neon",
  "gemini-pro-orchestrator",
];
const CLI_MODELS: Record<CliName, string[]> = {
  agy: AGY_FALLBACK_MODELS,
  claude: ["opus", "sonnet", "haiku"],
  codex: [],
};
const CUSTOM_MODEL_SENTINEL = "__custom__";

// OpenAI-compatible endpoints; model names are suggestions, any name can be typed
const PROVIDERS: Record<string, { name: string; base: string; models: string[] }> = {
  gemini: { name: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", models: ["gemini-flash-latest", "gemini-pro-latest"] },
  deepseek: { name: "DeepSeek", base: "https://api.deepseek.com/v1", models: ["deepseek-chat", "deepseek-reasoner"] },
  qwen: { name: "通义千问（阿里云百炼）", base: "https://dashscope.aliyuncs.com/compatible-mode/v1", models: ["qwen-plus", "qwen-max"] },
  zhipu: { name: "智谱 GLM", base: "https://open.bigmodel.cn/api/paas/v4", models: [] },
  moonshot: { name: "Kimi（Moonshot）", base: "https://api.moonshot.cn/v1", models: [] },
  openai: { name: "OpenAI", base: "https://api.openai.com/v1", models: [] },
  openrouter: { name: "OpenRouter", base: "https://openrouter.ai/api/v1", models: [] },
  custom: { name: "自定义（OpenAI 兼容）", base: "", models: [] },
};

export function AISettingsButton({ onSaved, label = "AI 设置" }: { onSaved?: () => void; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="link small" onClick={() => setOpen(true)}>⚙ {label}</button>
      {open && <AISettingsDialog onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}

function AISettingsDialog({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [conf, setConf] = useState<Conf | null>(null);
  const [key, setKey] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [agyModels, setAgyModels] = useState<string[]>(AGY_FALLBACK_MODELS);
  const [agyModelsSource, setAgyModelsSource] = useState<"live" | "fallback">("fallback");
  const [loadingModels, setLoadingModels] = useState(false);
  const [customAgyModel, setCustomAgyModel] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  async function refreshAgyModels(force = false, agyPath?: string, runnerSocket?: string) {
    setLoadingModels(true);
    try {
      const qs = new URLSearchParams();
      if (force) qs.set("force", "true");
      if (agyPath) qs.set("agy_path", agyPath);
      if (runnerSocket) qs.set("runner_socket", runnerSocket);
      const q = qs.toString();
      const r = await api<{ agy: string[]; source: "live" | "fallback" }>(`/ai-settings/models${q ? `?${q}` : ""}`);
      if (Array.isArray(r.agy) && r.agy.length > 0) {
        setAgyModels(r.agy);
        setAgyModelsSource(r.source);
      }
    } catch {
      // Keep the built-in full list on error
    } finally {
      setLoadingModels(false);
    }
  }

  useEffect(() => {
    api<{ settings: Conf; models?: { agy?: string[] } }>("/ai-settings")
      .then((r) => {
        setConf(r.settings);
        if (r.models?.agy?.length) setAgyModels(r.models.agy);
        void refreshAgyModels(false, r.settings.cli.agy.path, r.settings.runner_socket);
      })
      .catch((e) => setMsg((e as Error).message));
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  if (!conf) return <Shell onClose={onClose}><p className="muted">{msg || "读取中…"}</p></Shell>;

  const set = (patch: Partial<Conf>) => setConf({ ...conf, ...patch });
  const setCli = (n: CliName, patch: Partial<{ path: string; model: string }>) =>
    set({ cli: { ...conf.cli, [n]: { ...conf.cli[n], ...patch } } });
  const setApi = (patch: Partial<Conf["api"]>) => set({ api: { ...conf.api, ...patch } });
  // enabled CLIs in their order first, then the disabled ones
  const rows: CliName[] = [...conf.cli_order, ...ALL.filter((n) => !conf.cli_order.includes(n))];
  const move = (n: CliName, d: -1 | 1) => {
    const o = [...conf.cli_order];
    const i = o.indexOf(n);
    const j = i + d;
    if (i < 0 || j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    set({ cli_order: o });
  };
  const toggle = (n: CliName) =>
    set({ cli_order: conf.cli_order.includes(n) ? conf.cli_order.filter((x) => x !== n) : [...conf.cli_order, n] });
  const provider = PROVIDERS[conf.api.provider] || PROVIDERS.custom;
  const agyModelVal = conf.cli.agy.model || "";
  const showCustomAgyInput = customAgyModel || (!!agyModelVal && !agyModels.includes(agyModelVal));

  const body = () => ({ ...conf, api: { ...conf.api, api_key: key } });

  async function test() {
    setBusy("测试中，每个 CLI 最多等 3 分钟…");
    setResults(null);
    try {
      setResults((await api<{ results: Result[] }>("/ai-settings/test", { method: "POST", body: JSON.stringify(body()) })).results);
    } catch (e) {
      setResults([{ name: conf!.backend, ok: false, detail: (e as Error).message }]);
    }
    setBusy("");
  }
  async function save() {
    setBusy("保存中…");
    try {
      const r = await api<{ settings: Conf }>("/ai-settings", { method: "PUT", body: JSON.stringify(body()) });
      setConf(r.settings);
      setKey("");
      setMsg("已保存，下一次调研和分析就会用新设置。");
      onSaved?.();
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy("");
  }
  async function reset() {
    if (!confirm("清除网页上保存的设置，恢复服务器 .env 里的默认值？")) return;
    const r = await api<{ settings: Conf }>("/ai-settings", { method: "DELETE" });
    setConf(r.settings);
    setCustomAgyModel(false);
    setMsg("已恢复默认。");
    onSaved?.();
  }
  async function clearKey() {
    const r = await api<{ settings: Conf }>("/ai-settings", { method: "PUT", body: JSON.stringify({ api: { clear_key: true } }) });
    setConf(r.settings);
  }

  return (
    <Shell onClose={onClose}>
      <div className="seg">
        <button className={conf.backend === "cli" ? "on" : ""} onClick={() => { set({ backend: "cli" }); setResults(null); }}>已订阅的 CLI</button>
        <button className={conf.backend === "api" ? "on" : ""} onClick={() => { set({ backend: "api" }); setResults(null); }}>API 接口</button>
      </div>

      {conf.backend === "cli" ? (
        <>
          <p className="muted small">按顺序尝试，前一个失败自动换下一个。路径留空时自动查找（系统 PATH 和 ~/.local/bin）；模型留空用 CLI 自己的默认模型。</p>
          <table className="form-table">
            <colgroup><col style={{ width: 44 }} /><col style={{ width: 180 }} /><col /><col style={{ width: 225 }} /><col style={{ width: 56 }} /></colgroup>
            <thead><tr><th>启用</th><th>CLI</th><th>路径</th><th>模型</th><th></th></tr></thead>
            <tbody>
              {rows.map((n) => {
                const on = conf.cli_order.includes(n);
                const i = conf.cli_order.indexOf(n);
                return (
                  <tr key={n} className={on ? "" : "off"}>
                    <td><input type="checkbox" checked={on} onChange={() => toggle(n)} /></td>
                    <td>{on ? <b>{i + 1}. </b> : null}{CLI_LABEL[n]}</td>
                    <td><input value={conf.cli[n].path} onChange={(e) => setCli(n, { path: e.target.value })} placeholder={`自动（例：/home/rr/.local/bin/${n}）`} /></td>
                    <td>
                      {n === "agy" ? (
                        showCustomAgyInput ? (
                          <div className="model-cell">
                            <input
                              value={agyModelVal}
                              onChange={(e) => setCli("agy", { model: e.target.value })}
                              placeholder="gemini-4-neon-high"
                            />
                            <button
                              type="button"
                              className="link small nowrap"
                              onClick={() => {
                                setCustomAgyModel(false);
                                if (agyModelVal && !agyModels.includes(agyModelVal)) {
                                  setCli("agy", { model: agyModels.includes("gemini-4-neon-high") ? "gemini-4-neon-high" : "" });
                                }
                              }}
                              title="返回预设模型下拉列表"
                            >列表</button>
                          </div>
                        ) : (
                          <select
                            value={agyModelVal}
                            onChange={(e) => {
                              if (e.target.value === CUSTOM_MODEL_SENTINEL) {
                                setCustomAgyModel(true);
                              } else {
                                setCli("agy", { model: e.target.value });
                              }
                            }}
                          >
                            <option value="">默认（CLI 自选）</option>
                            {agyModels.map((m) => <option key={m} value={m}>{m}</option>)}
                            <option value={CUSTOM_MODEL_SENTINEL}>自定义…</option>
                          </select>
                        )
                      ) : (
                        <>
                          <input
                            value={conf.cli[n].model}
                            onChange={(e) => setCli(n, { model: e.target.value })}
                            list={CLI_MODELS[n].length ? `pp-cli-models-${n}` : undefined}
                            placeholder="默认"
                          />
                          {CLI_MODELS[n].length > 0 && (
                            <datalist id={`pp-cli-models-${n}`}>
                              {CLI_MODELS[n].map((m) => <option key={m} value={m} />)}
                            </datalist>
                          )}
                        </>
                      )}
                    </td>
                    <td className="nowrap">
                      <button className="link" disabled={!on || i === 0} onClick={() => move(n, -1)} title="上移">↑</button>
                      <button className="link" disabled={!on || i === conf.cli_order.length - 1} onClick={() => move(n, 1)} title="下移">↓</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small model-meta">
            <span>
              Antigravity 可用模型：{agyModelsSource === "live"
                ? `已从 agy models 实时同步 ${agyModels.length} 个`
                : `已加载全部内置 ${agyModels.length} 个可行模型`}
            </span>
            <button
              type="button"
              className="link small"
              disabled={loadingModels}
              onClick={() => void refreshAgyModels(true, conf.cli.agy.path, conf.runner_socket)}
            >{loadingModels ? "刷新中…" : "↻ 刷新实时清单"}</button>
          </p>
          <details>
            <summary className="small">高级</summary>
            <label className="field">单次调用超时（秒）
              <input type="number" min={60} max={3600} value={conf.cli_timeout} onChange={(e) => set({ cli_timeout: Number(e.target.value) })} />
            </label>
            <label className="field">宿主机 AI runner 套接字（容器内路径，留空表示不用宿主机）
              <input value={conf.runner_socket} onChange={(e) => set({ runner_socket: e.target.value })} placeholder="/run/ai-runner/runner.sock" />
            </label>
            <label className="field">Antigravity 可以执行的命令（逗号分隔；无界面模式下其他命令一律拒绝）
              <input value={conf.agy_commands ?? ""} onChange={(e) => set({ agy_commands: e.target.value })} placeholder="curl,wget" />
            </label>
            <label className="inline small">
              <input type="checkbox" checked={!!conf.agy_skip_permissions} onChange={(e) => set({ agy_skip_permissions: e.target.checked })} />
              {" "}完全放开 Antigravity 的权限（--dangerously-skip-permissions）。不推荐：网页里的恶意内容可能让它在服务器上以 rr 身份执行任意命令。
            </label>
          </details>
        </>
      ) : (
        <>
          <p className="muted small">任意 OpenAI 兼容接口。注意：AI 严选需要联网检索，只有 CLI 方式能做；API 方式只用于评论去噪和总结。</p>
          <label className="field">服务商
            <select value={conf.api.provider in PROVIDERS ? conf.api.provider : "custom"} onChange={(e) => {
              const p = PROVIDERS[e.target.value];
              setApi({ provider: e.target.value, base_url: p.base || conf.api.base_url, model: p.models[0] || conf.api.model });
            }}>
              {Object.entries(PROVIDERS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}
            </select>
          </label>
          <label className="field">接口地址（Base URL）
            <input value={conf.api.base_url} onChange={(e) => setApi({ base_url: e.target.value })} placeholder="https://…/v1" />
          </label>
          <label className="field">API Key
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)}
              placeholder={conf.api.api_key_set ? `已保存 ${conf.api.api_key_hint}，留空表示不改` : "还没有填写"} autoComplete="off" />
            {conf.api.api_key_set && <button className="link small danger" onClick={clearKey}>清除已保存的 Key</button>}
          </label>
          <label className="field">模型
            <input value={conf.api.model} onChange={(e) => setApi({ model: e.target.value })} list="pp-models" placeholder="模型名" />
            <datalist id="pp-models">{provider.models.map((m) => <option key={m} value={m} />)}</datalist>
          </label>
        </>
      )}

      {results && (
        <ul className="test-results">
          {results.map((r) => <li key={r.name} className={r.ok ? "good" : "error"}>{r.ok ? "✓" : "✗"} {r.name}：{r.detail}</li>)}
        </ul>
      )}
      {(busy || msg) && <p className="muted small">{busy || msg}</p>}

      <div className="row dialog-actions">
        <button className="secondary" onClick={test} disabled={!!busy}>测试连接</button>
        <button onClick={save} disabled={!!busy}>保存</button>
        <button className="link muted small" onClick={reset} disabled={!!busy}>恢复默认</button>
      </div>
    </Shell>
  );
}

function Shell({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="AI 设置" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>AI 设置</h2><button className="link muted" onClick={onClose} aria-label="关闭">✕</button></div>
        {children}
      </div>
    </div>
  );
}
