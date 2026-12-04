from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.engine.llm_client import get_runtime_setting
from app.providers.base import BaseOfferProvider, OfferCandidate


class TaobaoUnionProvider(BaseOfferProvider):
    """
    Alimama / Taobao Union (淘宝客) official Open API adapter.
    Uses standard TOP MD5 parameter signing; requires app_key, app_secret, adzone_id.
    """

    name = "taobao_union"
    label = "淘宝客 / 天猫联盟 API"
    platform = "tmall"
    endpoint = "https://eco.taobao.com/router/rest"

    def _creds(self, db: Session | None) -> tuple[str, str, str]:
        return (
            get_runtime_setting(db, "taobao_app_key", settings.taobao_app_key),
            get_runtime_setting(db, "taobao_app_secret", settings.taobao_app_secret),
            get_runtime_setting(db, "taobao_adzone_id", settings.taobao_adzone_id),
        )

    def is_configured(self, db: Session | None = None) -> bool:
        k, s, a = self._creds(db)
        return bool(k and s and a)

    @staticmethod
    def sign_params(params: dict[str, str], app_secret: str) -> str:
        sorted_items = sorted((k, v) for k, v in params.items() if v is not None)
        joined = "".join(f"{k}{v}" for k, v in sorted_items)
        raw = f"{app_secret}{joined}{app_secret}"
        return hashlib.md5(raw.encode("utf-8")).hexdigest().upper()

    async def search(self, keyword: str, db: Session | None = None, limit: int = 5) -> list[OfferCandidate]:
        app_key, app_secret, adzone_id = self._creds(db)
        if not (app_key and app_secret and adzone_id):
            return []

        params = {
            "method": "taobao.tbk.dg.material.optional.upgrade",
            "app_key": app_key,
            "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
            "format": "json",
            "v": "2.0",
            "sign_method": "md5",
            "adzone_id": adzone_id,
            "q": keyword,
            "page_size": str(limit),
        }
        params["sign"] = self.sign_params(params, app_secret)

        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.post(self.endpoint, data=params)
                resp.raise_for_status()
                payload = resp.json()
            items = (
                payload.get("tbk_dg_material_optional_upgrade_response", {})
                .get("result_list", {})
                .get("map_data", [])
            )
            results: list[OfferCandidate] = []
            for it in items[:limit]:
                basic = it.get("item_basic_info", {})
                price_info = it.get("price_promotion_info", {})
                publish = it.get("publish_info", {})
                listed = float(price_info.get("zk_final_price") or price_info.get("reserve_price") or 0)
                final = float(price_info.get("final_promotion_price") or listed)
                discount = max(0.0, round(listed - final, 2))
                user_type = basic.get("user_type", 1)
                shop_title = basic.get("shop_title", "淘宝/天猫店铺")
                results.append(
                    OfferCandidate(
                        platform="tmall" if user_type == 1 else "taobao",
                        title=basic.get("title", keyword),
                        shop_name=shop_title,
                        shop_type="flagship" if "旗舰店" in shop_title else "authorized",
                        listed_price=listed,
                        coupon_discount=discount,
                        platform_subsidy=0.0,
                        warranty_months=24 if user_type == 1 else 12,
                        item_url=publish.get("click_url") or basic.get("item_url") or "",
                        source_mode="live_api",
                    )
                )
            return results
        except Exception:
            return []
