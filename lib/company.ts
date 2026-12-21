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
  payFoodT: number;  // 給与計算での総飲食原価率の基準（%）。店舗の実績がこれより高ければ赤、以下なら緑
  payLaborT: number; // 給与計算での人件費率の基準（%）。同上
};
export const COMPANY_FIELDS: [keyof Company, string, string, number][] = [
  ["minH", "1日の最低勤務時間", "時間", 24],
  ["maxOT", "1日の最大残業時間", "時間", 24],
  ["maxMOT", "月間の最大残業時間", "時間", 200],
  ["otRate", "残業時時給", "円", 100000],
  ["holPay", "休日出勤手当", "円", 1000000],
  ["holiday", "社員公休日数（月）", "日", 31],
];
/**
 * 給与計算（社員給与ページ）で、店舗の実績を色分けする基準。
 * 各店舗の日計表の「月の設定」の目標（総飲食原価率・人件費率）とは別のもので、日計表の計算・表示には使わない
 */
export const RATE_FIELDS: [keyof Company, string, string, number][] = [
  ["payFoodT", "総飲食原価率", "%", 100],
  ["payLaborT", "人件費率", "%", 100],
];
/** 未設定のときの値（これまでの日計表の初期値と同じ） */
export const DEFAULT_COMPANY: Company = { minH: 10, maxOT: 12, maxMOT: 20, otRate: 1494, holPay: 13000, holiday: 6, payFoodT: 35, payLaborT: 27 };

export function checkCompany(b: Record<string, unknown> | null): { ok: true; value: Company } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {}, v = { ...DEFAULT_COMPANY };
  [...COMPANY_FIELDS, ...RATE_FIELDS].forEach(([k, label, unit, max]) => {
    const raw = b?.[k];
    const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw.normalize("NFKC").replace(/[,\s]/g, "")) : NaN;
    if (!Number.isFinite(n) || n < 0 || n > max) e[k] = `${label}は0〜${max.toLocaleString("ja-JP")}${unit}で入力してください。`;
    else v[k] = n;
  });
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: v };
}

/** 日計表に渡す社員の情報（住所などの個人情報は含めない） */
/** allow：社員に登録している手当の月額（交通費＝名前に「通勤」「交通」を含む手当は除く）。allowM：その月だけ手当を変えた月の手当の月額（月 → 金額） */
export type EmpRef = { id: string; name: string; base?: number; allow?: number; allowM?: Record<string, number>; position?: string };
/** サーバーから届く、店舗の外のデータ（会社設定・社員の一覧）。スタッフには給与を含めない */
export type Ext = { company: Company | null; employees: EmpRef[] };

/**
 * 計算・表示に使う状態：会社設定（勤務形態）を当てはめ、社員給与ページとつながった社員は、
 * 氏名と給与（基本給）を社員給与ページから取る。保存されている状態そのものは変えない
 */
export function applyExt(S: State, ext: Ext | null): State {
  if (!ext) return S;
  const byId = new Map(ext.employees.map((e) => [e.id, e]));
  // 給与計算の基準（payFoodT・payLaborT）は日計表には当てはめない（日計表の目標は各店舗の「月の設定」）
  const { payFoodT: _f, payLaborT: _l, ...work } = ext.company ?? ({} as Partial<Company>); void _f; void _l;
  return {
    ...S,
    ...work,
    staffs: S.staffs.map((p) => {
      if (!p.emp) return p;
      const e = byId.get(p.emp);
      // 給与は社員給与ページの基本給、手当（月ごと。その月だけの変更があればその金額）も日計表の社員人件費に入れる
      const q: typeof p = { ...p, n: e?.name ?? p.n, sal: e?.base ?? 0, missing: !e };
      if (e?.allow !== undefined) q.alw = e.allow; else delete q.alw;
      if (e?.allowM && Object.keys(e.allowM).length) q.alwM = e.allowM; else delete q.alwM;
      return q;
    }),
  };
}

/**
 * 社員1人・1か月の残業代（給与計算）。日計表の人件費の計算と同じ決まりで出す：
 * 日ごとの残業時間（最低勤務時間を超えた時間）のうち、1日の最大残業時間までを、
 * 月間の最大残業時間（その日までの残業時間の合計で判定）を超えない範囲で、残業時時給を掛けて支払う。
 * 複数の店舗で働いた日は、同じ日の残業時間を足してから判定する
 */
export function overtimePay(days: { d: number; oh: number }[], co: Pick<Company, "maxOT" | "maxMOT" | "otRate">) {
  const byDay = new Map<number, number>();
  days.forEach((x) => byDay.set(x.d, (byDay.get(x.d) ?? 0) + x.oh));
  let cum = 0, paid = 0, raw = 0;
  [...byDay.keys()].sort((a, b) => a - b).forEach((d) => {
    const oh = byDay.get(d)!;
    paid += Math.min(oh, co.maxOT, Math.max(0, co.maxMOT - cum));
    cum += oh; raw += oh;
  });
  return { raw, paid, pay: Math.round(paid * co.otRate) };
}
