"""Delete a collection topic (主题) and everything stored for it.

A topic shows up in two ways: an AI 严选 run (Research, one row per run of a category,
linked to a Topic of the same name) or a manually collected Topic. Deleting either
removes the whole subject: every Research run of the category, the Topic, its
reviews/posts (Item), product pages (Product), price history (PricePoint), the
judgments and summaries stored on those rows, and the run logs kept in Research.data.

Work still running in a background thread (research or analysis) can't be stopped
from here, and would write rows back after the delete, so such topics are refused
until the run ends or is interrupted.

A tombstone (DeletedTopic) remembers the name so the browser extension can drop its
local copy of the collected items and stop a collection job for it.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.orm import Session

from app.models import DeletedTopic, Item, PricePoint, Product, Research, Topic

TOMBSTONE_DAYS = 90


class StillRunning(Exception):
    pass


def _scope(db: Session, *, category: str | None = None, topic_ids: set[int] | None = None) -> tuple[list[Research], list[Topic]]:
    names: set[str] = {category} if category else set()
    tids: set[int] = set(topic_ids or ())
    # grow until stable: runs of the same name share one topic, and the topic carries the name
    while True:
        conds = []
        if names:
            conds.append(Research.category.in_(names))
        if tids:
            conds.append(Research.topic_id.in_(tids))
        runs = list(db.scalars(select(Research).where(or_(*conds)))) if conds else []
        tconds = []
        if names:
            tconds.append(Topic.name.in_(names))
        ids = tids | {r.topic_id for r in runs if r.topic_id}
        if ids:
            tconds.append(Topic.id.in_(ids))
        topics = list(db.scalars(select(Topic).where(or_(*tconds)))) if tconds else []
        new_names = names | {r.category for r in runs} | {t.name for t in topics}
        new_ids = ids | {t.id for t in topics}
        if new_names == names and new_ids == tids:
            return runs, topics
        names, tids = new_names, new_ids


def _check_idle(runs: list[Research], topics: list[Topic]) -> None:
    for r in runs:
        if r.status in ("queued", "running"):
            raise StillRunning(f"「{r.category}」正在调研中，请等调研结束或中断后再删除")
    for t in topics:
        if t.status == "running":
            raise StillRunning(f"「{t.name}」正在去噪分析中，请等分析结束后再删除")


def preview(db: Session, *, category: str | None = None, topic_ids: set[int] | None = None) -> dict:
    runs, topics = _scope(db, category=category, topic_ids=topic_ids)
    tids = [t.id for t in topics]

    def count(model) -> int:
        return db.scalar(select(func.count()).select_from(model).where(model.topic_id.in_(tids))) if tids else 0

    try:
        _check_idle(runs, topics)
        running = ""
    except StillRunning as e:
        running = str(e)
    return {"names": sorted({r.category for r in runs} | {t.name for t in topics}), "research": len(runs),
            "topics": len(topics), "items": count(Item), "products": count(Product), "prices": count(PricePoint),
            "running": running}


def purge(db: Session, *, category: str | None = None, topic_ids: set[int] | None = None) -> dict:
    runs, topics = _scope(db, category=category, topic_ids=topic_ids)
    if not runs and not topics:
        return {}
    _check_idle(runs, topics)
    tids = [t.id for t in topics]
    names = sorted({r.category for r in runs} | {t.name for t in topics})
    counts = {"research": len(runs), "topics": len(topics), "items": 0, "products": 0, "prices": 0}
    # explicit deletes in child-first order: no reliance on ORM cascades or the FK pragma
    if tids:
        counts["items"] = db.execute(delete(Item).where(Item.topic_id.in_(tids))).rowcount or 0
        counts["prices"] = db.execute(delete(PricePoint).where(PricePoint.topic_id.in_(tids))).rowcount or 0
        counts["products"] = db.execute(delete(Product).where(Product.topic_id.in_(tids))).rowcount or 0
    if runs:
        db.execute(delete(Research).where(Research.id.in_([r.id for r in runs])))
    if tids:
        db.execute(delete(Topic).where(Topic.id.in_(tids)))
    now = datetime.now(timezone.utc)
    for name in names:
        row = db.get(DeletedTopic, name)
        if row:
            row.deleted_at = now
        else:
            db.add(DeletedTopic(name=name, deleted_at=now))
    db.execute(delete(DeletedTopic).where(DeletedTopic.deleted_at < now - timedelta(days=TOMBSTONE_DAYS)))
    db.commit()
    if db.get_bind().dialect.name == "sqlite":
        # drop old page copies of the deleted rows from the write-ahead log too
        db.execute(text("PRAGMA wal_checkpoint(TRUNCATE)"))
    db.expunge_all()  # nothing stale left in this session's identity map
    return {"names": names, **counts}


def deleted_since(db: Session, since: datetime | None) -> list[dict]:
    q = select(DeletedTopic).order_by(DeletedTopic.deleted_at)
    if since:
        q = q.where(DeletedTopic.deleted_at > since)
    return [{"name": d.name, "deleted_at": _iso(d.deleted_at)} for d in db.scalars(q)]


def _iso(dt: datetime) -> str:
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()

