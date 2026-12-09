"""Turn judged items into buying conclusions. Only content judged useful (or
labeled useful by the user) is used as evidence; every point cites item ids so
the page can show the original text behind it."""
from __future__ import annotations

import json

from .llm import LLMConfig, chat_json

PRODUCT_SYSTEM = """你在帮一个人挑选大家电。下面是某个商品页里经过去噪、确认真实且有信息量的评论（已去掉刷单、软广和官方营销）。
请只根据这些评论总结，不要用你自己的常识补充，不要美化。每一条结论都要在 ids 里注明出自哪些评论 id。
只输出 JSON：
{"verdict":"一句话结论，直说值不值得买、适合谁",
 "pros":[{"point":"优点","ids":["..."]}],
 "cons":[{"point":"缺点或问题，越具体越好","ids":["..."]}],
 "long_term":[{"point":"用了一段时间后（追评、几个月后）的反馈","ids":["..."]}],
 "install":[{"point":"安装条件、安装限制或安装中遇到的问题","ids":["..."]}]}
每类最多 5 条，没有就给空数组。评论太少时在 verdict 里说明证据不足。"""

TOPIC_SYSTEM = """你在帮一个人做大家电的购买决定。下面有两部分材料：
1. 各候选商品的总结（来自去噪后的电商评论）；
2. 社交媒体上经过去噪、确认是真实使用者写的内容。
另外给出了本主题下营销噪音的统计。候选商品里的“到手价”是用户本人登录后在商品页看到的价格（含券和补贴），可以用来比较性价比；没有价格的商品不要猜价格。
请只根据材料给出决策建议，不要编造材料里没有的信息。引用时在 ids 里注明出处（商品用 product key，社媒内容用 item id）。
只输出 JSON：
{"conclusion":"三到五句话的总体建议：怎么选、优先看哪款、证据是否充分",
 "ranking":[{"product_key":"...","why":"为什么排在这里","ids":["..."]}],
 "common_issues":[{"point":"这个品类普遍要注意的问题","ids":["..."]}],
 "buying_tips":[{"point":"真实用户给出的选购或安装建议","ids":["..."]}],
 "marketing_watch":"一两句话：这个主题下营销内容主要来自哪里、长什么样，提醒用户警惕"}
ranking 只排“有用评论数”不少于 3 条的商品；少于 3 条的商品证据不足，不要排名，也不要在 conclusion 里把它说成证据较多，只说明它证据不足。"""


def _evidence(items: list[dict], limit: int = 60) -> list[dict]:
    out = []
    for it in items[:limit]:
        e = {"id": it["id"], "正文": (it.get("content") or "")[:600]}
        if it.get("append_content"):
            e["追评"] = f"（{it.get('append_days') or '?'}天后）" + it["append_content"][:400]
        if it.get("sku"):
            e["规格"] = it["sku"][:60]
        if it.get("facts"):
            e["要点"] = it["facts"]
        out.append(e)
    return out


def summarize_product(cfg: LLMConfig, topic: str, title: str, useful: list[dict]) -> dict:
    if not useful:
        return {"verdict": "没有找到真实且有信息量的评论，无法判断。", "pros": [], "cons": [], "long_term": [], "install": []}
    # follow-ups first: long-term experience is the scarcest evidence
    useful = sorted(useful, key=lambda x: (not x.get("append_content"), -len(x.get("content") or "")))
    payload = {"选购主题": topic, "商品": title, "评论": _evidence(useful)}
    return chat_json(cfg, PRODUCT_SYSTEM, json.dumps(payload, ensure_ascii=False))


def summarize_topic(cfg: LLMConfig, topic: str, products: list[dict], social: list[dict], noise_stats: dict) -> dict:
    payload = {
        "选购主题": topic,
        "候选商品": products,
        "社媒真实内容": _evidence(social, limit=50),
        "营销噪音统计": noise_stats,
    }
    return chat_json(cfg, TOPIC_SYSTEM, json.dumps(payload, ensure_ascii=False))
