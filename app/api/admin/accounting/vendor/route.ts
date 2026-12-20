import { ACC_CATS, CASH_CATS, CREDIT_CATS, MONTH_RE, PAY, needsPm, parseAmount, yearMonths } from "@/lib/accounting";
import { CATS, CAT_KEYS, MonthData } from "@/lib/logic";
import { findSimilar } from "@/lib/dupcheck";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { EditError, editMonth } from "@/lib/server/monthEdit";
import { isAdmin } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";
import { pipeline } from "@/lib/server/redis";
import { auditReq } from "@/lib/server/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 取引先の登録（本部のみ）：店舗の日計表の「月次の経費」の、指定した月・分類に取引先を加える。
 * 似た名称の取引先があるときは、confirm=true で送り直すまで登録しない（日計表の取引先登録と同じ確認）。
 * 似た名称は、その店舗・その月の、すべての分類の取引先（日々の経費・掛け払いも含む）から探し、分類名を添えて返す。
 * until（YYYY-MM）を付けると、month から until までの各月に同じ取引先（同じ取引先ID）を加える（経理管理の入力確認（年間）から。最大12か月）。
 * 経理管理の画面からは月次の経費の分類、入力確認（年間）からは現金経費・掛け払いの分類も選べる。
 * すでに同じ名前の取引先がある月は飛ばす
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
  const until = typeof b?.until === "string" && b.until ? b.until : null;
  const ALL_CATS = until ? [...ACC_CATS, ...CREDIT_CATS, ...CASH_CATS] : ACC_CATS;
  if (!ALL_CATS.some((c) => c.key === cat)) errors.cat = "分類を選んでください。";
  if (until !== null && (!MONTH_RE.test(until) || until < month || !yearMonths(month).includes(until))) errors.until = "期間は開始月から12か月以内で選んでください。";
  if (!name || name.length > 40) errors.name = "取引先名を入力してください（40文字まで）。";
  if (needsPm(cat) && !PAY.includes(pm)) errors.pm = "支払い方法を選んでください。";
  if (Number.isNaN(amount)) errors.amount = "金額は0以上の整数（円）で入力してください。";
  if (!store) errors.store = "店舗を選んでください。";
  if (Object.keys(errors).length) return json({ error: "invalid", errors }, 400);
  try {
    const st = await getStore(store);
    if (!st) return json({ error: "invalid", errors: { store: "店舗が見つかりません。" } }, 400);
    if (until) return await addRange(req, st.name, store, month, until, cat, name, pm, b?.confirm === true);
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

/** month〜until の各月に、同じ取引先ID で取引先を加える（入力確認（年間）から） */
async function addRange(req: Request, storeName: string, store: string, month: string, until: string, cat: string, name: string, pm: string, confirm: boolean) {
  const months = yearMonths(month).filter((m) => m <= until);
  const raws = (await pipeline(months.map((m) => ["GET", dataBase(store) + "d:month:" + m]))) as (string | null)[];
  const data = raws.map((r) => (r ? (JSON.parse(r) as MonthData) : null));
  // 似た名称：対象のすべての月の、すべての分類の取引先から（同じ名前・同じ分類はその月だけ飛ばす）
  const all = new Map<string, string>();
  data.forEach((m) => CAT_KEYS.forEach((c) => (m?.vends?.[c] ?? []).forEach((v) => { if (!(c === cat && v.n === name)) all.set(c + "|" + v.n, `${v.n}（${CATS[c]}）`); })));
  const sim = findSimilar(name, [...all.entries()], ([k]) => k.split("|")[1], ([, label]) => label);
  if (sim.length && !confirm) return json({ error: "similar", names: sim }, 409);
  const has = months.filter((_, i) => (data[i]?.vends?.[cat] ?? []).some((v) => v.n === name));
  if (has.length === months.length) return json({ error: "invalid", errors: { name: "選んだ期間のすべての月に、同じ名前の取引先がこの店舗・分類にすでにあります。" } }, 400);
  // 取引先ID：対象の月で使っていない番号にそろえる（年間の表で1行にまとまるように）
  const vid = Math.max(0, ...data.flatMap((m) => (m?.vends?.[cat] ?? []).map((v) => v.id))) + 1;
  const added: string[] = [];
  for (const mo of months) {
    const ok = await editMonth(store, mo, (m) => {
      const L = m.vends[cat];
      if (L.some((v) => v.n === name)) return false;
      L.push({ id: L.some((v) => v.id === vid) ? Math.max(0, ...L.map((v) => v.id)) + 1 : vid, n: name, ...(needsPm(cat) ? { pm } : {}) });
      return true;
    });
    if (ok) added.push(mo);
  }
  await auditReq(req, "取引先を登録（入力確認）", `${storeName}・${CATS[cat]}：${name}（${months[0]}〜${months[months.length - 1]}、${added.length}か月）`, store);
  return json({ ok: true, vid, added, skipped: has }, 201);
}
