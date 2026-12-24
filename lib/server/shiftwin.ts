import { DEFAULT_WIN, type ShiftWin, checkShiftWin } from "@/lib/shift";
import { pipeline, redis } from "./redis";
import { P, dataBase } from "./stores";

/** シフト希望の提出期間の設定（以前の全店舗共通の設定。店舗ごとの設定がない店舗は、これを使う） */
export const SHIFTWIN = P + "shiftwin";
/** 店舗ごとのシフト希望の提出期間の設定 */
export const shiftWinKey = (id: string) => dataBase(id) + "shiftwin";

const parseWin = (raw: unknown): ShiftWin | null => {
  if (typeof raw !== "string" || !raw) return null;
  try { const r = checkShiftWin(JSON.parse(raw)); return r.ok ? r.value : null; } catch { return null; }
};

/** 店舗の設定を読む（店舗の設定 → 以前の共通の設定 → 初めの設定の順。読めない・おかしいときは次へ） */
export async function readShiftWin(id: string): Promise<ShiftWin> {
  try {
    const [own, base] = await pipeline([["GET", shiftWinKey(id)], ["GET", SHIFTWIN]]);
    return parseWin(own) ?? parseWin(base) ?? DEFAULT_WIN;
  } catch { return DEFAULT_WIN; }
}

/** 複数の店舗の設定をまとめて読む */
export async function readShiftWins(ids: string[]): Promise<Record<string, ShiftWin>> {
  const out: Record<string, ShiftWin> = {};
  try {
    const res = await pipeline([["GET", SHIFTWIN], ...ids.map((id) => ["GET", shiftWinKey(id)])]);
    const base = parseWin(res[0]) ?? DEFAULT_WIN;
    ids.forEach((id, i) => (out[id] = parseWin(res[i + 1]) ?? base));
  } catch { ids.forEach((id) => (out[id] = DEFAULT_WIN)); }
  return out;
}

/** 店舗の設定を保存する */
export const writeShiftWin = (id: string, w: ShiftWin) => redis(["SET", shiftWinKey(id), JSON.stringify(w)]);
