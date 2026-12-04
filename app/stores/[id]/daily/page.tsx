import DailyPage from "@/components/DailyPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DailyPage id={id} />;
}
