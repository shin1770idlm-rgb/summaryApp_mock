import FLPage from "@/components/FLPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FLPage id={id} />;
}
