from __future__ import annotations

from contextlib import asynccontextmanager
import hmac
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.database import SessionLocal, init_db
from app.routers import ingest, sessions, settings as settings_router, skus
from app.seed.demo_data import ensure_seed_data


PUBLIC_READ_SAFE_POSTS = {
    "/api/v1/ingest/noise-preview",
    "/api/v1/ingest/affiliate-search",
}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        ensure_seed_data(db)
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.2.0",
    description="反营销去噪、同款 SKU 跨平台真实比价、长周期口碑与回头客评分决策引擎",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"^(chrome-extension://.*|http://localhost:\d+|http://127\.0\.0\.1:\d+|https://([a-z0-9-]+\.)?cavno\.org)$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def optional_access_token_guard(request: Request, call_next):
    """
    Optional production access guard when PUREPICK_ACCESS_TOKEN is configured.
    - When unset (default): completely open (local dev or Authelia forward_auth).
    - write_only mode: public visitors can browse sessions/reports and run stateless noise sandbox,
      while mutating sessions, ingesting captures, or changing/testing API keys requires the token.
    - all mode: every /api/v1/* endpoint except /api/v1/health requires the token.
    """
    expected = settings.purepick_access_token.strip()
    path = request.url.path
    if not expected or path == "/api/v1/health" or request.method == "OPTIONS":
        return await call_next(request)

    mode = settings.purepick_auth_mode.strip().lower()
    needs_auth = mode == "all" or (
        request.method not in ("GET", "HEAD") and path not in PUBLIC_READ_SAFE_POSTS
    )
    if not needs_auth:
        return await call_next(request)

    # Allow Authelia-authenticated requests ONLY when explicitly configured behind Caddy forward_auth
    if settings.trust_forward_auth_headers and request.headers.get("Remote-User"):
        return await call_next(request)

    provided = request.headers.get("X-PurePick-Token", "").strip()
    if not provided:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.lower().startswith("bearer "):
            provided = auth_header[7:].strip()

    if not provided or not hmac.compare_digest(provided, expected):
        return JSONResponse(
            status_code=401,
            content={"detail": "当前站点已启用写操作访问令牌保护，请在「配置中心」或弹窗中输入访问令牌 (X-PurePick-Token)。"},
        )
    return await call_next(request)


app.include_router(sessions.router)
app.include_router(skus.router)
app.include_router(ingest.router)
app.include_router(settings_router.router)


@app.get("/api/v1/health")
def health_check() -> dict[str, object]:
    return {
        "status": "ok",
        "service": "purepick-backend",
        "auth_protected": bool(settings.purepick_access_token.strip()),
        "auth_mode": settings.purepick_auth_mode if settings.purepick_access_token.strip() else "open",
    }
