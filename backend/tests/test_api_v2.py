import os

os.environ["DATABASE_URL"] = "sqlite:///./data/test_api_v2.db"
os.environ["LLM_API_KEY"] = "test-key"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, engine  # noqa: E402
import app.denoise.judge as judge_mod  # noqa: E402
import app.denoise.summarize as sum_mod  # noqa: E402
from app import pipeline  # noqa: E402
from app.main import app  # noqa: E402


def fake_chat_json(cfg, system, user, **kw):
    import json

    if "results" in system:  # judge
        items = json.loads(user)["内容"]
        res = []
        for it in items:
            text = it["正文"] + it.get("追评", "")
            label = "useful" if ("噪音" in text or "追评" in it) else ("noise" if "师傅专业" in text else "irrelevant")
            res.append({"id": it["id"], "label": label, "noise_type": "fake" if label == "noise" else "none",
                        "confidence": 0.9, "reason": "测试", "facts": ["睡眠档 30 分贝"] if label == "useful" else []})
        return {"results": res}
    if "verdict" in system:
        return {"verdict": "可以买", "pros": [{"point": "安静", "ids": ["tmall:1"]}], "cons": [], "long_term": [], "install": []}
    return {"conclusion": "优先看 A", "ranking": [{"product_key": "tmall:111", "why": "证据多", "ids": []}],
            "common_issues": [], "buying_tips": [], "marketing_watch": "知乎营销多"}


@pytest.fixture()
def client(monkeypatch):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    monkeypatch.setattr(judge_mod, "chat_json", fake_chat_json)
    monkeypatch.setattr(sum_mod, "chat_json", fake_chat_json)
    # run analysis inline instead of in a thread
    monkeypatch.setattr(pipeline, "start_analysis", lambda tid, rejudge=False: pipeline.analyze_topic(tid, rejudge))
    monkeypatch.setattr("app.routers.topics.start_analysis", lambda tid, rejudge=False: pipeline.analyze_topic(tid, rejudge))
    with TestClient(app) as c:
        yield c


EXPORT = {
    "format": "purepick-dataset/v1",
    "items": [
        {"id": "tmall:1", "site": "tmall", "kind": "review", "topic": "新风系统", "content": "睡眠档噪音很低", "user": "a**1",
         "page_item_id": "111", "page_title": "远大新风机", "label": None},
        {"id": "tmall:2", "site": "tmall", "kind": "review", "topic": "新风系统", "content": "该用户未填写评价内容",
         "page_item_id": "111", "raw": {"appendedFeed": {"appendedFeedback": "三个月后冬天结露", "intervalDay": "92"}}},
        {"id": "tmall:3", "site": "tmall", "kind": "review", "topic": "新风系统", "content": "安装师傅专业，空气清新",
         "page_item_id": "111"},
        {"id": "zhihu:9", "site": "zhihu", "kind": "post", "topic": "新风系统", "content": "选购指南", "user": "某暖通",
         "label": {"label": "promo"}},
    ],
    "candidates": [{"site": "tmall", "id": "111", "price": 3999, "shop": "远大官方旗舰店", "title": "远大 新风机 SF250"}],
}


def test_import_analyze_report(client):
    r = client.post("/api/v1/topics/import", json=EXPORT)
    assert r.status_code == 200, r.text
    tid = r.json()["imported"]["新风系统"]["topic_id"]
    rep = client.get(f"/api/v1/topics/{tid}/report").json()
    assert rep["topic"]["status"] == "done", rep["topic"]
    assert rep["counts"]["useful"] == 2 and rep["counts"]["noise"] == 2  # zhihu:9 keeps the user's promo label
    p = rep["products"][0]
    assert p["price"] == 3999 and p["title"] == "远大 新风机 SF250" and p["followups"] == 1
    assert p["summary"]["verdict"] == "可以买"
    assert rep["summary"]["conclusion"] == "优先看 A"
    items = client.get(f"/api/v1/topics/{tid}/items", params={"label": "useful"}).json()["items"]
    assert {i["id"] for i in items} == {"tmall:1", "tmall:2"}
    assert any(i["append_content"] == "三个月后冬天结露" for i in items)
    assert client.get("/api/v1/topics").json()[0]["useful"] == 2


def test_reimport_keeps_judgment_unless_text_changed(client):
    tid = client.post("/api/v1/topics/import", json=EXPORT).json()["imported"]["新风系统"]["topic_id"]
    client.post("/api/v1/topics/import", json=EXPORT, params={"analyze": False})
    rep = client.get(f"/api/v1/topics/{tid}/report").json()
    assert rep["counts"]["pending"] == 0


def test_token_guard(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "purepick_access_token", "s3cret")
    assert client.get("/api/v1/topics").status_code == 401
    assert client.get("/api/v1/topics", headers={"X-PurePick-Token": "s3cret"}).status_code == 200
    assert client.get("/api/v1/health").status_code == 200


def test_bad_upload(client):
    assert client.post("/api/v1/topics/import", json={"foo": 1}).status_code == 400


def test_prices_history(client):
    exp = dict(EXPORT)
    exp["prices"] = [
        {"product_key": "tmall:111", "site": "tmall", "final_price": 3299, "final_label": "券后", "listed_price": 3699,
         "spec": "SF250", "topic": "新风系统", "captured_at": "2026-12-01T10:00:00Z"},
        {"product_key": "tmall:111", "site": "tmall", "final_price": 3199, "final_label": "券后", "listed_price": 3699,
         "spec": "SF250", "topic": "新风系统", "captured_at": "2026-12-09T10:00:00Z"},
        {"product_key": "tmall:111", "site": "tmall", "final_price": 3150, "final_label": "券后",
         "topic": "新风系统", "captured_at": "2026-12-09T18:00:00Z"},  # same day: replaces
        {"product_key": "jd:100222", "site": "jd", "final_price": 2999, "title": "远大 SF250 京东", "topic": "新风系统",
         "captured_at": "2026-12-09T10:00:00Z"},  # price-only product
    ]
    r = client.post("/api/v1/topics/import", json=exp, params={"analyze": False})
    assert r.json()["imported"]["新风系统"]["prices"] == 4
    tid = r.json()["imported"]["新风系统"]["topic_id"]
    rep = client.get(f"/api/v1/topics/{tid}/report").json()
    pi = {p["key"]: p["price_info"] for p in rep["products"]}
    assert pi["tmall:111"]["final"] == 3150 and pi["tmall:111"]["count"] == 2
    assert pi["tmall:111"]["min"] == 3150 and pi["tmall:111"]["max"] == 3299
    assert pi["jd:100222"]["final"] == 2999
