/**
 * パスワード管理（店舗ごと・店長と本部だけ）：サービス名・ID・パスワード・URL・登録メールアドレス・登録電話番号・備考。
 * 画面とサーバーで共通の定義と入力の確認。保存は暗号化して行う（lib/server/vault.ts）
 */
import { normPhone, phoneOk } from "./vendors";

export type VaultEntry = { id: string; service: string; loginId: string; password: string; url: string; email: string; phone: string; note: string; createdAt: number; updatedAt: number };
/** 一覧で返す形（パスワードは含めない。表示・コピーのときだけ1件ずつ取り出す） */
export type VaultPublic = Omit<VaultEntry, "password"> & { hasPw: boolean };
export type VaultInput = Omit<VaultEntry, "id" | "createdAt" | "updatedAt">;
export const VAULT_MAX = 200;
export const VAULT_LIMITS = { service: 60, loginId: 120, password: 200, url: 500, email: 120, phone: 30, note: 1000 } as const;
/** ロック解除の有効時間（秒） */
export const UNLOCK_TTL = 10 * 60;
/** 表示したパスワードを隠すまでの時間（ミリ秒） */
export const REVEAL_MS = 30_000;

export const toPublic = (e: VaultEntry): VaultPublic => { const { password, ...rest } = e; return { ...rest, hasPw: !!password }; };

/** リンクにしてよいURL（http・https だけ。javascript: などは使わせない） */
export function safeUrl(s: string): string | null {
  if (!s) return null;
  try { const u = new URL(s); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; }
}
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']+\.[^\s@<>"']{2,}$/;

/**
 * 入力を確かめて整える。keepPw：編集で password を送らなかったとき（今のパスワードのまま）
 * 文字列以外・長すぎる値・制御文字は受け付けない
 */
export function checkEntry(b: Record<string, unknown> | null, opt: { keepPw?: boolean } = {}): { ok: true; value: Partial<VaultInput> & Omit<VaultInput, "password"> } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const str = (k: keyof typeof VAULT_LIMITS, multiline = false) => {
    const raw = b?.[k];
    if (raw !== undefined && raw !== null && typeof raw !== "string") { e[k] = "文字で入力してください。"; return ""; }
    let v = typeof raw === "string" ? raw : "";
    v = multiline ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ") : v.replace(/[\u0000-\u001f\u007f]/g, " ");
    if (k !== "password") v = v.trim();
    if (v.length > VAULT_LIMITS[k]) e[k] = `${VAULT_LIMITS[k]}文字までにしてください。`;
    return v;
  };
  const service = str("service"), loginId = str("loginId"), url = str("url"), email = str("email"), note = str("note", true), phone = normPhone(str("phone"));
  const pwGiven = b?.password !== undefined && !opt.keepPw;
  const password = pwGiven ? str("password") : undefined;
  if (!service) e.service = "サービス名を入力してください。";
  if (url && !safeUrl(url)) e.url = "URLは https:// または http:// から始まる形で入力してください。";
  if (email && !EMAIL.test(email)) e.email = "メールアドレスの形が正しくありません。";
  if (!e.phone && !phoneOk(phone)) e.phone = "電話番号は数字・ハイフン・＋・かっこで入力してください（数字4〜15桁）。";
  if (Object.keys(e).length) return { ok: false, errors: e };
  return { ok: true, value: { service, loginId, url, email, phone, note, ...(password !== undefined ? { password } : {}) } };
}

/** 強いパスワードを作る（ブラウザの暗号用の乱数。紛らわしい文字 0 O 1 l I は使わない） */
export function genPassword(len = 20): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!#$%&*+-=?@_"];
  const all = sets.join("");
  const rnd = (n: number) => { const a = new Uint32Array(1); const lim = Math.floor(0x100000000 / n) * n; do { crypto.getRandomValues(a); } while (a[0] >= lim); return a[0] % n; };
  const out = sets.map((s) => s[rnd(s.length)]); // それぞれの種類を1文字以上
  while (out.length < len) out.push(all[rnd(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join("");
}
