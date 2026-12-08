import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

/**
 * 個人情報（社員の氏名・住所・生年月日・給与など）を、Redis に暗号化して保存するための仕組み（AES-256-GCM）。
 * 鍵は環境変数 DATA_KEY（本番では必須。32文字以上の推測されにくい文字列）。開発中だけ固定の鍵を使う。
 * DATA_KEY を変えると、それまでに保存したデータは読めなくなるので注意
 */
const PREFIX = "enc:v1:";
function key(): Buffer | null {
  const k = process.env.DATA_KEY;
  if (k && k.length >= 32) return createHash("sha256").update("nikkei-data:" + k).digest();
  return process.env.NODE_ENV === "production" ? null : createHash("sha256").update("nikkei-data:dev-only").digest();
}
export const dataKeyReady = () => key() !== null;

export function encrypt(text: string): string {
  const k = key();
  if (!k) throw new Error("DATA_KEY is not set");
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
/** 暗号化した文字列を戻す。以前の形（暗号化していない JSON）はそのまま返す */
export function decrypt(v: string): string {
  if (!v.startsWith(PREFIX)) return v;
  const k = key();
  if (!k) throw new Error("DATA_KEY is not set");
  const raw = Buffer.from(v.slice(PREFIX.length), "base64");
  const d = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}
export const isEncrypted = (v: string) => v.startsWith(PREFIX);
