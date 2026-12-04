import { createHash, timingSafeEqual } from "crypto";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { ADMIN_TTL, readSession, sessionCookie } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 全体管理画面のログイン。管理者コード（環境変数 ACCESS_CODE）を確認する */
export async function POST(req: Request) {
  const e = configError();
  if (e) return e;
  const b = await readJson(req);
  const code = process.env.ACCESS_CODE;
  const got = typeof b?.code === "string" ? b.code : "";
  const same = (a: string, c: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(c).digest());
  if (code ? !same(got, code) : process.env.NODE_ENV === "production") return json({ error: "invalid" }, 401);
  const s = readSession(req);
  s.admin = Math.floor(Date.now() / 1000) + ADMIN_TTL;
  return json({ ok: true }, 200, [sessionCookie(s)]);
}
