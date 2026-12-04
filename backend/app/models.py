from __future__ import annotations

from datetime import datetime, timezone
import uuid
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str = "") -> str:
    raw = uuid.uuid4().hex[:12]
    return f"{prefix}_{raw}" if prefix else raw


class ShoppingSession(Base):
    __tablename__ = "shopping_sessions"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ses"))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    user_query: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(60), default="general_3c")
    category_label: Mapped[str] = mapped_column(String(80), default="3C数码与大家电")
    budget_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    budget_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    parsed_requirements_json: Mapped[str] = mapped_column(Text, default="{}")
    weights_json: Mapped[str] = mapped_column(Text, default="{}")
    status: Mapped[str] = mapped_column(String(32), default="ready")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    brands: Mapped[list[BrandProfile]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )
    skus: Mapped[list[ProductSKU]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )


class BrandProfile(Base):
    __tablename__ = "brand_profiles"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("brd"))
    session_id: Mapped[str] = mapped_column(ForeignKey("shopping_sessions.id", ondelete="CASCADE"), index=True)
    brand_name: Mapped[str] = mapped_column(String(120), nullable=False)
    tier: Mapped[str] = mapped_column(String(40), default="tier2_value")
    # tier1_engineering | tier2_value | oem_influencer | caution
    oem_risk_score: Mapped[int] = mapped_column(Integer, default=20)
    key_series_json: Mapped[str] = mapped_column(Text, default="[]")
    marketing_noise_notes: Mapped[str] = mapped_column(Text, default="")
    aftersales_summary: Mapped[str] = mapped_column(Text, default="")

    session: Mapped[ShoppingSession] = relationship(back_populates="brands")


class ProductSKU(Base):
    __tablename__ = "product_skus"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("sku"))
    session_id: Mapped[str] = mapped_column(ForeignKey("shopping_sessions.id", ondelete="CASCADE"), index=True)
    canonical_key: Mapped[str] = mapped_column(String(200), index=True)
    brand: Mapped[str] = mapped_column(String(100), nullable=False)
    series: Mapped[str] = mapped_column(String(120), default="")
    model_code: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    category: Mapped[str] = mapped_column(String(60), default="general_3c")
    key_specs_json: Mapped[str] = mapped_column(Text, default="{}")
    reference_msrp: Mapped[float] = mapped_column(Float, default=0.0)
    repeat_buyer_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    qa_recommend_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    recent_30d_claimed_sales: Mapped[int] = mapped_column(Integer, default=0)
    is_influencer_heavy: Mapped[bool] = mapped_column(Boolean, default=False)
    summary_verdict: Mapped[str] = mapped_column(Text, default="")
    pros_json: Mapped[str] = mapped_column(Text, default="[]")
    cons_json: Mapped[str] = mapped_column(Text, default="[]")
    pitfalls_json: Mapped[str] = mapped_column(Text, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    session: Mapped[ShoppingSession] = relationship(back_populates="skus")
    offers: Mapped[list[PlatformOffer]] = relationship(
        back_populates="sku", cascade="all, delete-orphan"
    )
    reviews: Mapped[list[ReviewRecord]] = relationship(
        back_populates="sku", cascade="all, delete-orphan"
    )


class PlatformOffer(Base):
    __tablename__ = "platform_offers"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ofr"))
    sku_id: Mapped[str] = mapped_column(ForeignKey("product_skus.id", ondelete="CASCADE"), index=True)
    platform: Mapped[str] = mapped_column(String(32), nullable=False)  # jd | taobao | tmall | pdd | official
    shop_name: Mapped[str] = mapped_column(String(160), default="")
    shop_type: Mapped[str] = mapped_column(String(40), default="flagship")
    # self_operated | flagship | authorized | third_party
    item_url: Mapped[str] = mapped_column(String(500), default="")
    raw_title: Mapped[str] = mapped_column(String(300), default="")
    sku_spec_text: Mapped[str] = mapped_column(String(200), default="")
    listed_price: Mapped[float] = mapped_column(Float, default=0.0)
    coupon_discount: Mapped[float] = mapped_column(Float, default=0.0)
    platform_subsidy: Mapped[float] = mapped_column(Float, default=0.0)
    shipping_fee: Mapped[float] = mapped_column(Float, default=0.0)
    warranty_months: Mapped[int] = mapped_column(Integer, default=12)
    warranty_value_adjustment: Mapped[float] = mapped_column(Float, default=0.0)
    effective_price: Mapped[float] = mapped_column(Float, default=0.0)
    historical_low_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    price_inflation_flag: Mapped[bool] = mapped_column(Boolean, default=False)
    captured_source: Mapped[str] = mapped_column(String(40), default="manual")
    # manual | extension | affiliate_api | seed
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    sku: Mapped[ProductSKU] = relationship(back_populates="offers")


class ReviewRecord(Base):
    __tablename__ = "review_records"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("rev"))
    sku_id: Mapped[str] = mapped_column(ForeignKey("product_skus.id", ondelete="CASCADE"), index=True)
    platform: Mapped[str] = mapped_column(String(32), default="jd")
    source_type: Mapped[str] = mapped_column(String(32), default="initial_review")
    # initial_review | followup_review | qa_answer | community_post | complaint
    author_tag: Mapped[str] = mapped_column(String(80), default="")
    is_repeat_buyer: Mapped[bool] = mapped_column(Boolean, default=False)
    is_verified_purchase: Mapped[bool] = mapped_column(Boolean, default=True)
    days_after_purchase: Mapped[int] = mapped_column(Integer, default=0)
    rating: Mapped[float | None] = mapped_column(Float, nullable=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    has_media: Mapped[bool] = mapped_column(Boolean, default=False)
    review_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    # Anti-noise audit outputs
    is_noise: Mapped[bool] = mapped_column(Boolean, default=False)
    noise_score: Mapped[float] = mapped_column(Float, default=0.0)
    noise_tags_json: Mapped[str] = mapped_column(Text, default="[]")
    noise_reasons_json: Mapped[str] = mapped_column(Text, default="[]")
    signal_tags_json: Mapped[str] = mapped_column(Text, default="[]")
    defect_category: Mapped[str] = mapped_column(String(40), default="NONE")
    sentiment_polarity: Mapped[float] = mapped_column(Float, default=0.0)
    information_weight: Mapped[float] = mapped_column(Float, default=1.0)

    sku: Mapped[ProductSKU] = relationship(back_populates="reviews")


class RuntimeSetting(Base):
    __tablename__ = "runtime_settings"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
