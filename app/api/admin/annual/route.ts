import { auditView } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { readAnnual } from "@/lib/server/annual";
import { isAdmin } from "@/lib/server/session";
import { listStores } from "@/lib/server/stores";
import { DEFAULT_FISCAL_END, NO_COMPANY, normCompany } from "@/lib/fiscal";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 年間一覧（本部のみ）：?start=YYYY-MM から12か月の、店舗の月ごとの売上・来客・原価・人件費・経費。
 * ?company=運営会社名 で、その会社に属している店舗だけにする（__none は運営会社が未設定の店舗、空はすべての店舗）。
 * companies：運営会社の一覧（店舗数と、所属店舗の決算月。店舗によって違うときは null）。選ぶ欄に使う
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const sp = new URL(req.url).searchParams;
  const start = sp.get("start") ?? "";
  if (!MONTH.test(start)) return json({ error: "bad_month" }, 400);
  const company = sp.get("company") === NO_COMPANY ? NO_COMPANY : normCompany(sp.get("company"));
  try {
    const all = await listStores();
    const m = new Map<string, { name: string; n: number; fiscal: Set<number> }>();
    all.forEach((s) => {
      const k = s.company || NO_COMPANY;
      const c = m.get(k) ?? { name: s.company, n: 0, fiscal: new Set<number>() };
      c.n++; c.fiscal.add(s.fiscalEnd ?? DEFAULT_FISCAL_END);
      m.set(k, c);
    });
    const companies = [...m.entries()].filter(([k]) => k !== NO_COMPANY).map(([, c]) => ({ name: c.name, n: c.n, fiscalEnd: c.fiscal.size === 1 ? [...c.fiscal][0] : null }))
      .sort((a, b) => a.name.localeCompare(b.name, "ja"));
    const none = m.get(NO_COMPANY);
    const stores = !company ? all : all.filter((s) => (company === NO_COMPANY ? !s.company : s.company === company));
    const r = await readAnnual(stores, start);
    later(() => auditView(req, company ? `年間一覧（${company === NO_COMPANY ? "運営会社未設定" : company}）` : "年間一覧（全店舗）", start));
    return json({ start, company, companies, noCompany: none ? { n: none.n, fiscalEnd: none.fiscal.size === 1 ? [...none.fiscal][0] : null } : null, ...r });
  } catch {
    return json({ error: "redis_error" }, 502);
  }
}
