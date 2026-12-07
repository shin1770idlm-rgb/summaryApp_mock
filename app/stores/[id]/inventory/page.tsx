import InventoryPage from "@/components/InventoryPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InventoryPage id={id} />;
}
