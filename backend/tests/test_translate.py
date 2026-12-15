import json
import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./data/test_api_v2.db")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.denoise.judge as judge_mod  # noqa: E402
import app.denoise.summarize as sum_mod  # noqa: E402
import app.denoise.translate as tr_mod  # noqa: E402
from app import pipeline  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.denoise.llm import LLMConfig  # noqa: E402
from app.main import app  # noqa: E402

SEEN: dict = {"judge": [], "translate": [], "orders": []}

ZH = {"amazon:R1": "很安静，但 6 个月后滤网报警，替换滤网 $60（约 430 元）。",
      "amazon:R2": "很好。"}


def fake_translate(cfg, system, user, **kw):
    SEEN["orders"].append(list(cfg.cli_order))
    items = json.loads(user)["评论"]
    SEEN["translate"].append([i["id"] for i in items])
    return {"results": [{"id": i["id"], "content": ZH[i["id"]], "append": ""} for i in items]}


def fake_judge(cfg, system, user, **kw):
    items = json.loads(user)["内容"]
    SEEN["judge"].extend(items)
    return {"results": [{"id": i["id"], "label": "useful", "noise_type": "none", "confidence": 0.9, "reason": "测试",
                         "facts": []} for i in items]}


def fake_sum(cfg, system, user, **kw):
    if "verdict" in system:
        SEEN["product_payload"] = json.loads(user)
        return {"verdict": "可以买", "pros": [], "cons": [], "long_term": [], "install": []}
    SEEN["topic_payload"] = json.loads(user)
    return {"conclusion": "看情况", "ranking": [], "common_issues": [], "buying_tips": [], "marketing_watch": ""}


@pytest.fixture()
def client(monkeypatch):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    for k in SEEN:
        SEEN[k] = []
    monkeypatch.setattr(tr_mod, "chat_json", fake_translate)
    monkeypatch.setattr(judge_mod, "chat_json", fake_judge)
    monkeypatch.setattr(sum_mod, "chat_json", fake_sum)
    monkeypatch.setattr(LLMConfig, "from_env", classmethod(lambda cls: LLMConfig(cli_order=["claude", "agy", "codex"])))
    monkeypatch.setattr("app.routers.topics.start_analysis", lambda tid, rejudge=False: pipeline.analyze_topic(tid, rejudge))
    with TestClient(app) as c:
        yield c


EXPORT = {
    "format": "purepick-dataset/v1",
    "items": [
        {"id": "amazon:R1", "site": "amazon", "kind": "review", "topic": "空气净化器", "lang": "en",
         "content": "Quiet\nVery quiet, but after 6 months the filter alarm came on and a new filter is $60.",
         "user": "Pat", "score": 4, "verified_purchase": True, "page_item_id": "B0TEST1234", "page_title": "Jiapai A100"},
        {"id": "amazon:R2", "site": "amazon", "kind": "review", "topic": "空气净化器", "lang": "en",
         "content": "Great product, works as described, would recommend to anyone.", "vine": True,
         "page_item_id": "B0TEST1234"},
        {"id": "jd:1", "site": "jd", "kind": "review", "topic": "空气净化器", "content": "用了半年滤网要换，挺贵",
         "page_item_id": "100"},
    ],
    "candidates": [{"site": "amazon", "id": "B0TEST1234", "price": 199.99, "currency": "USD", "title": "Jiapai A100 Pro"}],
}


def test_english_reviews_are_translated_with_agy_first_and_judged_in_chinese(client):
    tid = client.post("/api/v1/topics/import", json=EXPORT).json()["imported"]["空气净化器"]["topic_id"]
    assert SEEN["translate"] == [["amazon:R1", "amazon:R2"]]  # the Chinese review is not sent
    assert SEEN["orders"][0][0] == "agy"  # agy first even though the settings say claude first
    judged = {i["id"]: i for i in SEEN["judge"]}
    assert judged["amazon:R1"]["正文"] == ZH["amazon:R1"]
    assert judged["amazon:R1"]["原文语言"] == "英文（AI 翻译）" and judged["amazon:R1"]["已验证购买"] is True
    assert judged["amazon:R2"]["Vine 免费试用"] is True
    assert judged["amazon:R1"]["来源"] == "美国亚马逊"

    items = client.get(f"/api/v1/topics/{tid}/items", params={"product_key": "amazon:B0TEST1234"}).json()["items"]
    r1 = next(i for i in items if i["id"] == "amazon:R1")
    assert r1["content"] == ZH["amazon:R1"] and r1["original_content"].startswith("Quiet")
    assert r1["lang"] == "en"

    rep = client.get(f"/api/v1/topics/{tid}/report").json()
    p = next(p for p in rep["products"] if p["key"] == "amazon:B0TEST1234")
    assert p["currency"] == "USD" and p["price"] == 199.99
    brief = next(b for b in SEEN["topic_payload"]["候选商品"] if b["product_key"] == "amazon:B0TEST1234")
    assert brief["到手价"] is None and brief["海外标价"] == "199.99 USD"
    assert "正文" in SEEN["product_payload"]["评论"][0]


def test_reimport_keeps_translation_and_does_not_retranslate(client):
    client.post("/api/v1/topics/import", json=EXPORT)
    client.post("/api/v1/topics/import", json=EXPORT)
    assert SEEN["translate"] == [["amazon:R1", "amazon:R2"]]


def test_failed_translation_still_judges_the_english_text(client, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("agy 超时")

    monkeypatch.setattr(tr_mod, "chat_json", boom)
    client.post("/api/v1/topics/import", json=EXPORT)
    judged = {i["id"]: i for i in SEEN["judge"]}
    assert judged["amazon:R1"]["正文"].startswith("Quiet")
    assert judged["amazon:R1"]["原文语言"] == "英文（未翻译）"


def test_needs_translation():
    nt = tr_mod.needs_translation
    assert nt("en", "Works great")
    assert not nt("en", "用了一个月 works great")
    assert nt("", "This purifier is loud on the highest setting and the app keeps disconnecting.")
    assert not nt("", "很好用 A100")
    assert not nt("", "")
