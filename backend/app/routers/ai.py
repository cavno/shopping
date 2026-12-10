from __future__ import annotations

from fastapi import APIRouter, Body, HTTPException
from fastapi.concurrency import run_in_threadpool

from app import ai_settings
from app.ai_cli import AGY_DEFAULT_MODELS
from app.denoise.llm import LLMConfig, LLMError, agy_models, probe

router = APIRouter(prefix="/api/v1/ai-settings", tags=["ai"])


@router.get("")
def get_settings() -> dict:
    return {
        "settings": ai_settings.public(ai_settings.effective()),
        "defaults": ai_settings.public(ai_settings.defaults()),
        "models": {"agy": list(AGY_DEFAULT_MODELS)},
    }


@router.get("/models")
async def list_models(force: bool = False, agy_path: str = "", runner_socket: str = "") -> dict:
    """Query live feasible Antigravity CLI models (or fall back to the full built-in list)."""
    conf = ai_settings.effective()
    patch: dict = {"backend": "cli"}
    if agy_path.strip():
        patch["cli"] = {"agy": {"path": agy_path.strip()}}
    if runner_socket.strip():
        patch["runner_socket"] = runner_socket.strip()
    conf = ai_settings._merge(conf, ai_settings._clean(patch))
    cfg = LLMConfig.from_conf(conf)
    models, source = await run_in_threadpool(agy_models, cfg, force=force)
    return {"agy": models, "source": source}


@router.put("")
def put_settings(body: dict = Body(...)) -> dict:
    return {"settings": ai_settings.public(ai_settings.save(body))}


@router.delete("")
def reset_settings() -> dict:
    """Forget what was saved on the page and go back to the .env values."""
    return {"settings": ai_settings.public(ai_settings.reset())}


@router.post("/test")
async def test_settings(body: dict | None = Body(None)) -> dict:
    """Try the saved settings, or unsaved ones from the dialog (the saved API key is used when none is given)."""
    conf = ai_settings.effective()
    if body:
        patch = ai_settings._clean(body)
        conf = ai_settings._merge(conf, patch)
    try:
        cfg = LLMConfig.from_conf(conf)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    return {"results": await run_in_threadpool(probe, cfg)}
