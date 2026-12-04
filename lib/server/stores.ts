import { pipeline, redis } from "./redis";

export const P = "nikkei:v1:";
export type StoreRec = { id: string; name: string; pass: string; createdAt: number };
export type StorePublic = Omit<StoreRec, "pass">;

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;          // 店舗ID（URLにも使う）
export const storeKey = (id: string) => `${P}store:${id}`;
export const dataBase = (id: string) => `${P}s:${id}:`;             // 店舗ごとの日計表データの接頭辞

export async function getStore(id: string): Promise<StoreRec | null> {
  const r = (await redis(["GET", storeKey(id)])) as string | null;
  return r ? (JSON.parse(r) as StoreRec) : null;
}

export async function listStores(): Promise<StorePublic[]> {
  const ids = (await redis(["SMEMBERS", P + "stores"])) as string[];
  if (!ids.length) return [];
  const res = await pipeline(ids.map((id) => ["GET", storeKey(id)]));
  return res.filter(Boolean).map((r) => { const { pass: _p, ...s } = JSON.parse(r as string) as StoreRec; return s; }).sort((a, b) => a.createdAt - b.createdAt);
}

/** 同じIDがなければ作る（NX）。作れたら true */
export async function createStore(rec: StoreRec): Promise<boolean> {
  const ok = await redis(["SET", storeKey(rec.id), JSON.stringify(rec), "NX"]);
  if (ok !== "OK") return false;
  await redis(["SADD", P + "stores", rec.id]);
  return true;
}

/** 店舗と、その店舗の日計表データをすべて消す */
export async function deleteStore(id: string) {
  const base = dataBase(id);
  const months = (await redis(["SMEMBERS", base + "months"])) as string[];
  const units = ["settings", ...months.map((m) => "month:" + m)];
  const cmds: (string | number)[][] = [["DEL", storeKey(id)], ["SREM", P + "stores", id], ["DEL", base + "months"]];
  units.forEach((u) => { cmds.push(["DEL", base + "d:" + u]); cmds.push(["DEL", base + "r:" + u]); });
  await pipeline(cmds);
}
