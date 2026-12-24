import { Brk, PT_STEP_DEFAULT, breakSplit, breakTotal, parseBreaks, splitHours, stepMin } from "./logic";

/** アルバイト給与の年間一覧（本部の社員給与ページから開く別ページ）で使う形 */
/** 経理の確認：確認したときの給与・総時間・深夜時間（今の値と違えば「確認後に変更あり」） */
export type PtChk = { pay: number; h: number; hb: number; at: number };
/** その月の勤務時間（休憩を除く）・うち深夜（22時以降）の時間・給与（円）と、経理の確認。その月に勤務がなければ null */
export type PtCell = { h: number; hb: number; pay: number; chk?: PtChk } | null;
/** wage：今の時給（一番新しい時給）。wages：各月の時給（時給の履歴から） */
export type PtRow = { pid: number; name: string; wage: number; wages: number[]; cells: PtCell[]; total: number; hours: number; night: number };
export type PtStore = { id: string; name: string; hidden: boolean; rows: PtRow[]; monthTotal: number[]; total: number; months: boolean[]; step: number }; // months：その月の日計表があるか。step：時給を加算する単位（分）
export type PtData = { start: string; months: string[]; stores: PtStore[]; total: number };

/** その日のアルバイトの勤務（日計表の入力値）と、そこから出した勤務時間・給与 */
export type PtDay = { d: number; w: number; closed: boolean; st: number | null; en: number | null; br: string; h: number; hb: number; rest: number; pay: number };
export type PtDetail = { store: string; storeName: string; month: string; pid: number; name: string; wage: number; step: number; days: PtDay[]; total: number; hours: number }; // step：時給を加算する単位（分）

/**
 * アルバイト1人・1日の勤務時間と給与（日計表のアルバイト人件費と同じ計算）：
 * step 分ごと（店舗の設定。初めは30分）に時給を加算（端数は切り捨て）、22時以降は1.25倍。休憩は、22時までの休憩×時給＋22時以降の休憩×時給×1.25 を引く
 */
export function partDay(st: number, en: number, brs: Brk[], wage: number, step: number = PT_STEP_DEFAULT) {
  const { f, b } = splitHours(st, en);
  if (f + b <= 0) return { h: 0, hb: 0, rest: breakTotal(brs), pay: 0 };
  const bs = breakSplit(brs, st, en);
  const pf = Math.max(0, stepMin(f, step) * wage - bs.f * wage), pb = Math.max(0, stepMin(b, step) * wage * 1.25 - bs.b * wage * 1.25);
  const hb = Math.max(0, b - bs.b);
  return { h: Math.max(0, f - bs.f) + hb, hb, rest: breakTotal(brs), pay: pf + pb };
}
export { parseBreaks };

/** 時刻（小数の時間）を「17:30」の形に（24以降はそのまま 25:00） */
export const hm = (v: number) => { const h = Math.floor(v + 1e-9), m = Math.round((v - h) * 60); return `${h}:${String(m).padStart(2, "0")}`; };
/** 休憩（"18-18.5,20-20.25"）を「18:00-18:30、20:00-20:15」の形に */
export const breaksText = (v: string) => parseBreaks(v).map(([s, e]) => `${hm(s)}-${hm(e)}`).join("、");

/** 確認したときの値と今の値が同じか（給与は円、時間は0.01時間まで比べる） */
export const chkSame = (c: { pay: number; h: number; hb: number }, k: PtChk) => c.pay === k.pay && Math.abs(c.h - k.h) < 0.005 && Math.abs(c.hb - k.hb) < 0.005;
/** 確認の保存先：月ごとのハッシュ（フィールドは「店舗ID:アルバイトID」） */
export const PT_CHK_KEY = (month: string) => `nikkei:v1:ptchk:${month}`;
