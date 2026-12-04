from __future__ import annotations

from dataclasses import dataclass
import re


PLATFORM_LABELS: dict[str, str] = {
    "jd": "京东",
    "taobao": "淘宝",
    "tmall": "天猫",
    "pdd": "拼多多",
    "official": "品牌官网",
    "zhihu": "知乎",
    "smzdm": "什么值得买",
    "bilibili": "B站",
    "xiaohongshu": "小红书",
    "heimao": "黑猫投诉",
}

SHOP_TYPE_LABELS: dict[str, str] = {
    "self_operated": "平台自营",
    "flagship": "品牌官旗",
    "authorized": "品牌授权店",
    "third_party": "第三方/百亿补贴商家",
}

CHANNEL_RELIABILITY_BASE: dict[tuple[str, str], float] = {
    ("jd", "self_operated"): 96.0,
    ("jd", "flagship"): 92.0,
    ("tmall", "flagship"): 93.0,
    ("official", "flagship"): 95.0,
    ("taobao", "flagship"): 90.0,
    ("pdd", "flagship"): 88.0,
    ("jd", "authorized"): 85.0,
    ("tmall", "authorized"): 84.0,
    ("taobao", "authorized"): 80.0,
    ("pdd", "authorized"): 80.0,
    ("pdd", "third_party"): 76.0,
    ("taobao", "third_party"): 70.0,
    ("jd", "third_party"): 74.0,
}

BRAND_ALIASES: dict[str, tuple[str, str]] = {
    # alias_lower -> (canonical_slug, display_name)
    "dell": ("dell", "戴尔 Dell"),
    "戴尔": ("dell", "戴尔 Dell"),
    "benq": ("benq", "明基 BenQ"),
    "明基": ("benq", "明基 BenQ"),
    "lg": ("lg", "LG"),
    "redmi": ("xiaomi", "小米/Redmi"),
    "xiaomi": ("xiaomi", "小米/Redmi"),
    "红米": ("xiaomi", "小米/Redmi"),
    "小米": ("xiaomi", "小米/Redmi"),
    "ktc": ("ktc", "康冠 KTC"),
    "康冠": ("ktc", "康冠 KTC"),
    "innocn": ("innocn", "联合创新 INNOCN"),
    "联合创新": ("innocn", "联合创新 INNOCN"),
    "roborock": ("roborock", "石头 Roborock"),
    "石头": ("roborock", "石头 Roborock"),
    "石头科技": ("roborock", "石头 Roborock"),
    "dreame": ("dreame", "追觅 Dreame"),
    "追觅": ("dreame", "追觅 Dreame"),
    "narwal": ("narwal", "云鲸 Narwal"),
    "云鲸": ("narwal", "云鲸 Narwal"),
    "ecovacs": ("ecovacs", "科沃斯 Ecovacs"),
    "科沃斯": ("ecovacs", "科沃斯 Ecovacs"),
    "gemilai": ("gemilai", "格米莱 Gemilai"),
    "格米莱": ("gemilai", "格米莱 Gemilai"),
    "breville": ("breville", "铂富 Breville"),
    "铂富": ("breville", "铂富 Breville"),
    "delonghi": ("delonghi", "德龙 DeLonghi"),
    "德龙": ("delonghi", "德龙 DeLonghi"),
    "barsetto": ("barsetto", "百胜图 Barsetto"),
    "百胜图": ("barsetto", "百胜图 Barsetto"),
    "petrus": ("petrus", "柏翠 Petrus"),
    "柏翠": ("petrus", "柏翠 Petrus"),
    "midea": ("midea", "美的 Midea"),
    "美的": ("midea", "美的 Midea"),
    "hualing": ("hualing", "华凌（美的系）"),
    "华凌": ("hualing", "华凌（美的系）"),
    "gree": ("gree", "格力 Gree"),
    "格力": ("gree", "格力 Gree"),
    "haier": ("haier", "海尔 Haier"),
    "海尔": ("haier", "海尔 Haier"),
    "casarte": ("casarte", "卡萨帝 Casarte"),
    "卡萨帝": ("casarte", "卡萨帝 Casarte"),
    "littleswan": ("littleswan", "小天鹅 LittleSwan"),
    "小天鹅": ("littleswan", "小天鹅 LittleSwan"),
    "siemens": ("siemens", "西门子 Siemens"),
    "西门子": ("siemens", "西门子 Siemens"),
    "panasonic": ("panasonic", "松下 Panasonic"),
    "松下": ("panasonic", "松下 Panasonic"),
    "apple": ("apple", "苹果 Apple"),
    "苹果": ("apple", "苹果 Apple"),
    "sony": ("sony", "索尼 Sony"),
    "索尼": ("sony", "索尼 Sony"),
}

# SEO / promotional noise words commonly stuffed into Taobao/JD/PDD titles
TITLE_NOISE_PATTERNS = [
    r"【[^】]{1,20}】",
    r"\[[^\]]{1,20}\]",
    r"(官方旗舰店|京东自营|天猫超市|百亿补贴|政府补贴\d*%?|国家补贴|以旧换新|顺丰包邮|包邮|现货速发|202\d新款|全新升级|网红同款|爆款|热销|限时直降|立减\d+元?)",
]

# Model code pattern: e.g. U2723QE, PD2706UA, P20 Pro, G20S Ultra, CRM3145, BES870, KFR-35GW/N8KS1-1
MODEL_CODE_PATTERN = re.compile(
    r"\b([A-Z]{1,5}[- ]?\d{2,5}[A-Z0-9\-/]{0,10}(?:\s+(?:Pro|Ultra|Max|Plus|SE|Mini|Air|Lite|Master))?)\b",
    re.IGNORECASE,
)

SPEC_VARIANT_TOKENS = [
    ("上下水", "plumbing"),
    ("自动上下水", "plumbing"),
    ("水箱版", "watertank"),
    ("普通版", "standard"),
    ("超薄", "slim"),
    ("4k", "4k"),
    ("2k", "2k"),
    ("27英寸", "27in"),
    ("27寸", "27in"),
    ("32英寸", "32in"),
    ("32寸", "32in"),
    ("miniled", "miniled"),
    ("oled", "oled"),
    ("双锅炉", "dualboiler"),
    ("单锅炉", "singleboiler"),
]


@dataclass
class PriceAnalysis:
    effective_price: float
    warranty_value_adjustment: float
    service_adjusted_price: float
    price_inflation_flag: bool
    channel_reliability: float


def strip_seo_noise(raw_title: str) -> str:
    cleaned = raw_title
    for pattern in TITLE_NOISE_PATTERNS:
        cleaned = re.sub(pattern, " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_brand(brand_hint: str, title: str = "") -> tuple[str, str]:
    combined = f"{brand_hint} {title}".lower()
    for alias, result in BRAND_ALIASES.items():
        if alias in combined:
            return result
    fallback = (brand_hint or title.split(" ")[0] if title else "unknown").strip()
    slug = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", fallback.lower()) or "unknown"
    return slug, fallback or "未知品牌"


def extract_model_code(model_hint: str, title: str = "") -> str:
    if model_hint and model_hint.strip():
        return re.sub(r"\s+", " ", model_hint.strip()).upper()
    cleaned = strip_seo_noise(title)
    matches = MODEL_CODE_PATTERN.findall(cleaned)
    # Filter out generic resolution/year/size tokens like 2025, 4K, 90W, 27
    ignore = {"4K", "2K", "8K", "2024", "2025", "2026", "90W", "65W", "100W", "144HZ", "60HZ", "220V"}
    for m in matches:
        token = re.sub(r"\s+", " ", m.strip()).upper()
        if token in ignore or re.fullmatch(r"\d{2,4}(W|HZ|MM|CM|ML|DB|PA|K)", token):
            continue
        if len(token) >= 3:
            return token
    return "STD"


def extract_variant_signature(spec_text: str, title: str = "") -> str:
    merged = f"{spec_text} {title}".lower()
    found: list[str] = []
    for kw, sig in SPEC_VARIANT_TOKENS:
        if kw in merged and sig not in found:
            found.append(sig)
    return "-".join(sorted(found[:3])) if found else "base"


def build_canonical_sku_key(
    brand: str = "",
    model_code: str = "",
    title: str = "",
    sku_spec_text: str = "",
) -> tuple[str, str, str]:
    """
    Returns (canonical_key, normalized_brand_display, extracted_model_code).
    Same SKU across JD / Taobao / Tmall / PDD will collapse into the exact same canonical_key.
    """
    brand_slug, brand_display = normalize_brand(brand, title)
    model = extract_model_code(model_code, title)
    model_slug = re.sub(r"[^a-z0-9]+", "", model.lower()) or "std"
    variant = extract_variant_signature(sku_spec_text, title)
    return f"{brand_slug}|{model_slug}|{variant}", brand_display, model


def compute_offer_price_analysis(
    platform: str,
    shop_type: str,
    listed_price: float,
    coupon_discount: float = 0.0,
    platform_subsidy: float = 0.0,
    shipping_fee: float = 0.0,
    warranty_months: int = 12,
    historical_low_price: float | None = None,
) -> PriceAnalysis:
    effective = max(0.0, round(listed_price - coupon_discount - platform_subsidy + shipping_fee, 2))

    # High-ticket 3C/appliance warranty & service implicit value adjustment:
    # Baseline = 12 months official warranty. Extra warranty years & self-operated doorstep replacement add real value.
    extra_years = max(0.0, (warranty_months - 12) / 12.0)
    warranty_val = round(effective * 0.018 * extra_years, 2)
    if platform == "jd" and shop_type == "self_operated":
        warranty_val = round(warranty_val + min(120.0, effective * 0.012), 2)
    elif shop_type == "third_party":
        # Risk discount for third-party non-official warranty friction
        warranty_val = round(warranty_val - min(150.0, effective * 0.015), 2)

    service_adjusted = round(max(0.0, effective - warranty_val), 2)

    # Price inflation / fake discount detection ("先涨后降" or inflated listed price vs historical low)
    price_inflation_flag = False
    if historical_low_price and historical_low_price > 0:
        fake_high_anchor = listed_price >= historical_low_price * 1.28 and (coupon_discount + platform_subsidy) >= listed_price * 0.15
        currently_overpriced = effective >= historical_low_price * 1.18
        if fake_high_anchor or currently_overpriced:
            price_inflation_flag = True

    reliability = CHANNEL_RELIABILITY_BASE.get((platform, shop_type), 78.0)
    if warranty_months >= 36:
        reliability = min(99.0, reliability + 2.0)
    elif warranty_months < 12:
        reliability = max(40.0, reliability - 15.0)

    return PriceAnalysis(
        effective_price=effective,
        warranty_value_adjustment=warranty_val,
        service_adjusted_price=service_adjusted,
        price_inflation_flag=price_inflation_flag,
        channel_reliability=round(reliability, 1),
    )
