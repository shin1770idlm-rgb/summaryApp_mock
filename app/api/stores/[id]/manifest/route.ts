import { manifestOf, manifestResponse } from "@/lib/manifest";
import { ID_RE } from "@/lib/server/stores";

type Ctx = { params: Promise<{ id: string }> };

/**
 * 店舗の画面をホーム画面に置いたとき：その店舗のページから開く（?start=submit ならシフト希望の提出から）。
 * 店舗があるかどうかは調べない（ログインしていなくても読めるので、店舗IDの有無を外から分からないように）
 */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!ID_RE.test(id)) return new Response("not found", { status: 404 });
  const submit = new URL(req.url).searchParams.get("start") === "submit";
  return manifestResponse(manifestOf({ name: submit ? "シフト希望の提出" : "店舗管理", short: submit ? "シフト希望" : "店舗管理", start: `/stores/${id}${submit ? "/submit" : ""}`, scope: `/stores/${id}` }));
}
