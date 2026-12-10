import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./data/test_api_v2.db")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.routers.ai as ai_router  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.denoise.llm import LLMConfig  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c


def test_save_mask_and_use(client, monkeypatch):
    s = client.get("/api/v1/ai-settings").json()["settings"]
    assert s["backend"] in ("cli", "api") and "api_key" not in s["api"]

    r = client.put("/api/v1/ai-settings", json={
        "backend": "api", "cli_order": ["codex", "agy", "bogus"],
        "cli": {"agy": {"path": "/home/rr/.local/bin/agy", "model": "m1"}},
        "api": {"provider": "deepseek", "base_url": "https://api.deepseek.com/v1", "model": "deepseek-chat",
                "api_key": "sk-secret-123456"}}).json()["settings"]
    assert r["cli_order"] == ["codex", "agy"]
    assert r["api"]["api_key_set"] and r["api"]["api_key_hint"] == "…3456"
    assert "sk-secret" not in str(r)

    cfg = LLMConfig.from_env()
    assert cfg.backend == "api" and cfg.api_key == "sk-secret-123456" and cfg.model == "deepseek-chat"

    # an empty key keeps the saved one; clear_key removes it
    client.put("/api/v1/ai-settings", json={"api": {"model": "deepseek-reasoner", "api_key": ""}})
    assert LLMConfig.from_env().api_key == "sk-secret-123456"
    client.put("/api/v1/ai-settings", json={"backend": "cli"})
    cfg = LLMConfig.from_env()
    assert cfg.cli_paths == {"agy": "/home/rr/.local/bin/agy"} and cfg.cli_models["agy"] == "m1"

    seen = {}
    monkeypatch.setattr(ai_router, "probe", lambda c: seen.setdefault("cfg", c) and [{"name": "agy", "ok": True, "detail": ""}])
    out = client.post("/api/v1/ai-settings/test", json={"cli_order": ["claude"]}).json()
    assert out["results"][0]["ok"] and seen["cfg"].cli_order == ["claude"]
    assert LLMConfig.from_env().cli_order == ["codex", "agy"]  # testing does not save

    client.delete("/api/v1/ai-settings")
    assert LLMConfig.from_env().cli_paths == {}
    assert LLMConfig.from_env().cli_models["agy"] == "gemini-4-neon-high"

    monkeypatch.setattr("app.ai_settings.settings.agy_path", "/home/rr/.local/bin/agy")
    assert LLMConfig.from_env().cli_paths == {"agy": "/home/rr/.local/bin/agy"}

    body = client.get("/api/v1/ai-settings").json()
    assert "gemini-4-neon-high" in body["models"]["agy"] and len(body["models"]["agy"]) >= 19

    monkeypatch.setattr(ai_router, "agy_models", lambda cfg, force=False: (["gemini-4-neon-xhigh", "gemini-4-neon-high"], "live"))
    m = client.get("/api/v1/ai-settings/models?force=true").json()
    assert m == {"agy": ["gemini-4-neon-xhigh", "gemini-4-neon-high"], "source": "live"}

