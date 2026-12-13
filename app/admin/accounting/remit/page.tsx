import RemitPage from "@/components/RemitPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  return <RemitPage initialMonth={month} />;
}
