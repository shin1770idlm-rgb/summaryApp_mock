import { json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** 食材の取り込みは廃止しました（食材価格一覧表は最初に使うときに自動で入ります）。このフォルダ（app/api/admin/ingredients/import）は削除して構いません */
export async function POST() {
  return json({ error: "not_found" }, 404);
}
