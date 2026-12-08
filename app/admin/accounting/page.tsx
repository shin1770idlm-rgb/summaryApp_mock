import AccountingPage from "@/components/AccountingPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  return <AccountingPage initialMonth={typeof month === "string" ? month : undefined} />;
}
