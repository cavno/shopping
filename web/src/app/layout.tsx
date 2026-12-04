import type { Metadata } from "next";
import { JetBrains_Mono, Noto_Sans_SC, Noto_Serif_SC } from "next/font/google";
import "./globals.css";
import { CavnoShellLoader } from "@/components/CavnoShellLoader";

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
  title: "清滤选品 PurePick — 去噪口碑与同款跨平台理性选购",
  description:
    "洗去社交媒体软广、直播间导流与水军刷评，基于长周期追评与跨平台真实到手价，给出清晰的「首选 / 备选 / 避雷」结论。",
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
      <body>
        <CavnoShellLoader enabled={embedCavnoShell} />
        {children}
      </body>
    </html>
  );
}
