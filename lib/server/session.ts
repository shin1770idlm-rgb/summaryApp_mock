import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { pipeline, redis } from "./redis";

/**
 * ログイン状態（Cookie）。本部（管理者）と、ログインした店舗のID・役割を、署名つきで持つ。
 * 署名の鍵は SESSION_SECRET（本番では必須・24文字以上。開発中だけ固定の鍵）。
 * - sid    : ログインごとのID。ログアウトすると Redis に「取り消し」として記録し、同じ Cookie は使えなくなる
 * - admin  : 本部。全店舗に「本部」として入れる。ak は管理者コードの照合用の値（コードを変えると本部のログインは無効になる）。an は担当者名（操作ログ用）
 * - stores : 店長としてログインした店舗 / staff : スタッフとしてログインした店舗（給与・時給は見られない）
 * - g      : 店舗ごとの「世代」。パスワードを変えると世代が上がり、それより前のログインは無効になる
 */
export type Sess = { sid?: string; admin?: number; ak?: string; an?: string; stores?: Record<string, number>; staff?: Record<string, number>; g?: Record<string, number> }; // 数値は有効期限（UNIX秒）
export type Role = "admin" | "manager" | "staff";
export const ROLE_LABEL: Record<Role, string> = { admin: "本部", manager: "店長", staff: "スタッフ" };
const COOKIE = "nh_session";
const P = "nikkei:v1:";
export const ADMIN_TTL = 8 * 3600;
export const STORE_TTL = 12 * 3600;

/** 署名の鍵。本番では SESSION_SECRET（24文字以上）が必要。開発中（next dev）だけ固定の鍵を使う */
export function secret(): string | null {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 24) return s;
  return process.env.NODE_ENV === "production" ? null : "dev-secret-for-local-development-only";
}
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const mac = (data: string, key: string) => createHmac("sha256", key).update(data).digest();
const now = () => Math.floor(Date.now() / 1000);
/** 管理者コードの照合用の値（コードそのものは Cookie に入れない） */
export const adminTag = () => createHmac("sha256", secret() ?? "").update("admin:" + (process.env.ACCESS_CODE ?? "")).digest("base64url").slice(0, 16);
const revKey = (sid: string) => P + "sess:rev:" + sid;
export const genKey = (id: string) => P + "gen:store:" + id;

/** Cookie の署名と期限だけを確かめる（取り消し・世代は見ない） */
function readCookie(req: Request): Sess {
  const key = secret();
  const raw = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!key || !raw) return {};
  const [body, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!body || !sig) return {};
  const good = mac(body, key), got = Buffer.from(sig, "base64url");
  if (good.length !== got.length || !timingSafeEqual(good, got)) return {};
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Sess;
    if (typeof s.sid !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(s.sid)) return {}; // 以前の形の Cookie は無効（ログインし直し）
    const out: Sess = { sid: s.sid, g: {} };
    if (s.admin && s.admin > now() && typeof s.ak === "string") { out.admin = s.admin; out.ak = s.ak; if (typeof s.an === "string") out.an = s.an.slice(0, 20); }
    Object.entries(s.stores || {}).forEach(([id, exp]) => { if (exp > now()) (out.stores ??= {})[id] = exp; });
    Object.entries(s.staff || {}).forEach(([id, exp]) => { if (exp > now()) (out.staff ??= {})[id] = exp; });
    Object.entries(s.g || {}).forEach(([id, n]) => { if (typeof n === "number") out.g![id] = n; });
    return out;
  } catch { return {}; }
}

/**
 * ログイン状態を読む。署名・期限に加えて、ログアウト（取り消し）、管理者コードの変更、店舗のパスワード変更（世代）も確かめる。
 * Redis が読めないときは、ログインしていないものとして扱う
 */
export async function readSession(req: Request): Promise<Sess> {
  const s = readCookie(req);
  if (!s.sid) return {};
  const ids = [...new Set([...Object.keys(s.stores || {}), ...Object.keys(s.staff || {})])];
  if (!s.admin && !ids.length) return { sid: s.sid, g: {} };
  let res: unknown[];
  try { res = await pipeline([["EXISTS", revKey(s.sid)], ...ids.map((id) => ["GET", genKey(id)])]); } catch { return {}; }
  if (Number(res[0])) return {};
  if (s.admin && s.ak !== adminTag()) { delete s.admin; delete s.ak; delete s.an; }
  ids.forEach((id, i) => {
    const gen = Number(res[i + 1]) || 0;
    if ((s.g?.[id] ?? 0) !== gen) { delete s.stores?.[id]; delete s.staff?.[id]; delete s.g?.[id]; }
  });
  return s;
}

/** これまでのログイン（sid）を取り消す。期限が切れるまで記録しておく */
export async function revoke(s: Sess): Promise<void> {
  if (!s.sid) return;
  await redis(["SET", revKey(s.sid), "1", "EX", Math.max(ADMIN_TTL, STORE_TTL)]);
}
/** 新しい sid を付ける（ログイン・ログアウト・パスワード変更のたびに付け替え、古い Cookie を使えなくする） */
export const renew = (s: Sess): Sess => ({ ...s, sid: randomBytes(18).toString("base64url") });
/** 店舗の世代を上げる（その店舗の、ほかの人のログインをすべて無効にする）。新しい世代を返す */
export async function bumpStore(id: string): Promise<number> { return Number(await redis(["INCR", genKey(id)])) || 0; }
export async function storeGen(id: string): Promise<number> { return Number(await redis(["GET", genKey(id)])) || 0; }

/** 新しい状態を、Set-Cookie の文字列にする（ログインが1つもなければ Cookie を消す） */
export function sessionCookie(s: Sess): string {
  const key = secret();
  if (!key) throw new Error("no secret");
  const body = b64(JSON.stringify(s));
  const exps = [s.admin ?? 0, ...Object.values(s.stores || {}), ...Object.values(s.staff || {})];
  const maxAge = Math.max(0, Math.max(...exps) - now());
  return `${COOKIE}=${maxAge ? body + "." + b64(mac(body, key)) : ""}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export const isAdmin = async (req: Request) => !!(await readSession(req)).admin;

/** この店舗での役割（ログインしていなければ null）。本部は全店舗で最も強い権限を持つ */
export async function storeRole(req: Request, id: string): Promise<Role | null> {
  const s = await readSession(req);
  if (s.admin) return "admin";
  if (s.stores?.[id]) return "manager";
  if (s.staff?.[id]) return "staff";
  return null;
}
export const hasStore = async (req: Request, id: string) => (await storeRole(req, id)) !== null;
/** 給与・設定を扱える役割（本部・店長） */
export const canManage = (r: Role | null) => r === "admin" || r === "manager";
