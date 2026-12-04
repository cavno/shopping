"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { FlaskConical, Scale, SlidersHorizontal } from "lucide-react";
import { api } from "@/lib/api";

export function TopNav() {
  const pathname = usePathname();
  const [healthy, setHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    api
      .health()
      .then(() => {
        if (mounted) setHealthy(true);
      })
      .catch(() => {
        if (mounted) setHealthy(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const navItems = [
    { href: "/", label: "决策工作台", icon: Scale },
    { href: "/ingest", label: "采集与去噪实验室", icon: FlaskConical },
    { href: "/settings", label: "模型与数据源配置", icon: SlidersHorizontal },
  ];

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand-lockup">
          <span className="brand-seal" aria-hidden="true">
            滤
          </span>
          <div>
            <div className="brand-title">清滤选品 PurePick</div>
            <div className="brand-tagline">去噪口碑 · 同款跨平台真实比价 · 3C 与大家电</div>
          </div>
        </Link>

        <nav className="nav-links" aria-label="主导航">
          {navItems.map((item) => {
            const Icon = item.icon;
            const normalizedPath = (pathname || "/").replace(/\/+$/, "") || "/";
            const active = normalizedPath === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                id={`nav-${item.href === "/" ? "workbench" : item.href.slice(1)}`}
                className={`nav-link ${active ? "active" : ""}`}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="status-chip" title="FastAPI 本地分析引擎状态">
          <span
            className={`status-dot ${healthy === true ? "ok" : healthy === false ? "err" : ""}`}
          />
          <span>
            {healthy === true
              ? "分析引擎在线"
              : healthy === false
                ? "后端离线 (8000)"
                : "连接中…"}
          </span>
        </div>
      </div>
    </header>
  );
}
