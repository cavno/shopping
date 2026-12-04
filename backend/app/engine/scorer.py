from __future__ import annotations

import json
import math
from typing import Iterable

from app.engine.noise_filter import DEFECT_LABELS
from app.engine.sku_matcher import PLATFORM_LABELS, compute_offer_price_analysis
from app.models import PlatformOffer, ProductSKU, ReviewRecord
from app.schemas import (
    DefectBreakdownItem,
    FollowupCurvePoint,
    ScoreWeights,
    SkuScoreBreakdown,
)


def _clamp(val: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return round(max(lo, min(hi, val)), 1)


def _polarity_to_score(pol: float) -> float:
    # Map [-1.0, +1.0] -> [0, 100]
    return max(0.0, min(100.0, (pol + 1.0) * 50.0))


def score_sku(
    sku: ProductSKU,
    weights: ScoreWeights,
    budget_min: float | None = None,
    budget_max: float | None = None,
    peer_min_price: float | None = None,
    peer_max_price: float | None = None,
) -> SkuScoreBreakdown:
    """
    Computes transparent, anti-noise multi-dimensional authenticity & decision scores.
    Deliberately ignores claimable 30-day sales volume as a positive ranking factor,
    and instead emits a hype warning when huge 30-day sales coincide with high review noise.
    """
    w = weights.normalized()
    reviews: list[ReviewRecord] = list(sku.reviews or [])
    offers: list[PlatformOffer] = list(sku.offers or [])

    raw_count = len(reviews)
    clean_reviews = [r for r in reviews if not r.is_noise]
    noise_reviews = [r for r in reviews if r.is_noise]
    clean_count = len(clean_reviews)
    noise_count = len(noise_reviews)
    noise_ratio = round(noise_count / raw_count, 3) if raw_count > 0 else 0.0

    # Raw average rating (what platforms naively show)
    rated_raw = [r.rating for r in reviews if r.rating is not None]
    raw_avg_rating = round(sum(rated_raw) / len(rated_raw), 2) if rated_raw else 0.0

    # Noise tag breakdown
    noise_tag_counts: dict[str, int] = {}
    for r in noise_reviews:
        for tag in json.loads(r.noise_tags_json or "[]"):
            noise_tag_counts[tag] = noise_tag_counts.get(tag, 0) + 1

    # 1. Long-Term Satisfaction Score (weighted by information_weight & days_after_purchase)
    if clean_count > 0:
        total_w = sum(max(0.1, r.information_weight) for r in clean_reviews)
        weighted_sat = (
            sum(_polarity_to_score(r.sentiment_polarity) * max(0.1, r.information_weight) for r in clean_reviews)
            / total_w
        )
        # Bayesian shrinkage toward neutral 62 when clean sample count is tiny
        prior_strength = 2.0
        long_term_sat = (weighted_sat * clean_count + 62.0 * prior_strength) / (clean_count + prior_strength)
    else:
        weighted_sat = 50.0
        long_term_sat = 45.0

    # Follow-up curve across ownership duration buckets
    buckets = [
        ("initial", "首评 (0-7天)", lambda r: r.days_after_purchase <= 7 and r.source_type != "community_post"),
        ("short_30", "30天内", lambda r: 8 <= r.days_after_purchase <= 45),
        ("mid_90", "90天追评", lambda r: 46 <= r.days_after_purchase <= 120),
        ("long_180", "180天+长测", lambda r: r.days_after_purchase > 120),
    ]
    followup_curve: list[FollowupCurvePoint] = []
    initial_sat = None
    later_sats: list[float] = []
    for bkey, blabel, pred in buckets:
        subset = [r for r in clean_reviews if pred(r)]
        if subset:
            avg_s = round(sum(_polarity_to_score(r.sentiment_polarity) for r in subset) / len(subset), 1)
            followup_curve.append(FollowupCurvePoint(bucket=bkey, days_label=blabel, count=len(subset), avg_satisfaction=avg_s))
            if bkey == "initial":
                initial_sat = avg_s
            else:
                later_sats.append(avg_s)
        else:
            followup_curve.append(FollowupCurvePoint(bucket=bkey, days_label=blabel, count=0, avg_satisfaction=0.0))

    # Penalty if long-term followup satisfaction collapses sharply compared to initial reviews
    if initial_sat is not None and later_sats:
        avg_later = sum(later_sats) / len(later_sats)
        cliff = initial_sat - avg_later
        if cliff > 18:
            long_term_sat -= min(18.0, (cliff - 18.0) * 0.55)

    long_term_sat = _clamp(long_term_sat)

    # 2. Authenticity Score (口碑含真率)
    followup_count = sum(1 for r in clean_reviews if r.days_after_purchase >= 30 or r.source_type == "followup_review")
    qa_count = sum(1 for r in clean_reviews if r.source_type == "qa_answer")
    if raw_count > 0:
        clean_ratio_score = (1.0 - noise_ratio) * 78.0
        evidence_depth_bonus = min(14.0, (followup_count / max(1, clean_count)) * 22.0) + min(8.0, qa_count * 3.0)
        sample_confidence = min(1.0, math.log1p(clean_count) / math.log1p(8))
        authenticity_score = _clamp((clean_ratio_score + evidence_depth_bonus) * (0.72 + 0.28 * sample_confidence))
    else:
        authenticity_score = 40.0

    # 3. Repeat Buyer & Loyalty Score (回头客与复购/问大家真实推荐)
    repeat_mentions = sum(
        1 for r in clean_reviews
        if r.is_repeat_buyer or "REPEAT_BUYER" in json.loads(r.signal_tags_json or "[]")
    )
    qa_reviews = [r for r in clean_reviews if r.source_type == "qa_answer"]
    qa_pos_rate = (
        sum(1 for r in qa_reviews if r.sentiment_polarity >= 0.15) / len(qa_reviews)
        if qa_reviews
        else (sku.qa_recommend_rate if sku.qa_recommend_rate is not None else 0.55)
    )
    repeat_rate = sku.repeat_buyer_rate if sku.repeat_buyer_rate is not None else min(0.35, repeat_mentions / max(3, clean_count))
    # For high-ticket 3C/appliances, a 18%~30%+ repeat/brand-loyalty rate is already very strong
    repeat_component = min(100.0, (repeat_rate / 0.28) * 85.0 + min(15.0, repeat_mentions * 4.0))
    qa_component = qa_pos_rate * 100.0
    repeat_loyalty_score = _clamp(0.55 * repeat_component + 0.45 * qa_component)

    # 4. Defect Safety Score (品控与通病安全分 — excludes pure logistics accidents)
    defect_counts: dict[str, int] = {}
    for r in clean_reviews:
        if r.defect_category and r.defect_category != "NONE":
            defect_counts[r.defect_category] = defect_counts.get(r.defect_category, 0) + 1

    defect_breakdown: list[DefectBreakdownItem] = []
    defect_penalty = 0.0
    denom = max(5, clean_count)
    severity_weights = {
        "QC_FAILURE": 58.0,
        "DESIGN_FLAW": 52.0,
        "AFTERSALE_POOR": 55.0,
        "PERFORMANCE_GAP": 34.0,
        "LOGISTICS_ACCIDENTAL": 3.0,  # Minimal impact on product intrinsic quality
    }
    for cat, cnt in sorted(defect_counts.items(), key=lambda kv: -kv[1]):
        label, sev = DEFECT_LABELS.get(cat, (cat, "medium"))
        defect_breakdown.append(DefectBreakdownItem(category=cat, label=label, count=cnt, severity=sev))
        defect_penalty += (cnt / denom) * severity_weights.get(cat, 25.0)

    defect_safety_score = _clamp(96.0 - defect_penalty)

    # 5. Value for Price Score (跨平台真实性价比)
    best_offer: PlatformOffer | None = None
    best_effective: float | None = None
    price_spread = 0.0
    best_reliability = 80.0
    inflation_hits = 0

    if offers:
        analyzed = []
        for of in offers:
            pa = compute_offer_price_analysis(
                platform=of.platform,
                shop_type=of.shop_type,
                listed_price=of.listed_price,
                coupon_discount=of.coupon_discount,
                platform_subsidy=of.platform_subsidy,
                shipping_fee=of.shipping_fee,
                warranty_months=of.warranty_months,
                historical_low_price=of.historical_low_price,
            )
            if pa.price_inflation_flag:
                inflation_hits += 1
            analyzed.append((of, pa))

        # Pick best balanced offer by service_adjusted_price
        analyzed.sort(key=lambda pair: pair[1].service_adjusted_price)
        best_offer, best_pa = analyzed[0]
        eff_prices = [p.effective_price for _, p in analyzed]
        best_effective = min(eff_prices)
        price_spread = round(max(eff_prices) - min(eff_prices), 2)
        best_reliability = best_pa.channel_reliability

        # Relative price position vs peers & budget
        price_score = 74.0
        if peer_min_price is not None and peer_max_price is not None and peer_max_price > peer_min_price:
            rel = (peer_max_price - best_effective) / (peer_max_price - peer_min_price)
            price_score = 55.0 + rel * 32.0
        if budget_max and best_effective > budget_max:
            over_ratio = (best_effective - budget_max) / max(1.0, budget_max)
            price_score -= min(28.0, over_ratio * 65.0)
        elif budget_min and budget_max and budget_min <= best_effective <= budget_max:
            price_score += 6.0

        # Reward being near historical low, penalize inflated price
        hist_lows = [of.historical_low_price for of in offers if of.historical_low_price and of.historical_low_price > 0]
        if hist_lows:
            min_hist = min(hist_lows)
            ratio_to_low = best_effective / min_hist
            if ratio_to_low <= 1.05:
                price_score += 8.0
            elif ratio_to_low >= 1.20:
                price_score -= 10.0

        # Channel reliability & warranty contribution
        price_score = price_score * 0.78 + best_reliability * 0.22
        if inflation_hits >= len(offers):
            price_score -= 6.0
        value_for_price_score = _clamp(price_score)
    else:
        value_for_price_score = 60.0

    # Composite weighted score
    composite = _clamp(
        w.long_term_satisfaction * long_term_sat
        + w.authenticity * authenticity_score
        + w.repeat_loyalty * repeat_loyalty_score
        + w.defect_safety * defect_safety_score
        + w.value_for_price * value_for_price_score
    )

    # Anti-sales-hype warning (explicitly exposes fake 30d sales vs real authenticity!)
    sales_hype_warning: str | None = None
    if sku.recent_30d_claimed_sales >= 3000 and noise_ratio >= 0.40:
        sales_hype_warning = (
            f"高销量噪音预警：近30天展示销量 {sku.recent_30d_claimed_sales:,} 件，但评论噪音/营销占比高达 "
            f"{int(noise_ratio * 100)}%，清洗后真实满意度仅 {long_term_sat} 分，存在强买量/刷评失真风险。"
        )
    elif sku.is_influencer_heavy and noise_ratio >= 0.35:
        sales_hype_warning = (
            f"网红营销导流预警：社媒/直播间导流特征显著，已自动过滤 {noise_count} 条营销及水军评论"
            f"（占比 {int(noise_ratio * 100)}%）。"
        )

    return SkuScoreBreakdown(
        composite_score=composite,
        long_term_satisfaction=long_term_sat,
        authenticity_score=authenticity_score,
        repeat_loyalty_score=repeat_loyalty_score,
        defect_safety_score=defect_safety_score,
        value_for_price_score=value_for_price_score,
        raw_review_count=raw_count,
        clean_review_count=clean_count,
        filtered_noise_count=noise_count,
        noise_ratio=noise_ratio,
        raw_avg_rating=raw_avg_rating,
        clean_weighted_satisfaction=round(weighted_sat, 1),
        followup_count=followup_count,
        repeat_buyer_mentions=repeat_mentions,
        sales_hype_warning=sales_hype_warning,
        best_effective_price=best_effective,
        best_platform=PLATFORM_LABELS.get(best_offer.platform, best_offer.platform) if best_offer else None,
        best_shop_name=best_offer.shop_name if best_offer else None,
        price_spread=price_spread,
        followup_curve=followup_curve,
        defect_breakdown=defect_breakdown,
        noise_tag_counts=noise_tag_counts,
    )


def score_session_skus(
    skus: Iterable[ProductSKU],
    weights: ScoreWeights,
    budget_min: float | None = None,
    budget_max: float | None = None,
) -> dict[str, SkuScoreBreakdown]:
    sku_list = list(skus)
    all_min_prices: list[float] = []
    for s in sku_list:
        if s.offers:
            effs = [
                max(0.0, o.listed_price - o.coupon_discount - o.platform_subsidy + o.shipping_fee)
                for o in s.offers
            ]
            if effs:
                all_min_prices.append(min(effs))

    peer_min = min(all_min_prices) if all_min_prices else None
    peer_max = max(all_min_prices) if all_min_prices else None

    return {
        s.id: score_sku(
            s,
            weights=weights,
            budget_min=budget_min,
            budget_max=budget_max,
            peer_min_price=peer_min,
            peer_max_price=peer_max,
        )
        for s in sku_list
    }
