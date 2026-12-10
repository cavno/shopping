#!/usr/bin/env python3
"""
Idempotently registers `03 · 清滤选品 PurePick` (/projects/shopping/) into cavno.org static dist:
  1. /srv/cavno/cavno-site/dist/projects-shell.js  (PROJECTS.links entry)
  2. /srv/cavno/cavno-site/dist/projects/index.html (03 project card)
  3. All /srv/cavno/cavno-site/dist/**/*.html       (desktop dropdown + mobile drawer Projects menu)

Matches the exact live cavno.org Astro-generated markup (verified against https://cavno.org/projects/
and https://cavno.org/projects-shell.js). Safe to run repeatedly (100% idempotent).
"""
from __future__ import annotations

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import shutil
import sys


PROJECT_HREF = "/projects/shopping/"
PROJECT_EN = "PurePick Shopping"
PROJECT_ZH = "清滤选品 PurePick"
PROJECT_DESC = "高客单价 3C/大家电反营销去噪、同款 SKU 跨平台比价与长周期口碑决策工作台"
PROJECT_NUM = "03"

SHELL_ENTRY_OBJ = {
    "href": PROJECT_HREF,
    "en": PROJECT_EN,
    "zh": PROJECT_ZH,
    "desc": PROJECT_DESC,
}


def patch_projects_shell(shell_path: Path, check_only: bool) -> bool:
    if not shell_path.exists():
        print(f"[WARN] Missing {shell_path}; skipped.")
        return False
    text = shell_path.read_text(encoding="utf-8")
    if PROJECT_HREF in text:
        print(f"[OK] {shell_path} already contains {PROJECT_HREF}.")
        return False

    # Locate `var PROJECTS = {...};`
    m = re.search(r"(var\s+PROJECTS\s*=\s*)(\{.*?\})(\s*;)", text, flags=re.DOTALL)
    if not m:
        print(f"[WARN] No `var PROJECTS = ...;` in {shell_path} (site layout changed); projects menu not patched.")
        return False

    projects_obj = json.loads(m.group(2))
    links = projects_obj.get("links", [])
    if not any(item.get("href") == PROJECT_HREF for item in links):
        links.append(SHELL_ENTRY_OBJ)
    projects_obj["links"] = links
    replacement = m.group(1) + json.dumps(projects_obj, ensure_ascii=False, separators=(",", ":")) + m.group(3)
    new_text = text[: m.start()] + replacement + text[m.end() :]

    if not check_only:
        shell_path.write_text(new_text, encoding="utf-8")
    print(f"[{'CHECK' if check_only else 'OK'}] Updated {shell_path} (total projects: {len(links)}).")
    return True


def _extract_astro_cid(html: str, anchor_pattern: str, fallback: str) -> str:
    m = re.search(anchor_pattern, html)
    return m.group(1) if m else fallback


def patch_html_nav(html: str) -> tuple[str, bool]:
    changed = False
    out = html

    # 1. Desktop Projects dropdown (`cv-about-entry`)
    if f'class="cv-about-entry" href="{PROJECT_HREF}"' not in out:
        desktop_re = re.compile(
            r'(<a\s+class="cv-about-entry"\s+href="/projects/[^"]+"\s+(data-astro-cid-[a-z0-9]+)>.*?</a>)(?!\s*<a\s+class="cv-about-entry"\s+href="/projects/)',
            flags=re.DOTALL,
        )
        m_desk = desktop_re.search(out)
        if m_desk:
            cid = m_desk.group(2)
            snippet = (
                f' <a class="cv-about-entry" href="{PROJECT_HREF}" {cid}> '
                f'<strong {cid}>{PROJECT_ZH}</strong> '
                f'<small {cid}>{PROJECT_EN}</small> '
                f'<span {cid}>{PROJECT_DESC}</span> '
                f'</a>'
            )
            out = out[: m_desk.end()] + snippet + out[m_desk.end() :]
            changed = True

    # 2. Mobile drawer (`cv-drawer-entry`)
    if f'class="cv-drawer-entry" href="{PROJECT_HREF}"' not in out:
        drawer_re = re.compile(
            r'(<a\s+class="cv-drawer-entry[^"]*"\s+href="/projects/(?!$)[^"]+"\s+(data-astro-cid-[a-z0-9]+)>.*?</a>)(?!\s*<a\s+class="cv-drawer-entry[^"]*"\s+href="/projects/(?!$))',
            flags=re.DOTALL,
        )
        m_draw = drawer_re.search(out)
        if m_draw:
            cid = m_draw.group(2)
            snippet = (
                f' <a class="cv-drawer-entry" href="{PROJECT_HREF}" {cid}>'
                f'{PROJECT_ZH}<small {cid}>{PROJECT_EN}</small></a>'
            )
            out = out[: m_draw.end()] + snippet + out[m_draw.end() :]
            changed = True

    return out, changed


def patch_projects_index_card(index_path: Path, check_only: bool) -> bool:
    if not index_path.exists():
        print(f"[WARN] Missing {index_path}; skipped.")
        return False

    html = index_path.read_text(encoding="utf-8")
    if f'class="pj-card" href="{PROJECT_HREF}"' in html or f'href="{PROJECT_HREF}"' in html:
        print(f"[OK] {index_path} already links to {PROJECT_HREF}.")
        return False

    # Find closing of the last pj-card inside <section class="pj-grid"...>
    grid_re = re.compile(r'(<section\s+class="pj-grid"[^>]*>)(.*?)(</section>)', flags=re.DOTALL)
    m_grid = grid_re.search(html)
    if not m_grid:
        # The cavno.org site is built elsewhere and its markup changes; the app works without the card.
        print(f"[WARN] No <section class=\"pj-grid\"> in {index_path} (site layout changed); project card not added.")
        return False

    grid_inner = m_grid.group(2)
    cid = _extract_astro_cid(grid_inner, r'class="pj-card"[^>]+(data-astro-cid-[a-z0-9]+)', "data-astro-cid-2hwget37")
    existing_cards = len(re.findall(r'class="pj-card"', grid_inner))
    num_str = f"{existing_cards + 1:02d}"

    card_html = (
        f' <a class="pj-card" href="{PROJECT_HREF}" {cid}> '
        f'<div class="pj-card-top" {cid}> '
        f'<span class="pj-tag" {cid}>{PROJECT_EN}</span> '
        f'<span class="pj-num" {cid}>{num_str}</span> '
        f'</div> '
        f'<h2 {cid}>{PROJECT_ZH}</h2> '
        f'<p {cid}>{PROJECT_DESC}</p> '
        f'<div class="pj-foot" {cid}> '
        f'<code {cid}>{PROJECT_HREF}</code> '
        f'<span class="pj-go" {cid}>进入应用 →</span> '
        f'</div> '
        f'</a> '
    )

    new_html = html[: m_grid.start(3)] + card_html + html[m_grid.start(3) :]
    if not check_only:
        index_path.write_text(new_html, encoding="utf-8")
    print(f"[{'CHECK' if check_only else 'OK'}] Added card #{num_str} to {index_path}.")
    return True


def integrate_dist(dist_dir: Path, check_only: bool = False, backup_dir: Path | None = None) -> dict[str, int]:
    if not dist_dir.exists():
        print(f"[ERROR] cavno-site dist directory not found: {dist_dir}", file=sys.stderr)
        sys.exit(1)

    if backup_dir and not check_only:
        backup_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("projects-shell.js", "projects/index.html"):
            src = dist_dir / rel
            if src.exists():
                dst = backup_dir / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)

    shell_changed = patch_projects_shell(dist_dir / "projects-shell.js", check_only)
    card_changed = patch_projects_index_card(dist_dir / "projects" / "index.html", check_only)

    html_updated = 0
    html_scanned = 0
    for html_file in sorted(dist_dir.rglob("*.html")):
        html_scanned += 1
        raw = html_file.read_text(encoding="utf-8", errors="ignore")
        patched, changed = patch_html_nav(raw)
        if changed:
            html_updated += 1
            if not check_only:
                html_file.write_text(patched, encoding="utf-8")

    print(
        f"[{'CHECK' if check_only else 'DONE'}] Scanned {html_scanned} HTML files, "
        f"updated {html_updated} nav menus, shell_changed={shell_changed}, card_changed={card_changed}."
    )
    return {
        "html_scanned": html_scanned,
        "html_updated": html_updated,
        "shell_changed": int(shell_changed),
        "card_changed": int(card_changed),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Register PurePick Shopping into cavno-site static dist")
    parser.add_argument("--dist", default="/srv/cavno/cavno-site/dist")
    parser.add_argument("--check", action="store_true", help="Dry run without modifying files")
    parser.add_argument("--no-backup", action="store_true", help="Skip backup of key files")
    args = parser.parse_args()

    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_dir = None if args.no_backup else Path(f"/root/backups/cavno-site-pre-shopping-{ts}")
    integrate_dist(Path(args.dist), check_only=args.check, backup_dir=backup_dir)


if __name__ == "__main__":
    main()
