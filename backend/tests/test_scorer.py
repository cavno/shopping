from __future__ import annotations

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.engine.scorer import score_session_skus
from app.models import ShoppingSession
from app.schemas import ScoreWeights
from app.seed.demo_data import ensure_seed_data


def test_authentic_engineering_sku_beats_high_sales_influencer_trap():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)

    with SessionLocal() as db:
        ensure_seed_data(db)
        session = db.get(ShoppingSession, "ses_monitor_4k")
        assert session is not None
        scores = score_session_skus(
            session.skus,
            weights=ScoreWeights(),
            budget_min=session.budget_min,
            budget_max=session.budget_max,
        )
        by_model = {sku.model_code: (sku, scores[sku.id]) for sku in session.skus}
        dell_sku, dell_score = by_model["U2723QE"]
        trap_sku, trap_score = by_model["S27M-PRO"]

        # Trap has 5x claimed 30d sales, yet must rank far below Dell after denoising!
        assert trap_sku.recent_30d_claimed_sales > dell_sku.recent_30d_claimed_sales * 4
        assert trap_score.noise_ratio >= 0.5
        assert trap_score.sales_hype_warning is not None
        assert dell_score.composite_score > trap_score.composite_score + 20
        assert dell_score.authenticity_score > trap_score.authenticity_score + 25
        assert dell_score.long_term_satisfaction > trap_score.long_term_satisfaction + 30
