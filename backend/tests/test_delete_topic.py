import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./data/test_api_v2.db")
os.environ.setdefault("LLM_API_KEY", "test-key")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

import app.denoise.judge as judge_mod  # noqa: E402
import app.denoise.summarize as sum_mod  # noqa: E402
import app.research as research_mod  # noqa: E402
from app import pipeline  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.denoise.llm import LLMConfig  # noqa: E402
from app.main import app  # noqa: E402
from app.models import DeletedTopic, Item, PricePoint, Product, Research, Topic  # noqa: E402
from tests.test_api_v2 import EXPORT, fake_chat_json as fake_judge  # noqa: E402
from tests.test_research import fake_chat_json as fake_research  # noqa: E402


@pytest.fixture()
def client(monkeypatch):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    monkeypatch.setattr(judge_mod, "chat_json", fake_judge)
    monkeypatch.setattr(sum_mod, "chat_json", fake_judge)
    monkeypatch.setattr(research_mod, "chat_json", fake_research)
    monkeypatch.setattr(research_mod, "start_research",
                        lambda rid: research_mod.run_research(rid, LLMConfig(cli_order=["claude"])))
    monkeypatch.setattr("app.routers.topics.start_analysis", lambda tid, rejudge=False: pipeline.analyze_topic(tid, rejudge))
    with TestClient(app) as c:
        yield c


def counts():
    with SessionLocal() as db:
        return {m.__tablename__: db.scalar(select(func.count()).select_from(m))
                for m in (Research, Topic, Item, Product, PricePoint)}


EXPORT_WITH_PRICE = {**EXPORT, "prices": [{"product_key": "tmall:111", "final_price": 3799, "topic": "新风系统",
                                           "captured_at": "2026-12-10T08:00:00Z"}]}


def researched_and_collected(client) -> int:
    r = client.post("/api/v1/research", json={"category": "新风系统"}).json()
    # a second (fresh) run of the same category shares the topic
    client.post("/api/v1/research", json={"category": "新风系统", "fresh": True})
    assert client.post("/api/v1/topics/import", json=EXPORT_WITH_PRICE).status_code == 200
    # another topic that must survive
    other = {"items": [{**EXPORT["items"][0], "id": "tmall:99", "topic": "洗碗机"}]}
    assert client.post("/api/v1/topics/import", json=other).status_code == 200
    return r["id"]


def test_delete_done_research_removes_everything(client):
    rid = researched_and_collected(client)
    before = counts()
    assert before["research"] == 2 and before["items"] == 5 and before["price_points"] == 1

    pv = client.get(f"/api/v1/research/{rid}/delete-preview").json()
    assert pv == {"names": ["新风系统"], "research": 2, "topics": 1, "items": 4, "products": 1, "prices": 1, "running": ""}

    res = client.delete(f"/api/v1/research/{rid}").json()
    assert res["deleted"] and res["research"] == 2 and res["items"] == 4

    after = counts()
    assert after == {"research": 0, "topics": 1, "items": 1, "products": 1, "price_points": 0}
    assert client.get("/api/v1/topics").json()[0]["name"] == "洗碗机"
    assert client.get(f"/api/v1/research/{rid}").status_code == 404
    # the 30-day reuse can't hand back the deleted run
    again = client.post("/api/v1/research", json={"category": "新风系统"}).json()
    assert again["cached"] is False

    tomb = client.get("/api/v1/deleted-topics").json()["deleted"]
    assert [t["name"] for t in tomb] == ["新风系统"]
    since = client.get("/api/v1/deleted-topics", params={"since": tomb[0]["deleted_at"]}).json()
    assert since["deleted"] == []


def test_delete_interrupted_research(client, monkeypatch):
    def boom(cfg, system, user, web=False, **kw):
        if "严选出 6–10 个候选型号" in user:
            raise RuntimeError("限流")
        return fake_research(cfg, system, user, web=web)

    monkeypatch.setattr(research_mod, "chat_json", boom)
    r = client.post("/api/v1/research", json={"category": "净水器"}).json()
    assert client.get(f"/api/v1/research/{r['id']}").json()["status"] == "failed"
    assert client.delete(f"/api/v1/research/{r['id']}").json()["research"] == 1
    assert counts()["research"] == 0


def test_delete_manual_topic_also_removes_runs_of_that_name(client):
    researched_and_collected(client)
    tid = next(t["id"] for t in client.get("/api/v1/topics").json() if t["name"] == "新风系统")
    res = client.delete(f"/api/v1/topics/{tid}").json()
    assert res["research"] == 2 and res["topics"] == 1
    assert counts()["research"] == 0
    assert client.get(f"/api/v1/topics/{tid}/report").status_code == 404


def test_running_topic_is_refused(client):
    with SessionLocal() as db:
        db.add(Research(category="洗衣机", status="running", data={}))
        t = Topic(name="空调", status="running")
        db.add(t)
        db.commit()
        rid = db.scalar(select(Research.id))
        tid = t.id
    assert "正在调研中" in client.get(f"/api/v1/research/{rid}/delete-preview").json()["running"]
    r = client.delete(f"/api/v1/research/{rid}")
    assert r.status_code == 409 and "正在调研中" in r.json()["detail"]
    r = client.delete(f"/api/v1/topics/{tid}")
    assert r.status_code == 409 and "去噪分析中" in r.json()["detail"]
    assert counts()["research"] == 1 and counts()["topics"] == 1
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(DeletedTopic)) == 0


def test_late_upload_from_job_started_before_delete_is_refused(client):
    tid = client.post("/api/v1/topics/import", json=EXPORT, params={"analyze": False}).json()["imported"]["新风系统"]["topic_id"]
    started = "2020-01-01T00:00:00Z"
    assert client.delete(f"/api/v1/topics/{tid}").status_code == 200
    # the extension resumes the old job and uploads what it collected: the topic must not come back
    r = client.post("/api/v1/topics/import", json=EXPORT, params={"analyze": False, "topic": "新风系统", "started_at": started})
    assert r.status_code == 409
    assert counts()["topics"] == 0
    # a job started after the delete (a new research of the same category) may upload
    later = client.get("/api/v1/deleted-topics").json()["now"]
    r = client.post("/api/v1/topics/import", json=EXPORT, params={"analyze": False, "topic": "新风系统", "started_at": later})
    assert r.status_code == 200
    # incremental uploads merge into the same topic
    more = {"items": [{**EXPORT["items"][0], "id": "tmall:77"}]}
    r = client.post("/api/v1/topics/import", json=more, params={"analyze": False, "topic": "新风系统", "started_at": later})
    assert r.json()["imported"]["新风系统"]["added"] == 1
    assert counts()["items"] == 5
