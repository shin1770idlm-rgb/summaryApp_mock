import { CASH_CATS, MONTH_RE, parseAmount } from "@/lib/accounting";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { EditError, editMonth } from "@/lib/server/monthEdit";
import { isAdmin } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 現金経費の取引先の、経理が算出した支払い金額の保存（本部のみ）。空（null）は未入力に戻す。日計表の金額は変えない */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const store = typeof b?.store === "string" ? b.store : "", month = typeof b?.month === "string" ? b.month : "";
  const cat = typeof b?.cat === "string" ? b.cat : "", vid = Number(b?.vid);
  const amount = parseAmount(b?.amount);
  if (!MONTH_RE.test(month) || !CASH_CATS.some((c) => c.key === cat) || !Number.isInteger(vid)) return json({ error: "bad_request" }, 400);
  if (Number.isNaN(amount)) return json({ error: "bad_amount" }, 400);
  try {
    if (!(await getStore(store))) return json({ error: "not_found" }, 404);
    await editMonth(store, month, (m) => {
      if (!m.vends[cat]?.some((v) => v.id === vid)) throw new EditError("no_vendor");
      const k = cat + "_" + vid;
      m.cashAcc ??= {};
      if (amount === null) delete m.cashAcc[k]; else m.cashAcc[k] = amount;
      if (!Object.keys(m.cashAcc).length) delete m.cashAcc;
    });
    return json({ ok: true, amount });
  } catch (err) {
    if (err instanceof EditError) return json({ error: err.code }, err.code === "no_vendor" ? 404 : 409);
    return json({ error: "redis_error" }, 502);
  }
}
