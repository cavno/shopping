from __future__ import annotations

import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.engine.noise_filter import ReviewInput, analyze_review_batch
from app.engine.planner import plan_shopping_session
from app.engine.sku_matcher import build_canonical_sku_key, compute_offer_price_analysis
from app.models import BrandProfile, PlatformOffer, ProductSKU, ReviewRecord, ShoppingSession
from app.schemas import (
    CreateSessionRequest,
    GenericActionResult,
    ScoreWeights,
    ShoppingSessionDetail,
    ShoppingSessionSummary,
    UpdateWeightsRequest,
)
from app.services import (
    render_markdown_report,
    serialize_session_detail,
    serialize_session_summary,
)


router = APIRouter(prefix="/api/v1/sessions", tags=["sessions"])


@router.get("", response_model=list[ShoppingSessionSummary])
def list_sessions(db: Session = Depends(get_db)) -> list[ShoppingSessionSummary]:
    rows = db.query(ShoppingSession).order_by(ShoppingSession.created_at.desc()).all()
    return [serialize_session_summary(s) for s in rows]


@router.post("", response_model=ShoppingSessionDetail)
async def create_session(payload: CreateSessionRequest, db: Session = Depends(get_db)) -> ShoppingSessionDetail:
    planned = await plan_shopping_session(
        user_query=payload.user_query,
        budget_min=payload.budget_min,
        budget_max=payload.budget_max,
        category_hint=payload.category_hint,
        use_llm=payload.use_llm,
        db=db,
    )
    session = ShoppingSession(
        title=planned["title"],
        user_query=payload.user_query.strip(),
        category=planned["category"],
        category_label=planned["category_label"],
        budget_min=planned["budget_min"],
        budget_max=planned["budget_max"],
        parsed_requirements_json=json.dumps(planned["parsed_requirements"], ensure_ascii=False),
        weights_json=json.dumps(ScoreWeights().model_dump(), ensure_ascii=False),
        status="ready",
    )
    db.add(session)
    db.flush()

    for b in planned.get("brands", []):
        db.add(
            BrandProfile(
                session_id=session.id,
                brand_name=b["brand_name"],
                tier=b["tier"],
                oem_risk_score=b["oem_risk_score"],
                key_series_json=json.dumps(b.get("key_series", []), ensure_ascii=False),
                marketing_noise_notes=b.get("marketing_noise_notes", ""),
                aftersales_summary=b.get("aftersales_summary", ""),
            )
        )

    for sku_d in planned.get("draft_skus", []):
        canonical_key, brand_disp, model_code = build_canonical_sku_key(
            brand=sku_d.get("brand", ""),
            model_code=sku_d.get("model_code", ""),
            title=sku_d.get("title", ""),
        )
        sku = ProductSKU(
            session_id=session.id,
            canonical_key=canonical_key,
            brand=brand_disp,
            series=sku_d.get("series", ""),
            model_code=model_code,
            title=sku_d["title"],
            category=planned["category"],
            key_specs_json=json.dumps(sku_d.get("key_specs", {}), ensure_ascii=False),
            reference_msrp=sku_d.get("reference_msrp", 0.0),
            repeat_buyer_rate=sku_d.get("repeat_buyer_rate"),
            qa_recommend_rate=sku_d.get("qa_recommend_rate"),
            recent_30d_claimed_sales=sku_d.get("recent_30d_claimed_sales", 0),
            is_influencer_heavy=sku_d.get("is_influencer_heavy", False),
            summary_verdict=sku_d.get("summary_verdict", ""),
            pros_json=json.dumps(sku_d.get("pros", []), ensure_ascii=False),
            cons_json=json.dumps(sku_d.get("cons", []), ensure_ascii=False),
            pitfalls_json=json.dumps(sku_d.get("pitfalls", []), ensure_ascii=False),
        )
        db.add(sku)
        db.flush()

        for offer_t in sku_d.get("offers", []):
            plat, shop_name, shop_type, url, spec_txt, listed, coupon, subsidy, ship, warranty, hist_low = offer_t
            pa = compute_offer_price_analysis(
                platform=plat,
                shop_type=shop_type,
                listed_price=listed,
                coupon_discount=coupon,
                platform_subsidy=subsidy,
                shipping_fee=ship,
                warranty_months=warranty,
                historical_low_price=hist_low,
            )
            db.add(
                PlatformOffer(
                    sku_id=sku.id,
                    platform=plat,
                    shop_name=shop_name,
                    shop_type=shop_type,
                    item_url=url,
                    raw_title=sku_d["title"],
                    sku_spec_text=spec_txt,
                    listed_price=listed,
                    coupon_discount=coupon,
                    platform_subsidy=subsidy,
                    shipping_fee=ship,
                    warranty_months=warranty,
                    warranty_value_adjustment=pa.warranty_value_adjustment,
                    effective_price=pa.effective_price,
                    historical_low_price=hist_low,
                    price_inflation_flag=pa.price_inflation_flag,
                    captured_source="draft",
                )
            )

        raw_reviews = sku_d.get("reviews", [])
        if raw_reviews:
            review_inputs = [
                ReviewInput(
                    platform=r[0],
                    source_type=r[1],
                    author_tag=r[2],
                    is_repeat_buyer=r[3],
                    is_verified_purchase=r[4],
                    days_after_purchase=r[5],
                    rating=r[6],
                    content=r[7],
                    has_media=r[8],
                    review_time=r[9],
                )
                for r in raw_reviews
            ]
            audits = analyze_review_batch(review_inputs)
            for inp, aud in zip(review_inputs, audits):
                db.add(
                    ReviewRecord(
                        sku_id=sku.id,
                        platform=inp.platform,
                        source_type=inp.source_type,
                        author_tag=inp.author_tag,
                        is_repeat_buyer=inp.is_repeat_buyer,
                        is_verified_purchase=inp.is_verified_purchase,
                        days_after_purchase=inp.days_after_purchase,
                        rating=inp.rating,
                        content=inp.content,
                        has_media=inp.has_media,
                        review_time=inp.review_time,
                        is_noise=aud.is_noise,
                        noise_score=aud.noise_score,
                        noise_tags_json=json.dumps(aud.noise_tags, ensure_ascii=False),
                        noise_reasons_json=json.dumps(aud.noise_reasons, ensure_ascii=False),
                        signal_tags_json=json.dumps(aud.signal_tags, ensure_ascii=False),
                        defect_category=aud.defect_category,
                        sentiment_polarity=aud.sentiment_polarity,
                        information_weight=aud.information_weight,
                    )
                )

    db.commit()
    db.refresh(session)
    return serialize_session_detail(session)


@router.get("/{session_id}", response_model=ShoppingSessionDetail)
def get_session(session_id: str, db: Session = Depends(get_db)) -> ShoppingSessionDetail:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    return serialize_session_detail(session)


@router.patch("/{session_id}/weights", response_model=ShoppingSessionDetail)
def update_weights(
    session_id: str,
    payload: UpdateWeightsRequest,
    db: Session = Depends(get_db),
) -> ShoppingSessionDetail:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    normalized = payload.weights.normalized()
    session.weights_json = json.dumps(normalized.model_dump(), ensure_ascii=False)
    db.commit()
    db.refresh(session)
    return serialize_session_detail(session)


@router.get("/{session_id}/report", response_class=PlainTextResponse)
def export_markdown_report(session_id: str, db: Session = Depends(get_db)) -> str:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    return render_markdown_report(session)


@router.delete("/{session_id}", response_model=GenericActionResult)
def delete_session(session_id: str, db: Session = Depends(get_db)) -> GenericActionResult:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    db.delete(session)
    db.commit()
    return GenericActionResult(ok=True, message="选购会话已删除")
