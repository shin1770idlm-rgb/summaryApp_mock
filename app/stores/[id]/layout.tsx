import type { Metadata } from "next";

/** 店舗の画面をホーム画面に置いたときは、その店舗のページから開く */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { manifest: `/api/stores/${encodeURIComponent(id)}/manifest`, appleWebApp: { capable: true, title: "店舗管理", statusBarStyle: "default" } };
}
export default function StoreLayout({ children }: { children: React.ReactNode }) { return <>{children}</>; }
