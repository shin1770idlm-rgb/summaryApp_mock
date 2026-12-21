import AccountingPage from "@/components/AccountingPage";

/** 経理管理：?month=YYYY-MM（対象月）、?kind=monthly|credit|cash（区分で絞る）、?show=all（入力済みも表示） */
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; kind?: string; show?: string; tab?: string }> }) {
  const { month, kind, show, tab } = await searchParams;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  return <AccountingPage initialMonth={str(month)} initialKind={str(kind) ?? str(tab)} initialShow={str(show)} />;
}
