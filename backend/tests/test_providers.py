from __future__ import annotations

import asyncio

from app.providers.jd_union import JdUnionProvider
from app.providers.pdd_jinbao import PddJinbaoProvider
from app.providers.registry import search_cross_platform_offers
from app.providers.taobao_union import TaobaoUnionProvider


def test_affiliate_provider_md5_signing_is_deterministic_and_uppercase():
    tb_sig = TaobaoUnionProvider.sign_params({"method": "taobao.test", "app_key": "12345"}, "secret")
    assert len(tb_sig) == 32 and tb_sig == tb_sig.upper()

    jd_sig = JdUnionProvider.sign_params({"method": "jd.test", "app_key": "12345"}, "secret")
    assert len(jd_sig) == 32 and jd_sig == jd_sig.upper()

    pdd_sig = PddJinbaoProvider.sign_params({"type": "pdd.test", "client_id": "12345"}, "secret")
    assert len(pdd_sig) == 32 and pdd_sig == pdd_sig.upper()


def test_cross_platform_search_aligns_same_sku_across_jd_tmall_pdd():
    items = asyncio.run(search_cross_platform_offers("U2723QE", ["jd", "taobao", "pdd"]))
    assert len(items) == 3
    platforms = {i.platform for i in items}
    assert platforms == {"jd", "tmall", "pdd"}
    canonical_keys = {i.canonical_key for i in items}
    assert len(canonical_keys) == 1
    assert items[0].effective_price <= items[1].effective_price <= items[2].effective_price
