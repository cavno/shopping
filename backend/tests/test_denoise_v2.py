from app.denoise.features import compute_signals
from app.denoise.judge import _item_view, examples_block
from app.denoise.llm import _loads_lenient


def _it(i, content, user="u", site="tmall", topic="新风系统"):
    return {"id": f"{site}:{i}", "site": site, "kind": "review", "content": content, "user": user, "topic": topic}


def test_signals_duplicates_defaults_merchants():
    items = [
        _it(1, "安装师傅非常专业，服务到位，新风效果很好，空气清新"),
        _it(2, "安装师傅非常专业，服务到位，新风效果很好，空气很清新"),
        _it(3, "该用户未填写评价内容"),
        _it(4, "睡眠档噪音 38 分贝，滤网三个月换一次", user="杭州某某暖通工程"),
        _it(5, "私信我领券，下单更便宜", user="a"),
    ]
    s = compute_signals(items)
    assert s["tmall:1"].near_duplicates == 1 and s["tmall:2"].near_duplicates == 1
    assert s["tmall:3"].default_text
    assert s["tmall:4"].merchant_like_author
    assert "私信" in s["tmall:5"].contact_or_cta
    assert any("雷同" in h for h in s["tmall:1"].as_hints())


def test_item_view_includes_followup_and_hints():
    it = _it(1, "该用户未填写评价内容")
    it.update(append_content="用了三个月，冬天进风口结露", append_days=92)
    v = _item_view(it, compute_signals([it])[it["id"]])
    assert v["追评"].startswith("（92天后）")
    assert "正文是平台默认文字" in v["提示"]


def test_examples_block_maps_labels():
    it = _it(1, "只说好")
    it["label"] = {"label": "promo"}
    block = examples_block([it])
    assert '"noise_type": "promo"' in block and "tmall:1" not in block


def test_lenient_json():
    assert _loads_lenient('```json\n{"results": []}\n```') == {"results": []}
