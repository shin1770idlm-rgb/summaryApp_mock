import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { secret } from "./session";

/**
 * 個人情報（社員の氏名・住所・生年月日・給与など）を、Redis に暗号化して保存するための仕組み（AES-256-GCM）。
 * 鍵：環境変数 DATA_KEY（32文字以上）があればそれを使う。なければ SESSION_SECRET から作る（開発中は固定の鍵）。
 * - DATA_KEY を後から設定しても、SESSION_SECRET から作った鍵で保存したデータは読め、読んだときに新しい鍵で保存し直す
 * - DATA_KEY を設定していない間に SESSION_SECRET を変えると、それまでの社員データは読めなくなるので注意
 */
const PREFIX = "enc:v1:";
const derive = (s: string) => createHash("sha256").update("nikkei-data:" + s).digest();
/** 使える鍵（先頭が今の鍵。後ろは、以前の鍵で保存したデータを読むための予備） */
function keys(): Buffer[] {
  const out: Buffer[] = [];
  const dk = process.env.DATA_KEY;
  if (dk && dk.length >= 32) out.push(derive(dk));
  const ss = secret();
  if (ss) out.push(derive("session:" + ss));
  if (process.env.NODE_ENV !== "production") out.push(derive("dev-only"));
  return out;
}
export const dataKeyReady = () => keys().length > 0;
/** 環境変数 DATA_KEY（32文字以上）で暗号化しているか（false なら SESSION_SECRET から作った鍵） */
export const dataKeyFromEnv = () => !!process.env.DATA_KEY && process.env.DATA_KEY.length >= 32;

export function encrypt(text: string): string {
  const k = keys()[0];
  if (!k) throw new Error("no data key");
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
function open(v: string): { text: string; current: boolean } {
  if (!v.startsWith(PREFIX)) return { text: v, current: false }; // 以前の形（暗号化していない JSON）
  const raw = Buffer.from(v.slice(PREFIX.length), "base64");
  const ks = keys();
  for (let i = 0; i < ks.length; i++) {
    try {
      const d = createDecipheriv("aes-256-gcm", ks[i], raw.subarray(0, 12));
      d.setAuthTag(raw.subarray(12, 28));
      return { text: Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"), current: i === 0 };
    } catch { /* 次の鍵を試す */ }
  }
  throw new Error("cannot decrypt (DATA_KEY / SESSION_SECRET changed?)");
}
/** 暗号化した文字列を戻す。以前の形（暗号化していない JSON）はそのまま返す */
export const decrypt = (v: string) => open(v).text;
/** 今の鍵で暗号化し直したほうがよいか（暗号化していない・以前の鍵で暗号化している） */
export const needsReencrypt = (v: string) => { try { return !open(v).current; } catch { return false; } };
export const isEncrypted = (v: string) => v.startsWith(PREFIX);
