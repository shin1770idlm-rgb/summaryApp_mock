/**
 * 社員（本部だけが扱う社員給与の台帳）。画面とサーバーで共通の定義・入力の確認・勤続年数の計算。
 */
export const POSITIONS = ["店長", "副店長", "なし"] as const;
export const GENDERS = ["男性", "女性", "その他", "回答しない"] as const;
export type Position = (typeof POSITIONS)[number];
export type Gender = (typeof GENDERS)[number];

export type Employee = {
  id: string;
  name: string;      // 氏名
  base: number;      // 基本給（月額・円）
  hired: string;     // 入社日 "2020-04-01"
  address: string;   // 住所
  birth?: string;    // 生年月日 "1990-05-20"（生年月日を追加する前に登録した社員にはない）
  age: number;       // 年齢（保存した時点の値。表示は生年月日から今日の年齢を計算する）
  gender: Gender;    // 性別
  position: Position; // 役職
  allowances?: Allowance[]; // 支給している手当（月額）
  createdAt: number;
};
/** 手当（月額・円） */
export type Allowance = { id: string; name: string; amount: number };
export const ALLOWANCE_SUGGEST = ["役職手当", "通勤手当", "住宅手当", "家族手当", "資格手当", "皆勤手当", "深夜手当", "調整手当"];
/** 手当の合計（月額） */
export const allowanceTotal = (e: Pick<Employee, "allowances">) => (e.allowances ?? []).reduce((q, a) => q + a.amount, 0);
/** 総支給（月額）＝ 基本給 ＋ 諸手当 */
export const grossPay = (e: Pick<Employee, "base" | "allowances">) => e.base + allowanceTotal(e);
/** 手当の一覧を確かめて整える。問題があれば、行ごとのエラー文を返す */
export function checkAllowances(v: unknown): { ok: true; value: Allowance[] } | { ok: false; errors: Record<number, string> } {
  if (!Array.isArray(v) || v.length > 30) return { ok: false, errors: { [-1]: "手当は30件までにしてください。" } };
  const out: Allowance[] = [], errors: Record<number, string> = {};
  v.forEach((x, i) => {
    const r = (x ?? {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    const amount = typeof r.amount === "number" ? r.amount : typeof r.amount === "string" && r.amount.trim() !== "" ? Number(r.amount.normalize("NFKC").replace(/[,\s円¥]/g, "")) : NaN;
    if (!name || name.length > 20) errors[i] = "手当の名前を入力してください（20文字まで）。";
    else if (!Number.isInteger(amount) || amount < 0 || amount > 10_000_000) errors[i] = "金額は0〜10,000,000円の整数で入力してください。";
    else out.push({ id: typeof r.id === "string" && /^a[0-9a-z]{1,20}$/.test(r.id) ? r.id : "a" + Math.random().toString(36).slice(2, 10), name, amount });
  });
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: out };
}
export type EmployeeInput = Omit<Employee, "id" | "createdAt">;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const validDate = (s: string) => {
  const m = DATE.exec(s);
  if (!m) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
};
/** 今日の日付（日本時間）"2026-12-07" */
export function todayJst(now = Date.now()) {
  const d = new Date(now + 9 * 36e5);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** 入力を確かめて整える。問題があれば、項目ごとのエラー文を返す */
export function checkEmployee(b: Record<string, unknown> | null): { ok: true; value: EmployeeInput } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const str = (k: string) => (typeof b?.[k] === "string" ? (b![k] as string).trim() : "");
  const name = str("name"), hired = str("hired"), address = str("address"), birth = str("birth");
  // 空欄（null・空文字）を0として通さない
  const numOf = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.normalize("NFKC").replace(/[,\s]/g, "")) : NaN);
  const base = numOf(b?.base);
  const gender = str("gender") as Gender, position = str("position") as Position;
  if (!name || name.length > 30) e.name = "氏名を入力してください（30文字まで）。";
  if (!Number.isInteger(base) || base < 0 || base > 10_000_000) e.base = "基本給は0〜10,000,000円の整数で入力してください。";
  if (!validDate(hired)) e.hired = "入社日を正しく入力してください。";
  else if (hired > todayJst()) e.hired = "入社日が未来の日付になっています。";
  if (!address || address.length > 120) e.address = "住所を入力してください（120文字まで）。";
  // 年齢は生年月日から計算する
  const age = validDate(birth) ? ageOn(birth) : NaN;
  if (!validDate(birth)) e.birth = "生年月日を正しく入力してください。";
  else if (birth > todayJst()) e.birth = "生年月日が未来の日付になっています。";
  else if (age < 15 || age > 100) e.birth = `生年月日から計算した年齢（${age}歳）が15〜100歳の範囲外です。`;
  else if (validDate(hired) && hired <= birth) e.hired = "入社日が生年月日より前になっています。";
  if (!GENDERS.includes(gender)) e.gender = "性別を選んでください。";
  if (!POSITIONS.includes(position)) e.position = "役職を選んでください。";
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: { name, base, hired, address, birth, age, gender, position } };
}

/** 年齢（生年月日から、today の時点の満年齢） */
export function ageOn(birth: string, today = todayJst()) {
  const m = DATE.exec(birth), t = DATE.exec(today);
  if (!m || !t) return NaN;
  let a = +t[1] - +m[1];
  if (+t[2] < +m[2] || (+t[2] === +m[2] && +t[3] < +m[3])) a--; // 今年の誕生日がまだ
  return a;
}
/** 表示する年齢：生年月日があれば今日の満年齢、なければ登録したときの年齢 */
export const ageOf = (e: Pick<Employee, "birth" | "age">) => (e.birth ? ageOn(e.birth) : e.age);

/** 勤続年数（入社日から今日まで）。満年数と月数 */
export function tenure(hired: string, today = todayJst()) {
  const m = DATE.exec(hired), t = DATE.exec(today);
  if (!m || !t) return { y: 0, m: 0, months: 0 };
  let months = (+t[1] - +m[1]) * 12 + (+t[2] - +m[2]);
  if (+t[3] < +m[3]) months--; // まだその月の入社日に達していない
  months = Math.max(0, months);
  return { y: Math.floor(months / 12), m: months % 12, months };
}
export const tenureLabel = (hired: string, today?: string) => {
  const t = tenure(hired, today);
  return t.y ? `${t.y}年${t.m}か月` : `${t.m}か月`;
};
