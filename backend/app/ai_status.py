"""Show which AI CLIs are installed and signed in:  python -m app.ai_status [--no-probe]"""
from __future__ import annotations

import shutil
import subprocess
import sys

from app.denoise import llm


def main() -> int:
    cfg = llm.LLMConfig.from_env()
    if cfg.backend == "api":
        print(f"AI_BACKEND=api，使用 {cfg.base_url} / {cfg.model}")
        return 0
    probe = "--no-probe" not in sys.argv
    ok_any = False
    have = llm.available_clis(cfg.cli_order)
    if llm._runner():
        print(f"  宿主机 AI runner：{llm._runner()}")
    for name in cfg.cli_order:
        if name not in have:
            print(f"  {name:7s} 未安装")
            continue
        ver = (subprocess.run([name, "--version"], capture_output=True, text=True, timeout=60).stdout.strip()
               if shutil.which(name) else "（宿主机）")
        if not probe:
            print(f"  {name:7s} 已安装 {ver}")
            continue
        try:
            out = llm._call_one(name, "你是连通性测试。", '回复 {"ok": true}', web=False,
                              model=cfg.cli_models.get(name, ""), timeout=180)
            good = llm._loads_lenient(out).get("ok") is True
        except Exception as e:  # noqa: BLE001
            good, out = False, str(e)
        ok_any |= good
        print(f"  {name:7s} {ver}  {'可用' if good else '不可用：' + out[-200:]}")
    return 0 if ok_any or not probe else 1


if __name__ == "__main__":
    raise SystemExit(main())
