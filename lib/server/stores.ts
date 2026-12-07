import { verifyPassword } from "./password";
import { pipeline, redis } from "./redis";

export const P = "nikkei:v1:";
/** pass: 店長用パスワード、staffPass: スタッフ用パスワード（未設定ならスタッフはログインできない） */
export type StoreRec = { id: string; name: string; pass: string; staffPass?: string; createdAt: number };
export type StorePublic = { id: string; name: string; createdAt: number; hasStaff: boolean };

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;          // 店舗ID（URLにも使う）
export const storeKey = (id: string) => `${P}store:${id}`;
export const dataBase = (id: string) => `${P}s:${id}:`;             // 店舗ごとの日計表データの接頭辞

export const toPublic = (r: StoreRec): StorePublic => ({ id: r.id, name: r.name, createdAt: r.createdAt, hasStaff: !!r.staffPass });

export async function getStore(id: string): Promise<StoreRec | null> {
  const r = (await redis(["GET", storeKey(id)])) as string | null;
  return r ? (JSON.parse(r) as StoreRec) : null;
}

export async function listStores(): Promise<StorePublic[]> {
  const ids = (await redis(["SMEMBERS", P + "stores"])) as string[];
  if (!ids.length) return [];
  const res = await pipeline(ids.map((id) => ["GET", storeKey(id)]));
  return res.filter(Boolean).map((r) => toPublic(JSON.parse(r as string) as StoreRec)).sort((a, b) => a.createdAt - b.createdAt);
}

/** 同じIDがなければ作る（NX）。作れたら true */
export async function createStore(rec: StoreRec): Promise<boolean> {
  const ok = await redis(["SET", storeKey(rec.id), JSON.stringify(rec), "NX"]);
  if (ok !== "OK") return false;
  await redis(["SADD", P + "stores", rec.id]);
  return true;
}

/** 店舗の記録を書き換える（店舗名・パスワード）。店舗がなければ false */
export async function updateStore(id: string, patch: Partial<Pick<StoreRec, "name" | "pass" | "staffPass">>): Promise<boolean> {
  const cur = await getStore(id);
  if (!cur) return false;
  const next: StoreRec = { ...cur, ...patch };
  if (patch.staffPass === "") delete next.staffPass; // 空はスタッフログインの停止
  await redis(["SET", storeKey(id), JSON.stringify(next), "XX"]);
  return true;
}

/** 店舗と、その店舗のデータ（日計表・シフト・棚卸・シフト希望）をすべて消す */
export async function deleteStore(id: string) {
  const base = dataBase(id);
  const months = (await redis(["SMEMBERS", base + "months"])) as string[];
  const units = ["settings", ...months.map((m) => "month:" + m)];
  const reqKeys = (await redis(["SMEMBERS", base + "reqkeys"])) as string[]; // シフト希望
  const cmds: (string | number)[][] = [["DEL", storeKey(id)], ["SREM", P + "stores", id], ["DEL", base + "months"], ["DEL", base + "reqkeys"]];
  reqKeys.forEach((k) => cmds.push(["DEL", base + "req:" + k]));
  units.forEach((u) => { cmds.push(["DEL", base + "d:" + u]); cmds.push(["DEL", base + "r:" + u]); });
  await pipeline(cmds);
}

/** スタッフに見せない設定（給与・時給、詳細表示の簡易パスワード）を取り除く */
export function stripForStaff(settings: unknown): unknown {
  if (!settings || typeof settings !== "object") return settings;
  const s = { ...(settings as Record<string, unknown>) };
  const clean = (L: unknown) => (Array.isArray(L) ? L.map((p) => { const { sal: _s, w: _w, ...rest } = p as Record<string, unknown>; return rest; }) : L);
  s.staffs = clean(s.staffs);
  s.parts = clean(s.parts);
  delete s.pw;
  return s;
}

/** 新しいパスワードが、もう一方の役割のパスワードと同じなら true（同じだと役割を区別できない） */
export function clashes(rec: StoreRec, kind: "manager" | "staff", pw: string): boolean {
  if (!pw) return false;
  return kind === "staff" ? verifyPassword(pw, rec.pass) : !!rec.staffPass && verifyPassword(pw, rec.staffPass);
}
