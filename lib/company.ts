/**
 * 会社設定（本部が社員給与ページで設定し、全店舗の日計表・シフト表の計算に使う）と、
 * 社員給与ページの社員を日計表につなぐ処理。画面とサーバーで共通。
 */
import type { State } from "./logic";

export type Company = {
  minH: number;   // 1日の最低勤務時間（時間）
  maxOT: number;  // 1日の最大残業時間（時間）
  maxMOT: number; // 月間の最大残業時間（時間）
  otRate: number; // 残業時時給（円）
  holPay: number; // 休日出勤手当（円）
  holiday: number; // 社員公休日数（日）
};
export const COMPANY_FIELDS: [keyof Company, string, string, number][] = [
  ["minH", "1日の最低勤務時間", "時間", 24],
  ["maxOT", "1日の最大残業時間", "時間", 24],
  ["maxMOT", "月間の最大残業時間", "時間", 200],
  ["otRate", "残業時時給", "円", 100000],
  ["holPay", "休日出勤手当", "円", 1000000],
  ["holiday", "社員公休日数（月）", "日", 31],
];
/** 未設定のときの値（これまでの日計表の初期値と同じ） */
export const DEFAULT_COMPANY: Company = { minH: 10, maxOT: 12, maxMOT: 20, otRate: 1494, holPay: 13000, holiday: 6 };

export function checkCompany(b: Record<string, unknown> | null): { ok: true; value: Company } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {}, v = { ...DEFAULT_COMPANY };
  COMPANY_FIELDS.forEach(([k, label, unit, max]) => {
    const raw = b?.[k];
    const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw.normalize("NFKC").replace(/[,\s]/g, "")) : NaN;
    if (!Number.isFinite(n) || n < 0 || n > max) e[k] = `${label}は0〜${max.toLocaleString("ja-JP")}${unit}で入力してください。`;
    else v[k] = n;
  });
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: v };
}

/** 日計表に渡す社員の情報（住所などの個人情報は含めない） */
export type EmpRef = { id: string; name: string; base?: number; position?: string };
/** サーバーから届く、店舗の外のデータ（会社設定・社員の一覧）。スタッフには給与を含めない */
export type Ext = { company: Company | null; employees: EmpRef[] };

/**
 * 計算・表示に使う状態：会社設定（勤務形態）を当てはめ、社員給与ページとつながった社員は、
 * 氏名と給与（基本給）を社員給与ページから取る。保存されている状態そのものは変えない
 */
export function applyExt(S: State, ext: Ext | null): State {
  if (!ext) return S;
  const byId = new Map(ext.employees.map((e) => [e.id, e]));
  return {
    ...S,
    ...(ext.company ?? {}),
    staffs: S.staffs.map((p) => {
      if (!p.emp) return p;
      const e = byId.get(p.emp);
      return { ...p, n: e?.name ?? p.n, sal: e?.base ?? 0, missing: !e };
    }),
  };
}
