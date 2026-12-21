import type { Metadata, Viewport } from "next";
import { Noto_Sans_JP } from "next/font/google";
import "./globals.css";
import ViewportFix from "@/components/ViewportFix";
import DialogScrollLock from "@/components/DialogScrollLock";
import Toaster from "@/components/ui/Toaster";

const noto = Noto_Sans_JP({ weight: ["400", "500", "700"], variable: "--font-noto", preload: false });

// 画面は毎回サーバーで作る（CSP の nonce をアクセスごとにスクリプトへ付けるため。middleware.ts 参照）
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "店舗管理", robots: { index: false, follow: false }, // 社内用なので検索に出さない
  manifest: "/api/manifest", // ホーム画面に置いたときの設定（店舗の画面は店舗ごとの設定に置き換える）
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "店舗管理", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#1f4fa3" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={noto.variable} suppressHydrationWarning>
      <body suppressHydrationWarning><ViewportFix /><DialogScrollLock />{children}<Toaster /></body>
    </html>
  );
}
