import StockPrintPage from "@/components/StockPrintPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; store?: string }> }) {
  const q = await searchParams;
  return <StockPrintPage month={q.month ?? ""} store={q.store ?? ""} />;
}
