"""LLM judge: classifies each collected item as useful / thin / noise / irrelevant."""
from __future__ import annotations

import json
from dataclasses import dataclass

from .features import ItemSignals
from .llm import LLMConfig, chat_json

LABELS = ("useful", "thin", "noise", "irrelevant")
NOISE_TYPES = ("fake", "promo", "official", "none")

SYSTEM = """你是一个帮个人消费者选购大家电的“营销噪音过滤器”。用户只想看到真实、客观、对选购有帮助的内容。
你会收到同一个选购主题下的一批内容，来源可能是电商评论（京东/天猫，或美国亚马逊、eBay 的英文评论，已由 AI 译成中文）或社交媒体（小红书、知乎、微博、抖音）的帖子和评论。
请逐条判断，标准如下（与用户本人的人工标注标准一致）：

- useful（真实且有信息量）：能看出是真实使用者，写了具体细节：参数、安装条件、使用场景、使用时长、噪音/风量/耗电等体验、问题或故障、售后经历。好评差评都可以。追评里的长期体验尤其有价值。
- thin（真实但信息量低）：像真人写的，但只有“挺好的”“送货快”“安装师傅不错”这种泛泛之词，对选购帮助不大。
- noise（营销噪音），细分 noise_type：
  - fake：刷单、返现、凑字模板、水军控评。典型：一批评论用相似句式夸“安装师傅专业细心、空气清新、真不错”，只有正面空话、没有具体缺点和数据。
  - promo：软广和导流。博主恰饭、隐性广告、只夸不说缺点、引导私信/领券/下单，“选购指南/推荐榜”式内容反复推同一品牌。
  - official：品牌官号、店铺、客服回复、经销商、安装公司、装修/暖通/机电公司账号发的内容，即使写得很专业也算，因为立场不中立。
- irrelevant（无关）：与该主题的选购无关（别的品类、闲聊、纯提问没有信息、只有视频标题没有实质内容、平台默认评价文字且没有追评）。

判断要点（用户的尺度比较严格，宁可漏掉也不要把噪音当成有用）：
0. useful 门槛很高：必须有至少一条能帮助选购决策的、亲身使用得来的具体信息（缺点、数据、长期体验、安装限制、售后经历），而且不是一边倒的夸奖。
1. 电商初评：只夸安装师傅、物流、外观、“空气清新/安静/风量大”这类无法验证的感受，即使带一两个场景词，也按 fake（用户认为是引导好评或返现模板）。有明确缺点、具体数据或追评长期体验的才算 useful。只说“还行/不错”的真人短评算 thin。
2. 知乎/长文：只有作者明确以第一人称讲自己家的真实使用、给出具体体验或缺点、且没有把读者导向某个品牌/型号/商家服务时，才算 useful。科普式“选购指南”“行内人教你怎么选”“实测几大品牌一文讲透”、从业者长文，一律算噪音（从业者/机构写的算 official 或 promo，看不出身份但结构像营销文的算 fake）。
3. 小红书/抖音搜索结果通常只有标题：只有标题、没有正文时算 irrelevant，除非标题本身就包含具体事实。
4. 帖子下面的评论：闲聊、提问、表情、商家账号的简短客套回复算 irrelevant；评论者讲了自己的具体使用经验才算 useful。
5. 作者身份比文笔更重要：作者名像公司/门店/工程商，或正文暗示自己是从业者并在推荐自家产品或服务，倾向 official 或 promo。
2. “知乎长文自称用了三年说说感受”但通篇在铺垫某品牌、文末推荐型号或引导咨询，属于 promo。
3. 有具体缺点、具体数字、具体场景，是真实性的强信号；只有正面形容词是噪音的信号。
6. 提示信息（如“与本批另外 N 条高度雷同”）是本地算法算出的，请参考但不要盲从。
7. 主体正文是平台默认文字，但追评有实质内容时，按追评判断。
8. 美国亚马逊/eBay 评论（标了“原文语言”的是 AI 译文）：同样的标准。标了“Vine 免费试用”的是亚马逊 Vine 计划免费拿到产品后写的，只夸不说缺点时按 promo；“已验证购买”是真实购买的弱信号，不能单独证明有用。提到“收到卖家的礼品卡/退款换好评”的评论按 fake。评论说的是海外版本（110V、美标插头等）时照常判断，事实里写明是海外版。

只输出 JSON：{"results":[{"id":"...","label":"useful|thin|noise|irrelevant","noise_type":"fake|promo|official|none","confidence":0到1,"reason":"一句话中文理由","facts":["从内容中抽取的可用于选购的具体事实，最多3条，没有就空数组"]}]}
results 的顺序和数量必须与输入一致。"""


@dataclass
class Judgment:
    id: str
    label: str
    noise_type: str
    confidence: float
    reason: str
    facts: list[str]


def _item_view(it: dict, sig: ItemSignals | None) -> dict:
    v = {
        "id": it["id"],
        "来源": {"jd": "京东", "tmall": "天猫", "taobao": "淘宝", "xiaohongshu": "小红书", "zhihu": "知乎",
                "weibo": "微博", "douyin": "抖音",
                "amazon": "美国亚马逊", "ebay": "eBay"}.get(it.get("site"), it.get("site")),
        "类型": {"review": "电商评论", "post": "帖子", "comment": "帖子下的评论"}.get(it.get("kind"), it.get("kind")),
        "作者": it.get("user") or "",
        "正文": (it.get("content") or "")[:1500],
    }
    if it.get("append_content"):
        v["追评"] = f"（{it.get('append_days') or '?'}天后）" + it["append_content"][:800]
    if it.get("sku"):
        v["规格"] = it["sku"][:80]
    if it.get("translated"):
        v["原文语言"] = "英文（AI 翻译）"
    elif (it.get("lang") or "").startswith("en"):
        v["原文语言"] = "英文（未翻译）"
    if it.get("score") is not None and it.get("site") in ("amazon", "ebay"):
        v["星级"] = it["score"]
    if it.get("verified_purchase"):
        v["已验证购买"] = True
    if it.get("vine"):
        v["Vine 免费试用"] = True
    if it.get("user_verified"):
        v["作者认证"] = it.get("user_verified_reason") or "是"
    if it.get("user_followers"):
        v["粉丝"] = it["user_followers"]
    if it.get("likes") is not None:
        v["赞"] = it["likes"]
    if it.get("image_count"):
        v["图片数"] = it["image_count"]
    if it.get("platform_ad_flag"):
        v["平台标记为广告"] = True
    if sig:
        hints = sig.as_hints()
        if hints:
            v["提示"] = hints
    return v


GOLD_TO_LABEL = {
    "genuine_useful": ("useful", "none"), "genuine_thin": ("thin", "none"), "fake": ("noise", "fake"),
    "promo": ("noise", "promo"), "official": ("noise", "official"), "irrelevant": ("irrelevant", "none"),
}


def examples_block(examples: list[dict]) -> str:
    """Human-labeled items shown to the model so it learns the user's own threshold."""
    if not examples:
        return ""
    lines = ["", "以下是用户本人标注过的例子，请学习他的尺度（例子里的内容不要出现在输出中）："]
    for it in examples:
        label, nt = GOLD_TO_LABEL[it["label"]["label"]]
        v = _item_view(it, None)
        v.pop("id", None)
        v["正文"] = v["正文"][:260]
        if "追评" in v:
            v["追评"] = v["追评"][:160]
        lines.append(json.dumps({"内容": v, "用户标注": {"label": label, "noise_type": nt}}, ensure_ascii=False))
    return "\n".join(lines)


def judge_batch(cfg: LLMConfig, topic: str, items: list[dict], signals: dict[str, ItemSignals],
                examples: list[dict] | None = None) -> list[Judgment]:
    payload = {"选购主题": topic, "内容": [_item_view(it, signals.get(it["id"])) for it in items]}
    data = chat_json(cfg, SYSTEM + examples_block(examples or []), json.dumps(payload, ensure_ascii=False))
    got = {str(r.get("id")): r for r in data.get("results", []) if isinstance(r, dict)}
    out = []
    for idx, it in enumerate(items):
        r = got.get(it["id"])
        if r is None and idx < len(data.get("results", [])):
            r = data["results"][idx]
        r = r or {}
        label = r.get("label") if r.get("label") in LABELS else "irrelevant"
        nt = r.get("noise_type") if r.get("noise_type") in NOISE_TYPES else ("fake" if label == "noise" else "none")
        try:
            conf = float(r.get("confidence", 0.5))
        except (TypeError, ValueError):
            conf = 0.5
        out.append(Judgment(it["id"], label, nt if label == "noise" else "none", conf, str(r.get("reason", ""))[:200],
                            [str(f)[:120] for f in (r.get("facts") or [])][:3]))
    return out
