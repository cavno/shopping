from __future__ import annotations

import json
import re
from typing import Any
import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.models import RuntimeSetting


def get_runtime_setting(db: Session | None, key: str, default: str = "") -> str:
    if db is not None:
        row = db.get(RuntimeSetting, key)
        if row is not None and row.value != "":
            return row.value
    return default


def resolve_llm_config(db: Session | None = None) -> tuple[str, str, str]:
    base_url = get_runtime_setting(db, "llm_api_base_url", settings.llm_api_base_url).rstrip("/")
    api_key = get_runtime_setting(db, "llm_api_key", settings.llm_api_key).strip()
    model = get_runtime_setting(db, "llm_model", settings.llm_model).strip()
    return base_url, api_key, model


def _extract_json_block(text: str) -> dict[str, Any] | None:
    text = text.strip()
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, flags=re.DOTALL)
    if match:
        try:
            parsed = json.loads(match.group(1))
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(text[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass
    return None


async def chat_json(
    system_prompt: str,
    user_prompt: str,
    db: Session | None = None,
    temperature: float = 0.2,
) -> dict[str, Any] | None:
    """
    Calls any OpenAI-compatible /chat/completions endpoint (DeepSeek, Qwen/DashScope,
    OpenAI, Gemini OpenAI endpoint, local Ollama). Returns None cleanly if unconfigured or unreachable.
    """
    base_url, api_key, model = resolve_llm_config(db)
    if not api_key and "localhost" not in base_url and "127.0.0.1" not in base_url:
        return None

    url = f"{base_url}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    payload = {
        "model": model,
        "temperature": temperature,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    try:
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            return _extract_json_block(content)
    except Exception:
        return None


async def test_llm_connection(db: Session | None = None) -> tuple[bool, str]:
    base_url, api_key, model = resolve_llm_config(db)
    if not api_key and "localhost" not in base_url and "127.0.0.1" not in base_url:
        return False, "尚未填写 LLM API Key（如使用本地 Ollama，可将 Base URL 设为 http://localhost:11434/v1）"

    url = f"{base_url}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    payload = {
        "model": model,
        "max_tokens": 32,
        "messages": [{"role": "user", "content": "请回复 OK"}],
    }
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code >= 400:
                return False, f"接口返回 HTTP {resp.status_code}: {resp.text[:200]}"
            data = resp.json()
            reply = data.get("choices", [{}])[0].get("message", {}).get("content", "")
            return True, f"连接成功（模型：{model}，响应：{reply.strip()[:40]}）"
    except Exception as exc:
        return False, f"连接失败：{exc}"
