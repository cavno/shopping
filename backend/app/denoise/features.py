"""Cheap local signals computed over a whole collection before the LLM sees it.

These capture things a model can't see from one item alone: the same wording
repeated across reviews, one account posting many times, merchant-looking
account names, empty default reviews.
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field

DEFAULT_TEXT = re.compile(r"^(此用户|该用户)?(未填写|没有填写|未及时填写)(评价|文字)?(内容)?|^该用户觉得商品(还不错|非常好)|^系统默认好评|^默认好评")
MERCHANT_NAME = re.compile(
    r"旗舰|官方|专卖|专营|商城|科技|集团|公司|工厂|厂家|建材|装饰|装修|设计|工程|舒适家|环境|净化|新风|暖通|机电|家居|电器|品牌|工作室|研究院|实验室|小助手|客服"
)
CONTACT = re.compile(r"(私信|私我|加微|vx|v信|微信|wx|主页|置顶|链接|戳|领券|优惠券|下单|咨询|评论区扣|店铺|橱窗)", re.I)


def _norm(s: str) -> str:
    return re.sub(r"[\s\W_]+", "", s or "").lower()


def _grams(s: str, n: int = 3) -> set[str]:
    s = _norm(s)
    return {s[i : i + n] for i in range(max(0, len(s) - n + 1))}


@dataclass
class ItemSignals:
    default_text: bool = False
    near_duplicates: int = 0  # other items in the same topic with very similar text
    author_items: int = 1  # items by the same author in this collection
    merchant_like_author: bool = False
    contact_or_cta: list[str] = field(default_factory=list)
    text_len: int = 0

    def as_hints(self) -> list[str]:
        h = []
        if self.default_text:
            h.append("正文是平台默认文字")
        if self.near_duplicates:
            h.append(f"与本批另外 {self.near_duplicates} 条内容高度雷同")
        if self.author_items > 2:
            h.append(f"同一作者在本批出现 {self.author_items} 次")
        if self.merchant_like_author:
            h.append("作者名像商家或机构")
        if self.contact_or_cta:
            h.append("含引流词：" + "、".join(self.contact_or_cta[:4]))
        return h


def compute_signals(items: list[dict], dup_threshold: float = 0.6) -> dict[str, ItemSignals]:
    out: dict[str, ItemSignals] = {}
    authors = Counter((i.get("site"), i.get("user") or "") for i in items if i.get("user"))
    by_topic: dict[str, list[tuple[str, set[str]]]] = defaultdict(list)
    for it in items:
        text = it.get("content") or ""
        full = text + "\n" + (it.get("append_content") or "")
        sig = ItemSignals(
            default_text=bool(DEFAULT_TEXT.search(text.strip())),
            author_items=authors.get((it.get("site"), it.get("user") or ""), 1) if it.get("user") and not str(it.get("user")).startswith("匿名") else 1,
            merchant_like_author=bool(MERCHANT_NAME.search(it.get("user") or "")),
            contact_or_cta=sorted(set(m.group(0) for m in CONTACT.finditer(full))),
            text_len=len(_norm(full)),
        )
        out[it["id"]] = sig
        if len(_norm(text)) >= 12 and not sig.default_text:
            by_topic[it.get("topic") or ""].append((it["id"], _grams(text)))
    for group in by_topic.values():
        for a in range(len(group)):
            ida, ga = group[a]
            for b in range(a + 1, len(group)):
                idb, gb = group[b]
                if not ga or not gb:
                    continue
                inter = len(ga & gb)
                if inter and inter / len(ga | gb) >= dup_threshold:
                    out[ida].near_duplicates += 1
                    out[idb].near_duplicates += 1
    return out
