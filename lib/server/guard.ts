import { redisConfigured } from "./redis";
import { json } from "./http";
import { secret } from "./session";

/** サーバーの設定が足りないときの返事（足りていれば null） */
export function configError(): Response | null {
  if (!redisConfigured()) return json({ error: "not_configured" }, 503);
  if (process.env.NODE_ENV === "production" && !process.env.ACCESS_CODE) return json({ error: "no_access_code" }, 503);
  if (!secret()) return json({ error: "no_secret" }, 503);
  return null;
}
