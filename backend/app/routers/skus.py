from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.engine.sku_matcher import compute_offer_price_analysis
from app.models import PlatformOffer, ProductSKU, ReviewRecord
from app.schemas import GenericActionResult, OfferCreateInput, ReviewCreateInput, SkuDetailOut
from app.services import re_audit_sku_reviews, serialize_sku_detail


router = APIRouter(prefix="/api/v1/skus", tags=["skus"])


@router.get("/{sku_id}", response_model=SkuDetailOut)
def get_sku_detail(sku_id: str, db: Session = Depends(get_db)) -> SkuDetailOut:
    sku = db.get(ProductSKU, sku_id)
    if sku is None:
        raise HTTPException(status_code=404, detail="SKU 不存在")
    return serialize_sku_detail(sku)


@router.post("/{sku_id}/offers", response_model=SkuDetailOut)
def add_offer(sku_id: str, payload: OfferCreateInput, db: Session = Depends(get_db)) -> SkuDetailOut:
    sku = db.get(ProductSKU, sku_id)
    if sku is None:
        raise HTTPException(status_code=404, detail="SKU 不存在")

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
        shop_name=payload.shop_name,
        shop_type=payload.shop_type,
        item_url=payload.item_url,
        raw_title=payload.raw_title or sku.title,
        sku_spec_text=payload.sku_spec_text,
        listed_price=payload.listed_price,
        coupon_discount=payload.coupon_discount,
        platform_subsidy=payload.platform_subsidy,
        shipping_fee=payload.shipping_fee,
        warranty_months=payload.warranty_months,
        warranty_value_adjustment=pa.warranty_value_adjustment,
        effective_price=pa.effective_price,
        historical_low_price=payload.historical_low_price,
        price_inflation_flag=pa.price_inflation_flag,
        captured_source="manual",
    )
    db.add(offer)
    db.commit()
    db.refresh(sku)
    return serialize_sku_detail(sku)


@router.post("/{sku_id}/reviews", response_model=SkuDetailOut)
def add_reviews(sku_id: str, payload: list[ReviewCreateInput], db: Session = Depends(get_db)) -> SkuDetailOut:
    sku = db.get(ProductSKU, sku_id)
    if sku is None:
        raise HTTPException(status_code=404, detail="SKU 不存在")

    for rev in payload:
        db.add(
            ReviewRecord(
                sku_id=sku.id,
                platform=rev.platform,
                source_type=rev.source_type,
                author_tag=rev.author_tag,
                is_repeat_buyer=rev.is_repeat_buyer,
                is_verified_purchase=rev.is_verified_purchase,
                days_after_purchase=rev.days_after_purchase,
                rating=rev.rating,
                content=rev.content.strip(),
                has_media=rev.has_media,
                review_time=rev.review_time or datetime.now(timezone.utc),
            )
        )

    db.flush()
    db.refresh(sku)
    re_audit_sku_reviews(db, sku)
    db.commit()
    db.refresh(sku)
    return serialize_sku_detail(sku)


@router.delete("/{sku_id}", response_model=GenericActionResult)
def delete_sku(sku_id: str, db: Session = Depends(get_db)) -> GenericActionResult:
    sku = db.get(ProductSKU, sku_id)
    if sku is None:
        raise HTTPException(status_code=404, detail="SKU 不存在")
    db.delete(sku)
    db.commit()
    return GenericActionResult(ok=True, message="SKU 已移除")
