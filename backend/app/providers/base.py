from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from sqlalchemy.orm import Session


@dataclass
class OfferCandidate:
    platform: str
    title: str
    shop_name: str
    shop_type: str
    listed_price: float
    coupon_discount: float
    platform_subsidy: float
    warranty_months: int
    item_url: str
    sku_spec_text: str = ""
    brand: str = ""
    model_code: str = ""
    source_mode: str = "live_api"  # live_api | sandbox_demo


class BaseOfferProvider(ABC):
    name: str
    label: str
    platform: str

    @abstractmethod
    def is_configured(self, db: Session | None = None) -> bool:
        ...

    @abstractmethod
    async def search(self, keyword: str, db: Session | None = None, limit: int = 5) -> list[OfferCandidate]:
        ...
