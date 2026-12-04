import { createHmac, timingSafeEqual } from "crypto";

/**
 * ログイン状態（Cookie）。管理者と、ログインした店舗のIDを、署名つきで持つ。
 * 署名の鍵は SESSION_SECRET（未設定なら ACCESS_CODE）。
 */
export type Sess = { admin?: number; stores?: Record<string, number> }; // 値は有効期限（UNIX秒）
const COOKIE = "nh_session";
export const ADMIN_TTL = 8 * 3600;
export const STORE_TTL = 12 * 3600;

export function secret(): string | null {
  return process.env.SESSION_SECRET || process.env.ACCESS_CODE || (process.env.NODE_ENV === "production" ? null : "dev-secret");
}
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const mac = (data: string, key: string) => createHmac("sha256", key).update(data).digest();
const now = () => Math.floor(Date.now() / 1000);

export function readSession(req: Request): Sess {
  const key = secret();
  const raw = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!key || !raw) return {};
  const [body, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!body || !sig) return {};
  const good = mac(body, key), got = Buffer.from(sig, "base64url");
  if (good.length !== got.length || !timingSafeEqual(good, got)) return {};
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Sess;
    const out: Sess = {};
    if (s.admin && s.admin > now()) out.admin = s.admin;
    Object.entries(s.stores || {}).forEach(([id, exp]) => { if (exp > now()) (out.stores ??= {})[id] = exp; });
    return out;
  } catch { return {}; }
}

/** 新しい状態を、Set-Cookie の文字列にする */
export function sessionCookie(s: Sess): string {
  const key = secret();
  if (!key) throw new Error("no secret");
  const body = b64(JSON.stringify(s));
  const exps = [s.admin ?? 0, ...Object.values(s.stores || {})];
  const maxAge = Math.max(0, Math.max(...exps) - now());
  return `${COOKIE}=${body}.${b64(mac(body, key))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export const isAdmin = (req: Request) => !!readSession(req).admin;
export const hasStore = (req: Request, id: string) => !!readSession(req).stores?.[id];
