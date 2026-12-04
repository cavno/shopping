from __future__ import annotations

import hashlib
import time
import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.engine.llm_client import get_runtime_setting
from app.providers.base import BaseOfferProvider, OfferCandidate


class PddJinbaoProvider(BaseOfferProvider):
    """
    Pinduoduo Duoduo Jinbao (多多进宝) official Open API adapter (`pdd.ddk.goods.search`).
    """

    name = "pdd_jinbao"
    label = "拼多多多多进宝 API"
    platform = "pdd"
    endpoint = "https://gw-api.pinduoduo.com/api/router"

    def _creds(self, db: Session | None) -> tuple[str, str, str]:
        return (
            get_runtime_setting(db, "pdd_client_id", settings.pdd_client_id),
            get_runtime_setting(db, "pdd_client_secret", settings.pdd_client_secret),
            get_runtime_setting(db, "pdd_pid", settings.pdd_pid),
        )

    def is_configured(self, db: Session | None = None) -> bool:
        c, s, _ = self._creds(db)
        return bool(c and s)

    @staticmethod
    def sign_params(params: dict[str, str], client_secret: str) -> str:
        sorted_items = sorted((k, v) for k, v in params.items() if v is not None)
        joined = "".join(f"{k}{v}" for k, v in sorted_items)
        raw = f"{client_secret}{joined}{client_secret}"
        return hashlib.md5(raw.encode("utf-8")).hexdigest().upper()

    async def search(self, keyword: str, db: Session | None = None, limit: int = 5) -> list[OfferCandidate]:
        client_id, client_secret, pid = self._creds(db)
        if not (client_id and client_secret):
            return []

        params = {
            "type": "pdd.ddk.goods.search",
            "client_id": client_id,
            "timestamp": str(int(time.time())),
            "data_type": "JSON",
            "keyword": keyword,
            "page_size": str(limit),
        }
        if pid:
            params["pid"] = pid
        params["sign"] = self.sign_params(params, client_secret)

        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.post(self.endpoint, data=params)
                resp.raise_for_status()
                payload = resp.json()
            items = payload.get("goods_search_response", {}).get("goods_list", [])
            results: list[OfferCandidate] = []
            for it in items[:limit]:
                # PDD prices are in cents (分)
                listed = round(float(it.get("min_group_price", 0)) / 100.0, 2)
                coupon = round(float(it.get("coupon_discount", 0)) / 100.0, 2)
                mall_name = it.get("mall_name", "拼多多品牌好货")
                is_brand = bool(it.get("brand_name")) or "旗舰店" in mall_name
                results.append(
                    OfferCandidate(
                        platform="pdd",
                        title=it.get("goods_name", keyword),
                        shop_name=mall_name,
                        shop_type="flagship" if "旗舰店" in mall_name else ("authorized" if is_brand else "third_party"),
                        listed_price=listed,
                        coupon_discount=coupon,
                        platform_subsidy=0.0,
                        warranty_months=12,
                        item_url=f"https://mobile.yangkeduo.com/goods.html?goods_sign={it.get('goods_sign', '')}",
                        brand=it.get("brand_name", ""),
                        source_mode="live_api",
                    )
                )
            return results
        except Exception:
            return []
