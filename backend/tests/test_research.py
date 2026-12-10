import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./data/test_api_v2.db")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.research as research_mod  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.denoise.llm import LLMConfig  # noqa: E402
from app.main import app  # noqa: E402

CALLS: list[tuple[str, bool]] = []


def fake_chat_json(cfg, system, user, web=False, **kw):
    CALLS.append((user[:20], web))
    if "主流品牌（5–8 个）" in user:
        return {"definition": {"name": "新风系统", "key_params": [{"param": "风量"}, {"param": "热交换效率"}]},
                "brands": [{"brand": "甲牌", "confidence": "high"}, {"brand": "乙牌", "confidence": "medium"}],
                "marketing_sources": [{"source": "知乎经销商", "pattern": "软文"}]}
    if "品牌：「乙牌」" in user:
        raise RuntimeError("网页打不开")
    if "品牌：「" in user:
        assert "风量、热交换效率" in user
        return {"brand": "甲牌", "series": [{"series": "S1", "models": [{"model": "A100", "verified": True}]}]}
    assert "甲牌" in user and web is False
    return {"summary": "选 A100", "candidates": [{"brand": "甲牌", "model": "A100", "aliases": ["A100Pro"], "search": "甲牌 A100"}]}


@pytest.fixture()
def client(monkeypatch):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    CALLS.clear()
    monkeypatch.setattr(research_mod, "chat_json", fake_chat_json)
    monkeypatch.setattr(research_mod, "start_research",
                        lambda rid: research_mod.run_research(rid, LLMConfig(cli_order=["claude"])))
    with TestClient(app) as c:
        yield c


def test_research_flow_cache_and_task(client):
    r = client.post("/api/v1/research", json={"category": " 新风系统 "}).json()
    assert r["cached"] is False
    got = client.get(f"/api/v1/research/{r['id']}").json()
    assert got["status"] == "done", got["status_detail"]
    assert got["category"] == "新风系统"
    assert set(got["data"]["lines"]) == {"甲牌", "乙牌"}
    assert "error" in got["data"]["lines"]["乙牌"]  # one brand failing keeps the rest
    assert got["data"]["selection"]["candidates"][0]["model"] == "A100"
    assert got["topic_id"] and got["collect_status"] == "pending"
    assert all(web for _, web in CALLS[:3])

    # same category again: cached, no new calls
    n = len(CALLS)
    again = client.post("/api/v1/research", json={"category": "新风系统"}).json()
    assert again["cached"] is True and again["id"] == r["id"] and len(CALLS) == n

    task = client.get("/api/v1/tasks/next").json()["task"]
    assert task["topic"] == "新风系统" and task["candidates"][0]["search"] == "甲牌 A100"
    client.post(f"/api/v1/research/{r['id']}/collect", json={"status": "done", "detail": "采到 12 条"})
    assert client.get("/api/v1/tasks/next").json()["task"] is None

    lst = client.get("/api/v1/research").json()
    assert lst[0]["candidates"] == 1


def test_resume_keeps_finished_stages(client, monkeypatch):
    def boom(cfg, system, user, web=False, **kw):
        if "严选出 6–10 个候选型号" in user:
            raise RuntimeError("限流")
        return fake_chat_json(cfg, system, user, web=web)

    monkeypatch.setattr(research_mod, "chat_json", boom)
    r = client.post("/api/v1/research", json={"category": "洗碗机"}).json()
    got = client.get(f"/api/v1/research/{r['id']}").json()
    assert got["status"] == "failed" and "brands" in got["data"]
    monkeypatch.setattr(research_mod, "chat_json", fake_chat_json)
    CALLS.clear()
    client.post(f"/api/v1/research/{r['id']}/resume")
    got = client.get(f"/api/v1/research/{r['id']}").json()
    assert got["status"] == "done"
    assert len(CALLS) == 2  # 乙牌 (it failed before) + selection; definition and 甲牌 reused


def test_run_log_records_steps_and_failure(client, monkeypatch):
    def boom(cfg, system, user, web=False, log=None, **kw):
        if log:
            log("调用 agy（联网检索），第 1 次")
        if "严选出 6–10 个候选型号" in user:
            raise RuntimeError("AI CLI 调用失败：agy：agy 返回了空回复（状态 DONE，3 轮，退出码 0）")
        return fake_chat_json(cfg, system, user, web=web)

    monkeypatch.setattr(research_mod, "chat_json", boom)
    r = client.post("/api/v1/research", json={"category": "净水器"}).json()
    got = client.get(f"/api/v1/research/{r['id']}").json()
    msgs = [e["msg"] for e in got["data"]["log"]]
    assert got["status"] == "failed"
    assert any(m.startswith("开始调研「净水器」") for m in msgs)
    assert "第 3 步：根据调研结果严选候选型号" in msgs
    assert "调用 agy（联网检索），第 1 次" in msgs
    assert "空回复" in msgs[-1] and msgs[-1].startswith("调研中断")
