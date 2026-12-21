/**
 * 運営会社と決算月（店舗ごとの設定。本部の全店舗設定・店舗の追加で登録する）
 *  - 運営会社：店舗を運営している会社の名前。本部の年間一覧で、会社ごとに店舗をまとめて見るのに使う
 *  - 決算月：その月で1年が終わる（例：3月決算 → 4月〜翌年3月）。店舗の年間一覧は、決算月の翌月から12か月を出す
 */
export const DEFAULT_FISCAL_END = 3; // 未設定の店舗は3月決算（4月始まり）として扱う
export const COMPANY_MAX = 40;
/** 「未設定」の運営会社を選ぶときの値 */
export const NO_COMPANY = "__none";

/** 運営会社の名前をそろえる（全角・半角の違い、前後や続きの空白を整える）。空なら "" */
export const normCompany = (v: unknown): string => (typeof v === "string" ? v.normalize("NFKC").replace(/\s+/g, " ").trim() : "");
/** 決算月（1〜12）。それ以外は null */
export const parseFiscalEnd = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 12 ? v : null);
/** 決算月の翌月＝1年の始まりの月 */
export const fiscalStartMonth = (end: number) => (end % 12) + 1;
/** いまの日付を含む事業年度の始まり（YYYY-MM） */
export function fiscalStart(end: number, now = new Date()): string {
  const sm = fiscalStartMonth(end), m = now.getMonth() + 1;
  const y = m >= sm ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${String(sm).padStart(2, "0")}`;
}
/** 表示用：「3月決算（4月〜翌3月）」。12月決算は「12月決算（1月〜12月）」 */
export const fiscalLabel = (end: number) => `${end}月決算（${fiscalStartMonth(end)}月〜${end === 12 ? "" : "翌"}${end}月）`;
/** YYYY-MM を k か月ずらす */
export function addMonths(ym: string, k: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + k, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
