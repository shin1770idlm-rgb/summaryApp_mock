import { ACC_CATS, MONTH_RE, PAY, needsPm, parseAmount } from "@/lib/accounting";
import { CATS, CAT_KEYS } from "@/lib/logic";
import { findSimilar } from "@/lib/dupcheck";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { EditError, editMonth } from "@/lib/server/monthEdit";
import { isAdmin } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 取引先の登録（本部のみ）：店舗の日計表の「月次の経費」の、指定した月・分類に取引先を加える。
 * 似た名称の取引先があるときは、confirm=true で送り直すまで登録しない（日計表の取引先登録と同じ確認）。
 * 似た名称は、その店舗・その月の、すべての分類の取引先（日々の経費・掛け払いも含む）から探し、分類名を添えて返す
 */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const store = typeof b?.store === "string" ? b.store : "", month = typeof b?.month === "string" ? b.month : "";
  const cat = typeof b?.cat === "string" ? b.cat : "";
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  const pm = typeof b?.pm === "string" ? b.pm : "";
  const amount = parseAmount(b?.amount);
  const errors: Record<string, string> = {};
  if (!MONTH_RE.test(month)) errors.month = "対象月を選んでください。";
  if (!ACC_CATS.some((c) => c.key === cat)) errors.cat = "分類を選んでください。";
  if (!name || name.length > 40) errors.name = "取引先名を入力してください（40文字まで）。";
  if (needsPm(cat) && !PAY.includes(pm)) errors.pm = "支払い方法を選んでください。";
  if (Number.isNaN(amount)) errors.amount = "金額は0以上の整数（円）で入力してください。";
  if (!store) errors.store = "店舗を選んでください。";
  if (Object.keys(errors).length) return json({ error: "invalid", errors }, 400);
  try {
    if (!(await getStore(store))) return json({ error: "invalid", errors: { store: "店舗が見つかりません。" } }, 400);
    const vid = await editMonth(store, month, (m) => {
      const L = m.vends[cat];
      if (L.some((v) => v.n === name)) throw new EditError("exists");
      const all = CAT_KEYS.flatMap((c) => (m.vends[c] ?? []).map((v) => ({ c, n: v.n })));
      const sim = findSimilar(name, all, (x) => x.n, (x) => `${x.n}（${CATS[x.c]}）`);
      if (sim.length && b?.confirm !== true) throw Object.assign(new EditError("similar"), { names: sim });
      const id = Math.max(0, ...L.map((v) => v.id)) + 1;
      L.push({ id, n: name, ...(needsPm(cat) ? { pm } : {}) });
      if (amount !== null) m.monthly[cat + "_" + id] = amount;
      return id;
    });
    return json({ ok: true, vid }, 201);
  } catch (err) {
    if (err instanceof EditError) {
      if (err.code === "similar") return json({ error: "similar", names: (err as EditError & { names?: string[] }).names ?? [] }, 409);
      if (err.code === "exists") return json({ error: "invalid", errors: { name: "同じ名前の取引先が、この店舗・分類にすでにあります。" } }, 400);
      return json({ error: err.code }, 409);
    }
    return json({ error: "redis_error" }, 502);
  }
}
