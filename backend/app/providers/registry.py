from __future__ import annotations

from sqlalchemy.orm import Session

from app.engine.sku_matcher import (
    PLATFORM_LABELS,
    build_canonical_sku_key,
    compute_offer_price_analysis,
)
from app.providers.base import BaseOfferProvider, OfferCandidate
from app.providers.jd_union import JdUnionProvider
from app.providers.pdd_jinbao import PddJinbaoProvider
from app.providers.public_search import PublicReviewSearchProvider
from app.providers.taobao_union import TaobaoUnionProvider
from app.schemas import AffiliateSearchItem, ProviderStatusItem


OFFER_PROVIDERS: list[BaseOfferProvider] = [
    JdUnionProvider(),
    TaobaoUnionProvider(),
    PddJinbaoProvider(),
]
PUBLIC_SEARCH_PROVIDER = PublicReviewSearchProvider()


# Sandbox demo cross-platform listings when user hasn't entered affiliate API keys yet
SANDBOX_CATALOG: list[OfferCandidate] = [
    OfferCandidate("jd", "戴尔 DELL UltraSharp U2723QE 27英寸4K IPS Black 90W Type-C 办公修图显示器", "戴尔京东自营官方旗舰店", "self_operated", 4199, 200, 150, 36, "https://item.jd.com/100033821942.html", "27英寸 4K IPS Black", "戴尔", "U2723QE", "sandbox_demo"),
    OfferCandidate("tmall", "【官方旗舰店】戴尔 U2723QE 27寸4K超清设计修图显示器 90W反向充电", "戴尔官方旗舰店", "flagship", 4299, 300, 100, 36, "https://detail.tmall.com/item.htm?id=6728192031", "27英寸 4K IPS Black", "戴尔", "U2723QE", "sandbox_demo"),
    OfferCandidate("pdd", "百亿补贴 戴尔DELL U2723QE 27英寸4K显示器 IPS Black 国行正品", "百亿补贴数码品牌好货", "third_party", 3999, 100, 260, 36, "https://mobile.yangkeduo.com/goods.html?goods_id=9821731", "27英寸 4K IPS Black", "戴尔", "U2723QE", "sandbox_demo"),
    OfferCandidate("jd", "石头 Roborock P20 Pro 扫拖一体机器人 0缠绕双锥主刷 热水洗拖布 水箱版", "石头科技京东自营旗舰店", "self_operated", 3999, 100, 580, 24, "https://item.jd.com/100112983412.html", "水箱版", "石头", "P20 Pro", "sandbox_demo"),
    OfferCandidate("tmall", "石头扫地机器人 P20 Pro 0缠绕扫拖洗烘一体机 政府补贴 水箱版", "roborock石头官方旗舰店", "flagship", 3999, 150, 520, 24, "https://detail.tmall.com/item.htm?id=819273612", "水箱版", "石头", "P20 Pro", "sandbox_demo"),
    OfferCandidate("pdd", "石头 P20 Pro 扫拖机器人水箱版 百亿补贴 官方联保", "石头官方授权专卖店", "authorized", 3899, 80, 560, 24, "https://mobile.yangkeduo.com/goods.html?goods_id=7738192", "水箱版", "石头", "P20 Pro", "sandbox_demo"),
    OfferCandidate("jd", "格米莱 Gemilai CRM3145 家用半自动意式咖啡机 58mm商用冲煮头 PID双加热", "格米莱京东自营旗舰店", "self_operated", 3299, 200, 260, 24, "https://item.jd.com/100084912345.html", "58mm PID双加热", "格米莱", "CRM3145", "sandbox_demo"),
    OfferCandidate("tmall", "格米莱 CRM3145 意式半自动咖啡机 58mm PID控温独立蒸汽", "格米莱官方旗舰店", "flagship", 3399, 300, 200, 24, "https://detail.tmall.com/item.htm?id=748291023", "58mm PID双加热", "格米莱", "CRM3145", "sandbox_demo"),
    OfferCandidate("pdd", "格米莱 CRM3145 咖啡机家用专业半自动意式浓缩 百亿补贴", "格米莱品牌授权专营店", "authorized", 3099, 120, 220, 12, "https://mobile.yangkeduo.com/goods.html?goods_id=6628191", "58mm PID双加热", "格米莱", "CRM3145", "sandbox_demo"),
    OfferCandidate("jd", "华凌空调 新一级能效 大1.5匹 变频冷暖挂机 KFR-35GW/N8HE1 Pro 双排铜管", "华凌京东自营旗舰店", "self_operated", 2499, 100, 380, 72, "https://item.jd.com/100055912831.html", "大1.5匹 双排铜管", "华凌", "N8HE1 Pro", "sandbox_demo"),
    OfferCandidate("tmall", "华凌神机 N8HE1 Pro 1.5匹新一级能效变频挂机空调 政府补贴", "华凌官方旗舰店", "flagship", 2599, 150, 380, 72, "https://detail.tmall.com/item.htm?id=712839102", "大1.5匹 双排铜管", "华凌", "N8HE1 Pro", "sandbox_demo"),
    OfferCandidate("pdd", "华凌 N8HE1 Pro 大1.5匹变频空调 新一级能效 官方安装", "美系大家电百亿补贴店", "authorized", 2399, 80, 360, 72, "https://mobile.yangkeduo.com/goods.html?goods_id=8819273", "大1.5匹 双排铜管", "华凌", "N8HE1 Pro", "sandbox_demo"),
]


def list_provider_statuses(db: Session | None = None) -> list[ProviderStatusItem]:
    items: list[ProviderStatusItem] = []
    for p in OFFER_PROVIDERS:
        cfg = p.is_configured(db)
        items.append(
            ProviderStatusItem(
                name=p.name,
                label=p.label,
                kind="affiliate_api",
                configured=cfg,
                mode="live_api" if cfg else "sandbox_fallback",
                note="已配置凭证，可发起实时联盟商品比价检索" if cfg else "未配置联盟凭证，当前可使用沙盒演示比价或通过 Chrome 扩展实时采集",
            )
        )

    search_mode, search_cfg = PUBLIC_SEARCH_PROVIDER.get_mode(db)
    items.append(
        ProviderStatusItem(
            name=PUBLIC_SEARCH_PROVIDER.name,
            label=PUBLIC_SEARCH_PROVIDER.label,
            kind="public_search",
            configured=search_cfg,
            mode=search_mode,
            note=f"已接入 {search_mode} 检索公开避坑与长测评测" if search_cfg else "可配置 Tavily / 自托管 SearXNG，或直接粘贴知乎/值得买/小红书文本去噪入库",
        )
    )
    items.append(
        ProviderStatusItem(
            name="chrome_extension",
            label="Chrome 扩展用户态采集器",
            kind="extension",
            configured=True,
            mode="user_assisted",
            note="在浏览器已登录页面一键提取追评、回头客、问大家与同款 SKU 价格，不触发反爬与验证码",
        )
    )
    return items


async def search_cross_platform_offers(
    keyword: str,
    platforms: list[str],
    db: Session | None = None,
) -> list[AffiliateSearchItem]:
    wanted = set(platforms)
    if "taobao" in wanted:
        wanted.add("tmall")

    raw_candidates: list[OfferCandidate] = []
    for provider in OFFER_PROVIDERS:
        if provider.platform in wanted or (provider.platform == "tmall" and "taobao" in wanted):
            if provider.is_configured(db):
                live_hits = await provider.search(keyword, db=db, limit=4)
                raw_candidates.extend(live_hits)

    # Fallback to sandbox demo catalog for platforms that didn't return live API results
    covered_platforms = {c.platform for c in raw_candidates}
    kw_lower = keyword.lower().strip()
    tokens = [t for t in kw_lower.replace("，", " ").split() if t]
    for sample in SANDBOX_CATALOG:
        if sample.platform not in wanted:
            continue
        if sample.platform in covered_platforms:
            continue
        haystack = f"{sample.title} {sample.brand} {sample.model_code} {sample.sku_spec_text}".lower()
        if any(tok in haystack for tok in tokens) or kw_lower in haystack:
            raw_candidates.append(sample)

    # If user searched a custom keyword not in sandbox catalog, synthesize clean placeholder comparison hint only if empty?
    # Better: return empty list with clear UI guidance to use Chrome Extension or configure affiliate APIs!
    results: list[AffiliateSearchItem] = []
    for c in raw_candidates:
        canonical_key, brand_disp, model_code = build_canonical_sku_key(
            brand=c.brand, model_code=c.model_code, title=c.title, sku_spec_text=c.sku_spec_text
        )
        pa = compute_offer_price_analysis(
            platform=c.platform,
            shop_type=c.shop_type,
            listed_price=c.listed_price,
            coupon_discount=c.coupon_discount,
            platform_subsidy=c.platform_subsidy,
            warranty_months=c.warranty_months,
        )
        results.append(
            AffiliateSearchItem(
                platform=c.platform,
                platform_label=PLATFORM_LABELS.get(c.platform, c.platform),
                brand=brand_disp,
                model_code=model_code,
                canonical_key=canonical_key,
                title=c.title,
                shop_name=c.shop_name,
                shop_type=c.shop_type,
                listed_price=c.listed_price,
                coupon_discount=c.coupon_discount,
                platform_subsidy=c.platform_subsidy,
                effective_price=pa.effective_price,
                warranty_months=c.warranty_months,
                item_url=c.item_url,
                source_mode=c.source_mode,
            )
        )

    results.sort(key=lambda x: x.effective_price)
    return results
