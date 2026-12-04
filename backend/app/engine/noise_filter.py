from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import re
from typing import Iterable


# --- Pattern Libraries (calibrated for Chinese e-commerce & social media) ---

DEFAULT_POSITIVE_PATTERNS = [
    r"此用户没有填写评价",
    r"系统默认好评",
    r"默认好评",
    r"^好评[!！。.\s]*$",
    r"^(不错|挺好的|很满意|还可以|满意|很好|五星好评|给个好评)[!！。.\s]*$",
]

CASHBACK_PATTERNS = [
    r"好评返现",
    r"返现\d*元?",
    r"晒图返",
    r"凑够?[十\d]+字",
    r"为了(京豆|淘金币|积分|返现|红包|延保)",
    r"好评有礼",
    r"客服说.*好评",
    r"与卖家描述的完全一致",
    r"完全超出期望值",
    r"发货速度非常快.*包装非常仔细",
    r"很热情的卖家.*下次还来",
    r"五分好评.*返",
]

KOL_TRAFFIC_PATTERNS = [
    r"(在|从)?.{0,10}直播间(买|抢|冲|入|下单)",
    r"(主播|大[Vv]|博主|达人|up主|UP主)(推荐|种草|安利|力荐)",
    r"(小红书|抖音|快手|B站)刷到.*(冲|下单|入)",
    r"闭眼(入|冲|买)",
    r"家人们(冲|闭眼|谁懂)",
    r"姐妹们(冲|听劝|闭眼)",
    r"绝绝子",
    r"真香警告",
    r"全网都在夸",
    r"不踩雷天花板",
    r"谁买谁知道",
]

SOFT_AD_PATTERNS = [
    r"(领券|戳下方|点击下方|评论区|主页).{0,8}(链接|口令|直降|同款)",
    r"(京东|淘宝|天猫|拼多多)搜[\u300c「【\"].+?[\u300d」】\"]",
    r"(六边形战士|吊打同价位|同价位无敌|没有短板|性价比之王|年度机皇|断层第一)",
    r"(好物分享|避坑指南|实测推荐).{0,30}(入手链接|活动价只要|限时直降)",
    r"活动价(只要|仅需|到手)\d+",
    r"#好物推荐|#种草|#宝藏好物|#家居好物",
]

SHALLOW_LOGISTICS_TERMS = [
    "物流很快", "快递很快", "发货很快", "隔天就到", "次日达", "顺丰很快",
    "包装严实", "包装很好", "外箱完整", "快递小哥", "态度很好", "颜值很高",
    "外观大气", "高端大气", "看起来不错", "还没安装", "还没拆封", "还没用",
    "先好评", "用了再来追评", "暂未安装", "送货上门很快",
]

EMPTY_PRAISE_CLICHES = [
    "做工精细", "质量非常好", "物超所值", "性价比超高", "强烈推荐",
    "值得入手", "值得购买", "高端大气上档次", "非常满意", "超级喜欢",
    "体验感拉满", "提升幸福感", "早买早享受", "质感拉满",
]

# Substantive / real-experience indicators (guardrails against false positives!)
MEASURED_DATA_PATTERNS = [
    r"\d+(\.\d+)?\s*(分贝|dB|db|瓦|W|w|度电|kWh|℃|度|bar|帕|Pa|Hz|hz|nit|尼特|ms|毫秒|厘米|cm|mm|升|L|ml|分钟|小时|h|天|个月|年)",
    r"(ΔE|Delta\s*E|色准|色域|频闪|PWM|DC调光|漏光|坏点|亮点|阴阳屏|拖影)",
    r"(能耗|耗电|电费|水箱|基站|滚刷|边刷|吸力|烘干|缠绕|越障|建图|避障)",
    r"(压力表|萃取|粉碗|手柄|PID|温控|预浸泡|蒸汽|打奶泡|通道效应|锅炉|加热块)",
    r"(压缩机|双排铜管|电子膨胀阀|外机|共振|异响|高频噪音|除湿|制冷|制热|热泵|冷凝)",
]

BALANCED_CRITIQUE_PATTERNS = [
    r"(但是|不过|缺点是|不足之处|美中不足|唯一缺点|唯一不足|唯一槽点|吐槽一下|小遗憾|遗憾的是|需要注意)",
    r"(优缺点|优点.*缺点)",
]

AFTERSALE_PATTERNS = [
    r"(售后|维修|换新|上门检测|保修|过保|拒保|客服推诿|工程师|换了主板|换了面板|换了水泵|退换货)",
]

LONG_TERM_TEXT_PATTERNS = [
    r"(用了|使用|买了)(一|两|三|四|五|六|半|\d+)(个月|年|周)",
    r"(追评|长期使用|半年反馈|一年反馈|过保后)",
]

# Defect root-cause categorization rules
DEFECT_RULES: list[tuple[str, list[str]]] = [
    (
        "AFTERSALE_POOR",
        [
            "售后推诿", "拒保", "踢皮球", "维修太贵", "配件断货", "收费不合理",
            "扯皮", "客服敷衍", "不给换新", "售后极差", "修不好", "反复返修",
        ],
    ),
    (
        "QC_FAILURE",
        [
            "坏点", "亮点", "暗点", "漏光严重", "阴阳屏", "闪屏", "花屏", "黑屏",
            "异响", "电流声", "啸叫", "漏水", "水泵坏", "主板坏", "传感器失灵",
            "死机", "断连", "开裂", "烧焦", "通电没反应", "故障码", "报错", "品控翻车",
            "品控太差", "返修", "换了两次",
        ],
    ),
    (
        "DESIGN_FLAW",
        [
            "缠毛发", "缠绕严重", "基站发臭", "污水箱发臭", "积水", "设计缺陷",
            "反人类", "反光严重", "眩光", "支架晃动", "摇晃", "太占地方", "清洗麻烦",
            "卫生死角", "缝隙漏灰", "卡顿建图", "撞家具", "无法钻入", "接口难插",
            "温控不稳", "蒸汽太湿", "粉渣飞溅", "积灰",
        ],
    ),
    (
        "PERFORMANCE_GAP",
        [
            "虚标", "烘不干", "拖不干净", "吸不干净", "噪音太大", "声音像拖拉机",
            "制冷慢", "制热差", "耗电太高", "亮度不够", "偏色", "发黄", "压力不足",
            "萃不出油脂", "宣传不符", "名不副实", "避障很傻", "智商税",
        ],
    ),
    (
        "LOGISTICS_ACCIDENTAL",
        [
            "外箱破损", "纸箱压扁", "快递太慢", "发货慢", "快递态度差", "预约安装慢",
            "送错地址", "物流暴力",
        ],
    ),
]

POSITIVE_LEXICON = [
    "稳定", "安静", "好用", "清晰", "精准", "省心", "细腻", "扎实", "流畅",
    "满意", "推荐", "靠谱", "耐用", "顺手", "干净", "均匀", "到位", "值得",
    "真香", "没出过问题", "零故障", "售后爽快", "上门快",
]

NEGATIVE_LEXICON = [
    "失望", "翻车", "踩雷", "后悔", "垃圾", "吵", "漏水", "故障", "坏了",
    "异响", "虚标", "卡顿", "发臭", "推诿", "敷衍", "难用", "退货", "劝退",
    "不推荐", "太差", "偏色", "漏光", "啸叫", "发烫", "智商税", "拉胯",
]

DEFECT_LABELS: dict[str, tuple[str, str]] = {
    "QC_FAILURE": ("品控与硬件故障", "high"),
    "DESIGN_FLAW": ("结构/体验设计通病", "high"),
    "AFTERSALE_POOR": ("售后与维保推诿", "high"),
    "PERFORMANCE_GAP": ("参数虚标/实测落差", "medium"),
    "LOGISTICS_ACCIDENTAL": ("物流/安装偶发（不计入产品硬伤）", "low"),
    "NONE": ("无明显缺陷", "none"),
}

NOISE_TAG_LABELS: dict[str, str] = {
    "DEFAULT_POSITIVE": "默认/空洞好评",
    "CASHBACK_TEMPLATE": "返现/凑字模板",
    "KOL_TRAFFIC_SCRIPT": "大V/直播间导流话术",
    "SOFT_AD_PROMO": "社媒软广/恰饭通稿",
    "SHALLOW_LOGISTICS_ONLY": "仅评物流外观未实测",
    "BURST_DUPLICATE_WATER_ARMY": "集中爆发/高度雷同水军",
    "SHORT_LOW_INFO": "低信息量短评",
}

SIGNAL_TAG_LABELS: dict[str, str] = {
    "LONG_TERM_FOLLOWUP": "长周期追评",
    "REPEAT_BUYER": "回头客/复购",
    "VERIFIED_QA": "问大家已购实答",
    "BALANCED_CRITIQUE": "优缺点兼备",
    "MEASURED_DATA": "含实测数据/参数",
    "AFTERSALE_EXPERIENCE": "真实售后经历",
    "DETAILED_USAGE": "深度使用体验",
}


@dataclass
class ReviewInput:
    content: str
    platform: str = "jd"
    source_type: str = "initial_review"
    author_tag: str = ""
    is_repeat_buyer: bool = False
    is_verified_purchase: bool = True
    days_after_purchase: int = 0
    rating: float | None = None
    has_media: bool = False
    review_time: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


@dataclass
class NoiseAuditResult:
    is_noise: bool
    noise_score: float
    noise_tags: list[str]
    noise_reasons: list[str]
    signal_tags: list[str]
    defect_category: str
    sentiment_polarity: float
    information_weight: float


def _normalize_text(text: str) -> str:
    return re.sub(r"[\s，。！？、,.!?;；:：\"'“”‘’（）()【】\[\]~～\-—]+", "", text).lower()


def _char_ngrams(text: str, n: int = 3) -> set[str]:
    norm = _normalize_text(text)
    if len(norm) < n:
        return {norm} if norm else set()
    return {norm[i : i + n] for i in range(len(norm) - n + 1)}


def jaccard_similarity(a: str, b: str, n: int = 3) -> float:
    sa, sb = _char_ngrams(a, n), _char_ngrams(b, n)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def _match_any(patterns: Iterable[str], text: str) -> list[str]:
    hits: list[str] = []
    for p in patterns:
        m = re.search(p, text, flags=re.IGNORECASE)
        if m:
            hits.append(m.group(0))
    return hits


def _detect_defect_category(text: str, rating: float | None) -> str:
    # Check substantial defect categories first before logistics
    for cat, terms in DEFECT_RULES:
        for term in terms:
            if term in text:
                # Guardrail: "没有漏光", "不发臭", "没异响", "不缠毛发", "无坏点" are negations!
                neg_pattern = rf"(没有|没出现|不|无|零|未见|告别).{{0,3}}{re.escape(term)}"
                if re.search(neg_pattern, text):
                    continue
                return cat
    if rating is not None and rating <= 2.5:
        if any(k in text for k in ["快递", "物流", "顺丰", "外箱"]):
            return "LOGISTICS_ACCIDENTAL"
        return "PERFORMANCE_GAP"
    return "NONE"


def _compute_sentiment(text: str, rating: float | None, defect_cat: str) -> float:
    pos_hits = sum(1 for w in POSITIVE_LEXICON if w in text)
    neg_hits = 0
    for w in NEGATIVE_LEXICON:
        if w in text:
            neg_guard = rf"(没有|没|不|无|零).{{0,2}}{re.escape(w)}"
            if not re.search(neg_guard, text):
                neg_hits += 1

    text_pol = 0.0
    if pos_hits + neg_hits > 0:
        text_pol = (pos_hits - 1.25 * neg_hits) / (pos_hits + 1.25 * neg_hits)

    if rating is not None:
        rating_pol = (rating - 3.0) / 2.0  # 5 -> +1.0, 3 -> 0.0, 1 -> -1.0
        pol = 0.65 * rating_pol + 0.35 * text_pol
    else:
        pol = text_pol

    if defect_cat in ("QC_FAILURE", "DESIGN_FLAW", "AFTERSALE_POOR") and pol > 0.25:
        pol -= 0.45
    elif defect_cat == "PERFORMANCE_GAP" and pol > 0.35:
        pol -= 0.30

    return round(max(-1.0, min(1.0, pol)), 3)


def analyze_single_review(item: ReviewInput) -> NoiseAuditResult:
    text = (item.content or "").strip()
    norm_len = len(_normalize_text(text))

    noise_tags: list[str] = []
    noise_reasons: list[str] = []
    signal_tags: list[str] = []
    noise_score = 0.0

    # --- Step 1: Extract Authentic Substantive Signals first (guardrails) ---
    has_measured = bool(_match_any(MEASURED_DATA_PATTERNS, text))
    has_balanced = bool(_match_any(BALANCED_CRITIQUE_PATTERNS, text))
    has_aftersale = bool(_match_any(AFTERSALE_PATTERNS, text))
    has_long_term_text = bool(_match_any(LONG_TERM_TEXT_PATTERNS, text))
    defect_cat = _detect_defect_category(text, item.rating)
    has_real_defect = defect_cat in ("QC_FAILURE", "DESIGN_FLAW", "AFTERSALE_POOR", "PERFORMANCE_GAP")

    is_long_followup = (
        item.source_type == "followup_review" and item.days_after_purchase >= 15
    ) or item.days_after_purchase >= 30 or has_long_term_text

    if is_long_followup:
        signal_tags.append("LONG_TERM_FOLLOWUP")
    if item.is_repeat_buyer or any(k in item.author_tag for k in ["回头客", "复购", "老用户", "老粉"]) or any(
        k in text for k in ["回购", "复购", "第二台", "第二次买", "回头客", "老用户"]
    ):
        signal_tags.append("REPEAT_BUYER")
    if item.source_type == "qa_answer":
        signal_tags.append("VERIFIED_QA")
    if has_measured:
        signal_tags.append("MEASURED_DATA")
    if has_balanced:
        signal_tags.append("BALANCED_CRITIQUE")
    if has_aftersale:
        signal_tags.append("AFTERSALE_EXPERIENCE")
    if norm_len >= 45 and (has_measured or has_balanced or has_real_defect or has_aftersale):
        signal_tags.append("DETAILED_USAGE")

    substantive_strength = sum(
        1 for t in signal_tags if t in ("MEASURED_DATA", "BALANCED_CRITIQUE", "AFTERSALE_EXPERIENCE", "DETAILED_USAGE")
    ) + (1 if has_real_defect else 0)

    # --- Step 2: Detect Noise Patterns ---
    # 2a. Default / empty positive
    default_hits = _match_any(DEFAULT_POSITIVE_PATTERNS, text)
    if default_hits:
        noise_tags.append("DEFAULT_POSITIVE")
        noise_reasons.append(f"命中默认/空洞好评话术（{default_hits[0]}）")
        noise_score = max(noise_score, 0.96)

    # 2b. Cashback / template review
    cashback_hits = _match_any(CASHBACK_PATTERNS, text)
    cliche_hits = [c for c in EMPTY_PRAISE_CLICHES if c in text]
    if cashback_hits:
        noise_tags.append("CASHBACK_TEMPLATE")
        noise_reasons.append(f"疑似好评返现或模板凑字（命中：{'、'.join(cashback_hits[:2])}）")
        noise_score = max(noise_score, 0.92)
    elif len(cliche_hits) >= 3 and substantive_strength == 0:
        noise_tags.append("CASHBACK_TEMPLATE")
        noise_reasons.append(f"堆砌 {len(cliche_hits)} 个空泛套话（{'、'.join(cliche_hits[:3])}）且缺乏具体使用细节")
        noise_score = max(noise_score, 0.80)

    # 2c. KOL / live-stream traffic script
    kol_hits = _match_any(KOL_TRAFFIC_PATTERNS, text)
    if kol_hits:
        # Guardrail: if user was drawn by KOL *and* reports a genuine defect or long-term critique, keep it!
        if substantive_strength >= 2 or (has_real_defect and norm_len >= 25) or (is_long_followup and has_balanced):
            noise_score = max(noise_score, 0.22)
        else:
            noise_tags.append("KOL_TRAFFIC_SCRIPT")
            noise_reasons.append(f"命中直播间/达人带货导流话术（{'、'.join(kol_hits[:2])}）且无实测依据")
            noise_score = max(noise_score, 0.86)

    # 2d. Social media soft-ad / sponsored post
    soft_ad_hits = _match_any(SOFT_AD_PATTERNS, text)
    is_social_platform = item.platform in ("xiaohongshu", "zhihu", "bilibili", "douyin", "smzdm") or item.source_type == "community_post"
    if soft_ad_hits:
        if len(soft_ad_hits) >= 2 or (is_social_platform and not has_balanced and not has_real_defect):
            noise_tags.append("SOFT_AD_PROMO")
            noise_reasons.append(f"疑似社媒软广/带货通稿（命中：{'、'.join(soft_ad_hits[:2])}，且通篇零缺点）")
            noise_score = max(noise_score, 0.90)
        elif not has_balanced and not has_real_defect:
            noise_tags.append("SOFT_AD_PROMO")
            noise_reasons.append(f"疑似单边种草软文（命中：{soft_ad_hits[0]}）")
            noise_score = max(noise_score, 0.74)

    # 2e. Shallow logistics / packaging / unboxed only
    logistics_hits = [t for t in SHALLOW_LOGISTICS_TERMS if t in text]
    if (
        len(logistics_hits) >= 2
        and substantive_strength == 0
        and item.days_after_purchase <= 3
        and item.source_type == "initial_review"
    ):
        noise_tags.append("SHALLOW_LOGISTICS_ONLY")
        noise_reasons.append(f"仅提及物流/包装/未拆封（{'、'.join(logistics_hits[:3])}），无法反映产品长期体验")
        noise_score = max(noise_score, 0.82)
    elif any(k in text for k in ["还没用", "还没拆封", "还没安装", "暂未安装", "先好评"]) and substantive_strength == 0:
        noise_tags.append("SHALLOW_LOGISTICS_ONLY")
        noise_reasons.append("尚未实际使用即给好评，属于无效体验样本")
        noise_score = max(noise_score, 0.88)

    # 2f. Very short low-info review (unless it's a concise verified Q&A or explicit defect)
    if (
        norm_len < 10
        and not noise_tags
        and item.source_type == "initial_review"
        and not has_real_defect
        and item.source_type != "qa_answer"
    ):
        noise_tags.append("SHORT_LOW_INFO")
        noise_reasons.append(f"有效字数过短（{norm_len} 字），缺乏参考信息")
        noise_score = max(noise_score, 0.72)

    # Guardrail discount if strongly verified repeat/long-term/Q&A with real critique
    if item.source_type == "qa_answer" and "CASHBACK_TEMPLATE" not in noise_tags and "SOFT_AD_PROMO" not in noise_tags:
        noise_score *= 0.45
    if "LONG_TERM_FOLLOWUP" in signal_tags and substantive_strength >= 1 and "CASHBACK_TEMPLATE" not in noise_tags:
        noise_score *= 0.40

    noise_score = round(min(1.0, max(0.0, noise_score)), 3)
    is_noise = noise_score >= 0.62

    sentiment = _compute_sentiment(text, item.rating, defect_cat)

    # --- Step 3: Information Weighting ---
    if is_noise:
        weight = 0.0
    else:
        weight = 1.0
        # Long-term followup time weighting (core anti-hype mechanism!)
        if item.days_after_purchase >= 180:
            weight += 1.25
        elif item.days_after_purchase >= 90:
            weight += 0.85
        elif item.days_after_purchase >= 30:
            weight += 0.45
        elif "LONG_TERM_FOLLOWUP" in signal_tags:
            weight += 0.35

        if "REPEAT_BUYER" in signal_tags:
            weight += 0.45
        if "VERIFIED_QA" in signal_tags:
            weight += 0.35
        if "MEASURED_DATA" in signal_tags:
            weight += 0.30
        if "BALANCED_CRITIQUE" in signal_tags:
            weight += 0.25
        if "AFTERSALE_EXPERIENCE" in signal_tags:
            weight += 0.25
        if item.has_media:
            weight += 0.10
        if not item.is_verified_purchase and item.source_type != "community_post":
            weight *= 0.70

        weight = round(min(3.2, weight), 3)

    return NoiseAuditResult(
        is_noise=is_noise,
        noise_score=noise_score,
        noise_tags=list(dict.fromkeys(noise_tags)),
        noise_reasons=noise_reasons,
        signal_tags=list(dict.fromkeys(signal_tags)),
        defect_category=defect_cat,
        sentiment_polarity=sentiment,
        information_weight=weight,
    )


def analyze_review_batch(items: list[ReviewInput]) -> list[NoiseAuditResult]:
    """
    Runs single-review audit PLUS cross-review burst/duplicate water-army detection.
    Detects clusters of suspiciously similar positive reviews posted within a 48h window.
    """
    results = [analyze_single_review(it) for it in items]
    n = len(items)
    if n < 2:
        return results

    # Pairwise near-duplicate + temporal burst detection on positive initial reviews
    similar_neighbors: dict[int, list[int]] = {i: [] for i in range(n)}
    for i in range(n):
        if items[i].source_type == "qa_answer":
            continue
        ti = items[i].review_time
        if ti.tzinfo is None:
            ti = ti.replace(tzinfo=timezone.utc)
        for j in range(i + 1, n):
            if items[j].source_type == "qa_answer":
                continue
            tj = items[j].review_time
            if tj.tzinfo is None:
                tj = tj.replace(tzinfo=timezone.utc)
            sim = jaccard_similarity(items[i].content, items[j].content, n=3)
            within_burst = abs(ti - tj) <= timedelta(hours=72)
            # High text overlap (>= 0.55) within burst window OR near-identical (>= 0.72) anytime
            if (sim >= 0.55 and within_burst) or sim >= 0.72:
                # Only treat as shill burst if positive/unbalanced
                if results[i].sentiment_polarity >= 0.25 and results[j].sentiment_polarity >= 0.25:
                    similar_neighbors[i].append(j)
                    similar_neighbors[j].append(i)

    for idx, neighbors in similar_neighbors.items():
        if len(neighbors) >= 1:
            res = results[idx]
            if "BURST_DUPLICATE_WATER_ARMY" not in res.noise_tags:
                res.noise_tags.append("BURST_DUPLICATE_WATER_ARMY")
                res.noise_reasons.append(
                    f"检测到与同商品其他 {len(neighbors)} 条好评文案高度雷同且发布时间集中，疑似批量刷评水军"
                )
            res.noise_score = round(max(res.noise_score, 0.91), 3)
            res.is_noise = True
            res.information_weight = 0.0

    return results
