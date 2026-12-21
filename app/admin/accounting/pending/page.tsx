import { redirect } from "next/navigation";

/** 未入力一覧は、経理管理の画面（未入力の行だけを出す1つの一覧）にまとめた。古いURLはそちらへ転送する */
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  redirect(typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? `/admin/accounting?month=${month}` : "/admin/accounting");
}
