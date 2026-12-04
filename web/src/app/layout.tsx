import type { Metadata } from "next";
import { JetBrains_Mono, Noto_Sans_SC, Noto_Serif_SC } from "next/font/google";
import "./globals.css";
import { TopNav } from "@/components/TopNav";

const notoSans = Noto_Sans_SC({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-sans",
  display: "swap",
});

const notoSerif = Noto_Serif_SC({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-noto-serif",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const embedCavnoShell = process.env.NEXT_PUBLIC_EMBED_CAVNO_SHELL === "true";

export const metadata: Metadata = {
  title: "清滤选品 PurePick — 反营销去噪与跨平台同 SKU 决策工作台",
  description:
    "洗去中国社交媒体软广、直播间带货话术与水军刷评，基于长周期追评满意度、回头客、问大家与跨平台真实到手价，帮你理性选购高客单价 3C 数码与大家电。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${notoSans.variable} ${notoSerif.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* Seamless cavno.org Shadow DOM unified header (68px) when deployed under /projects/shopping/ */}
        {embedCavnoShell && <script src="/projects-shell.js" defer />}
      </head>
      <body>
        <TopNav />
        {children}
      </body>
    </html>
  );
}
