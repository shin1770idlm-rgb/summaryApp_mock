import { Brk, breakSplit, breakTotal, parseBreaks, splitHours, step05 } from "./logic";

/** アルバイト給与の年間一覧（本部の社員給与ページから開く別ページ）で使う形 */
export type PtCell = { h: number; pay: number } | null; // その月の勤務時間（休憩を除く）と給与（円）。その月に勤務がなければ null
export type PtRow = { pid: number; name: string; wage: number; cells: PtCell[]; total: number; hours: number };
export type PtStore = { id: string; name: string; hidden: boolean; rows: PtRow[]; monthTotal: number[]; total: number; months: boolean[] }; // months：その月の日計表があるか
export type PtData = { start: string; months: string[]; stores: PtStore[]; total: number };

/** その日のアルバイトの勤務（日計表の入力値）と、そこから出した勤務時間・給与 */
export type PtDay = { d: number; w: number; closed: boolean; st: number | null; en: number | null; br: string; h: number; rest: number; pay: number };
export type PtDetail = { store: string; storeName: string; month: string; pid: number; name: string; wage: number; days: PtDay[]; total: number; hours: number };

/**
 * アルバイト1人・1日の勤務時間と給与（日計表のアルバイト人件費と同じ計算）：
 * 0.5時間刻みで時給を加算（端数は切り捨て）、22時以降は1.25倍。休憩は、22時までの休憩×時給＋22時以降の休憩×時給×1.25 を引く
 */
export function partDay(st: number, en: number, brs: Brk[], wage: number) {
  const { f, b } = splitHours(st, en);
  if (f + b <= 0) return { h: 0, rest: breakTotal(brs), pay: 0 };
  const bs = breakSplit(brs, st, en);
  const pf = Math.max(0, step05(f) * wage - bs.f * wage), pb = Math.max(0, step05(b) * wage * 1.25 - bs.b * wage * 1.25);
  return { h: Math.max(0, f - bs.f) + Math.max(0, b - bs.b), rest: breakTotal(brs), pay: pf + pb };
}
export { parseBreaks };

/** 時刻（小数の時間）を「17:30」の形に（24以降はそのまま 25:00） */
export const hm = (v: number) => { const h = Math.floor(v + 1e-9), m = Math.round((v - h) * 60); return `${h}:${String(m).padStart(2, "0")}`; };
/** 休憩（"18-18.5,20-20.25"）を「18:00-18:30、20:00-20:15」の形に */
export const breaksText = (v: string) => parseBreaks(v).map(([s, e]) => `${hm(s)}-${hm(e)}`).join("、");
