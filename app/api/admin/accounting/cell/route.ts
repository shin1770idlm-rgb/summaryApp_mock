import { ACC_CATS, CASH_CATS, CREDIT_CATS, MONTH_RE } from "@/lib/accounting";
import type { MonthData } from "@/lib/logic";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 経理の入力ダイアログ用（本部のみ）：?store&month&cat&vid の、1つの取引先・1か月分の詳細。
 * 日計表に入力された日ごとの金額と合計、経理の金額（月次の経費は請求金額、掛け払いは請求書の金額、現金経費は経理が算出した金額）、請求なし
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const u = new URL(req.url);
  const store = u.searchParams.get("store") ?? "", month = u.searchParams.get("month") ?? "", cat = u.searchParams.get("cat") ?? "", vid = Number(u.searchParams.get("vid"));
  const kind = ACC_CATS.some((c) => c.key === cat) ? "monthly" : CREDIT_CATS.some((c) => c.key === cat) ? "credit" : CASH_CATS.some((c) => c.key === cat) ? "cash" : null;
  if (!MONTH_RE.test(month) || !kind || !Number.isInteger(vid)) return json({ error: "bad_request" }, 400);
  try {
    const s = await getStore(store);
    if (!s) return json({ error: "not_found" }, 404);
    const raw = (await redis(["GET", dataBase(store) + "d:month:" + month])) as string | null;
    const m = raw ? (JSON.parse(raw) as MonthData) : null;
    const v = m?.vends?.[cat]?.find((x) => x.id === vid);
    if (!v) return json({ ok: true, exists: false, kind, storeName: s.name, month });
    const k = cat + "_" + vid;
    const days = Object.entries(m?.days ?? {}).map(([d, a]) => ({ d: +d, amount: +((a as Record<string, unknown>)[k] as number) || 0 })).filter((x) => x.amount).sort((a, b) => a.d - b.d);
    const daily = days.reduce((q, x) => q + x.amount, 0);
    const pick = (o?: Record<string, number>) => (o?.[k] === undefined || o?.[k] === null ? null : +o[k]);
    const amount = kind === "monthly" ? pick(m?.monthly) : kind === "credit" ? pick(m?.invoices) : pick(m?.cashAcc);
    const none = kind !== "cash" && amount === null && !!m?.noBill?.[k];
    return json({ ok: true, exists: true, kind, storeName: s.name, month, name: v.n, pm: v.pm ?? "", amount, none, daily, days });
  } catch { return json({ error: "redis_error" }, 502); }
}
