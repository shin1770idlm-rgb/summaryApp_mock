import AccountingPendingPage from "@/components/AccountingPendingPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  return <AccountingPendingPage initialMonth={typeof month === "string" ? month : undefined} />;
}
