import { applyExt } from "@/lib/company";
import { ExportKind, buildExport, monthsBetween } from "@/lib/exportCsv";
import { applyIngredients } from "@/lib/ingredients";
import { State, ensureMonth, initialState } from "@/lib/logic";
import { auditReq } from "@/lib/server/audit";
import { readExt } from "@/lib/server/company";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { readIngredientRefs } from "@/lib/server/ingredients";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const KINDS: ExportKind[] = ["daily", "monthly", "expense", "attendance"];
const LABEL: Record<ExportKind, string> = { daily: "日別実績", monthly: "月別集計", expense: "取引先別経費", attendance: "人別勤怠" };

/**
 * データ出力（本部のみ）：?kind=daily|monthly|expense|attendance&from=YYYY-MM&to=YYYY-MM&store=<店舗ID|all>
 * 日計表の実績を、分析しやすい CSV（1行1件・UTF-8 BOM付き）で返す。最大36か月
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind") as ExportKind, from = q.get("from") ?? "", to = q.get("to") ?? "", store = q.get("store") ?? "all";
  if (!KINDS.includes(kind) || !MONTH.test(from) || !MONTH.test(to) || from > to) return json({ error: "bad_request" }, 400);
  const months = monthsBetween(from, to);
  try {
    const all = await listStores();
    const stores = store === "all" ? all : all.filter((s) => s.id === store);
    if (!stores.length) return json({ error: "not_found" }, 404);
    // 昨年比のため、各月の昨年同月も読む
    const lyOf = (mo: string) => `${+mo.slice(0, 4) - 1}${mo.slice(4)}`;
    const units = ["settings", ...months.map((m) => "month:" + m), ...months.map((m) => "month:" + lyOf(m))];
    const [res, ext, ings] = await Promise.all([pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))), readExt(true), readIngredientRefs()]);
    const list = stores.flatMap((s, i) => {
      const get = (j: number) => { const r = res[i * units.length + j] as string | null; return r ? JSON.parse(r) : null; };
      const set = get(0);
      return months.map((mo, k) => {
        const cur = get(1 + k), last = get(1 + months.length + k);
        const S = { ...initialState(), ...(set ?? {}), month: mo, data: {} } as State;
        if (cur) S.data[mo] = cur;
        if (last) S.data[lyOf(mo)] = last;
        Object.keys(S.data).forEach((key) => ensureMonth(S, key));
        ensureMonth(S, mo);
        return { id: s.id, name: s.name, S: applyIngredients(applyExt(S, ext), ings), has: !!cur };
      });
    });
    const body = buildExport(kind, list);
    const file = `${store === "all" ? "全店舗" : stores[0].name}_${LABEL[kind]}_${from}${from === to ? "" : "_" + to}.csv`;
    await auditReq(req, "データ出力（CSV）", `${LABEL[kind]} ${from}〜${to} ${store}`);
    return new Response(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="export.csv"; filename*=UTF-8''${encodeURIComponent(file)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch { return json({ error: "redis_error" }, 502); }
}
