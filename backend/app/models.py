from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Topic(Base):
    """One buying question, e.g. "新风系统". Everything collected under it is judged together."""

    __tablename__ = "topics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # analysis progress: idle | running | done | failed
    status: Mapped[str] = mapped_column(String(20), default="idle")
    status_detail: Mapped[str] = mapped_column(Text, default="")
    summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    summary_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    items: Mapped[list["Item"]] = relationship(back_populates="topic", cascade="all, delete-orphan")
    products: Mapped[list["Product"]] = relationship(back_populates="topic", cascade="all, delete-orphan")
    prices: Mapped[list["PricePoint"]] = relationship(cascade="all, delete-orphan")


class Product(Base):
    """A product page the reviews came from (one per platform listing)."""

    __tablename__ = "products"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)  # "{site}:{item_id}"
    topic_id: Mapped[int] = mapped_column(ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True)
    site: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(300), default="")
    shop: Mapped[str] = mapped_column(String(120), default="")
    price: Mapped[float | None] = mapped_column(Float, nullable=True)
    url: Mapped[str] = mapped_column(String(500), default="")
    summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    topic: Mapped[Topic] = relationship(back_populates="products")


class Item(Base):
    """One review, post or comment captured by the extension."""

    __tablename__ = "items"

    id: Mapped[str] = mapped_column(String(120), primary_key=True)  # "{site}:{platform id}"
    topic_id: Mapped[int] = mapped_column(ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True)
    site: Mapped[str] = mapped_column(String(20))
    kind: Mapped[str] = mapped_column(String(20))  # review | post | comment
    product_key: Mapped[str | None] = mapped_column(String(80), nullable=True)
    content: Mapped[str] = mapped_column(Text, default="")
    append_content: Mapped[str] = mapped_column(Text, default="")
    append_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    date: Mapped[str] = mapped_column(String(40), default="")
    user: Mapped[str] = mapped_column(String(120), default="")
    user_verified: Mapped[bool] = mapped_column(default=False)
    likes: Mapped[float | None] = mapped_column(Float, nullable=True)
    sku: Mapped[str] = mapped_column(String(200), default="")
    image_count: Mapped[int] = mapped_column(Integer, default=0)
    page_url: Mapped[str] = mapped_column(String(500), default="")
    extra: Mapped[dict] = mapped_column(JSON, default=dict)  # remaining normalized fields
    # the user's own label from the extension, if any (wins over the model)
    human_label: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # model judgment
    label: Mapped[str | None] = mapped_column(String(20), nullable=True)  # useful | thin | noise | irrelevant
    noise_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    reason: Mapped[str] = mapped_column(Text, default="")
    facts: Mapped[list] = mapped_column(JSON, default=list)
    judged_model: Mapped[str] = mapped_column(String(80), default="")

    topic: Mapped[Topic] = relationship(back_populates="items")

    def as_judge_input(self) -> dict:
        """What the judge and the summaries read. English reviews read as their Chinese
        translation (extra.content_zh) when there is one."""
        extra = self.extra or {}
        zh = extra.get("content_zh")
        return {
            "id": self.id,
            "site": self.site,
            "kind": self.kind,
            "topic": self.topic.name if self.topic else "",
            "content": zh or self.content,
            "append_content": (extra.get("append_zh") or self.append_content) if zh else self.append_content,
            "translated": bool(zh),
            "append_days": self.append_days,
            "user": self.user,
            "user_verified": self.user_verified,
            "likes": self.likes,
            "sku": self.sku,
            "image_count": self.image_count,
            **{k: v for k, v in extra.items()
               if k in ("user_followers", "user_verified_reason", "platform_ad_flag", "lang", "verified_purchase", "vine", "score")},
        }


class PricePoint(Base):
    """A price the user saw on a product page (logged in, with their coupons/subsidies)."""

    __tablename__ = "price_points"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("topics.id", ondelete="CASCADE"), index=True)
    product_key: Mapped[str] = mapped_column(String(80), index=True)
    day: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD, one point per product per day
    final_price: Mapped[float] = mapped_column(Float)
    final_label: Mapped[str] = mapped_column(String(40), default="")
    listed_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    spec: Mapped[str] = mapped_column(String(200), default="")
    captured_at: Mapped[str] = mapped_column(String(40), default="")


class Research(Base):
    """AI 严选: from a category word to a short list of candidate models, researched on the web.

    data holds each stage as it finishes so the page can show partial results:
    {"definition": {...}, "brands": [...], "marketing_sources": [...],
     "lines": {"品牌": {...}}, "selection": {...}}
    """

    __tablename__ = "research"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    category: Mapped[str] = mapped_column(String(200), index=True)  # as typed, trimmed
    status: Mapped[str] = mapped_column(String(20), default="queued")  # queued | running | done | failed
    stage: Mapped[str] = mapped_column(String(40), default="")
    status_detail: Mapped[str] = mapped_column(Text, default="")
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    model: Mapped[str] = mapped_column(String(80), default="")
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("topics.id", ondelete="SET NULL"), nullable=True)
    # review collection by the extension: none | pending | collecting | done
    collect_status: Mapped[str] = mapped_column(String(20), default="none")
    collect_detail: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AppSetting(Base):
    """Settings changed from the web page (e.g. AI configuration); they override .env values."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class DeletedTopic(Base):
    """Names of deleted topics, so the extension can drop its local copy of their collected items."""

    __tablename__ = "deleted_topics"

    name: Mapped[str] = mapped_column(String(200), primary_key=True)
    deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
