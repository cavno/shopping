"""Minimal client for any OpenAI-compatible chat endpoint (Gemini, DeepSeek, Qwen, Ollama...)."""
from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass

import httpx

GEMINI_OPENAI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai"


@dataclass
class LLMConfig:
    base_url: str
    api_key: str
    model: str
    timeout: float = 120.0

    @classmethod
    def from_env(cls) -> "LLMConfig":
        """PUREPICK_LLM_BASE_URL / PUREPICK_LLM_API_KEY / PUREPICK_LLM_MODEL,
        falling back to GEMINI_API_KEY with Gemini's OpenAI-compatible endpoint."""
        key = os.environ.get("PUREPICK_LLM_API_KEY") or os.environ.get("GEMINI_API_KEY", "")
        base = os.environ.get("PUREPICK_LLM_BASE_URL") or GEMINI_OPENAI_BASE
        model = os.environ.get("PUREPICK_LLM_MODEL") or "gemini-flash-latest"
        if not key:
            raise RuntimeError("未配置大模型 API Key（PUREPICK_LLM_API_KEY 或 GEMINI_API_KEY）")
        return cls(base_url=base.rstrip("/"), api_key=key, model=model)


class LLMError(RuntimeError):
    pass


def chat_json(cfg: LLMConfig, system: str, user: str, *, retries: int = 5, temperature: float = 0.0) -> dict:
    """Call the chat endpoint asking for a JSON object; retry on rate limits and bad JSON."""
    payload = {
        "model": cfg.model,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    headers = {"Authorization": f"Bearer {cfg.api_key}"}
    delay = 5.0
    last: Exception | None = None
    for _ in range(retries):
        try:
            r = httpx.post(f"{cfg.base_url}/chat/completions", json=payload, headers=headers, timeout=cfg.timeout)
            if r.status_code in (429, 500, 502, 503, 504):
                last = LLMError(f"HTTP {r.status_code}: {r.text[:200]}")
                time.sleep(delay)
                delay = min(delay * 2, 60)
                continue
            r.raise_for_status()
            text = r.json()["choices"][0]["message"]["content"]
            return _loads_lenient(text)
        except (httpx.HTTPError, ValueError, KeyError) as e:
            last = e
            time.sleep(delay)
            delay = min(delay * 2, 60)
    raise LLMError(f"大模型调用失败：{last}")


def _loads_lenient(text: str) -> dict:
    t = text.strip()
    if t.startswith("```"):
        t = t.strip("`")
        t = t[t.find("{"):]
    start, end = t.find("{"), t.rfind("}")
    return json.loads(t[start : end + 1])
