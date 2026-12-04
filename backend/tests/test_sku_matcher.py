from __future__ import annotations

from app.engine.sku_matcher import build_canonical_sku_key, compute_offer_price_analysis


def test_cross_platform_same_sku_collapses_to_same_canonical_key():
    jd_key, jd_brand, jd_model = build_canonical_sku_key(
        title="戴尔 DELL UltraSharp U2723QE 27英寸4K IPS Black 90W Type-C 京东自营",
        sku_spec_text="27英寸 4K",
    )
    tmall_key, tmall_brand, tmall_model = build_canonical_sku_key(
        title="【官方旗舰店】戴尔 U2723QE 27寸4K超清设计修图显示器 顺丰包邮",
        sku_spec_text="27寸 4K",
    )
    pdd_key, pdd_brand, pdd_model = build_canonical_sku_key(
        title="百亿补贴 戴尔DELL U2723QE 27英寸 4K 国行正品",
        sku_spec_text="27英寸 4K",
    )
    assert jd_key == tmall_key == pdd_key
    assert jd_brand == "戴尔 Dell"
    assert jd_model == "U2723QE"


def test_variant_difference_keeps_plumbing_and_watertank_separate():
    k_tank, _, _ = build_canonical_sku_key(
        brand="石头", model_code="P20 Pro", title="石头 P20 Pro 扫拖机器人 水箱版", sku_spec_text="水箱版"
    )
    k_plumb, _, _ = build_canonical_sku_key(
        brand="石头", model_code="P20 Pro", title="石头 P20 Pro 扫拖机器人 自动上下水版", sku_spec_text="上下水版"
    )
    assert k_tank != k_plumb


def test_effective_price_and_price_inflation_flag():
    # Inflated anchor: listed 4399 vs historical low 2999 with huge coupon
    inflated = compute_offer_price_analysis(
        platform="tmall",
        shop_type="flagship",
        listed_price=4399,
        coupon_discount=800,
        platform_subsidy=100,
        warranty_months=12,
        historical_low_price=2999,
    )
    assert inflated.effective_price == 3499.0
    assert inflated.price_inflation_flag is True

    # Honest JD self-operated price near historical low with 3-year warranty
    honest = compute_offer_price_analysis(
        platform="jd",
        shop_type="self_operated",
        listed_price=4199,
        coupon_discount=200,
        platform_subsidy=150,
        warranty_months=36,
        historical_low_price=3699,
    )
    assert honest.effective_price == 3849.0
    assert honest.price_inflation_flag is False
    assert honest.warranty_value_adjustment > 0
    assert honest.service_adjusted_price < honest.effective_price
    assert honest.channel_reliability >= 96.0
