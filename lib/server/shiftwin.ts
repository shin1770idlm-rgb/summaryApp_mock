import { DEFAULT_WIN, EXT_MAX, PKEY_RE, WALL_RE, type ShiftWin, checkShiftWin } from "@/lib/shift";
import { pipeline, redis } from "./redis";
import { P, dataBase } from "./stores";

/** シフト希望の提出期間の設定（以前の全店舗共通の設定。店舗ごとの設定がない店舗は、これを使う） */
export const SHIFTWIN = P + "shiftwin";
/** 店舗ごとのシフト希望の提出期間の設定 */
export const shiftWinKey = (id: string) => dataBase(id) + "shiftwin";

/** シフト希望の提出期限の延長（ハッシュ。期間のキー → JSON { d: 延ばした日数の合計, at: 日時 }） */
export const shiftExtKey = (id: string) => dataBase(id) + "shiftext";

/** HGETALL の結果（配列・オブジェクトのどちらでも）を { x: 期間のキー → 日数, xc: 期間のキー → 締め切った日時 } にする。おかしい値は捨てる */
export function extFromRaw(raw: unknown): { x: Record<string, number>; xc: Record<string, string> } {
  const x: Record<string, number> = {}, xc: Record<string, string> = {};
  const put = (k: unknown, v: unknown) => {
    try {
      const o = JSON.parse(String(v)) as { d?: unknown; c?: unknown }, d = Number(o.d), key = String(k);
      if (!PKEY_RE.test(key) || !Number.isInteger(d) || d <= 0 || d > EXT_MAX) return;
      x[key] = d;
      if (typeof o.c === "string" && WALL_RE.test(o.c)) xc[key] = o.c;
    } catch { /* 捨てる */ }
  };
  if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) put(raw[i], raw[i + 1]);
  else if (raw && typeof raw === "object") Object.entries(raw as Record<string, unknown>).forEach(([k, v]) => put(k, v));
  return { x, xc };
}
const withExt = (w: ShiftWin, raw: unknown): ShiftWin => {
  const { x, xc } = extFromRaw(raw);
  return Object.keys(x).length ? { ...w, x, ...(Object.keys(xc).length ? { xc } : {}) } : w;
};

const parseWin = (raw: unknown): ShiftWin | null => {
  if (typeof raw !== "string" || !raw) return null;
  try { const r = checkShiftWin(JSON.parse(raw)); return r.ok ? r.value : null; } catch { return null; }
};

/** 店舗の設定を読む（店舗の設定 → 以前の共通の設定 → 初めの設定の順。読めない・おかしいときは次へ）。提出期限の延長（x）も付ける */
export async function readShiftWin(id: string): Promise<ShiftWin> {
  try {
    const [own, base, ext] = await pipeline([["GET", shiftWinKey(id)], ["GET", SHIFTWIN], ["HGETALL", shiftExtKey(id)]]);
    return withExt(parseWin(own) ?? parseWin(base) ?? DEFAULT_WIN, ext);
  } catch { return DEFAULT_WIN; }
}

/** 複数の店舗の設定をまとめて読む */
export async function readShiftWins(ids: string[]): Promise<Record<string, ShiftWin>> {
  const out: Record<string, ShiftWin> = {};
  try {
    const res = await pipeline([["GET", SHIFTWIN], ...ids.flatMap((id) => [["GET", shiftWinKey(id)], ["HGETALL", shiftExtKey(id)]])]);
    const base = parseWin(res[0]) ?? DEFAULT_WIN;
    ids.forEach((id, i) => (out[id] = withExt(parseWin(res[1 + i * 2]) ?? base, res[2 + i * 2])));
  } catch { ids.forEach((id) => (out[id] = DEFAULT_WIN)); }
  return out;
}

/** 店舗の設定を保存する（提出期限の延長 x は別に保存しているので、ここには入れない） */
export const writeShiftWin = (id: string, w: ShiftWin) => { const { x: _x, xc: _c, ...rest } = w; void _x; void _c; return redis(["SET", shiftWinKey(id), JSON.stringify(rest)]); };

/**
 * 提出期限の延長を書く（d＝延ばした日数の合計。0 なら延長を取り消す。c＝途中で締め切った日時。空なら締め切っていない）。
 * 画面で見ていた状態（日数 base・締め切り baseC）といまの状態が違えば書かずに false（ほかの人が先に変えた）
 */
const EXT_LUA = `local cur = redis.call('HGET', KEYS[1], ARGV[1])
local n, c = 0, ''
if cur then local ok, v = pcall(cjson.decode, cur); if ok and type(v) == 'table' then n = tonumber(v.d) or 0; if type(v.c) == 'string' then c = v.c end end end
if n ~= tonumber(ARGV[2]) or c ~= ARGV[3] then return -1 end
if tonumber(ARGV[4]) == 0 then redis.call('HDEL', KEYS[1], ARGV[1]) else redis.call('HSET', KEYS[1], ARGV[1], ARGV[5]) end
for i = 6, #ARGV do redis.call('HDEL', KEYS[1], ARGV[i]) end
return 1`;
export async function writeShiftExt(id: string, key: string, base: { d: number; c: string }, d: number, c = "", stale: string[] = []): Promise<boolean> {
  const r = await redis(["EVAL", EXT_LUA, 1, shiftExtKey(id), key, base.d, base.c, d, JSON.stringify({ d, at: new Date().toISOString(), ...(c ? { c } : {}) }), ...stale]);
  return Number(r) === 1;
}
