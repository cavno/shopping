from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cleanup import StillRunning, deleted_since, preview, purge
from app.config import settings
from app.database import get_db
from app.models import DeletedTopic, Item, Topic
from app.pipeline import build_report, effective, import_export, item_view, start_analysis

router = APIRouter(prefix="/api/v1", tags=["topics"])


@router.get("/config")
def config_info() -> dict:
    from app.denoise.llm import LLMConfig, LLMError, available_clis

    try:
        cfg = LLMConfig.from_env()
    except LLMError as e:
        return {"ai_backend": "api", "clis": [], "llm_configured": False, "llm_model": "", "detail": str(e)}
    clis = available_clis(cfg) if cfg.backend == "cli" else []
    return {"ai_backend": cfg.backend, "clis": clis,
            "llm_configured": bool(clis) if cfg.backend == "cli" else True, "llm_model": cfg.label}


@router.get("/topics")
def list_topics(db: Session = Depends(get_db)) -> list[dict]:
    out = []
    for t in db.scalars(select(Topic).order_by(Topic.created_at.desc())):
        c = Counter(effective(it)[0] for it in t.items)
        out.append({"id": t.id, "name": t.name, "status": t.status, "status_detail": t.status_detail,
                    "total": sum(c.values()), "useful": c.get("useful", 0), "noise": c.get("noise", 0),
                    "products": len(t.products), "created_at": t.created_at.isoformat()})
    return out


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


@router.post("/topics/import")
def import_data(data: dict = Body(...), analyze: bool = Query(True), topic: str | None = Query(None),
                started_at: datetime | None = Query(None), db: Session = Depends(get_db)) -> dict:
    # The extension uploads a collection job's items as it goes and again when it resumes after an
    # interruption. If the topic was deleted on the website after that job started, a late upload
    # must not bring it back.
    if topic and started_at:
        gone = db.get(DeletedTopic, topic.strip()[:200])
        if gone and _aware(gone.deleted_at) >= _aware(started_at):
            raise HTTPException(409, "这个主题在采集开始后已在网站上删除，不再接收它的内容")
    try:
        result = import_export(db, data, topic)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    if not result:
        raise HTTPException(400, "文件里没有可导入的内容")
    if analyze:
        for r in result.values():
            start_analysis(r["topic_id"])
    return {"imported": result, "analyzing": analyze}


def _topic(db: Session, topic_id: int) -> Topic:
    t = db.get(Topic, topic_id)
    if not t:
        raise HTTPException(404, "主题不存在")
    return t


@router.post("/topics/{topic_id}/analyze")
def analyze(topic_id: int, rejudge: bool = Query(False), db: Session = Depends(get_db)) -> dict:
    t = _topic(db, topic_id)
    if t.status == "running":
        return {"started": False, "detail": "已经在分析中"}
    t.status, t.status_detail = "running", "排队中"
    db.commit()
    start_analysis(topic_id, rejudge)
    return {"started": True}


@router.get("/topics/{topic_id}/report")
def report(topic_id: int, db: Session = Depends(get_db)) -> dict:
    return build_report(db, _topic(db, topic_id))


@router.get("/topics/{topic_id}/items")
def items(topic_id: int, label: str | None = None, product_key: str | None = None, ids: str | None = None,
          social: bool = False, limit: int = Query(50, le=500), offset: int = 0, db: Session = Depends(get_db)) -> dict:
    _topic(db, topic_id)
    q = select(Item).where(Item.topic_id == topic_id)
    if product_key:
        q = q.where(Item.product_key == product_key)
    if social:
        q = q.where(Item.product_key.is_(None))
    if ids:
        q = q.where(Item.id.in_([i for i in ids.split(",") if i][:200]))
    rows = [it for it in db.scalars(q) if not label or effective(it)[0] == label]
    rows.sort(key=lambda it: (-(len(it.append_content or "") > 0), -(it.likes or 0)))
    return {"total": len(rows), "items": [item_view(it) for it in rows[offset : offset + limit]]}


@router.get("/topics/{topic_id}/delete-preview")
def delete_preview(topic_id: int, db: Session = Depends(get_db)) -> dict:
    _topic(db, topic_id)
    return preview(db, topic_ids={topic_id})


@router.delete("/topics/{topic_id}")
def delete_topic(topic_id: int, db: Session = Depends(get_db)) -> dict:
    """Delete the topic with all its data, and every 严选 run of the same name."""
    _topic(db, topic_id)
    try:
        return {"deleted": True, **purge(db, topic_ids={topic_id})}
    except StillRunning as e:
        raise HTTPException(409, str(e)) from e


@router.get("/deleted-topics")
def deleted_topics(since: datetime | None = None, db: Session = Depends(get_db)) -> dict:
    """For the extension: topic names deleted after `since`, so it can drop its local copies."""
    return {"deleted": deleted_since(db, since), "now": datetime.now(timezone.utc).isoformat()}
