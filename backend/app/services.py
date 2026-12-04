from __future__ import annotations

from datetime import datetime, timezone
import json
from sqlalchemy.orm import Session

from app.engine.noise_filter import ReviewInput, analyze_review_batch
from app.engine.scorer import score_session_skus, score_sku
from app.engine.sku_matcher import (
    PLATFORM_LABELS,
    SHOP_TYPE_LABELS,
    build_canonical_sku_key,
    compute_offer_price_analysis,
)
from app.models import BrandProfile, PlatformOffer, ProductSKU, ReviewRecord, ShoppingSession
from app.schemas import (
    BrandProfileOut,
    BrandSeriesItem,
    CapturePayload,
    CaptureResult,
    ParsedRequirements,
    PlatformOfferOut,
    ProductSkuOut,
    ReviewRecordOut,
    ScoreWeights,
    ShoppingSessionDetail,
    ShoppingSessionSummary,
    SkuDetailOut,
)


TIER_LABELS: dict[str, str] = {
    "tier1_engineering": "研发/品控实力派",
    "tier2_value": "主流高性价比",
    "oem_influencer": "强营销/贴牌预警",
    "caution": "品控/售后谨慎",
}

SOURCE_TYPE_LABELS: dict[str, str] = {
    "initial_review": "首评",
    "followup_review": "追评",
    "qa_answer": "问大家",
    "community_post": "社区评测",
    "complaint": "售后/投诉",
}


def parse_weights(session: ShoppingSession) -> ScoreWeights:
    try:
        data = json.loads(session.weights_json or "{}")
        return ScoreWeights(**data)
    except Exception:
        return ScoreWeights()


def serialize_brand(brand: BrandProfile) -> BrandProfileOut:
    raw_series = json.loads(brand.key_series_json or "[]")
    return BrandProfileOut(
        id=brand.id,
        brand_name=brand.brand_name,
        tier=brand.tier,
        tier_label=TIER_LABELS.get(brand.tier, brand.tier),
        oem_risk_score=brand.oem_risk_score,
        key_series=[BrandSeriesItem(**s) for s in raw_series],
        marketing_noise_notes=brand.marketing_noise_notes,
        aftersales_summary=brand.aftersales_summary,
    )


def serialize_offer(offer: PlatformOffer) -> PlatformOfferOut:
    pa = compute_offer_price_analysis(
        platform=offer.platform,
        shop_type=offer.shop_type,
        listed_price=offer.listed_price,
        coupon_discount=offer.coupon_discount,
        platform_subsidy=offer.platform_subsidy,
        shipping_fee=offer.shipping_fee,
        warranty_months=offer.warranty_months,
        historical_low_price=offer.historical_low_price,
    )
    return PlatformOfferOut(
        id=offer.id,
        platform=offer.platform,
        platform_label=PLATFORM_LABELS.get(offer.platform, offer.platform),
        shop_name=offer.shop_name,
        shop_type=offer.shop_type,
        shop_type_label=SHOP_TYPE_LABELS.get(offer.shop_type, offer.shop_type),
        item_url=offer.item_url,
        raw_title=offer.raw_title,
        sku_spec_text=offer.sku_spec_text,
        listed_price=offer.listed_price,
        coupon_discount=offer.coupon_discount,
        platform_subsidy=offer.platform_subsidy,
        shipping_fee=offer.shipping_fee,
        warranty_months=offer.warranty_months,
        warranty_value_adjustment=pa.warranty_value_adjustment,
        effective_price=pa.effective_price,
        service_adjusted_price=pa.service_adjusted_price,
        historical_low_price=offer.historical_low_price,
        price_inflation_flag=pa.price_inflation_flag,
        channel_reliability=pa.channel_reliability,
        captured_source=offer.captured_source,
        captured_at=offer.captured_at,
    )


def serialize_review(rev: ReviewRecord) -> ReviewRecordOut:
    return ReviewRecordOut(
        id=rev.id,
        platform=rev.platform,
        source_type=rev.source_type,
        source_type_label=SOURCE_TYPE_LABELS.get(rev.source_type, rev.source_type),
        author_tag=rev.author_tag,
        is_repeat_buyer=rev.is_repeat_buyer,
        is_verified_purchase=rev.is_verified_purchase,
        days_after_purchase=rev.days_after_purchase,
        rating=rev.rating,
        content=rev.content,
        has_media=rev.has_media,
        review_time=rev.review_time,
        is_noise=rev.is_noise,
        noise_score=rev.noise_score,
        noise_tags=json.loads(rev.noise_tags_json or "[]"),
        noise_reasons=json.loads(rev.noise_reasons_json or "[]"),
        signal_tags=json.loads(rev.signal_tags_json or "[]"),
        defect_category=rev.defect_category,
        sentiment_polarity=rev.sentiment_polarity,
        information_weight=rev.information_weight,
    )


def re_audit_sku_reviews(db: Session, sku: ProductSKU) -> None:
    """Re-runs batch noise & burst-duplicate detection across ALL reviews of a SKU."""
    reviews = list(sku.reviews or [])
    if not reviews:
        return
    inputs = [
        ReviewInput(
            platform=r.platform,
            source_type=r.source_type,
            author_tag=r.author_tag,
            is_repeat_buyer=r.is_repeat_buyer,
            is_verified_purchase=r.is_verified_purchase,
            days_after_purchase=r.days_after_purchase,
            rating=r.rating,
            content=r.content,
            has_media=r.has_media,
            review_time=r.review_time or datetime.now(timezone.utc),
        )
        for r in reviews
    ]
    audits = analyze_review_batch(inputs)
    for rec, aud in zip(reviews, audits):
        rec.is_noise = aud.is_noise
        rec.noise_score = aud.noise_score
        rec.noise_tags_json = json.dumps(aud.noise_tags, ensure_ascii=False)
        rec.noise_reasons_json = json.dumps(aud.noise_reasons, ensure_ascii=False)
        rec.signal_tags_json = json.dumps(aud.signal_tags, ensure_ascii=False)
        rec.defect_category = aud.defect_category
        rec.sentiment_polarity = aud.sentiment_polarity
        rec.information_weight = aud.information_weight
    db.flush()


def serialize_session_summary(session: ShoppingSession) -> ShoppingSessionSummary:
    weights = parse_weights(session)
    scores = score_session_skus(session.skus, weights, session.budget_min, session.budget_max)
    total_reviews = sum(s.raw_review_count for s in scores.values())
    filtered_noise = sum(s.filtered_noise_count for s in scores.values())

    top_title = None
    top_score = None
    if session.skus:
        ranked = sorted(session.skus, key=lambda k: scores[k.id].composite_score, reverse=True)
        top_title = ranked[0].title
        top_score = scores[ranked[0].id].composite_score

    return ShoppingSessionSummary(
        id=session.id,
        title=session.title,
        user_query=session.user_query,
        category=session.category,
        category_label=session.category_label,
        budget_min=session.budget_min,
        budget_max=session.budget_max,
        sku_count=len(session.skus),
        total_reviews=total_reviews,
        filtered_noise_count=filtered_noise,
        top_pick_title=top_title,
        top_pick_score=top_score,
        created_at=session.created_at,
    )


def serialize_session_detail(session: ShoppingSession) -> ShoppingSessionDetail:
    weights = parse_weights(session)
    scores = score_session_skus(session.skus, weights, session.budget_min, session.budget_max)
    parsed_req = ParsedRequirements(**json.loads(session.parsed_requirements_json or "{}"))

    sku_outs: list[ProductSkuOut] = []
    for sku in session.skus:
        offers_sorted = sorted(
            [serialize_offer(o) for o in sku.offers],
            key=lambda x: x.service_adjusted_price,
        )
        sku_outs.append(
            ProductSkuOut(
                id=sku.id,
                canonical_key=sku.canonical_key,
                brand=sku.brand,
                series=sku.series,
                model_code=sku.model_code,
                title=sku.title,
                category=sku.category,
                key_specs=json.loads(sku.key_specs_json or "{}"),
                reference_msrp=sku.reference_msrp,
                repeat_buyer_rate=sku.repeat_buyer_rate,
                qa_recommend_rate=sku.qa_recommend_rate,
                recent_30d_claimed_sales=sku.recent_30d_claimed_sales,
                is_influencer_heavy=sku.is_influencer_heavy,
                summary_verdict=sku.summary_verdict,
                pros=json.loads(sku.pros_json or "[]"),
                cons=json.loads(sku.cons_json or "[]"),
                pitfalls=json.loads(sku.pitfalls_json or "[]"),
                offers=offers_sorted,
                score=scores[sku.id],
            )
        )

    sku_outs.sort(key=lambda x: x.score.composite_score, reverse=True)

    return ShoppingSessionDetail(
        id=session.id,
        title=session.title,
        user_query=session.user_query,
        category=session.category,
        category_label=session.category_label,
        budget_min=session.budget_min,
        budget_max=session.budget_max,
        parsed_requirements=parsed_req,
        weights=weights,
        brands=[serialize_brand(b) for b in session.brands],
        skus=sku_outs,
        created_at=session.created_at,
        updated_at=session.updated_at,
    )


def serialize_sku_detail(sku: ProductSKU) -> SkuDetailOut:
    session = sku.session
    weights = parse_weights(session)
    scores = score_session_skus(session.skus, weights, session.budget_min, session.budget_max)
    offers_sorted = sorted([serialize_offer(o) for o in sku.offers], key=lambda x: x.service_adjusted_price)
    reviews_sorted = sorted(
        [serialize_review(r) for r in sku.reviews],
        key=lambda r: (r.is_noise, -r.information_weight, -r.days_after_purchase),
    )
    return SkuDetailOut(
        id=sku.id,
        canonical_key=sku.canonical_key,
        brand=sku.brand,
        series=sku.series,
        model_code=sku.model_code,
        title=sku.title,
        category=sku.category,
        key_specs=json.loads(sku.key_specs_json or "{}"),
        reference_msrp=sku.reference_msrp,
        repeat_buyer_rate=sku.repeat_buyer_rate,
        qa_recommend_rate=sku.qa_recommend_rate,
        recent_30d_claimed_sales=sku.recent_30d_claimed_sales,
        is_influencer_heavy=sku.is_influencer_heavy,
        summary_verdict=sku.summary_verdict,
        pros=json.loads(sku.pros_json or "[]"),
        cons=json.loads(sku.cons_json or "[]"),
        pitfalls=json.loads(sku.pitfalls_json or "[]"),
        offers=offers_sorted,
        score=scores[sku.id],
        reviews=reviews_sorted,
    )


def ingest_capture(db: Session, payload: CapturePayload) -> CaptureResult:
    """
    Unified ingestion pipeline for Chrome Extension & Web manual import:
    1. Canonicalizes brand/model/variant into canonical_key
    2. Merges into existing same-SKU in the session if matched, or creates a new ProductSKU
    3. Adds/updates cross-platform offer with effective price & warranty adjustment
    4. Appends reviews and re-runs full batch anti-noise & water-army burst detection
    """
    session = db.get(ShoppingSession, payload.session_id)
    if session is None:
        raise ValueError(f"选购会话不存在：{payload.session_id}")

    canonical_key, brand_disp, model_code = build_canonical_sku_key(
        brand=payload.brand,
        model_code=payload.model_code,
        title=payload.title,
        sku_spec_text=payload.sku_spec_text,
    )

    existing_sku = (
        db.query(ProductSKU)
        .filter(ProductSKU.session_id == session.id, ProductSKU.canonical_key == canonical_key)
        .first()
    )
    matched_existing = existing_sku is not None

    if existing_sku is None:
        sku = ProductSKU(
            session_id=session.id,
            canonical_key=canonical_key,
            brand=brand_disp,
            series=payload.series or f"{brand_disp} {model_code}",
            model_code=model_code,
            title=payload.title.strip()[:240],
            category=session.category,
            key_specs_json=json.dumps(payload.key_specs or {}, ensure_ascii=False),
            reference_msrp=payload.listed_price or 0.0,
            repeat_buyer_rate=payload.repeat_buyer_rate,
            recent_30d_claimed_sales=payload.recent_30d_claimed_sales,
            summary_verdict="已通过实时采集入库，系统已自动完成评价去噪与跨平台比价分析。",
        )
        db.add(sku)
        db.flush()
    else:
        sku = existing_sku
        if payload.repeat_buyer_rate is not None:
            sku.repeat_buyer_rate = payload.repeat_buyer_rate
        if payload.recent_30d_claimed_sales > 0:
            sku.recent_30d_claimed_sales = max(sku.recent_30d_claimed_sales, payload.recent_30d_claimed_sales)
        if payload.key_specs:
            merged_specs = json.loads(sku.key_specs_json or "{}")
            merged_specs.update(payload.key_specs)
            sku.key_specs_json = json.dumps(merged_specs, ensure_ascii=False)

    offers_added = 0
    if payload.listed_price and payload.listed_price > 0:
        pa = compute_offer_price_analysis(
            platform=payload.platform,
            shop_type=payload.shop_type,
            listed_price=payload.listed_price,
            coupon_discount=payload.coupon_discount,
            platform_subsidy=payload.platform_subsidy,
            shipping_fee=payload.shipping_fee,
            warranty_months=payload.warranty_months,
            historical_low_price=payload.historical_low_price,
        )
        offer = PlatformOffer(
            sku_id=sku.id,
            platform=payload.platform,
            shop_name=payload.shop_name or f"{PLATFORM_LABELS.get(payload.platform, payload.platform)}店铺",
            shop_type=payload.shop_type,
            item_url=payload.page_url,
            raw_title=payload.title[:300],
            sku_spec_text=payload.sku_spec_text[:200],
            listed_price=payload.listed_price,
            coupon_discount=payload.coupon_discount,
            platform_subsidy=payload.platform_subsidy,
            shipping_fee=payload.shipping_fee,
            warranty_months=payload.warranty_months,
            warranty_value_adjustment=pa.warranty_value_adjustment,
            effective_price=pa.effective_price,
            historical_low_price=payload.historical_low_price,
            price_inflation_flag=pa.price_inflation_flag,
            captured_source=payload.captured_source,
        )
        db.add(offer)
        offers_added = 1

    # Deduplicate exact same review content already stored for this SKU
    existing_contents = {r.content.strip() for r in sku.reviews}
    ingested_count = 0
    for rev in payload.reviews:
        cleaned = rev.content.strip()
        if not cleaned or cleaned in existing_contents:
            continue
        existing_contents.add(cleaned)
        db.add(
            ReviewRecord(
                sku_id=sku.id,
                platform=rev.platform or payload.platform,
                source_type=rev.source_type,
                author_tag=rev.author_tag,
                is_repeat_buyer=rev.is_repeat_buyer,
                is_verified_purchase=rev.is_verified_purchase,
                days_after_purchase=rev.days_after_purchase,
                rating=rev.rating,
                content=cleaned,
                has_media=rev.has_media,
                review_time=rev.review_time or datetime.now(timezone.utc),
            )
        )
        ingested_count += 1

    db.flush()
    db.refresh(sku)
    re_audit_sku_reviews(db, sku)
    db.commit()
    db.refresh(sku)

    weights = parse_weights(session)
    updated_score = score_sku(sku, weights=weights, budget_min=session.budget_min, budget_max=session.budget_max)
    return CaptureResult(
        sku_id=sku.id,
        canonical_key=sku.canonical_key,
        matched_existing_sku=matched_existing,
        offers_added=offers_added,
        reviews_ingested=ingested_count,
        noise_filtered=updated_score.filtered_noise_count,
        clean_kept=updated_score.clean_review_count,
        updated_score=updated_score,
    )


def render_markdown_report(session: ShoppingSession) -> str:
    detail = serialize_session_detail(session)
    lines: list[str] = [
        f"# 清滤选品决策报告：{detail.title}",
        "",
        f"- **原始需求**：{detail.user_query}",
        f"- **品类**：{detail.category_label}",
        f"- **预算范围**：{detail.budget_min or '不限'} ~ {detail.budget_max or '不限'} 元",
        f"- **评估权重**：长周期真实满意度 {int(detail.weights.long_term_satisfaction*100)}% / 口碑含真率 {int(detail.weights.authenticity*100)}% / 回头客与问大家 {int(detail.weights.repeat_loyalty*100)}% / 品控安全 {int(detail.weights.defect_safety*100)}% / 跨平台性价比 {int(detail.weights.value_for_price*100)}%",
        "",
        "## 一、核心选品指标与反营销避坑提示",
        "### 必须核验的硬指标",
        *[f"- {s}" for s in detail.parsed_requirements.must_have_specs],
        "",
        "### 警惕中国社媒/直播间营销套路",
        *[f"- {t}" for t in detail.parsed_requirements.marketing_traps],
        "",
        "## 二、品牌与产品系列图谱",
        "| 品牌 | 阵营定位 | 贴牌/营销风险 | 核心建议与售后说明 |",
        "| --- | --- | :---: | --- |",
    ]
    for b in detail.brands:
        lines.append(f"| **{b.brand_name}** | {b.tier_label} | {b.oem_risk_score}/100 | {b.aftersales_summary}（注意：{b.marketing_noise_notes}） |")

    lines.extend([
        "",
        "## 三、去噪后同款 SKU 综合排行与跨平台最优到手价",
        "| 排名 | 品牌与型号 | 综合分 | 长周期满意度 | 含真率 | 回头客分 | 品控安全 | 过滤噪音 | 最优真实到手价 |",
        "| :---: | --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |",
    ])
    for idx, s in enumerate(detail.skus, start=1):
        sc = s.score
        price_str = f"¥{sc.best_effective_price:.0f} ({sc.best_platform})" if sc.best_effective_price is not None else "待采集"
        lines.append(
            f"| #{idx} | **{s.brand} {s.model_code}** | **{sc.composite_score}** | {sc.long_term_satisfaction} | {sc.authenticity_score} | {sc.repeat_loyalty_score} | {sc.defect_safety_score} | {sc.filtered_noise_count}/{sc.raw_review_count} ({int(sc.noise_ratio*100)}%) | {price_str} |"
        )

    lines.extend(["", "## 四、重点候选详细拆解"])
    for idx, s in enumerate(detail.skus, start=1):
        sc = s.score
        lines.append(f"### {idx}. {s.title}（综合分：{sc.composite_score}）")
        if sc.sales_hype_warning:
            lines.append(f"> **风险预警**：{sc.sales_hype_warning}")
        lines.append(f"- **综合判断**：{s.summary_verdict}")
        if s.offers:
            offer_bits = [f"{o.platform_label}({o.shop_type_label}) 到手 ¥{o.effective_price:.0f}（标价 ¥{o.listed_price:.0f}，质保 {o.warranty_months} 个月）" for o in s.offers]
            lines.append("- **跨平台比价**：" + "；".join(offer_bits))
        if s.pros:
            lines.append("- **实测优点**：" + "；".join(s.pros))
        if s.cons:
            lines.append("- **客观短板**：" + "；".join(s.cons))
        if s.pitfalls:
            lines.append("- **避坑提醒**：" + "；".join(s.pitfalls))
        lines.append("")

    return "\n".join(lines)
