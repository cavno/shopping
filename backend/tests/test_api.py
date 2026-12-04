from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.seed.demo_data import ensure_seed_data


def _make_test_client() -> TestClient:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    with TestingSessionLocal() as db:
        ensure_seed_data(db)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app)


def test_end_to_end_sessions_ingest_noise_preview_and_report():
    client = _make_test_client()

    # 1. Health & seeded sessions
    assert client.get("/api/v1/health").status_code == 200
    sessions = client.get("/api/v1/sessions").json()
    assert len(sessions) == 3

    # 2. Create a new 3C/appliance session (air conditioner) -> immediately auto-drafts 3 candidate SKUs!
    create_resp = client.post(
        "/api/v1/sessions",
        json={"user_query": "卧室买一台大1.5匹静音空调，预算 2200-3500，要双排铜管电子膨胀阀", "use_llm": False},
    )
    assert create_resp.status_code == 200
    created = create_resp.json()
    assert created["category"] == "air_conditioner"
    assert created["budget_min"] == 2200.0
    assert created["budget_max"] == 3500.0
    assert len(created["brands"]) >= 2
    assert len(created["skus"]) == 3
    sid = created["id"]

    # 3. Simulate Chrome Extension capturing a new model from JD and PDD -> must merge into 1 SKU with 2 offers!
    cap_jd = client.post(
        "/api/v1/ingest/capture",
        json={
            "session_id": sid,
            "platform": "jd",
            "brand": "松下",
            "model_code": "CS-JE13KM1",
            "title": "松下空调 新一级能效 大1.5匹 变频挂机 CS-JE13KM1 双排铜管",
            "shop_name": "松下京东自营旗舰店",
            "shop_type": "self_operated",
            "listed_price": 2499,
            "coupon_discount": 100,
            "platform_subsidy": 380,
            "warranty_months": 72,
            "reviews": [
                {
                    "platform": "jd",
                    "source_type": "followup_review",
                    "is_repeat_buyer": True,
                    "days_after_purchase": 180,
                    "rating": 5.0,
                    "content": "装在主卧用了半年多，夏天高温制冷很快且低频实测 20dB 很安静，外机双排铜管用料扎实，售后上门抽真空规范。",
                },
                {
                    "platform": "jd",
                    "source_type": "initial_review",
                    "days_after_purchase": 1,
                    "rating": 5.0,
                    "content": "此用户没有填写评价",
                },
            ],
        },
    )
    assert cap_jd.status_code == 200
    res_jd = cap_jd.json()
    assert res_jd["matched_existing_sku"] is False
    assert res_jd["noise_filtered"] == 1
    assert res_jd["clean_kept"] == 1

    cap_pdd = client.post(
        "/api/v1/ingest/capture",
        json={
            "session_id": sid,
            "platform": "pdd",
            "brand": "松下",
            "model_code": "CS-JE13KM1",
            "title": "【百亿补贴】松下 CS-JE13KM1 大1.5匹新一级挂机空调",
            "shop_name": "松下大家电授权店",
            "shop_type": "authorized",
            "listed_price": 2399,
            "coupon_discount": 80,
            "platform_subsidy": 360,
            "warranty_months": 72,
            "reviews": [],
        },
    )
    assert cap_pdd.status_code == 200
    res_pdd = cap_pdd.json()
    assert res_pdd["matched_existing_sku"] is True
    assert res_pdd["sku_id"] == res_jd["sku_id"]

    # 4. Verify merged SKU detail has both JD and PDD offers
    sku_detail = client.get(f"/api/v1/skus/{res_jd['sku_id']}").json()
    assert len(sku_detail["offers"]) == 2
    assert sku_detail["score"]["best_effective_price"] == 1959.0

    # 5. Noise preview sandbox
    preview = client.post(
        "/api/v1/ingest/noise-preview",
        json={
            "texts": [
                "在直播间抢的，家人们闭眼冲，颜值绝绝子！",
                "用了三个月追评：制冷稳定实测一晚耗电 2.3 度，唯一缺点是遥控器没有背光。",
            ],
            "platform": "tmall",
            "days_after_purchase": 90,
        },
    )
    assert preview.status_code == 200
    p_items = preview.json()
    assert p_items[0]["is_noise"] is True
    assert p_items[1]["is_noise"] is False

    # 6. Dynamic weight update & Markdown report export
    w_resp = client.patch(
        f"/api/v1/sessions/{sid}/weights",
        json={"weights": {"long_term_satisfaction": 0.4, "authenticity": 0.2, "repeat_loyalty": 0.1, "defect_safety": 0.2, "value_for_price": 0.1}},
    )
    assert w_resp.status_code == 200
    report = client.get(f"/api/v1/sessions/{sid}/report")
    assert report.status_code == 200
    assert "清滤选品决策报告" in report.text
    assert "N8HE1 PRO" in report.text


def test_access_token_guard_and_anti_spoofing(monkeypatch):
    from app.config import settings

    client = _make_test_client()
    monkeypatch.setattr(settings, "purepick_access_token", "test-secret-token-123")
    monkeypatch.setattr(settings, "purepick_auth_mode", "write_only")
    monkeypatch.setattr(settings, "trust_forward_auth_headers", False)

    # Read endpoints and stateless noise preview remain accessible in write_only mode
    assert client.get("/api/v1/health").json()["auth_protected"] is True
    assert client.get("/api/v1/sessions").status_code == 200
    assert (
        client.post(
            "/api/v1/ingest/noise-preview",
            json={"texts": ["此用户没有填写评价"], "platform": "jd"},
        ).status_code
        == 200
    )

    # Mutations rejected without token, AND spoofed Remote-User header must NOT bypass!
    assert (
        client.post(
            "/api/v1/sessions",
            json={"user_query": "买一台显示器", "use_llm": False},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/v1/sessions",
            headers={"Remote-User": "admin"},
            json={"user_query": "买一台显示器", "use_llm": False},
        ).status_code
        == 401
    )

    # Valid X-PurePick-Token succeeds
    assert (
        client.post(
            "/api/v1/sessions",
            headers={"X-PurePick-Token": "test-secret-token-123"},
            json={"user_query": "买一台显示器", "use_llm": False},
        ).status_code
        == 200
    )

