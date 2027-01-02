import { normCompany } from "@/lib/fiscal";
import { verifyPassword } from "./password";
import { pipeline, redis } from "./redis";

export const P = "nikkei:v1:";
/** pass: 店長用パスワード、staffPass: スタッフ用パスワード（未設定ならスタッフはログインできない） */
/** type: 店舗の区分（direct＝直営店／fc＝フランチャイズ。未設定は undefined） */
export type StoreType = "direct" | "fc";
export const STORE_TYPES: StoreType[] = ["direct", "fc"];
/** hidden: 本部の店舗一覧で非表示にした店舗（データはそのまま残す。「非表示店舗を表示」で見られ、表示に戻せる） */
/** company: 運営会社（未設定は undefined）、fiscalEnd: 決算月 1〜12（未設定は undefined＝3月決算として扱う） */
export type StoreRec = { id: string; name: string; pass: string; staffPass?: string; createdAt: number; type?: StoreType; hidden?: boolean; company?: string; fiscalEnd?: number };
export type StorePublic = { id: string; name: string; createdAt: number; hasStaff: boolean; type: StoreType | ""; hidden: boolean; company: string; fiscalEnd: number | null };

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;          // 店舗ID（URLにも使う）
export const storeKey = (id: string) => `${P}store:${id}`;
export const dataBase = (id: string) => `${P}s:${id}:`;             // 店舗ごとの日計表データの接頭辞

export const toPublic = (r: StoreRec): StorePublic => ({ id: r.id, name: r.name, createdAt: r.createdAt, hasStaff: !!r.staffPass, type: r.type ?? "", hidden: !!r.hidden, company: normCompany(r.company), fiscalEnd: r.fiscalEnd ?? null });
/** 区分の値を確かめる（direct・fc。それ以外は null） */
export const parseStoreType = (v: unknown): StoreType | null => (v === "direct" || v === "fc" ? v : null);

export async function getStore(id: string): Promise<StoreRec | null> {
  const r = (await redis(["GET", storeKey(id)])) as string | null;
  return r ? (JSON.parse(r) as StoreRec) : null;
}

/** 店舗の一覧を1回の通信で読む（店舗IDの集合と、各店舗の記録をまとめて） */
const LIST_LUA = `
local ids = redis.call('SMEMBERS', KEYS[1])
local out = {}
for i, id in ipairs(ids) do out[i] = redis.call('GET', ARGV[1] .. id) or false end
return out
`;
/**
 * 店舗の一覧は、同じサーバーの中で短い間（数秒）だけ覚えておく（1回の画面の読み込みで何度も読むことがあるため）。
 * 店舗を追加・変更・削除したときは、すぐに捨てる
 */
const LIST_TTL = 5000;
let listCache: { at: number; p: Promise<StorePublic[]> } | null = null;
export const clearStoreCache = () => { listCache = null; };
async function loadStores(): Promise<StorePublic[]> {
  const res = (await redis(["EVAL", LIST_LUA, 1, P + "stores", P + "store:"])) as (string | null)[] | null;
  return (res ?? []).filter(Boolean).map((r) => toPublic(JSON.parse(r as string) as StoreRec)).sort((a, b) => a.createdAt - b.createdAt);
}
export async function listStores(): Promise<StorePublic[]> {
  const now = Date.now();
  if (!listCache || now - listCache.at > LIST_TTL) {
    const p = loadStores();
    listCache = { at: now, p };
    p.catch(() => { if (listCache?.p === p) listCache = null; }); // 失敗した結果は覚えない
  }
  return listCache.p;
}

/** 同じIDがなければ作る（NX）。作れたら true */
export async function createStore(rec: StoreRec): Promise<boolean> {
  const ok = await redis(["SET", storeKey(rec.id), JSON.stringify(rec), "NX"]);
  if (ok !== "OK") return false;
  await redis(["SADD", P + "stores", rec.id]);
  clearStoreCache();
  return true;
}

export type StorePatch = Partial<Pick<StoreRec, "name" | "pass" | "staffPass" | "type" | "hidden" | "company" | "fiscalEnd">>;
/** 店舗の記録を書き換える（店舗名・パスワード・区分・非表示・運営会社・決算月）。店舗がなければ false */
export async function updateStore(id: string, patch: StorePatch): Promise<boolean> {
  const cur = await getStore(id);
  if (!cur) return false;
  const next: StoreRec = { ...cur, ...patch };
  if (patch.staffPass === "") delete next.staffPass; // 空はスタッフログインの停止
  if (patch.hidden === false) delete next.hidden;    // 表示に戻す
  if (patch.company === "") delete next.company;     // 運営会社を未設定に戻す
  await redis(["SET", storeKey(id), JSON.stringify(next), "XX"]);
  clearStoreCache();
  return true;
}

/**
 * 店舗と、その店舗のデータ（日計表・シフト・棚卸・シフト希望・パスワード管理）をすべて消す。
 * いまは画面からもAPIからも使わない（店舗は削除せず「非表示」にする）。保守のために残している
 */
export async function deleteStore(id: string) {
  const base = dataBase(id);
  const months = (await redis(["SMEMBERS", base + "months"])) as string[];
  const units = ["settings", ...months.map((m) => "month:" + m)];
  const reqKeys = (await redis(["SMEMBERS", base + "reqkeys"])) as string[]; // シフト希望
  const cmds: (string | number)[][] = [["DEL", storeKey(id)], ["SREM", P + "stores", id], ["DEL", base + "months"], ["DEL", base + "reqkeys"], ["DEL", base + "vault"], ["DEL", base + "vault:seq"], ["DEL", base + "shiftwin"], ["DEL", base + "shiftext"], ["HDEL", P + "hq:storecred", id]]; // パスワード管理・ログイン情報の控えも消す
  reqKeys.forEach((k) => cmds.push(["DEL", base + "req:" + k]));
  units.forEach((u) => { cmds.push(["DEL", base + "d:" + u]); cmds.push(["DEL", base + "r:" + u]); });
  await pipeline(cmds);
  clearStoreCache();
}

/** スタッフに見せない設定（給与・時給、詳細表示の簡易パスワード）を取り除く */
export function stripForStaff(settings: unknown): unknown {
  if (!settings || typeof settings !== "object") return settings;
  const s = { ...(settings as Record<string, unknown>) };
  const clean = (L: unknown) => (Array.isArray(L) ? L.map((p) => { const { sal: _s, alw: _a, alwM: _m, w: _w, wh: _h, ...rest } = p as Record<string, unknown>; return rest; }) : L);
  s.staffs = clean(s.staffs);
  s.parts = clean(s.parts);
  delete s.pw;
  delete s.exec; // 役員報酬はスタッフに渡さない
  return s;
}

/** 新しいパスワードが、もう一方の役割のパスワードと同じなら true（同じだと役割を区別できない） */
export function clashes(rec: StoreRec, kind: "manager" | "staff", pw: string): boolean {
  if (!pw) return false;
  return kind === "staff" ? verifyPassword(pw, rec.pass) : !!rec.staffPass && verifyPassword(pw, rec.staffPass);
}
