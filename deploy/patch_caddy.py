#!/usr/bin/env python3
"""
Idempotently injects the /projects/shopping/* route block into /srv/gateway/conf/sites/cavno.caddy.
Creates a timestamped backup before modifying and supports --check dry-run mode.
"""
from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import shutil
import sys

MARKER = "handle /projects/shopping/*"

ROUTE_BLOCK = """    # 子程序：清滤选品 PurePick（反营销去噪、同款 SKU 跨平台比价与长周期口碑工作台）
    redir /projects/shopping /projects/shopping/ 308
    handle_path /projects/shopping/api/* {
        rewrite * /api{path}
        reverse_proxy cavno-shopping-api:8000 {
            flush_interval -1
        }
    }
    handle /projects/shopping/* {
        reverse_proxy cavno-shopping-web:3000
    }

"""


def patch_caddy(caddy_path: Path, check_only: bool = False) -> bool:
    if not caddy_path.exists():
        print(f"[ERROR] Caddy site file not found: {caddy_path}", file=sys.stderr)
        sys.exit(1)

    content = caddy_path.read_text(encoding="utf-8")
    if MARKER in content:
        print(f"[OK] {caddy_path} already contains /projects/shopping/* route (no change needed).")
        return False

    # Insert cleanly right before the fallback `handle { reverse_proxy cavno-site:80 }` inside `cavno.org { ... }`
    anchors = [
        "    # 主站公开静态内容",
        "    handle {\n        reverse_proxy cavno-site:80",
    ]
    idx = -1
    for anchor in anchors:
        idx = content.find(anchor)
        if idx != -1:
            break

    if idx == -1:
        print(
            "[ERROR] Could not locate fallback cavno-site handle block in cavno.caddy. "
            "Please merge deploy/cavno.caddy.snippet manually.",
            file=sys.stderr,
        )
        sys.exit(2)

    updated = content[:idx] + ROUTE_BLOCK + content[idx:]
    if check_only:
        print(f"[CHECK] Would insert /projects/shopping/* route block into {caddy_path} at offset {idx}.")
        return True

    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = caddy_path.with_name(f"{caddy_path.name}.bak-{ts}")
    shutil.copy2(caddy_path, backup)
    caddy_path.write_text(updated, encoding="utf-8")
    print(f"[OK] Updated {caddy_path} (backup saved at {backup}).")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Idempotently add /projects/shopping/ route to cavno.caddy")
    parser.add_argument("--caddy", default="/srv/gateway/conf/sites/cavno.caddy")
    parser.add_argument("--check", action="store_true", help="Dry run without modifying files")
    args = parser.parse_args()
    patch_caddy(Path(args.caddy), check_only=args.check)


if __name__ == "__main__":
    main()
