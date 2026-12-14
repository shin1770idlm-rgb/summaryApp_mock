import { ACC_CATS, CASH_CATS, CREDIT_CATS, MONTH_RE, YearRow, vendorMonthTotal, yearMonths } from "@/lib/accounting";
import type { MonthData } from "@/lib/logic";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 入力確認（本部のみ）：?start=YYYY-MM から12か月分、全店舗の取引先ごとの経理の入力。
 * 月次の経費は請求金額、掛け払いは請求書の金額と日計表の合計、現金経費は経理が算出した金額と日計表に入力された月の合計。取引先は店舗・分類・取引先IDでまとめる
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const start = new URL(req.url).searchParams.get("start") ?? "";
  if (!MONTH_RE.test(start)) return json({ error: "bad_month" }, 400);
  const months = yearMonths(start);
  try {
    const stores = await listStores();
    const res = stores.length ? await pipeline(stores.flatMap((s) => months.map((mo) => ["GET", dataBase(s.id) + "d:month:" + mo]))) : [];
    const rows: YearRow[] = [];
    stores.forEach((s, si) => {
      const map = new Map<string, YearRow>();
      const row = (kind: YearRow["kind"], cat: string, catName: string, vid: number, name: string) => {
        const k = cat + "_" + vid;
        let r = map.get(k);
        if (!r) { r = { store: s.id, storeName: s.name, kind, cat, catName, vid, name, cells: Array(12).fill(null) }; map.set(k, r); }
        r.name = name || r.name; // 新しい月の名前を使う
        return r;
      };
      months.forEach((_, mi) => {
        const raw = res[si * 12 + mi] as string | null;
        const m = raw ? (JSON.parse(raw) as MonthData) : null;
        if (!m) return;
        ACC_CATS.forEach(({ key, name }) => (m.vends?.[key] ?? []).forEach((v) => {
          const a = m.monthly?.[key + "_" + v.id], has = a !== undefined && a !== null;
          row("monthly", key, name, v.id, v.n).cells[mi] = { amount: has ? +a : null, none: !has && !!m.noBill?.[key + "_" + v.id] };
        }));
        CASH_CATS.forEach(({ key, name }) => (m.vends?.[key] ?? []).forEach((v) => {
          const acc = m.cashAcc?.[key + "_" + v.id];
          row("cash", key, name, v.id, v.n).cells[mi] = { amount: acc === undefined || acc === null ? null : +acc, none: false, daily: vendorMonthTotal(m, key, v.id).sum };
        }));
        CREDIT_CATS.forEach(({ key, name }) => (m.vends?.[key] ?? []).forEach((v) => {
          const inv = m.invoices?.[key + "_" + v.id];
          row("credit", key, name, v.id, v.n).cells[mi] = { amount: inv === undefined || inv === null ? null : +inv, none: !!m.noBill?.[key + "_" + v.id], daily: vendorMonthTotal(m, key, v.id).sum };
        }));
      });
      // 並び：現金経費 → 掛け払い → 月次の経費（それぞれ分類の順、取引先は日計表の並び）
      const ord = [...CASH_CATS, ...CREDIT_CATS, ...ACC_CATS].map((c) => c.key);
      rows.push(...[...map.values()].sort((a, b) => ord.indexOf(a.cat) - ord.indexOf(b.cat)));
    });
    return json({ start, months, stores: stores.map((s) => ({ id: s.id, name: s.name })), rows });
  } catch { return json({ error: "redis_error" }, 502); }
}
