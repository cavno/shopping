"""Show which AI CLIs (or the API) work with the current settings:  python -m app.ai_status"""
from __future__ import annotations

from app.database import init_db
from app.denoise import llm


def main() -> int:
    init_db()
    cfg = llm.LLMConfig.from_env()
    print(f"  方式：{'API 接口 ' + cfg.base_url if cfg.backend == 'api' else 'CLI，顺序 ' + ' → '.join(cfg.cli_order)}")
    if cfg.runner_socket:
        print(f"  宿主机 AI runner：{cfg.runner_socket}")
    results = llm.probe(cfg)
    for r in results:
        print(f"  {r['name']:7s} {'可用' if r['ok'] else '不可用'}  {r['detail']}")
    return 0 if any(r["ok"] for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
