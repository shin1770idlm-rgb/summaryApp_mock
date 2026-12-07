import { createHmac, timingSafeEqual } from "crypto";

/**
 * ログイン状態（Cookie）。本部（管理者）と、ログインした店舗のID・役割を、署名つきで持つ。
 * 署名の鍵は SESSION_SECRET（未設定なら ACCESS_CODE）。
 * - admin  : 本部。全店舗に「本部」として入れる
 * - stores : 店長としてログインした店舗
 * - staff  : スタッフとしてログインした店舗（給与・時給は見られない）
 */
export type Sess = { admin?: number; stores?: Record<string, number>; staff?: Record<string, number> }; // 値は有効期限（UNIX秒）
export type Role = "admin" | "manager" | "staff";
export const ROLE_LABEL: Record<Role, string> = { admin: "本部", manager: "店長", staff: "スタッフ" };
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
    Object.entries(s.staff || {}).forEach(([id, exp]) => { if (exp > now()) (out.staff ??= {})[id] = exp; });
    return out;
  } catch { return {}; }
}

/** 新しい状態を、Set-Cookie の文字列にする */
export function sessionCookie(s: Sess): string {
  const key = secret();
  if (!key) throw new Error("no secret");
  const body = b64(JSON.stringify(s));
  const exps = [s.admin ?? 0, ...Object.values(s.stores || {}), ...Object.values(s.staff || {})];
  const maxAge = Math.max(0, Math.max(...exps) - now());
  return `${COOKIE}=${body}.${b64(mac(body, key))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export const isAdmin = (req: Request) => !!readSession(req).admin;

/** この店舗での役割（ログインしていなければ null）。本部は全店舗で最も強い権限を持つ */
export function storeRole(req: Request, id: string): Role | null {
  const s = readSession(req);
  if (s.admin) return "admin";
  if (s.stores?.[id]) return "manager";
  if (s.staff?.[id]) return "staff";
  return null;
}
export const hasStore = (req: Request, id: string) => storeRole(req, id) !== null;
/** 給与・設定を扱える役割（本部・店長） */
export const canManage = (r: Role | null) => r === "admin" || r === "manager";
