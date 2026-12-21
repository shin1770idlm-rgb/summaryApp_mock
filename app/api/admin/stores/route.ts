import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { hashPassword } from "@/lib/server/password";
import { isAdmin } from "@/lib/server/session";
import { ID_RE, createStore, listStores, parseStoreType } from "@/lib/server/stores";
import { saveCred } from "@/lib/server/storecred";
import { auditReq } from "@/lib/server/audit";
import { COMPANY_MAX, normCompany, parseFiscalEnd } from "@/lib/fiscal";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 店舗の一覧（管理者のみ） */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try { return json({ stores: await listStores() }); } catch { return json({ error: "redis_error" }, 502); }
}

/** 店舗の追加（本部のみ）。店舗名・店舗ID・店長用パスワード・運営会社・決算月（1〜12）・スタッフ用パスワード（任意）・区分（任意：direct／fc） */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  const id = typeof b?.id === "string" ? b.id.trim() : "";
  const password = typeof b?.password === "string" ? b.password : "";
  if (!name || name.length > 40) return json({ error: "bad_name" }, 400);
  if (!ID_RE.test(id)) return json({ error: "bad_id" }, 400);
  if (password.length < 6 || password.length > 100) return json({ error: "bad_password" }, 400);
  const staffPassword = typeof b?.staffPassword === "string" ? b.staffPassword : ""; // 任意（空ならスタッフはログインできない）
  if (staffPassword && (staffPassword.length < 6 || staffPassword.length > 100)) return json({ error: "bad_password" }, 400);
  if (staffPassword && staffPassword === password) return json({ error: "same_password" }, 400);
  const company = normCompany(b?.company);
  if (!company || company.length > COMPANY_MAX) return json({ error: "bad_company" }, 400);
  const fiscalEnd = parseFiscalEnd(b?.fiscalEnd);
  if (!fiscalEnd) return json({ error: "bad_fiscal" }, 400);
  const type = b?.type === undefined || b?.type === "" ? null : parseStoreType(b.type);
  if (b?.type !== undefined && b?.type !== "" && !type) return json({ error: "bad_type" }, 400);
  try {
    if ((await listStores()).length >= 100) return json({ error: "too_many" }, 400);
    const ok = await createStore({ id, name, pass: hashPassword(password), ...(staffPassword ? { staffPass: hashPassword(staffPassword) } : {}), ...(type ? { type } : {}), company, fiscalEnd, createdAt: Date.now() });
    // 本部のパスワード管理に、ログイン情報の控えを暗号化して登録する
    if (ok) await saveCred(id, { pass: password, staffPass: staffPassword || "" }).catch(() => {});
    if (!ok) return json({ error: "exists" }, 409);
    await auditReq(req, "店舗を追加", `${id} ${name}（${company}・${fiscalEnd}月決算）`);
    return json({ ok: true, store: { id, name } }, 201);
  } catch { return json({ error: "redis_error" }, 502); }
}
