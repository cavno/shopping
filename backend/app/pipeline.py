"""Import extension exports, judge every item, and build the buying report."""
from __future__ import annotations

import logging
import threading
from collections import Counter, defaultdict
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.denoise.features import compute_signals
from app.denoise.judge import GOLD_TO_LABEL, judge_batch
from app.denoise.llm import LLMConfig
from app.denoise.summarize import summarize_product, summarize_topic
from app.denoise.translate import translate_items
from app.models import Item, PricePoint, Product, Topic

log = logging.getLogger("purepick")
SITE_NAMES = {"jd": "京东", "tmall": "天猫", "taobao": "淘宝", "xiaohongshu": "小红书", "zhihu": "知乎", "weibo": "微博", "douyin": "抖音",
              "amazon": "美国亚马逊", "ebay": "eBay"}
SHOP_SITES = {"jd", "tmall", "taobao", "amazon", "ebay"}
# sites whose prices are not in RMB
CURRENCY = {"amazon": "USD", "ebay": "USD"}
EXTRA_FIELDS = ("user_followers", "user_verified_reason", "platform_ad_flag", "comments_count", "collects", "repeat_buyer", "score",
                "lang", "verified_purchase", "vine", "title", "relevance")
# translations made on the server; kept on re-import while the original text is unchanged
SERVER_EXTRA = ("content_zh", "append_zh")


# ---------------- import ----------------

def _followup_from_raw(it: dict) -> tuple[str, int | None]:
    if it.get("append_content"):
        return it["append_content"], it.get("append_days")
    raw = it.get("raw") or {}
    af = raw.get("appendedFeed") if isinstance(raw, dict) else None
    if isinstance(af, dict) and af.get("appendedFeedback"):
        try:
            days = int(af.get("intervalDay")) if af.get("intervalDay") is not None else None
        except (TypeError, ValueError):
            days = None
        return af["appendedFeedback"], days
    return "", it.get("append_days")


def _int(v) -> int | None:
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def import_export(db: Session, data: dict, topic_name: str | None = None) -> dict:
    """Upsert an extension export (format purepick-dataset/v1). Returns per-topic counts."""
    items = data.get("items") or []
    if not isinstance(items, list):
        raise ValueError("文件里没有 items 列表，请上传扩展“导出已采集数据和标注”生成的文件")
    result: dict[str, dict] = defaultdict(lambda: {"added": 0, "updated": 0, "prices": 0})
    topics: dict[str, Topic] = {}

    def topic_for(name: str) -> Topic:
        if name not in topics:
            t = db.scalar(select(Topic).where(Topic.name == name))
            if not t:
                t = Topic(name=name)
                db.add(t)
                db.flush()
            topics[name] = t
        return topics[name]

    for raw_it in items:
        if not isinstance(raw_it, dict) or not raw_it.get("id") or not raw_it.get("site"):
            continue
        name = (topic_name or raw_it.get("topic") or "未命名主题").strip()[:200]
        t = topic_for(name)
        site = raw_it["site"]
        product_key = None
        if site in SHOP_SITES and raw_it.get("page_item_id"):
            product_key = f"{site}:{raw_it['page_item_id']}"
            p = db.get(Product, (product_key, t.id))
            raw = raw_it.get("raw") or {}
            title = (raw.get("auctionTitle") if isinstance(raw, dict) else None) or raw_it.get("page_title") or ""
            if not p:
                db.add(Product(key=product_key, topic_id=t.id, site=site, title=title[:300], url=(raw_it.get("page_url") or "")[:500]))
                db.flush()
            elif not p.title and title:
                p.title = title[:300]
        append, append_days = _followup_from_raw(raw_it)
        label = (raw_it.get("label") or {}).get("label") if isinstance(raw_it.get("label"), dict) else None
        fields = dict(
            site=site,
            kind=raw_it.get("kind") or "post",
            product_key=product_key,
            content=(raw_it.get("content") or "")[:8000],
            append_content=(append or "")[:4000],
            append_days=_int(append_days),
            date=str(raw_it.get("date") or "")[:40],
            user=(raw_it.get("user") or "")[:120],
            user_verified=bool(raw_it.get("user_verified")),
            likes=raw_it.get("likes") if isinstance(raw_it.get("likes"), (int, float)) else None,
            sku=(raw_it.get("sku") or "")[:200],
            image_count=_int(raw_it.get("image_count")) or 0,
            page_url=(raw_it.get("page_url") or "")[:500],
            extra={k: raw_it.get(k) for k in EXTRA_FIELDS if raw_it.get(k) not in (None, "", False)},
            human_label=label if label in GOLD_TO_LABEL else None,
        )
        existing = db.get(Item, (raw_it["id"], t.id))
        if existing:
            changed = existing.content != fields["content"] or existing.append_content != fields["append_content"]
            if not changed:
                fields["extra"].update({k: v for k, v in (existing.extra or {}).items() if k in SERVER_EXTRA})
            for k, v in fields.items():
                setattr(existing, k, v)
            if changed:
                existing.label = None  # re-judge
            result[name]["updated"] += 1
        else:
            db.add(Item(id=raw_it["id"], topic_id=t.id, **fields))
            result[name]["added"] += 1

    # prices the user saw on product pages (one point per product per day, latest wins)
    for pr in data.get("prices") or []:
        if not isinstance(pr, dict) or not pr.get("product_key") or not isinstance(pr.get("final_price"), (int, float)):
            continue
        name = (topic_name or pr.get("topic") or "").strip()
        targets = [topics[name]] if name in topics else ([topic_for(name)] if name else list(topics.values()))
        day = str(pr.get("captured_at") or "")[:10]
        for t in targets:
            if not db.get(Product, (pr["product_key"], t.id)):
                db.add(Product(key=pr["product_key"], topic_id=t.id, site=pr.get("site") or pr["product_key"].split(":")[0],
                               title=(pr.get("title") or "")[:300], url=(pr.get("url") or "")[:500]))
                db.flush()
            pp = db.scalar(select(PricePoint).where(PricePoint.topic_id == t.id, PricePoint.product_key == pr["product_key"],
                                                    PricePoint.day == day))
            if not pp:
                pp = PricePoint(topic_id=t.id, product_key=pr["product_key"], day=day)
                db.add(pp)
            pp.final_price = float(pr["final_price"])
            pp.final_label = (pr.get("final_label") or "")[:40]
            pp.listed_price = float(pr["listed_price"]) if isinstance(pr.get("listed_price"), (int, float)) else None
            pp.spec = (pr.get("spec") or "")[:200]
            pp.captured_at = str(pr.get("captured_at") or "")[:40]
            db.flush()
            result[t.name]["prices"] = result[t.name].get("prices", 0) + 1

    # candidate prices/shops from the collector, when the export carries them
    for c in data.get("candidates") or []:
        if not isinstance(c, dict) or not c.get("site") or not c.get("id"):
            continue
        key = f"{c['site']}:{c['id']}"
        for t in topics.values():
            p = db.get(Product, (key, t.id))
            if p:
                p.price = c.get("price") if isinstance(c.get("price"), (int, float)) else p.price
                p.shop = (c.get("shop") or p.shop or "")[:120]
                if c.get("title"):
                    p.title = c["title"][:300]
                if c.get("url"):
                    p.url = c["url"][:500]
    db.commit()
    return {name: {**v, "topic_id": topics[name].id} for name, v in result.items()}


# ---------------- analysis ----------------

def effective(it: Item) -> tuple[str, str]:
    """The user's own label wins over the model."""
    if it.human_label in GOLD_TO_LABEL:
        return GOLD_TO_LABEL[it.human_label]
    return (it.label or "pending", it.noise_type or "none")


def _examples(items: list[Item], per_class: int = 2) -> list[dict]:
    groups: dict[tuple, list[Item]] = defaultdict(list)
    for it in items:
        if it.human_label in GOLD_TO_LABEL:
            groups[(it.site, it.human_label)].append(it)
    out = []
    for key in sorted(groups):
        for it in groups[key][:per_class]:
            d = it.as_judge_input()
            d["label"] = {"label": it.human_label}
            out.append(d)
    return out


def _set_status(db: Session, t: Topic, status: str, detail: str) -> None:
    t.status, t.status_detail = status, detail
    db.commit()


def analyze_topic(topic_id: int, rejudge: bool = False) -> None:
    db = SessionLocal()
    try:
        t = db.get(Topic, topic_id)
        if not t:
            return
        cfg = LLMConfig.from_env()
        items = list(db.scalars(select(Item).where(Item.topic_id == topic_id)))
        # English reviews (Amazon/eBay) are translated first, so the judge, the summaries
        # and the page all work in Chinese; the English original stays in content
        translated = translate_items(cfg, items, progress=lambda m: _set_status(db, t, "running", m), commit=db.commit)
        if translated:
            log.info("topic %s: translated %s English reviews", topic_id, translated)
        if rejudge:
            for it in items:
                it.label = None
        signals = compute_signals([it.as_judge_input() for it in items])
        examples = _examples(items)
        todo = [it for it in items if it.label is None and it.human_label is None]
        groups: dict[tuple, list[Item]] = defaultdict(list)
        for it in todo:
            groups[(it.site, it.kind)].append(it)
        size = max(1, settings.llm_batch_size)
        batches = [g[i : i + size] for g in groups.values() for i in range(0, len(g), size)]
        for n, batch in enumerate(batches, 1):
            _set_status(db, t, "running", f"正在判断第 {n}/{len(batches)} 批（共 {len(todo)} 条）")
            judged = judge_batch(cfg, t.name, [it.as_judge_input() for it in batch], signals, examples)
            for it, j in zip(batch, judged):
                it.label, it.noise_type, it.confidence = j.label, j.noise_type, j.confidence
                it.reason, it.facts, it.judged_model = j.reason, j.facts, cfg.label
            db.commit()

        _set_status(db, t, "running", "正在汇总各商品的真实口碑")
        items = list(db.scalars(select(Item).where(Item.topic_id == topic_id)))
        by_product: dict[str, list[dict]] = defaultdict(list)
        social_useful: list[dict] = []
        for it in items:
            lab, _ = effective(it)
            if lab != "useful":
                continue
            d = {**it.as_judge_input(), "facts": it.facts or []}
            if it.product_key:
                by_product[it.product_key].append(d)
            else:
                social_useful.append(d)
        product_briefs = []
        for p in db.scalars(select(Product).where(Product.topic_id == topic_id)):
            useful = by_product.get(p.key, [])
            p.summary = summarize_product(cfg, t.name, p.title, useful)
            db.commit()
            pts = list(db.scalars(select(PricePoint).where(PricePoint.topic_id == topic_id, PricePoint.product_key == p.key)
                                  .order_by(PricePoint.day)))
            price = pts[-1].final_price if pts else p.price
            brief = {"product_key": p.key, "商品": p.title, "平台": SITE_NAMES.get(p.site, p.site),
                     "到手价": price, "有用评论数": len(useful), "总结": p.summary}
            if p.site in CURRENCY:
                # overseas listing: price is in USD and the reviews are translated from English
                brief["到手价"] = None
                brief["海外标价"] = f"{p.price} {CURRENCY[p.site]}" if p.price else None
                brief["说明"] = "海外平台的英文评论（已翻译），海外版可能与国内版有差别，价格不可与人民币直接比较"
            product_briefs.append(brief)

        _set_status(db, t, "running", "正在生成选购建议")
        stats = noise_stats(items)
        social_useful.sort(key=lambda d: -(d.get("likes") or 0))
        t.summary = summarize_topic(cfg, t.name, product_briefs, social_useful, stats)
        t.summary_at = datetime.now(timezone.utc)
        _set_status(db, t, "done", f"完成：{len(items)} 条内容")
    except Exception as e:  # surface the failure on the page instead of a silent thread death
        log.exception("analysis failed")
        db.rollback()
        t = db.get(Topic, topic_id)
        if t:
            _set_status(db, t, "failed", f"分析失败：{str(e)[:300]}")
    finally:
        db.close()


def start_analysis(topic_id: int, rejudge: bool = False) -> None:
    threading.Thread(target=analyze_topic, args=(topic_id, rejudge), daemon=True).start()


# ---------------- report ----------------

def noise_stats(items: list[Item]) -> dict:
    by_site: dict[str, Counter] = defaultdict(Counter)
    noisy_authors: Counter = Counter()
    for it in items:
        lab, nt = effective(it)
        by_site[SITE_NAMES.get(it.site, it.site)][lab] += 1
        if lab == "noise" and it.user and not it.user.startswith("匿名") and "**" not in it.user:
            noisy_authors[it.user] += 1
    return {
        "各来源": {s: dict(c) for s, c in by_site.items()},
        "噪音最多的账号": [{"账号": a, "条数": n} for a, n in noisy_authors.most_common(8)],
    }


def item_view(it: Item) -> dict:
    lab, nt = effective(it)
    extra = it.extra or {}
    zh = extra.get("content_zh")
    translated = {"lang": extra.get("lang") or "", "original_content": it.content if zh else "",
                  "original_append": it.append_content if zh else ""}
    return {
        **translated,
        "id": it.id, "site": it.site, "kind": it.kind, "product_key": it.product_key, "user": it.user,
        "date": it.date, "content": zh or it.content,
        "append_content": (extra.get("append_zh") or it.append_content) if zh else it.append_content,
        "append_days": it.append_days,
        "sku": it.sku, "likes": it.likes, "image_count": it.image_count, "page_url": it.page_url,
        "label": lab, "noise_type": nt, "reason": it.reason, "facts": it.facts or [],
        "by_user": it.human_label is not None,
    }


def build_report(db: Session, t: Topic) -> dict:
    items = list(db.scalars(select(Item).where(Item.topic_id == t.id)))
    counts = Counter(effective(it)[0] for it in items)
    noise_types = Counter(effective(it)[1] for it in items if effective(it)[0] == "noise")
    per_product: dict[str, Counter] = defaultdict(Counter)
    followups: Counter = Counter()
    for it in items:
        if it.product_key:
            per_product[it.product_key][effective(it)[0]] += 1
            if it.append_content:
                followups[it.product_key] += 1
    price_hist: dict[str, list[PricePoint]] = defaultdict(list)
    for pp in db.scalars(select(PricePoint).where(PricePoint.topic_id == t.id).order_by(PricePoint.day)):
        price_hist[pp.product_key].append(pp)
    products = []
    for p in db.scalars(select(Product).where(Product.topic_id == t.id)):
        c = per_product.get(p.key, Counter())
        hist = price_hist.get(p.key, [])
        latest = hist[-1] if hist else None
        total = sum(c.values())
        products.append({
            "key": p.key, "site": p.site, "site_name": SITE_NAMES.get(p.site, p.site), "title": p.title,
            "shop": p.shop, "price": p.price, "currency": CURRENCY.get(p.site, "CNY"), "url": p.url, "total": total, "useful": c.get("useful", 0),
            "noise": c.get("noise", 0), "noise_ratio": round(c.get("noise", 0) / total, 2) if total else None,
            "followups": followups.get(p.key, 0), "summary": p.summary,
            "price_info": {
                "final": latest.final_price, "final_label": latest.final_label, "listed": latest.listed_price,
                "spec": latest.spec, "day": latest.day, "count": len(hist),
                "min": min(h.final_price for h in hist), "max": max(h.final_price for h in hist),
                "history": [{"day": h.day, "final": h.final_price, "listed": h.listed_price} for h in hist[-30:]],
            } if latest else None,
        })
    # products with the most real evidence first
    products.sort(key=lambda x: (-x["useful"], x["noise_ratio"] or 0))
    return {
        "topic": {"id": t.id, "name": t.name, "status": t.status, "status_detail": t.status_detail,
                  "summary_at": t.summary_at.isoformat() if t.summary_at else None},
        "counts": {"total": len(items), **{k: counts.get(k, 0) for k in ("useful", "thin", "noise", "irrelevant", "pending")},
                   "noise_types": dict(noise_types)},
        "summary": t.summary,
        "products": products,
        "noise": noise_stats(items),
    }
