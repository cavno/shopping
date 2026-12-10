"""Measure the denoise judge against a labeled dataset exported from the extension.

Usage:
  GEMINI_API_KEY=... .venv/bin/python scripts/eval_denoise.py DATASET.json [--split dev|test|all]

LLM answers are cached (one JSON line per item) so re-running the report or
resuming after an interruption costs nothing. Delete the cache after changing
the prompt.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.denoise.features import compute_signals  # noqa: E402
from app.denoise.judge import judge_batch  # noqa: E402
from app.denoise.llm import LLMConfig  # noqa: E402

GOLD_MAP = {
    "genuine_useful": "useful",
    "genuine_thin": "thin",
    "fake": "noise",
    "promo": "noise",
    "official": "noise",
    "irrelevant": "irrelevant",
}
NAMES = {"useful": "有用", "thin": "信息量低", "noise": "噪音", "irrelevant": "无关", "other": "低价值/无关"}


def split_of(item_id: str) -> str:
    return "dev" if int(hashlib.md5(item_id.encode()).hexdigest(), 16) % 2 == 0 else "test"


def fill_followup_from_raw(it: dict) -> None:
    """Older exports missed Tmall follow-ups; recover them from the raw copy."""
    raw = it.get("raw") or {}
    af = raw.get("appendedFeed")
    if isinstance(af, dict) and af.get("appendedFeedback") and not it.get("append_content"):
        it["append_content"] = af["appendedFeedback"]
        it["append_days"] = af.get("intervalDay")
        it["_followup_recovered"] = True


def load_items(path: str) -> list[dict]:
    data = json.loads(Path(path).read_text())
    items = data["items"]
    for it in items:
        fill_followup_from_raw(it)
    return items


def scored(it: dict) -> bool:
    lab = (it.get("label") or {}).get("label")
    if lab not in GOLD_MAP:
        return False  # unlabeled or "unsure"
    # labeled before the follow-up was visible: the human label doesn't reflect the full item
    if it.get("_followup_recovered"):
        return False
    return True


def pick_examples(items: list[dict], split: str, per_class: int, seed: int = 7) -> list[dict]:
    """Few-shot examples from the OTHER split, stratified by site and label."""
    import random

    pool = [it for it in items if scored(it) and split_of(it["id"]) == split]
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for it in pool:
        groups[(it["site"], it["label"]["label"])].append(it)
    rnd = random.Random(seed)
    out = []
    for key in sorted(groups):
        g = groups[key]
        rnd.shuffle(g)
        out += g[:per_class]
    return out


def run_judge(items: list[dict], all_items: list[dict], cache_path: Path, batch_size: int, pause: float,
              examples: list[dict] | None = None) -> dict[str, dict]:
    cache: dict[str, dict] = {}
    if cache_path.exists():
        for line in cache_path.read_text().splitlines():
            if line.strip():
                r = json.loads(line)
                cache[r["id"]] = r
    todo = [it for it in items if it["id"] not in cache]
    if not todo:
        return cache
    cfg = LLMConfig.from_env()
    signals = compute_signals(all_items)
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for it in todo:
        groups[(it.get("topic") or "", it.get("site"), it.get("kind"))].append(it)
    batches = [(k[0], g[i : i + batch_size]) for k, g in groups.items() for i in range(0, len(g), batch_size)]
    print(f"调用模型 {cfg.label}：{len(todo)} 条，{len(batches)} 批", file=sys.stderr)
    with cache_path.open("a") as f:
        for n, (topic, batch) in enumerate(batches, 1):
            t0 = time.time()
            js = judge_batch(cfg, topic, batch, signals, examples)
            for j in js:
                rec = j.__dict__
                cache[j.id] = rec
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            f.flush()
            print(f"  批 {n}/{len(batches)} 完成（{time.time() - t0:.0f}s）", file=sys.stderr)
            time.sleep(pause)
    return cache


def report(items: list[dict], preds: dict[str, dict], split: str) -> str:
    rows = [it for it in items if scored(it) and it["id"] in preds and (split == "all" or split_of(it["id"]) == split)]
    lines = [f"评测集：{len(rows)} 条（split={split}）", ""]

    def metrics(gold_of, pred_of, classes):
        cm = Counter((gold_of(it), pred_of(it)) for it in rows)
        out = []
        for c in classes:
            tp = cm[(c, c)]
            fp = sum(cm[(g, c)] for g in classes if g != c)
            fn = sum(cm[(c, p)] for p in classes if p != c)
            prec = tp / (tp + fp) if tp + fp else 0.0
            rec = tp / (tp + fn) if tp + fn else 0.0
            out.append(f"  {NAMES[c]}：精确率 {prec:.0%}，召回率 {rec:.0%}（人工 {tp + fn} 条，模型判 {tp + fp} 条）")
        acc = sum(cm[(c, c)] for c in classes) / max(1, len(rows))
        header = "  人工\\模型 " + " ".join(f"{NAMES[c]:>6}" for c in classes)
        table = [header] + [
            f"  {NAMES[g]:>8} " + " ".join(f"{cm[(g, p)]:>6}" for p in classes) for g in classes
        ]
        return acc, out, table

    gold4 = lambda it: GOLD_MAP[it["label"]["label"]]  # noqa: E731
    pred4 = lambda it: preds[it["id"]]["label"]  # noqa: E731
    shown = [it for it in rows if pred4(it) == "useful"]
    good = [it for it in rows if gold4(it) == "useful"]
    hit = [it for it in shown if gold4(it) == "useful"]
    noise_shown = [it for it in shown if gold4(it) == "noise"]
    noise_all = [it for it in rows if gold4(it) == "noise"]
    lines += [
        "【最终给你看的内容】模型判为“有用”的才展示：",
        f"  展示 {len(shown)} 条，其中你也认为有用的 {len(hit)} 条（展示精确率 {len(hit) / max(1, len(shown)):.0%}）",
        f"  你认为有用的 {len(good)} 条中被展示 {len(hit)} 条（有用召回率 {len(hit) / max(1, len(good)):.0%}）",
        f"  你标为噪音的 {len(noise_all)} 条中，混进展示的 {len(noise_shown)} 条（噪音拦截率 {1 - len(noise_shown) / max(1, len(noise_all)):.0%}）",
        "",
    ]
    to3 = lambda x: x if x in ("useful", "noise") else "other"  # noqa: E731
    acc3, m3, t3 = metrics(lambda it: to3(gold4(it)), lambda it: to3(pred4(it)), ["useful", "noise", "other"])
    lines += [f"三分类（有用 / 噪音 / 低价值或无关）准确率：{acc3:.0%}", *m3, "", *t3, ""]
    acc4, m4, t4 = metrics(gold4, pred4, ["useful", "thin", "noise", "irrelevant"])
    lines += [f"四分类准确率：{acc4:.0%}", *m4, "", *t4, ""]

    by_site = defaultdict(lambda: [0, 0])
    for it in rows:
        by_site[it["site"]][0] += 1
        by_site[it["site"]][1] += to3(gold4(it)) == to3(pred4(it))
    lines.append("各来源三分类准确率：" + "，".join(f"{s} {c}/{n}" for s, (n, c) in sorted(by_site.items())))
    return "\n".join(lines)


def disagreements(items: list[dict], preds: dict[str, dict], split: str, limit: int) -> list[dict]:
    out = []
    for it in items:
        if not scored(it) or it["id"] not in preds or (split != "all" and split_of(it["id"]) != split):
            continue
        g, p = GOLD_MAP[it["label"]["label"]], preds[it["id"]]
        if (g in ("useful", "noise") or p["label"] in ("useful", "noise")) and g != p["label"]:
            out.append({
                "id": it["id"], "site": it["site"], "user": it.get("user"), "gold": it["label"]["label"],
                "pred": p["label"], "pred_noise_type": p["noise_type"], "reason": p["reason"],
                "content": (it.get("content") or "")[:300], "append": (it.get("append_content") or "")[:200],
            })
    return out[:limit]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("dataset")
    ap.add_argument("--split", default="dev", choices=["dev", "test", "all"])
    ap.add_argument("--cache", default=None)
    ap.add_argument("--batch", type=int, default=15)
    ap.add_argument("--pause", type=float, default=4.0)
    ap.add_argument("--judge-all", action="store_true", help="also judge items excluded from scoring")
    ap.add_argument("--errors", default=None, help="write disagreements to this JSON file")
    ap.add_argument("--examples-from", default=None, choices=["dev", "test"],
                    help="show the model the user's labels from this split as examples")
    ap.add_argument("--per-class", type=int, default=2)
    args = ap.parse_args()

    items = load_items(args.dataset)
    cache = Path(args.cache or (Path(args.dataset).with_suffix("").as_posix() + ".judge-cache.jsonl"))
    targets = [it for it in items if args.judge_all or scored(it)]
    if args.split != "all":
        targets = [it for it in targets if split_of(it["id"]) == args.split or args.judge_all]
    examples = pick_examples(items, args.examples_from, args.per_class) if args.examples_from else None
    if examples:
        assert args.examples_from != args.split, "examples must come from a different split"
        print(f"示例：{len(examples)} 条（来自 {args.examples_from}）", file=sys.stderr)
    preds = run_judge(targets, items, cache, args.batch, args.pause, examples)
    print(report(items, preds, args.split))
    if args.errors:
        Path(args.errors).write_text(json.dumps(disagreements(items, preds, args.split, 500), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
