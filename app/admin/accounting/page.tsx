import AccountingPage from "@/components/AccountingPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; tab?: string }> }) {
  const { month, tab } = await searchParams;
  return <AccountingPage initialMonth={typeof month === "string" ? month : undefined} initialTab={typeof tab === "string" ? tab : undefined} />;
}
