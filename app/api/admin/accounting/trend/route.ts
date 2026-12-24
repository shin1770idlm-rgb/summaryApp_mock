import { ACC_CATS, CASH_CATS, CREDIT_CATS, MONTH_RE, TrendRow, YearCell, monthsBetween, trendCell, vendorKey, vendorMonthTotal } from "@/lib/accounting";
import type { MonthData } from "@/lib/logic";
import { auditReq } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 一度に見られる期間（月数） */
const MAX_MONTHS = 36;

/**
 * 取引先別推移（本部のみ）：?from=YYYY-MM&to=YYYY-MM の各月の、全店舗・全取引先の支払い金額。
 * 月次の経費は請求金額、掛け払いは請求書の金額（未入力なら日計表の合計）、現金経費は日計表の合計。
 * 取引先は店舗・分類・取引先IDごとの行で返し、名前でまとめるためのキー（key）を付ける
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const u = new URL(req.url), from = u.searchParams.get("from") ?? "", to = u.searchParams.get("to") ?? "";
  if (!MONTH_RE.test(from) || !MONTH_RE.test(to) || from > to) return json({ error: "bad_month" }, 400);
  const months = monthsBetween(from, to);
  if (months.length > MAX_MONTHS) return json({ error: "too_long", max: MAX_MONTHS }, 400);
  try {
    const stores = await listStores();
    const res = stores.length ? await pipeline(stores.flatMap((s) => months.map((mo) => ["GET", dataBase(s.id) + "d:month:" + mo]))) : [];
    const rows: TrendRow[] = [];
    stores.forEach((s, si) => {
      const map = new Map<string, TrendRow & { raw: YearCell[] }>();
      const row = (kind: TrendRow["kind"], cat: string, catName: string, vid: number, name: string) => {
        const k = cat + "_" + vid;
        let r = map.get(k);
        if (!r) { r = { store: s.id, storeName: s.name, kind, cat, catName, vid, name, key: "", cells: [], raw: Array(months.length).fill(null) }; map.set(k, r); }
        r.name = name || r.name; // 新しい月の名前を使う
        return r;
      };
      months.forEach((_, mi) => {
        const raw = res[si * months.length + mi] as string | null;
        const m = raw ? (JSON.parse(raw) as MonthData) : null;
        if (!m) return;
        ACC_CATS.forEach(({ key, name }) => (m.vends?.[key] ?? []).forEach((v) => {
          const a = m.monthly?.[key + "_" + v.id], has = a !== undefined && a !== null;
          row("monthly", key, name, v.id, v.n).raw[mi] = { amount: has ? +a : null, none: !has && !!m.noBill?.[key + "_" + v.id] };
        }));
        CASH_CATS.forEach(({ key, name }) => (m.vends?.[key] ?? []).forEach((v) => {
          row("cash", key, name, v.id, v.n).raw[mi] = { amount: vendorMonthTotal(m, key, v.id).sum, none: false };
        }));
        CREDIT_CATS.forEach(({ key, name }) => (m.vends?.[key] ?? []).forEach((v) => {
          const inv = m.invoices?.[key + "_" + v.id];
          row("credit", key, name, v.id, v.n).raw[mi] = { amount: inv === undefined || inv === null ? null : +inv, none: !!m.noBill?.[key + "_" + v.id], daily: vendorMonthTotal(m, key, v.id).sum };
        }));
      });
      map.forEach(({ raw, ...r }) => rows.push({ ...r, key: vendorKey(r.name), cells: raw.map((c) => trendCell(r.kind, c)) }));
    });
    later(() => auditReq(req, "取引先別推移を閲覧", `${from}〜${to}`)); // 記録は返したあとで（待たせない）
    return json({ from, to, months, stores: stores.map((s) => ({ id: s.id, name: s.name })), rows });
  } catch { return json({ error: "redis_error" }, 502); }
}
