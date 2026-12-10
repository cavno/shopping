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
from app.ai_cli import CLI_NAMES, CLIError, run_cli


class LLMError(RuntimeError):
    pass


@dataclass
class LLMConfig:
    backend: str = "cli"  # "cli" or "api"
    cli_order: list[str] = field(default_factory=lambda: list(CLI_NAMES))
    cli_models: dict[str, str] = field(default_factory=dict)
    base_url: str = GEMINI_OPENAI_BASE
    api_key: str = ""
    model: str = ""
    timeout: float = 600.0

    @property
    def label(self) -> str:
        """Short name stored with each judgement, e.g. 'claude-cli' or 'gemini-flash-latest'."""
        if self.backend == "api":
            return self.model
        avail = available_clis(self.cli_order)
        return f"{avail[0]}-cli" if avail else "cli"

    @classmethod
    def from_env(cls) -> "LLMConfig":
        from app.config import settings

        backend = (settings.ai_backend or "cli").strip().lower()
        if backend == "api":
            key = settings.llm_api_key or os.environ.get("GEMINI_API_KEY", "")
            if not key:
                raise LLMError("AI_BACKEND=api 但未配置 LLM_API_KEY")
            return cls(
                backend="api",
                base_url=(settings.llm_api_base_url or GEMINI_OPENAI_BASE).rstrip("/"),
                api_key=key,
                model=settings.llm_model,
                timeout=float(settings.llm_timeout_seconds),
            )
        order = [c.strip() for c in settings.ai_cli_order.split(",") if c.strip() in CLI_NAMES]
        models = {"claude": settings.claude_model, "codex": settings.codex_model, "agy": settings.agy_model}
        return cls(
            backend="cli",
            cli_order=order or list(CLI_NAMES),
            cli_models={k: v for k, v in models.items() if v},
            timeout=float(settings.ai_cli_timeout_seconds),
        )


def _runner():
    from app.config import settings

    return settings.ai_runner_socket.strip()


def _runner_call(method: str, path: str, body: dict | None = None, timeout: float = 30.0) -> dict:
    """The host-side runner (deploy/ai-runner) listens on a Unix socket mounted into the container."""
    transport = httpx.HTTPTransport(uds=_runner())
    with httpx.Client(transport=transport, base_url="http://runner", timeout=timeout) as c:
        r = c.request(method, path, json=body)
        data = r.json()
        if r.status_code != 200:
            raise CLIError(data.get("error") or f"HTTP {r.status_code}")
        return data


def available_clis(order: list[str] | tuple[str, ...] = CLI_NAMES) -> list[str]:
    if _runner():
        try:
            have = set(_runner_call("GET", "/clis").get("clis", []))
        except (httpx.HTTPError, CLIError, ValueError, OSError):
            have = set()
        return [c for c in order if c in have or shutil.which(c)]
    return [c for c in order if shutil.which(c)]


def chat_json(cfg: LLMConfig, system: str, user: str, *, web: bool = False, retries: int = 3,
              temperature: float = 0.0) -> dict:
    """Ask for one JSON object. web=True lets CLI agents search and read web pages."""
    if cfg.backend == "api":
        if web:
            raise LLMError("网页检索需要 CLI（AI_BACKEND=cli）")
        return _api_json(cfg, system, user, retries=retries, temperature=temperature)
    return cli_json(cfg, system, user, web=web, retries=retries)


# ---------------------------------------------------------------- CLI backend

def _call_one(name: str, system: str, user: str, *, web: bool, model: str, timeout: float) -> str:
    if _runner() and not shutil.which(name):
        out = _runner_call("POST", "/run", {"name": name, "system": system, "user": user, "web": web,
                                            "model": model, "timeout": timeout}, timeout=timeout + 30)
        return out["text"]
    return run_cli(name, system, user, web=web, model=model, timeout=timeout)


def cli_json(cfg: LLMConfig, system: str, user: str, *, web: bool = False, retries: int = 3) -> dict:
    clis = available_clis(cfg.cli_order)
    # say why a preferred CLI was skipped, e.g. the host runner for agy is not reachable
    errors: dict[str, str] = {n: _missing_reason(n) for n in cfg.cli_order if n not in clis}
    if not clis:
        raise LLMError("服务器上没有可用的 AI CLI：" + "；".join(f"{k}：{v}" for k, v in errors.items()))
    for name in clis:
        delay = 5.0
        for _ in range(max(1, retries)):
            try:
                text = _call_one(name, system, user, web=web, model=cfg.cli_models.get(name, ""), timeout=cfg.timeout)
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


def _missing_reason(name: str) -> str:
    if name == "agy" and _runner():
        try:
            _runner_call("GET", "/clis")
            return "宿主机上的 AI runner 在运行，但没有找到 agy（检查 agy 是否装在 rr 的 ~/.local/bin）"
        except (httpx.HTTPError, CLIError, ValueError, OSError) as e:
            return f"连不上宿主机 AI runner（{_runner()}：{str(e)[:120]}），检查 purepick-ai-runner 服务"
    return "未安装"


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
