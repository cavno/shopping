from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field


class ScoreWeights(BaseModel):
    long_term_satisfaction: float = Field(default=0.30, ge=0.0, le=1.0)
    authenticity: float = Field(default=0.20, ge=0.0, le=1.0)
    repeat_loyalty: float = Field(default=0.15, ge=0.0, le=1.0)
    defect_safety: float = Field(default=0.20, ge=0.0, le=1.0)
    value_for_price: float = Field(default=0.15, ge=0.0, le=1.0)

    def normalized(self) -> ScoreWeights:
        total = (
            self.long_term_satisfaction
            + self.authenticity
            + self.repeat_loyalty
            + self.defect_safety
            + self.value_for_price
        )
        if total <= 0:
            return ScoreWeights()
        return ScoreWeights(
            long_term_satisfaction=self.long_term_satisfaction / total,
            authenticity=self.authenticity / total,
            repeat_loyalty=self.repeat_loyalty / total,
            defect_safety=self.defect_safety / total,
            value_for_price=self.value_for_price / total,
        )


class BrandSeriesItem(BaseModel):
    series_name: str
    positioning: str
    pros: str
    cons: str
    recommended: bool = True


class BrandProfileOut(BaseModel):
    id: str
    brand_name: str
    tier: str
    tier_label: str
    oem_risk_score: int
    key_series: list[BrandSeriesItem]
    marketing_noise_notes: str
    aftersales_summary: str


class PlatformOfferOut(BaseModel):
    id: str
    platform: str
    platform_label: str
    shop_name: str
    shop_type: str
    shop_type_label: str
    item_url: str
    raw_title: str
    sku_spec_text: str
    listed_price: float
    coupon_discount: float
    platform_subsidy: float
    shipping_fee: float
    warranty_months: int
    warranty_value_adjustment: float
    effective_price: float
    service_adjusted_price: float
    historical_low_price: float | None
    price_inflation_flag: bool
    channel_reliability: float
    captured_source: str
    captured_at: datetime


class ReviewRecordOut(BaseModel):
    id: str
    platform: str
    source_type: str
    source_type_label: str
    author_tag: str
    is_repeat_buyer: bool
    is_verified_purchase: bool
    days_after_purchase: int
    rating: float | None
    content: str
    has_media: bool
    review_time: datetime
    is_noise: bool
    noise_score: float
    noise_tags: list[str]
    noise_reasons: list[str]
    signal_tags: list[str]
    defect_category: str
    sentiment_polarity: float
    information_weight: float


class FollowupCurvePoint(BaseModel):
    bucket: str
    days_label: str
    count: int
    avg_satisfaction: float


class DefectBreakdownItem(BaseModel):
    category: str
    label: str
    count: int
    severity: str


class SkuScoreBreakdown(BaseModel):
    composite_score: float
    long_term_satisfaction: float
    authenticity_score: float
    repeat_loyalty_score: float
    defect_safety_score: float
    value_for_price_score: float
    raw_review_count: int
    clean_review_count: int
    filtered_noise_count: int
    noise_ratio: float
    raw_avg_rating: float
    clean_weighted_satisfaction: float
    followup_count: int
    repeat_buyer_mentions: int
    sales_hype_warning: str | None = None
    best_effective_price: float | None = None
    best_platform: str | None = None
    best_shop_name: str | None = None
    price_spread: float = 0.0
    followup_curve: list[FollowupCurvePoint] = []
    defect_breakdown: list[DefectBreakdownItem] = []
    noise_tag_counts: dict[str, int] = {}


class ProductSkuOut(BaseModel):
    id: str
    canonical_key: str
    brand: str
    series: str
    model_code: str
    title: str
    category: str
    key_specs: dict[str, str]
    reference_msrp: float
    repeat_buyer_rate: float | None
    qa_recommend_rate: float | None
    recent_30d_claimed_sales: int
    is_influencer_heavy: bool
    summary_verdict: str
    pros: list[str]
    cons: list[str]
    pitfalls: list[str]
    offers: list[PlatformOfferOut]
    score: SkuScoreBreakdown


class SkuDetailOut(ProductSkuOut):
    reviews: list[ReviewRecordOut]


class ParsedRequirements(BaseModel):
    usage_scenarios: list[str] = []
    must_have_specs: list[str] = []
    dealbreakers: list[str] = []
    marketing_traps: list[str] = []
    evaluation_focus: list[str] = []
    llm_powered: bool = False


class ShoppingSessionSummary(BaseModel):
    id: str
    title: str
    user_query: str
    category: str
    category_label: str
    budget_min: float | None
    budget_max: float | None
    sku_count: int
    total_reviews: int
    filtered_noise_count: int
    top_pick_title: str | None = None
    top_pick_score: float | None = None
    created_at: datetime


class ShoppingSessionDetail(BaseModel):
    id: str
    title: str
    user_query: str
    category: str
    category_label: str
    budget_min: float | None
    budget_max: float | None
    parsed_requirements: ParsedRequirements
    weights: ScoreWeights
    brands: list[BrandProfileOut]
    skus: list[ProductSkuOut]
    created_at: datetime
    updated_at: datetime


class CreateSessionRequest(BaseModel):
    user_query: str = Field(..., min_length=2, max_length=1000)
    budget_min: float | None = Field(default=None, ge=0)
    budget_max: float | None = Field(default=None, ge=0)
    category_hint: str | None = None
    use_llm: bool = True


class UpdateWeightsRequest(BaseModel):
    weights: ScoreWeights


class OfferCreateInput(BaseModel):
    platform: str = Field(..., description="jd | taobao | tmall | pdd | official")
    shop_name: str = ""
    shop_type: str = "flagship"
    item_url: str = ""
    raw_title: str = ""
    sku_spec_text: str = ""
    listed_price: float = Field(..., gt=0)
    coupon_discount: float = Field(default=0.0, ge=0)
    platform_subsidy: float = Field(default=0.0, ge=0)
    shipping_fee: float = Field(default=0.0, ge=0)
    warranty_months: int = Field(default=12, ge=0)
    historical_low_price: float | None = Field(default=None, ge=0)


class ReviewCreateInput(BaseModel):
    platform: str = "jd"
    source_type: str = "initial_review"
    author_tag: str = ""
    is_repeat_buyer: bool = False
    is_verified_purchase: bool = True
    days_after_purchase: int = Field(default=0, ge=0)
    rating: float | None = Field(default=None, ge=1.0, le=5.0)
    content: str = Field(..., min_length=1)
    has_media: bool = False
    review_time: datetime | None = None


class CapturePayload(BaseModel):
    """Unified ingestion payload used by Chrome Extension & Web manual import."""
    session_id: str
    platform: str
    page_url: str = ""
    brand: str = ""
    series: str = ""
    model_code: str = ""
    title: str
    sku_spec_text: str = ""
    shop_name: str = ""
    shop_type: str = "flagship"
    listed_price: float | None = None
    coupon_discount: float = 0.0
    platform_subsidy: float = 0.0
    shipping_fee: float = 0.0
    warranty_months: int = 12
    historical_low_price: float | None = None
    repeat_buyer_rate: float | None = None
    recent_30d_claimed_sales: int = 0
    key_specs: dict[str, str] = {}
    reviews: list[ReviewCreateInput] = []
    captured_source: str = "extension"


class CaptureResult(BaseModel):
    sku_id: str
    canonical_key: str
    matched_existing_sku: bool
    offers_added: int
    reviews_ingested: int
    noise_filtered: int
    clean_kept: int
    updated_score: SkuScoreBreakdown


class NoisePreviewRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1)
    platform: str = "xiaohongshu"
    source_type: str = "initial_review"
    days_after_purchase: int = 0
    is_repeat_buyer: bool = False
    rating: float | None = None
    use_llm: bool = False


class NoisePreviewItem(BaseModel):
    content: str
    is_noise: bool
    noise_score: float
    noise_tags: list[str]
    noise_reasons: list[str]
    signal_tags: list[str]
    defect_category: str
    sentiment_polarity: float
    information_weight: float


class ProviderStatusItem(BaseModel):
    name: str
    label: str
    kind: str
    configured: bool
    mode: str
    note: str


class AffiliateSearchRequest(BaseModel):
    keyword: str = Field(..., min_length=1)
    platforms: list[str] = ["jd", "taobao", "pdd"]
    session_id: str | None = None
    auto_import: bool = False


class AffiliateSearchItem(BaseModel):
    platform: str
    platform_label: str
    brand: str
    model_code: str
    canonical_key: str
    title: str
    shop_name: str
    shop_type: str
    listed_price: float
    coupon_discount: float
    platform_subsidy: float
    effective_price: float
    warranty_months: int
    item_url: str
    source_mode: str


class RuntimeSettingsOut(BaseModel):
    llm_api_base_url: str
    llm_model: str
    llm_api_key_set: bool
    llm_api_key_masked: str
    taobao_configured: bool
    jd_configured: bool
    pdd_configured: bool
    search_provider: str
    searxng_base_url: str
    tavily_configured: bool


class RuntimeSettingsUpdate(BaseModel):
    llm_api_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str | None = None
    taobao_app_key: str | None = None
    taobao_app_secret: str | None = None
    taobao_adzone_id: str | None = None
    jd_app_key: str | None = None
    jd_app_secret: str | None = None
    jd_site_id: str | None = None
    pdd_client_id: str | None = None
    pdd_client_secret: str | None = None
    pdd_pid: str | None = None
    search_provider: str | None = None
    searxng_base_url: str | None = None
    tavily_api_key: str | None = None


class GenericActionResult(BaseModel):
    ok: bool
    message: str
    details: dict[str, Any] = {}
