from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cleanup import StillRunning, preview, purge
from app.database import get_db
from app.models import Research
from app import research as rs
from app.research import collect_task, find_cached, normalize, view

router = APIRouter(prefix="/api/v1", tags=["research"])


def _get(db: Session, rid: int) -> Research:
    r = db.get(Research, rid)
    if not r:
        raise HTTPException(404, "调研不存在")
    return r


@router.post("/research")
def create(body: dict = Body(...), db: Session = Depends(get_db)) -> dict:
    """Start AI 严选 for a category, or return the recent result for it (cached 30 days)."""
    category = normalize(str(body.get("category") or ""))
    if not category:
        raise HTTPException(400, "请输入品类")
    if not body.get("fresh"):
        cached = find_cached(db, category)
        if cached:
            return {**view(cached), "cached": True}
    r = Research(category=category, status="queued", status_detail="排队中", data={})
    db.add(r)
    db.commit()
    rs.start_research(r.id)
    return {**view(r), "cached": False}


@router.get("/research")
def list_all(db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(Research).order_by(Research.created_at.desc()).limit(50))
    out = []
    for r in rows:
        v = view(r)
        cands = (v.pop("data").get("selection") or {}).get("candidates") or []
        out.append({**v, "candidates": len(cands)})
    return out


@router.get("/research/{rid}")
def get_one(rid: int, db: Session = Depends(get_db)) -> dict:
    return view(_get(db, rid))


@router.post("/research/{rid}/resume")
def resume(rid: int, db: Session = Depends(get_db)) -> dict:
    """Continue an interrupted run; finished stages are kept."""
    r = _get(db, rid)
    if r.status in ("queued", "running"):
        return {"started": False, "detail": "已经在调研中"}
    if r.status == "done":
        data = dict(r.data or {})
        cands = (data.get("selection") or {}).get("candidates") or []
        # runs from before English names existed: keep the selection, only look up the English names
        if not cands or all("en" in c for c in cands):
            data.pop("selection", None)  # re-select only
        r.data = data
    r.status, r.status_detail = "queued", "排队中"
    db.commit()
    rs.start_research(r.id)
    return {"started": True}


@router.get("/research/{rid}/delete-preview")
def delete_preview(rid: int, db: Session = Depends(get_db)) -> dict:
    """What deleting this topic would remove, for the confirmation dialog."""
    r = _get(db, rid)
    return preview(db, category=r.category)


@router.delete("/research/{rid}")
def delete(rid: int, db: Session = Depends(get_db)) -> dict:
    """Delete the whole topic: every run of this category, the collected reviews, conclusions and logs."""
    r = _get(db, rid)
    try:
        return {"deleted": True, **purge(db, category=r.category)}
    except StillRunning as e:
        raise HTTPException(409, str(e)) from e


# ---- review collection by the browser extension ----

@router.get("/tasks/next")
def next_task(db: Session = Depends(get_db)) -> dict:
    """The oldest finished research whose candidates still need reviews collected."""
    r = db.scalar(select(Research).where(Research.collect_status.in_(("pending", "collecting")))
                  .order_by(Research.updated_at))
    return {"task": collect_task(r) if r else None}


@router.post("/research/{rid}/collect")
def collect_status(rid: int, body: dict = Body(...), db: Session = Depends(get_db)) -> dict:
    r = _get(db, rid)
    status = str(body.get("status") or "")
    if status not in ("pending", "collecting", "done", "none"):
        raise HTTPException(400, "status 无效")
    r.collect_status = status
    r.collect_detail = str(body.get("detail") or "")[:500]
    db.commit()
    return view(r)
