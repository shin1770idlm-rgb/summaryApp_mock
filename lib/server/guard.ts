import { redisConfigured } from "./redis";
import { json } from "./http";
import { secret } from "./session";
import { dataKeyReady } from "./crypto";

/**
 * サーバーの設定が足りないときの返事（足りていれば null）。本番では次の環境変数が必要：
 * - ACCESS_CODE（管理者コード・12文字以上）
 * - SESSION_SECRET（ログインの署名の鍵・32文字以上）
 * - DATA_KEY（個人情報の暗号化の鍵・32文字以上）
 */
export function configError(): Response | null {
  if (!redisConfigured()) return json({ error: "not_configured" }, 503);
  if (process.env.NODE_ENV === "production") {
    const code = process.env.ACCESS_CODE;
    if (!code) return json({ error: "no_access_code" }, 503);
    if (code.length < 12) return json({ error: "weak_access_code" }, 503);
  }
  if (!secret()) return json({ error: "no_secret" }, 503);
  if (!dataKeyReady()) return json({ error: "no_data_key" }, 503);
  return null;
}
