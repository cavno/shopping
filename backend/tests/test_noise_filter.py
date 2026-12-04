from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.engine.noise_filter import ReviewInput, analyze_review_batch, analyze_single_review


def test_detects_default_and_cashback_and_kol_noise():
    r_default = analyze_single_review(ReviewInput(content="此用户没有填写评价", rating=5.0))
    assert r_default.is_noise is True
    assert "DEFAULT_POSITIVE" in r_default.noise_tags
    assert r_default.information_weight == 0.0

    r_cashback = analyze_single_review(
        ReviewInput(content="五星好评返现30元，凑够十五字，质量非常好，与卖家描述的完全一致！", rating=5.0)
    )
    assert r_cashback.is_noise is True
    assert "CASHBACK_TEMPLATE" in r_cashback.noise_tags

    r_kol = analyze_single_review(
        ReviewInput(content="在主播直播间抢的，颜值绝绝子，家人们闭眼冲不踩雷！", rating=5.0)
    )
    assert r_kol.is_noise is True
    assert "KOL_TRAFFIC_SCRIPT" in r_kol.noise_tags

    r_soft_ad = analyze_single_review(
        ReviewInput(
            content="#好物推荐 全能六边形战士吊打同价位，戳下方链接活动价只要2999，闭眼入！",
            platform="xiaohongshu",
            source_type="community_post",
            rating=5.0,
        )
    )
    assert r_soft_ad.is_noise is True
    assert "SOFT_AD_PROMO" in r_soft_ad.noise_tags


def test_guardrail_preserves_kol_bought_but_real_defect_followup():
    # Crucial anti-false-positive guardrail: bought from KOL, then reports real defect after 90 days!
    rev = analyze_single_review(
        ReviewInput(
            content="被博主种草买的，用了三个月追评：基站底座发臭严重，噪音实测 74dB，水泵漏水找售后推诿拒保，彻底后悔踩雷。",
            source_type="followup_review",
            days_after_purchase=95,
            rating=1.5,
        )
    )
    assert rev.is_noise is False
    assert "LONG_TERM_FOLLOWUP" in rev.signal_tags
    assert "MEASURED_DATA" in rev.signal_tags
    assert rev.defect_category in ("AFTERSALE_POOR", "QC_FAILURE", "DESIGN_FLAW")
    assert rev.information_weight >= 2.0


def test_negation_guardrail_does_not_misclassify_no_leak_as_defect():
    rev = analyze_single_review(
        ReviewInput(
            content="回头客复购，用了半年多零故障，没有漏光也没有坏点，没有异响，DC调光很护眼，实测 ΔE 1.2。唯一不足是仅60Hz。",
            source_type="followup_review",
            is_repeat_buyer=True,
            days_after_purchase=190,
            rating=5.0,
        )
    )
    assert rev.is_noise is False
    assert rev.defect_category == "NONE"
    assert "LONG_TERM_FOLLOWUP" in rev.signal_tags
    assert "REPEAT_BUYER" in rev.signal_tags
    assert "BALANCED_CRITIQUE" in rev.signal_tags
    assert rev.information_weight >= 2.5


def test_burst_duplicate_water_army_detection():
    t0 = datetime.now(timezone.utc)
    batch = [
        ReviewInput(
            content="收到货立刻试了画面清晰细腻，做工精细非常满意，性价比超高强烈推荐大家购买！",
            rating=5.0,
            review_time=t0,
        ),
        ReviewInput(
            content="收到货立刻试了画面清晰细腻，做工精细非常满意，性价比超高强烈推荐大家入手！",
            rating=5.0,
            review_time=t0 + timedelta(hours=2),
        ),
        ReviewInput(
            content="实测三个月追评：每天办公 8 小时无频闪，Type-C 90W 供电稳定，缺点是没有自带喇叭。",
            source_type="followup_review",
            days_after_purchase=90,
            rating=4.5,
            review_time=t0 - timedelta(days=5),
        ),
    ]
    results = analyze_review_batch(batch)
    assert results[0].is_noise is True
    assert results[1].is_noise is True
    assert "BURST_DUPLICATE_WATER_ARMY" in results[0].noise_tags
    assert results[2].is_noise is False
    assert results[2].information_weight > 1.8
