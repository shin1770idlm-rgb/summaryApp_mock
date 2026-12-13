import StoreAnnualPage from "@/components/StoreAnnualPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StoreAnnualPage id={id} />;
}
