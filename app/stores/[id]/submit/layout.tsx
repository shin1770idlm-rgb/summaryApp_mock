import type { Metadata } from "next";

/** シフト希望の提出をホーム画面に置いたときは、提出の画面から開く */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { manifest: `/api/stores/${encodeURIComponent(id)}/manifest?start=submit`, appleWebApp: { capable: true, title: "シフト希望", statusBarStyle: "default" } };
}
export default function SubmitLayout({ children }: { children: React.ReactNode }) { return <>{children}</>; }
