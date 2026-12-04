from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.engine.noise_filter import ReviewInput, analyze_review_batch
from app.providers.registry import (
    PUBLIC_SEARCH_PROVIDER,
    list_provider_statuses,
    search_cross_platform_offers,
)
from app.schemas import (
    AffiliateSearchItem,
    AffiliateSearchRequest,
    CapturePayload,
    CaptureResult,
    NoisePreviewItem,
    NoisePreviewRequest,
    ProviderStatusItem,
)
from app.services import ingest_capture


router = APIRouter(prefix="/api/v1/ingest", tags=["ingest"])


@router.post("/capture", response_model=CaptureResult)
def capture_from_extension_or_manual(
    payload: CapturePayload,
    db: Session = Depends(get_db),
) -> CaptureResult:
    """
    Receives structured product + price + reviews/followups/Q&A from the Chrome Extension
    or Web Manual Import console, matches canonical SKU across platforms, and runs anti-noise audit.
    """
    try:
        return ingest_capture(db, payload)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/noise-preview", response_model=list[NoisePreviewItem])
def preview_noise_audit(payload: NoisePreviewRequest) -> list[NoisePreviewItem]:
    """
    Interactive noise-audit sandbox: paste any Xiaohongshu/Zhihu/Taobao/JD/PDD reviews or posts
    to inspect exact noise classification, tags, reasons, defect category, and information weight.
    """
    now = datetime.now(timezone.utc)
    inputs = [
        ReviewInput(
            content=t.strip(),
            platform=payload.platform,
            source_type=payload.source_type,
            days_after_purchase=payload.days_after_purchase,
            is_repeat_buyer=payload.is_repeat_buyer,
            rating=payload.rating,
            review_time=now,
        )
        for t in payload.texts
        if t.strip()
    ]
    audits = analyze_review_batch(inputs)
    return [
        NoisePreviewItem(
            content=inp.content,
            is_noise=aud.is_noise,
            noise_score=aud.noise_score,
            noise_tags=aud.noise_tags,
            noise_reasons=aud.noise_reasons,
            signal_tags=aud.signal_tags,
            defect_category=aud.defect_category,
            sentiment_polarity=aud.sentiment_polarity,
            information_weight=aud.information_weight,
        )
        for inp, aud in zip(inputs, audits)
    ]


@router.get("/providers", response_model=list[ProviderStatusItem])
def get_provider_statuses(db: Session = Depends(get_db)) -> list[ProviderStatusItem]:
    return list_provider_statuses(db)


@router.post("/affiliate-search", response_model=list[AffiliateSearchItem])
async def affiliate_search(
    payload: AffiliateSearchRequest,
    db: Session = Depends(get_db),
) -> list[AffiliateSearchItem]:
    items = await search_cross_platform_offers(
        keyword=payload.keyword,
        platforms=payload.platforms,
        db=db,
    )
    if payload.auto_import and payload.session_id and items:
        for item in items:
            try:
                ingest_capture(
                    db,
                    CapturePayload(
                        session_id=payload.session_id,
                        platform=item.platform,
                        page_url=item.item_url,
                        brand=item.brand,
                        model_code=item.model_code,
                        title=item.title,
                        shop_name=item.shop_name,
                        shop_type=item.shop_type,
                        listed_price=item.listed_price,
                        coupon_discount=item.coupon_discount,
                        platform_subsidy=item.platform_subsidy,
                        warranty_months=item.warranty_months,
                        captured_source="affiliate_api" if item.source_mode == "live_api" else "manual",
                    ),
                )
            except ValueError:
                break
    return items


@router.get("/public-pitfalls")
async def search_public_pitfalls(q: str, db: Session = Depends(get_db)) -> dict:
    mode, configured = PUBLIC_SEARCH_PROVIDER.get_mode(db)
    hits = await PUBLIC_SEARCH_PROVIDER.search_pitfalls(q, db=db)
    return {"mode": mode, "configured": configured, "results": hits}
