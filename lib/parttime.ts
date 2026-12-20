/** アルバイト給与の年間一覧（本部の社員給与ページから開く別ページ）で使う形 */
export type PtCell = { h: number; pay: number } | null; // その月の勤務時間（休憩を除く）と給与（円）。その月に勤務がなければ null
export type PtRow = { pid: number; name: string; wage: number; cells: PtCell[]; total: number; hours: number };
export type PtStore = { id: string; name: string; hidden: boolean; rows: PtRow[]; monthTotal: number[]; total: number; months: boolean[] }; // months：その月の日計表があるか
export type PtData = { start: string; months: string[]; stores: PtStore[]; total: number };
