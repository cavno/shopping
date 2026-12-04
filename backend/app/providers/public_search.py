from __future__ import annotations

from typing import Any
import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.engine.llm_client import get_runtime_setting


class PublicReviewSearchProvider:
    """
    Searches public product teardown / defect / long-term review discussions
    via optional self-hosted SearXNG or Tavily API (never bypasses login/CAPTCHA walls).
    """

    name = "public_search"
    label = "公开评测与避坑检索"

    def get_mode(self, db: Session | None = None) -> tuple[str, bool]:
        provider = get_runtime_setting(db, "search_provider", settings.search_provider)
        searxng = get_runtime_setting(db, "searxng_base_url", settings.searxng_base_url)
        tavily = get_runtime_setting(db, "tavily_api_key", settings.tavily_api_key)
        if provider == "tavily" and tavily:
            return "tavily", True
        if provider == "searxng" and searxng:
            return "searxng", True
        if tavily:
            return "tavily", True
        if searxng:
            return "searxng", True
        return "builtin_paste_and_extension", False

    async def search_pitfalls(self, product_query: str, db: Session | None = None, limit: int = 6) -> list[dict[str, Any]]:
        mode, configured = self.get_mode(db)
        if not configured:
            return []

        query = f"{product_query} 长期使用 缺点 通病 避坑 追评 实测"
        if mode == "tavily":
            api_key = get_runtime_setting(db, "tavily_api_key", settings.tavily_api_key)
            try:
                async with httpx.AsyncClient(timeout=15) as client:
                    resp = await client.post(
                        "https://api.tavily.com/search",
                        json={"api_key": api_key, "query": query, "max_results": limit, "search_depth": "basic"},
                    )
                    resp.raise_for_status()
                    data = resp.json()
                return [
                    {
                        "title": r.get("title", ""),
                        "url": r.get("url", ""),
                        "snippet": r.get("content", ""),
                        "source": "tavily",
                    }
                    for r in data.get("results", [])[:limit]
                ]
            except Exception:
                return []

        if mode == "searxng":
            base = get_runtime_setting(db, "searxng_base_url", settings.searxng_base_url).rstrip("/")
            try:
                async with httpx.AsyncClient(timeout=15) as client:
                    resp = await client.get(f"{base}/search", params={"q": query, "format": "json"})
                    resp.raise_for_status()
                    data = resp.json()
                return [
                    {
                        "title": r.get("title", ""),
                        "url": r.get("url", ""),
                        "snippet": r.get("content", ""),
                        "source": "searxng",
                    }
                    for r in data.get("results", [])[:limit]
                ]
            except Exception:
                return []

        return []
