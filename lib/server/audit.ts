import { pipeline, redis } from "./redis";
import { clientIp } from "./ratelimit";
import { Sess } from "./session";

/**
 * 操作ログ：だれが・いつ・何を見たか／変えたか を Redis に残す（新しい順に最大 5000 件）。
 * 本部は「担当者名」（本部ログインのときに入力）、店舗は役割と店舗IDで記録する。接続元はハッシュにした値
 */
const LOG = "nikkei:v1:audit";
export type AuditEntry = { at: string; who: string; action: string; detail?: string; ip: string };
export const actorOf = (s: Sess, id?: string) =>
  s.admin ? `本部（${s.an || "担当者名なし"}）` : id && s.stores?.[id] ? `店長（${id}）` : id && s.staff?.[id] ? `スタッフ（${id}）` : "未ログイン";

/** 1件記録する。記録できなくても、元の処理は止めない */
export async function audit(req: Request, who: string, action: string, detail?: string): Promise<void> {
  const e: AuditEntry = { at: new Date().toISOString(), who, action, ...(detail ? { detail: detail.slice(0, 300) } : {}), ip: clientIp(req).slice(0, 10) };
  try { await pipeline([["LPUSH", LOG, JSON.stringify(e)], ["LTRIM", LOG, 0, 4999]]); } catch { /* 記録できなくても続ける */ }
}
export async function readAudit(n = 500): Promise<AuditEntry[]> {
  const raw = (await redis(["LRANGE", LOG, 0, n - 1])) as string[] | null;
  return (raw ?? []).flatMap((x) => { try { return [JSON.parse(x) as AuditEntry]; } catch { return []; } });
}
/** ログイン中の人として記録する（店舗の操作なら店舗IDを渡す） */
export async function auditReq(req: Request, action: string, detail?: string, storeId?: string): Promise<void> {
  const { readSession } = await import("./session");
  await audit(req, actorOf(await readSession(req), storeId), action, detail);
}

/**
 * 閲覧の記録（売上・利益などを見た画面）。同じ人が同じ画面を30分以内に何度開いても1回だけ記録する（ログがあふれないように）
 */
export async function auditView(req: Request, what: string, detail?: string, storeId?: string): Promise<void> {
  try {
    const { readSession } = await import("./session");
    const s = await readSession(req);
    const who = s.sid ?? clientIp(req);
    const [ok] = await pipeline([["SET", `nikkei:v1:auditview:${who}:${what}:${detail ?? ""}`.slice(0, 200), "1", "NX", "EX", 1800]]);
    if (ok === "OK") await audit(req, actorOf(s, storeId), "閲覧：" + what, detail);
  } catch { /* 記録できなくても続ける */ }
}
