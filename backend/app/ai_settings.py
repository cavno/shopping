"""AI configuration: .env gives the defaults, the settings dialog on the website overrides them."""
from __future__ import annotations

import copy

from app.config import settings
from app.database import SessionLocal
from app.models import AppSetting

CLI_NAMES = ("agy", "claude", "codex")
KEY = "ai"


def defaults() -> dict:
    return {
        "backend": (settings.ai_backend or "cli").strip().lower(),
        "cli_order": [c.strip() for c in settings.ai_cli_order.split(",") if c.strip() in CLI_NAMES] or list(CLI_NAMES),
        "cli": {
            "agy": {"path": settings.agy_path, "model": settings.agy_model},
            "claude": {"path": settings.claude_path, "model": settings.claude_model},
            "codex": {"path": settings.codex_path, "model": settings.codex_model},
        },
        "cli_timeout": int(settings.ai_cli_timeout_seconds),
        "runner_socket": settings.ai_runner_socket,
        # what headless agy may do: run these commands (to fetch pages), or everything (opt-in)
        "agy_commands": "curl,wget",
        "agy_skip_permissions": False,
        "api": {
            "provider": "custom",
            "base_url": settings.llm_api_base_url,
            "api_key": settings.llm_api_key,
            "model": settings.llm_model,
            "timeout": int(settings.llm_timeout_seconds),
        },
    }


def _merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        elif v is not None:
            out[k] = v
    return out


def overrides() -> dict:
    with SessionLocal() as db:
        row = db.get(AppSetting, KEY)
        return dict(row.value) if row else {}


def effective() -> dict:
    return _merge(defaults(), overrides())


def _clean(patch: dict) -> dict:
    """Keep only known fields with sane types."""
    out: dict = {}
    if patch.get("backend") in ("cli", "api"):
        out["backend"] = patch["backend"]
    if isinstance(patch.get("cli_order"), list):
        order = [c for c in patch["cli_order"] if c in CLI_NAMES]
        out["cli_order"] = list(dict.fromkeys(order)) or list(CLI_NAMES)
    if isinstance(patch.get("cli"), dict):
        out["cli"] = {n: {k: str(v).strip()[:300] for k, v in (patch["cli"].get(n) or {}).items() if k in ("path", "model")}
                      for n in CLI_NAMES if isinstance(patch["cli"].get(n), dict)}
    for k, lo, hi in (("cli_timeout", 60, 3600),):
        if isinstance(patch.get(k), (int, float)):
            out[k] = int(min(max(patch[k], lo), hi))
    if isinstance(patch.get("runner_socket"), str):
        out["runner_socket"] = patch["runner_socket"].strip()[:300]
    if isinstance(patch.get("agy_commands"), str):
        out["agy_commands"] = ",".join(c.strip() for c in patch["agy_commands"].replace("，", ",").split(",") if c.strip())[:300]
    if isinstance(patch.get("agy_skip_permissions"), bool):
        out["agy_skip_permissions"] = patch["agy_skip_permissions"]
    if isinstance(patch.get("api"), dict):
        a = patch["api"]
        api = {k: str(a[k]).strip()[:500] for k in ("provider", "base_url", "model") if k in a}
        if a.get("api_key"):  # empty means "keep the saved key"
            api["api_key"] = str(a["api_key"]).strip()[:500]
        if a.get("clear_key"):
            api["api_key"] = ""
        if isinstance(a.get("timeout"), (int, float)):
            api["timeout"] = int(min(max(a["timeout"], 10), 600))
        out["api"] = api
    return out


def save(patch: dict) -> dict:
    with SessionLocal() as db:
        row = db.get(AppSetting, KEY)
        merged = _merge(dict(row.value) if row else {}, _clean(patch))
        if row:
            row.value = merged
        else:
            db.add(AppSetting(key=KEY, value=merged))
        db.commit()
    return effective()


def reset() -> dict:
    with SessionLocal() as db:
        row = db.get(AppSetting, KEY)
        if row:
            db.delete(row)
            db.commit()
    return effective()


def public(conf: dict) -> dict:
    """What the page may see: never the API key itself."""
    out = copy.deepcopy(conf)
    key = out["api"].pop("api_key", "") or ""
    out["api"]["api_key_set"] = bool(key)
    out["api"]["api_key_hint"] = f"…{key[-4:]}" if len(key) >= 8 else ""
    return out
