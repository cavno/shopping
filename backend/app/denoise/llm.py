"""Model access for PurePick.

Default: the AI command-line tools you already subscribe to (Claude Code `claude -p`,
Codex `codex exec`, Antigravity `agy -p`), run headless on the server. They are tried in
the order of AI_CLI_ORDER; the first one that is installed and signed in answers.
Fallback: any OpenAI-compatible HTTP endpoint (AI_BACKEND=api, LLM_API_* settings).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import time
from dataclasses import dataclass, field

import httpx

GEMINI_OPENAI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai"
from app.ai_cli import CLI_NAMES, CLIError, resolve, run_cli


class LLMError(RuntimeError):
    pass


@dataclass
class LLMConfig:
    backend: str = "cli"  # "cli" or "api"
    cli_order: list[str] = field(default_factory=lambda: list(CLI_NAMES))
    cli_models: dict[str, str] = field(default_factory=dict)
    cli_paths: dict[str, str] = field(default_factory=dict)
    runner_socket: str = ""
    base_url: str = GEMINI_OPENAI_BASE
    api_key: str = ""
    model: str = ""
    timeout: float = 600.0

    @property
    def label(self) -> str:
        """Short name stored with each judgement, e.g. 'agy-cli' or 'gemini-flash-latest'."""
        if self.backend == "api":
            return self.model
        avail = available_clis(self)
        return f"{avail[0]}-cli" if avail else "cli"

    @classmethod
    def from_conf(cls, conf: dict) -> "LLMConfig":
        if conf["backend"] == "api":
            api = conf["api"]
            key = api.get("api_key") or os.environ.get("GEMINI_API_KEY", "")
            if not key:
                raise LLMError("已选择“API 接口”，但还没有填写 API Key（在网站右上角“AI 设置”里填写）")
            return cls(backend="api", base_url=(api.get("base_url") or GEMINI_OPENAI_BASE).rstrip("/"),
                       api_key=key, model=api.get("model") or "", timeout=float(api.get("timeout") or 120))
        cli = conf.get("cli") or {}
        return cls(
            backend="cli",
            cli_order=list(conf.get("cli_order") or CLI_NAMES),
            cli_models={n: c.get("model", "") for n, c in cli.items() if c.get("model")},
            cli_paths={n: c.get("path", "") for n, c in cli.items() if c.get("path")},
            runner_socket=conf.get("runner_socket") or "",
            timeout=float(conf.get("cli_timeout") or 900),
        )

    @classmethod
    def from_env(cls) -> "LLMConfig":
        """.env defaults plus whatever was saved in the website's AI settings dialog."""
        from app.ai_settings import effective

        return cls.from_conf(effective())


def _runner_call(cfg: LLMConfig, method: str, path: str, body: dict | None = None, timeout: float = 30.0) -> dict:
    """The host-side runner (deploy/ai-runner) listens on a Unix socket mounted into the container."""
    transport = httpx.HTTPTransport(uds=cfg.runner_socket)
    with httpx.Client(transport=transport, base_url="http://runner", timeout=timeout) as c:
        r = c.request(method, path, json=body)
        data = r.json()
        if r.status_code != 200:
            raise CLIError(data.get("error") or f"HTTP {r.status_code}")
        return data


def _local(cfg: LLMConfig, name: str) -> bool:
    return bool(resolve(name, cfg.cli_paths.get(name, "")))


def _host_clis(cfg: LLMConfig) -> set[str]:
    if not cfg.runner_socket:
        return set()
    try:
        return set(_runner_call(cfg, "POST", "/clis", {"paths": cfg.cli_paths}).get("clis", []))
    except (httpx.HTTPError, CLIError, ValueError, OSError):
        return set()


def available_clis(cfg: LLMConfig) -> list[str]:
    have = _host_clis(cfg)
    return [c for c in cfg.cli_order if c in have or _local(cfg, c)]


def chat_json(cfg: LLMConfig, system: str, user: str, *, web: bool = False, retries: int = 3,
              temperature: float = 0.0) -> dict:
    """Ask for one JSON object. web=True lets CLI agents search and read web pages."""
    if cfg.backend == "api":
        if web:
            raise LLMError("网页检索需要 CLI（AI_BACKEND=cli）")
        return _api_json(cfg, system, user, retries=retries, temperature=temperature)
    return cli_json(cfg, system, user, web=web, retries=retries)


# ---------------------------------------------------------------- CLI backend

def _call_host(cfg: LLMConfig, name: str, system: str, user: str, *, web: bool) -> str:
    model, exe = cfg.cli_models.get(name, ""), cfg.cli_paths.get(name, "")
    out = _runner_call(
        cfg,
        "POST",
        "/run",
        {"name": name, "exe": exe, "system": system, "user": user, "web": web, "model": model, "timeout": cfg.timeout},
        timeout=cfg.timeout + 30,
    )
    return out["text"]


def _call_one_with_source(cfg: LLMConfig, name: str, system: str, user: str, *, web: bool) -> tuple[str, str]:
    model, exe = cfg.cli_models.get(name, ""), cfg.cli_paths.get(name, "")
    if cfg.runner_socket and not _local(cfg, name):
        return _call_host(cfg, name, system, user, web=web), "宿主机"
    try:
        return run_cli(name, system, user, web=web, model=model, timeout=cfg.timeout, exe=exe), "本机"
    except CLIError as e:
        # Container bundles codex/claude, which may not be signed in inside the container
        # while the host user (rr) already signed in. Fall back to the host runner seamlessly.
        if cfg.runner_socket and _is_auth_error(str(e)) and name in _host_clis(cfg):
            try:
                return _call_host(cfg, name, system, user, web=web), "宿主机"
            except Exception as host_err:  # noqa: BLE001
                raise CLIError(f"本机未登录，宿主机：{str(host_err)[:220]}") from None
        raise


def _call_one(cfg: LLMConfig, name: str, system: str, user: str, *, web: bool) -> str:
    return _call_one_with_source(cfg, name, system, user, web=web)[0]


def cli_json(cfg: LLMConfig, system: str, user: str, *, web: bool = False, retries: int = 3) -> dict:
    clis = available_clis(cfg)
    # say why a preferred CLI was skipped, e.g. the host runner for agy is not reachable
    errors: dict[str, str] = {n: _missing_reason(cfg, n) for n in cfg.cli_order if n not in clis}
    if not clis:
        raise LLMError("服务器上没有可用的 AI CLI：" + "；".join(f"{k}：{v}" for k, v in errors.items()))
    for name in clis:
        delay = 5.0
        for _ in range(max(1, retries)):
            try:
                text = _call_one(cfg, name, system, user, web=web)
                return _loads_lenient(text)
            except (subprocess.TimeoutExpired, httpx.TimeoutException):
                errors[name] = "超时"
                break  # a slow agent will not get faster; try the next CLI
            except (CLIError, ValueError, httpx.HTTPError, OSError) as e:
                errors[name] = str(e)[:300]
                if _is_auth_error(str(e)):
                    break
                time.sleep(delay)
                delay = min(delay * 2, 60)
    raise LLMError("AI CLI 调用失败：" + "；".join(f"{k}：{v}" for k, v in errors.items()))


def _missing_reason(cfg: LLMConfig, name: str) -> str:
    where = cfg.cli_paths.get(name) or name
    if cfg.runner_socket:
        try:
            _runner_call(cfg, "POST", "/clis", {"paths": cfg.cli_paths})
            return f"服务器和宿主机 AI runner 上都找不到 {where}"
        except (httpx.HTTPError, CLIError, ValueError, OSError) as e:
            return f"本机找不到 {where}，也连不上宿主机 AI runner（{cfg.runner_socket}：{str(e)[:120]}），检查 purepick-ai-runner 服务"
    return f"找不到 {where}"


def _is_auth_error(msg: str) -> bool:
    m = msg.lower()
    return any(k in m for k in ("login", "log in", "authenticat", "unauthorized", "not logged", "auth required"))


# ---------------------------------------------------------------- HTTP API backend

def _api_json(cfg: LLMConfig, system: str, user: str, *, retries: int, temperature: float) -> dict:
    payload = {
        "model": cfg.model,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    headers = {"Authorization": f"Bearer {cfg.api_key}"}
    delay = 5.0
    last: Exception | None = None
    for _ in range(max(retries, 5)):
        try:
            r = httpx.post(f"{cfg.base_url}/chat/completions", json=payload, headers=headers, timeout=cfg.timeout)
            if r.status_code in (429, 500, 502, 503, 504):
                last = LLMError(f"HTTP {r.status_code}: {r.text[:200]}")
                time.sleep(delay)
                delay = min(delay * 2, 60)
                continue
            r.raise_for_status()
            return _loads_lenient(r.json()["choices"][0]["message"]["content"])
        except (httpx.HTTPError, ValueError, KeyError) as e:
            last = e
            time.sleep(delay)
            delay = min(delay * 2, 60)
    raise LLMError(f"大模型调用失败：{last}")


def _loads_lenient(text: str) -> dict:
    t = text.strip()
    start, end = t.find("{"), t.rfind("}")
    if start < 0 or end <= start:
        raise ValueError(f"没有 JSON：{t[:200]}")
    return json.loads(t[start : end + 1])


def probe(cfg: LLMConfig) -> list[dict]:
    """Try a tiny call on every configured CLI (or the API) and say which ones work."""
    sys_prompt, user = "你是连通性测试。", '回复 {"ok": true}'
    if cfg.backend == "api":
        try:
            ok = _api_json(cfg, sys_prompt, user, retries=1, temperature=0).get("ok") is True
            return [{"name": "api", "ok": ok, "detail": cfg.model if ok else "返回内容不对"}]
        except Exception as e:  # noqa: BLE001
            return [{"name": "api", "ok": False, "detail": str(e)[:300]}]
    have = available_clis(cfg)
    out = []
    for name in cfg.cli_order:
        if name not in have:
            out.append({"name": name, "ok": False, "detail": _missing_reason(cfg, name)})
            continue
        default_where = "本机" if _local(cfg, name) else "宿主机"
        try:
            one = LLMConfig(**{**cfg.__dict__, "timeout": min(cfg.timeout, 180.0)})
            text, where = _call_one_with_source(one, name, sys_prompt, user, web=False)
            ok = _loads_lenient(text).get("ok") is True
            out.append({"name": name, "ok": ok, "detail": f"{where}可用" if ok else f"{where}：返回内容不对"})
        except Exception as e:  # noqa: BLE001
            msg = str(e)[:300]
            detail = msg if msg.startswith("本机未登录，宿主机：") else f"{default_where}：{msg}"
            out.append({"name": name, "ok": False, "detail": detail})
    return out
