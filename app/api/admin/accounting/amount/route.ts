import { ACC_CATS, MONTH_RE, parseAmount } from "@/lib/accounting";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { EditError, editMonth } from "@/lib/server/monthEdit";
import { isAdmin } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 請求金額の保存（本部のみ）。日計表の「月次の経費（月額）」と同じ場所に書く。空（null）は未入力に戻す。none=true は「請求なし」（金額は消す）。金額を入れると「請求なし」は外れる */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const store = typeof b?.store === "string" ? b.store : "", month = typeof b?.month === "string" ? b.month : "";
  const cat = typeof b?.cat === "string" ? b.cat : "", vid = Number(b?.vid);
  const none = b?.none === true; // 請求なし
  const amount = none ? null : parseAmount(b?.amount);
  if (!MONTH_RE.test(month) || !ACC_CATS.some((c) => c.key === cat) || !Number.isInteger(vid)) return json({ error: "bad_request" }, 400);
  if (Number.isNaN(amount)) return json({ error: "bad_amount" }, 400);
  try {
    if (!(await getStore(store))) return json({ error: "not_found" }, 404);
    await editMonth(store, month, (m) => {
      if (!m.vends[cat]?.some((v) => v.id === vid)) throw new EditError("no_vendor");
      const k = cat + "_" + vid;
      if (amount === null) delete m.monthly[k]; else m.monthly[k] = amount;
      m.noBill ??= {};
      if (none) m.noBill[k] = true; else delete m.noBill[k];
      if (!Object.keys(m.noBill).length) delete m.noBill;
    });
    return json({ ok: true, amount, none });
  } catch (err) {
    if (err instanceof EditError) return json({ error: err.code }, err.code === "no_vendor" ? 404 : 409);
    return json({ error: "redis_error" }, 502);
  }
}
