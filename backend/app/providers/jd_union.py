from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.engine.llm_client import get_runtime_setting
from app.providers.base import BaseOfferProvider, OfferCandidate


class JdUnionProvider(BaseOfferProvider):
    """
    JD Union (京东联盟) official Open API adapter (`jd.union.open.goods.query`).
    """

    name = "jd_union"
    label = "京东联盟 API"
    platform = "jd"
    endpoint = "https://api.jd.com/routerjson"

    def _creds(self, db: Session | None) -> tuple[str, str, str]:
        return (
            get_runtime_setting(db, "jd_app_key", settings.jd_app_key),
            get_runtime_setting(db, "jd_app_secret", settings.jd_app_secret),
            get_runtime_setting(db, "jd_site_id", settings.jd_site_id),
        )

    def is_configured(self, db: Session | None = None) -> bool:
        k, s, _ = self._creds(db)
        return bool(k and s)

    @staticmethod
    def sign_params(params: dict[str, str], app_secret: str) -> str:
        sorted_items = sorted((k, v) for k, v in params.items() if v is not None)
        joined = "".join(f"{k}{v}" for k, v in sorted_items)
        raw = f"{app_secret}{joined}{app_secret}"
        return hashlib.md5(raw.encode("utf-8")).hexdigest().upper()

    async def search(self, keyword: str, db: Session | None = None, limit: int = 5) -> list[OfferCandidate]:
        app_key, app_secret, _ = self._creds(db)
        if not (app_key and app_secret):
            return []

        biz = json.dumps({"goodsReqDTO": {"keyword": keyword, "pageSize": limit, "pageIndex": 1}}, ensure_ascii=False)
        params = {
            "method": "jd.union.open.goods.query",
            "app_key": app_key,
            "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
            "format": "json",
            "v": "1.0",
            "sign_method": "md5",
            "360buy_param_json": biz,
        }
        params["sign"] = self.sign_params(params, app_secret)

        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.post(self.endpoint, data=params)
                resp.raise_for_status()
                payload = resp.json()
            raw_str = payload.get("jd_union_open_goods_query_responce", {}).get("queryResult", "{}")
            data = json.loads(raw_str).get("data", [])
            results: list[OfferCandidate] = []
            for it in data[:limit]:
                price_info = it.get("priceInfo", {})
                shop_info = it.get("shopInfo", {})
                listed = float(price_info.get("price") or 0)
                lowest = float(price_info.get("lowestCouponPrice") or price_info.get("lowestPrice") or listed)
                coupon = max(0.0, round(listed - lowest, 2))
                owner = it.get("owner", "")
                shop_name = shop_info.get("shopName", "京东自营旗舰店" if owner == "g" else "京东店铺")
                results.append(
                    OfferCandidate(
                        platform="jd",
                        title=it.get("skuName", keyword),
                        shop_name=shop_name,
                        shop_type="self_operated" if owner == "g" else ("flagship" if "旗舰店" in shop_name else "authorized"),
                        listed_price=listed,
                        coupon_discount=coupon,
                        platform_subsidy=0.0,
                        warranty_months=36 if owner == "g" else 24,
                        item_url=f"https://item.jd.com/{it.get('skuId', '')}.html",
                        brand=it.get("brandName", ""),
                        source_mode="live_api",
                    )
                )
            return results
        except Exception:
            return []
