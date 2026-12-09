import type { Metadata } from "next";
import "./globals.css";
import { CavnoShellLoader } from "@/components/CavnoShellLoader";

const embedCavnoShell = process.env.NEXT_PUBLIC_EMBED_CAVNO_SHELL === "true";

export const metadata: Metadata = {
  title: "PurePick 去噪选购",
  description: "过滤刷单、软广和官方营销后，只看真实用户的口碑。",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <CavnoShellLoader enabled={embedCavnoShell} />
        {children}
      </body>
    </html>
  );
}
