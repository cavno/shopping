from __future__ import annotations

import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.engine.planner import plan_shopping_session
from app.models import BrandProfile, ShoppingSession
from app.schemas import (
    CreateSessionRequest,
    GenericActionResult,
    ScoreWeights,
    ShoppingSessionDetail,
    ShoppingSessionSummary,
    UpdateWeightsRequest,
)
from app.services import (
    render_markdown_report,
    serialize_session_detail,
    serialize_session_summary,
)


router = APIRouter(prefix="/api/v1/sessions", tags=["sessions"])


@router.get("", response_model=list[ShoppingSessionSummary])
def list_sessions(db: Session = Depends(get_db)) -> list[ShoppingSessionSummary]:
    rows = db.query(ShoppingSession).order_by(ShoppingSession.created_at.desc()).all()
    return [serialize_session_summary(s) for s in rows]


@router.post("", response_model=ShoppingSessionDetail)
async def create_session(payload: CreateSessionRequest, db: Session = Depends(get_db)) -> ShoppingSessionDetail:
    planned = await plan_shopping_session(
        user_query=payload.user_query,
        budget_min=payload.budget_min,
        budget_max=payload.budget_max,
        category_hint=payload.category_hint,
        use_llm=payload.use_llm,
        db=db,
    )
    session = ShoppingSession(
        title=planned["title"],
        user_query=payload.user_query.strip(),
        category=planned["category"],
        category_label=planned["category_label"],
        budget_min=planned["budget_min"],
        budget_max=planned["budget_max"],
        parsed_requirements_json=json.dumps(planned["parsed_requirements"], ensure_ascii=False),
        weights_json=json.dumps(ScoreWeights().model_dump(), ensure_ascii=False),
        status="ready",
    )
    db.add(session)
    db.flush()

    for b in planned.get("brands", []):
        db.add(
            BrandProfile(
                session_id=session.id,
                brand_name=b["brand_name"],
                tier=b["tier"],
                oem_risk_score=b["oem_risk_score"],
                key_series_json=json.dumps(b.get("key_series", []), ensure_ascii=False),
                marketing_noise_notes=b.get("marketing_noise_notes", ""),
                aftersales_summary=b.get("aftersales_summary", ""),
            )
        )

    db.commit()
    db.refresh(session)
    return serialize_session_detail(session)


@router.get("/{session_id}", response_model=ShoppingSessionDetail)
def get_session(session_id: str, db: Session = Depends(get_db)) -> ShoppingSessionDetail:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    return serialize_session_detail(session)


@router.patch("/{session_id}/weights", response_model=ShoppingSessionDetail)
def update_weights(
    session_id: str,
    payload: UpdateWeightsRequest,
    db: Session = Depends(get_db),
) -> ShoppingSessionDetail:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    normalized = payload.weights.normalized()
    session.weights_json = json.dumps(normalized.model_dump(), ensure_ascii=False)
    db.commit()
    db.refresh(session)
    return serialize_session_detail(session)


@router.get("/{session_id}/report", response_class=PlainTextResponse)
def export_markdown_report(session_id: str, db: Session = Depends(get_db)) -> str:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    return render_markdown_report(session)


@router.delete("/{session_id}", response_model=GenericActionResult)
def delete_session(session_id: str, db: Session = Depends(get_db)) -> GenericActionResult:
    session = db.get(ShoppingSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="选购会话不存在")
    db.delete(session)
    db.commit()
    return GenericActionResult(ok=True, message="选购会话已删除")
