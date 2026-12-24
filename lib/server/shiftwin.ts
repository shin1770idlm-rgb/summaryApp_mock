import { DEFAULT_WIN, type ShiftWin, checkShiftWin } from "@/lib/shift";
import { redis } from "./redis";
import { P } from "./stores";

/** シフト希望の提出期間の設定（全店舗共通） */
export const SHIFTWIN = P + "shiftwin";

/** 設定を読む（ない・読めない・おかしいときは初めの設定） */
export async function readShiftWin(): Promise<ShiftWin> {
  try {
    const raw = (await redis(["GET", SHIFTWIN])) as string | null;
    if (!raw) return DEFAULT_WIN;
    const r = checkShiftWin(JSON.parse(raw));
    return r.ok ? r.value : DEFAULT_WIN;
  } catch { return DEFAULT_WIN; }
}
