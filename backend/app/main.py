from __future__ import annotations

import logging

import hmac
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.database import SessionLocal, init_db
from app.models import Topic
from app.research import reset_interrupted
from app.routers import ai, research, topics


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    # an analysis thread doesn't survive a restart: don't leave topics stuck on "running"
    with SessionLocal() as db:
        for t in db.query(Topic).filter(Topic.status == "running"):
            t.status, t.status_detail = "failed", "服务重启，分析被中断，请重新开始分析"
        db.commit()
        reset_interrupted(db)
    yield


# research/analysis progress shows up in `docker logs cavno-shopping-api`
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(title=settings.app_name, version="0.3.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"^(chrome-extension://.*|moz-extension://.*|http://localhost:\d+|http://127\.0\.0\.1:\d+|https://([a-z0-9-]+\.)?cavno\.org)$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def access_token_guard(request: Request, call_next):
    """When PUREPICK_ACCESS_TOKEN is set, every API call except health needs it.
    Reports hold personal shopping topics and collected content, so nothing is public."""
    expected = settings.purepick_access_token.strip()
    path = request.url.path
    if not expected or not path.startswith("/api/") or path == "/api/v1/health" or request.method == "OPTIONS":
        return await call_next(request)
    if settings.trust_forward_auth_headers and request.headers.get("Remote-User"):
        return await call_next(request)
    provided = request.headers.get("X-PurePick-Token", "").strip()
    if not provided:
        auth = request.headers.get("Authorization", "")
        if auth.lower().startswith("bearer "):
            provided = auth[7:].strip()
    if not provided or not hmac.compare_digest(provided, expected):
        return JSONResponse(status_code=401, content={"detail": "需要访问令牌"})
    return await call_next(request)


app.include_router(topics.router)
app.include_router(research.router)
app.include_router(ai.router)


@app.get("/api/v1/health")
def health_check() -> dict[str, object]:
    return {"status": "ok", "service": "purepick-backend", "auth_protected": bool(settings.purepick_access_token.strip())}
