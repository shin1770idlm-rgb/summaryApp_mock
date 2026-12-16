import { manifestOf, manifestResponse } from "@/lib/manifest";

export const dynamic = "force-static";

/** 本部の画面をホーム画面に置いたとき：本部のログインから開く */
export function GET() {
  return manifestResponse(manifestOf({ name: "店舗管理（本部）", short: "本部", start: "/", scope: "/" }));
}
