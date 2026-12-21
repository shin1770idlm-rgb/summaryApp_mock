import { createHmac } from "crypto";
import { pipeline } from "./redis";
import { P } from "./stores";

/**
 * ログインなどの失敗回数の制限（総当たり対策）。
 * 失敗を数えるキーごとに「WINDOW 秒の間に max 回まで」とし、超えたら WINDOW 秒の間は受け付けない。
 * 回数は Redis に、期限付きで保存する（IP アドレスはそのまま保存せず、ハッシュにする）
 */
export const WINDOW = 15 * 60;
export type Limit = { key: string; max: number };
const K = (k: string) => P + "rl:" + k;

/**
 * 接続元の IP アドレス（ハッシュにして使う）。
 * 利用者が自由に書ける x-forwarded-for の先頭は信用しない。Vercel が付ける x-vercel-forwarded-for → x-real-ip →
 * x-forwarded-for の最後（いちばん近いプロキシが付けた値）の順に使う
 */
export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  const last = xf ? xf.split(",").map((x) => x.trim()).filter(Boolean).pop() : "";
  const ip = (req.headers.get("x-vercel-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || last || "").trim() || "unknown";
  // 鍵付きのハッシュ（HMAC）にする：鍵を知らないと、操作ログに残る値から IP アドレスを総当たりで割り出せない
  const key = process.env.SESSION_SECRET || process.env.ACCESS_CODE || "nikkei";
  return createHmac("sha256", "ip:" + key).update(ip).digest("hex").slice(0, 24);
}

/** いま止めているなら、あと何秒か（止めていなければ 0） */
export async function lockedFor(limits: Limit[]): Promise<number> {
  const res = await pipeline(limits.flatMap((l) => [["GET", K(l.key)], ["TTL", K(l.key)]]));
  let wait = 0;
  limits.forEach((l, i) => { const n = Number(res[i * 2]) || 0, ttl = Number(res[i * 2 + 1]); if (n >= l.max) wait = Math.max(wait, ttl > 0 ? ttl : WINDOW); });
  return wait;
}
/** 失敗を1回数える（最初の失敗から WINDOW 秒で数え直し） */
export async function recordFail(limits: Limit[]): Promise<void> {
  await pipeline(limits.flatMap((l) => [["SET", K(l.key), 0, "EX", WINDOW, "NX"], ["INCR", K(l.key)]]));
}
/** 成功したら、その人の失敗回数を消す */
export async function clearFails(keys: string[]): Promise<void> {
  if (keys.length) await pipeline(keys.map((k) => ["DEL", K(k)]));
}
/** 失敗回数（期限内） */
export async function failCount(key: string): Promise<number> {
  const [n] = await pipeline([["GET", K(key)]]);
  return Number(n) || 0;
}
/**
 * 全体の失敗が多いときは、止めずに遅らせる（ほかの人がわざと失敗を重ねても、正しい人がログインできなくならないように）。
 * from 回を超えたら、1回ごとに 1 秒ずつ（最大 maxSec 秒）待ってから受け付ける
 */
export async function slowDown(key: string, from: number, maxSec = 5): Promise<void> {
  const n = await failCount(key).catch(() => 0);
  if (n <= from) return;
  await new Promise((r) => setTimeout(r, Math.min(maxSec, n - from) * 1000));
}
/** 止めているときの返事（429） */
export const lockedMsg = (sec: number) => ({ error: "locked", retryAfter: sec, message: `失敗が続いたため、しばらく受け付けません。約${Math.ceil(sec / 60)}分後にもう一度お試しください。` });
