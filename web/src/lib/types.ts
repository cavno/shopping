export interface ScoreWeights {
  long_term_satisfaction: number;
  authenticity: number;
  repeat_loyalty: number;
  defect_safety: number;
  value_for_price: number;
}

export interface BrandSeriesItem {
  series_name: string;
  positioning: string;
  pros: string;
  cons: string;
  recommended: boolean;
}

export interface BrandProfile {
  id: string;
  brand_name: string;
  tier: string;
  tier_label: string;
  oem_risk_score: number;
  key_series: BrandSeriesItem[];
  marketing_noise_notes: string;
  aftersales_summary: string;
}

export interface PlatformOffer {
  id: string;
  platform: string;
  platform_label: string;
  shop_name: string;
  shop_type: string;
  shop_type_label: string;
  item_url: string;
  raw_title: string;
  sku_spec_text: string;
  listed_price: number;
  coupon_discount: number;
  platform_subsidy: number;
  shipping_fee: number;
  warranty_months: number;
  warranty_value_adjustment: number;
  effective_price: number;
  service_adjusted_price: number;
  historical_low_price: number | null;
  price_inflation_flag: boolean;
  channel_reliability: number;
  captured_source: string;
  captured_at: string;
}

export interface ReviewRecord {
  id: string;
  platform: string;
  source_type: string;
  source_type_label: string;
  author_tag: string;
  is_repeat_buyer: boolean;
  is_verified_purchase: boolean;
  days_after_purchase: number;
  rating: number | null;
  content: string;
  has_media: boolean;
  review_time: string;
  is_noise: boolean;
  noise_score: number;
  noise_tags: string[];
  noise_reasons: string[];
  signal_tags: string[];
  defect_category: string;
  sentiment_polarity: number;
  information_weight: number;
}

export interface FollowupCurvePoint {
  bucket: string;
  days_label: string;
  count: number;
  avg_satisfaction: number;
}

export interface DefectBreakdownItem {
  category: string;
  label: string;
  count: number;
  severity: string;
}

export interface SkuScoreBreakdown {
  composite_score: number;
  long_term_satisfaction: number;
  authenticity_score: number;
  repeat_loyalty_score: number;
  defect_safety_score: number;
  value_for_price_score: number;
  raw_review_count: number;
  clean_review_count: number;
  filtered_noise_count: number;
  noise_ratio: number;
  raw_avg_rating: number;
  clean_weighted_satisfaction: number;
  followup_count: number;
  repeat_buyer_mentions: number;
  sales_hype_warning: string | null;
  best_effective_price: number | null;
  best_platform: string | null;
  best_shop_name: string | null;
  price_spread: number;
  followup_curve: FollowupCurvePoint[];
  defect_breakdown: DefectBreakdownItem[];
  noise_tag_counts: Record<string, number>;
}

export interface ProductSku {
  id: string;
  canonical_key: string;
  brand: string;
  series: string;
  model_code: string;
  title: string;
  category: string;
  key_specs: Record<string, string>;
  reference_msrp: number;
  repeat_buyer_rate: number | null;
  qa_recommend_rate: number | null;
  recent_30d_claimed_sales: number;
  is_influencer_heavy: boolean;
  summary_verdict: string;
  pros: string[];
  cons: string[];
  pitfalls: string[];
  offers: PlatformOffer[];
  score: SkuScoreBreakdown;
}

export interface SkuDetail extends ProductSku {
  reviews: ReviewRecord[];
}

export interface ParsedRequirements {
  usage_scenarios: string[];
  must_have_specs: string[];
  dealbreakers: string[];
  marketing_traps: string[];
  evaluation_focus: string[];
  llm_powered: boolean;
}

export interface ShoppingSessionSummary {
  id: string;
  title: string;
  user_query: string;
  category: string;
  category_label: string;
  budget_min: number | null;
  budget_max: number | null;
  sku_count: number;
  total_reviews: number;
  filtered_noise_count: number;
  top_pick_title: string | null;
  top_pick_score: number | null;
  created_at: string;
}

export interface ShoppingSessionDetail {
  id: string;
  title: string;
  user_query: string;
  category: string;
  category_label: string;
  budget_min: number | null;
  budget_max: number | null;
  parsed_requirements: ParsedRequirements;
  weights: ScoreWeights;
  brands: BrandProfile[];
  skus: ProductSku[];
  created_at: string;
  updated_at: string;
}

export interface NoisePreviewItem {
  content: string;
  is_noise: boolean;
  noise_score: number;
  noise_tags: string[];
  noise_reasons: string[];
  signal_tags: string[];
  defect_category: string;
  sentiment_polarity: number;
  information_weight: number;
}

export interface ProviderStatusItem {
  name: string;
  label: string;
  kind: string;
  configured: boolean;
  mode: string;
  note: string;
}

export interface AffiliateSearchItem {
  platform: string;
  platform_label: string;
  brand: string;
  model_code: string;
  canonical_key: string;
  title: string;
  shop_name: string;
  shop_type: string;
  listed_price: number;
  coupon_discount: number;
  platform_subsidy: number;
  effective_price: number;
  warranty_months: number;
  item_url: string;
  source_mode: string;
}

export interface RuntimeSettings {
  llm_api_base_url: string;
  llm_model: string;
  llm_api_key_set: boolean;
  llm_api_key_masked: string;
  taobao_configured: boolean;
  jd_configured: boolean;
  pdd_configured: boolean;
  search_provider: string;
  searxng_base_url: string;
  tavily_configured: boolean;
}

export const NOISE_TAG_ZH: Record<string, string> = {
  DEFAULT_POSITIVE: "默认/空洞好评",
  CASHBACK_TEMPLATE: "返现/凑字模板",
  KOL_TRAFFIC_SCRIPT: "大V/直播间导流",
  SOFT_AD_PROMO: "社媒软广/恰饭",
  SHALLOW_LOGISTICS_ONLY: "仅评物流未实测",
  BURST_DUPLICATE_WATER_ARMY: "集中雷同水军",
  SHORT_LOW_INFO: "低信息短评",
};

export const SIGNAL_TAG_ZH: Record<string, string> = {
  LONG_TERM_FOLLOWUP: "长周期追评",
  REPEAT_BUYER: "回头客/复购",
  VERIFIED_QA: "问大家实答",
  BALANCED_CRITIQUE: "优缺点兼备",
  MEASURED_DATA: "含实测数据",
  AFTERSALE_EXPERIENCE: "真实售后经历",
  DETAILED_USAGE: "深度体验",
};
