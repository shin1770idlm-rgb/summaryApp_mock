import { AccRow, ACC_CATS, CREDIT_CATS, CreditRow, MONTH_RE, vendorMonthTotal } from "@/lib/accounting";
import type { MonthData } from "@/lib/logic";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 経理管理（本部のみ）：全店舗の、指定した月の月次経費の取引先と金額、掛け払いの取引先の日計表の合計と請求書の金額 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!MONTH_RE.test(month)) return json({ error: "bad_month" }, 400);
  try {
    const stores = await listStores();
    const res = stores.length ? await pipeline(stores.map((s) => ["GET", dataBase(s.id) + "d:month:" + month])) : [];
    const rows: AccRow[] = [], credit: CreditRow[] = [];
    stores.forEach((s, i) => {
      const m = res[i] ? (JSON.parse(res[i] as string) as MonthData) : null;
      ACC_CATS.forEach(({ key, name }) => (m?.vends?.[key] ?? []).forEach((v) => {
        const a = m?.monthly?.[key + "_" + v.id];
        rows.push({ store: s.id, storeName: s.name, cat: key, catName: name, vid: v.id, name: v.n, pm: v.pm ?? "", amount: a === undefined || a === null ? null : +a, none: (a === undefined || a === null) && !!m?.noBill?.[key + "_" + v.id] }); // 日計表で金額が入れられたら、金額を優先
      }));
      CREDIT_CATS.forEach(({ key, name }) => (m?.vends?.[key] ?? []).forEach((v) => {
        const t = vendorMonthTotal(m, key, v.id), inv = m?.invoices?.[key + "_" + v.id];
        credit.push({ store: s.id, storeName: s.name, cat: key, catName: name, vid: v.id, name: v.n, pm: v.pm ?? "", daily: t.sum, days: t.days, invoice: inv === undefined || inv === null ? null : +inv, none: !!m?.noBill?.[key + "_" + v.id] });
      }));
    });
    return json({ month, stores: stores.map((s) => ({ id: s.id, name: s.name })), rows, credit });
  } catch { return json({ error: "redis_error" }, 502); }
}
