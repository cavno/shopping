from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.engine.llm_client import get_runtime_setting, resolve_llm_config, test_llm_connection
from app.models import RuntimeSetting
from app.providers.registry import PUBLIC_SEARCH_PROVIDER
from app.schemas import GenericActionResult, RuntimeSettingsOut, RuntimeSettingsUpdate


router = APIRouter(prefix="/api/v1/settings", tags=["settings"])


def _mask_secret(secret: str) -> str:
    s = secret.strip()
    if not s:
        return ""
    if len(s) <= 8:
        return "*" * len(s)
    return f"{s[:4]}••••{s[-4:]}"


def _upsert_setting(db: Session, key: str, value: str | None) -> None:
    if value is None:
        return
    row = db.get(RuntimeSetting, key)
    if row is None:
        db.add(RuntimeSetting(key=key, value=value.strip()))
    else:
        row.value = value.strip()


def _build_settings_out(db: Session) -> RuntimeSettingsOut:
    base_url, api_key, model = resolve_llm_config(db)
    tb_key = get_runtime_setting(db, "taobao_app_key", settings.taobao_app_key)
    tb_sec = get_runtime_setting(db, "taobao_app_secret", settings.taobao_app_secret)
    tb_adz = get_runtime_setting(db, "taobao_adzone_id", settings.taobao_adzone_id)

    jd_key = get_runtime_setting(db, "jd_app_key", settings.jd_app_key)
    jd_sec = get_runtime_setting(db, "jd_app_secret", settings.jd_app_secret)

    pdd_id = get_runtime_setting(db, "pdd_client_id", settings.pdd_client_id)
    pdd_sec = get_runtime_setting(db, "pdd_client_secret", settings.pdd_client_secret)

    search_mode, _ = PUBLIC_SEARCH_PROVIDER.get_mode(db)
    searxng = get_runtime_setting(db, "searxng_base_url", settings.searxng_base_url)
    tavily = get_runtime_setting(db, "tavily_api_key", settings.tavily_api_key)

    return RuntimeSettingsOut(
        llm_api_base_url=base_url,
        llm_model=model,
        llm_api_key_set=bool(api_key),
        llm_api_key_masked=_mask_secret(api_key),
        taobao_configured=bool(tb_key and tb_sec and tb_adz),
        jd_configured=bool(jd_key and jd_sec),
        pdd_configured=bool(pdd_id and pdd_sec),
        search_provider=search_mode,
        searxng_base_url=searxng,
        tavily_configured=bool(tavily),
    )


@router.get("", response_model=RuntimeSettingsOut)
def read_settings(db: Session = Depends(get_db)) -> RuntimeSettingsOut:
    return _build_settings_out(db)


@router.put("", response_model=RuntimeSettingsOut)
def update_settings(payload: RuntimeSettingsUpdate, db: Session = Depends(get_db)) -> RuntimeSettingsOut:
    for field_name in payload.model_fields:
        val = getattr(payload, field_name)
        if val is not None:
            _upsert_setting(db, field_name, val)
    db.commit()
    return _build_settings_out(db)


@router.post("/test-llm", response_model=GenericActionResult)
async def test_llm(db: Session = Depends(get_db)) -> GenericActionResult:
    ok, msg = await test_llm_connection(db)
    return GenericActionResult(ok=ok, message=msg)
