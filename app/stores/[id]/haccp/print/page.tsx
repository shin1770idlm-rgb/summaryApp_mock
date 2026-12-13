import HaccpPrintPage from "@/components/HaccpPrintPage";

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { id } = await params;
  const { from = "", to = "" } = await searchParams;
  return <HaccpPrintPage id={id} from={from} to={to} />;
}
