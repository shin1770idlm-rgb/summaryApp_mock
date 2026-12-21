import { applyExt } from "@/lib/company";
import { dayTableCsv, dayTableFile, monthsBetween, safeName } from "@/lib/exportCsv";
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
import { zip } from "@/lib/xlsx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const disp = (file: string, fallback: string) => `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(file)}`;

/**
 * データ出力（本部のみ）：?from=YYYY-MM&to=YYYY-MM&store=<店舗ID|all>
 * 日計表を、画面と同じ項目のまま CSV（1日1行・UTF-8 BOM付き）にする。1ファイル＝1店舗の1か月。
 * 対象が1ファイルならそのまま CSV、複数なら zip にまとめて返す。入力のない月は出さない。最大36か月
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams;
  const from = q.get("from") ?? "", to = q.get("to") ?? "", store = q.get("store") ?? "all";
  if (!MONTH.test(from) || !MONTH.test(to) || from > to) return json({ error: "bad_request" }, 400);
  const months = monthsBetween(from, to);
  try {
    const all = await listStores();
    const stores = store === "all" ? all : all.filter((s) => s.id === store);
    if (!stores.length) return json({ error: "not_found" }, 404);
    // 昨年比のため、各月の昨年同月も読む
    const lyOf = (mo: string) => `${+mo.slice(0, 4) - 1}${mo.slice(4)}`;
    const units = ["settings", ...months.map((m) => "month:" + m), ...months.map((m) => "month:" + lyOf(m))];
    const [res, ext, ings] = await Promise.all([pipeline(stores.flatMap((s) => units.map((u) => ["GET", dataBase(s.id) + "d:" + u]))), readExt(true, months), readIngredientRefs()]);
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
    const files = list.filter((x) => x.has).map((x) => ({ name: dayTableFile(x.name, x.S.month), csv: dayTableCsv(x.S) }));
    if (!files.length) return json({ error: "no_data" }, 404);
    await auditReq(req, "データ出力（日計表CSV）", `${from}〜${to} ${store}（${files.length}ファイル）`);
    if (files.length === 1) {
      return new Response(files[0].csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": disp(files[0].name, "nikkei.csv"), "Cache-Control": "no-store" } });
    }
    const enc = new TextEncoder();
    const body = zip(files.map((f) => ({ name: f.name, data: enc.encode(f.csv) })));
    const name = `${store === "all" ? "全店舗" : safeName(stores[0].name)}_日計表_${from}${from === to ? "" : "_" + to}.zip`;
    return new Response(Buffer.from(body), { headers: { "Content-Type": "application/zip", "Content-Disposition": disp(name, "nikkei.zip"), "Cache-Control": "no-store" } });
  } catch { return json({ error: "redis_error" }, 502); }
}
