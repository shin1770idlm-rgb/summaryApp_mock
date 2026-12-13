import type { Metadata, Viewport } from "next";
import { Noto_Sans_JP } from "next/font/google";
import "./globals.css";

const noto = Noto_Sans_JP({ weight: ["400", "500", "700"], variable: "--font-noto", preload: false });

// 画面は毎回サーバーで作る（CSP の nonce をアクセスごとにスクリプトへ付けるため。middleware.ts 参照）
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "店舗管理", robots: { index: false, follow: false } }; // 社内用なので検索に出さない
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={noto.variable} suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
