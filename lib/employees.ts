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
  allow?: EmpAllowance[];   // 支給している手当（用意している手当のID と、その社員の月額）
  store?: string;          // 在籍店舗の店舗ID（在籍店舗を追加する前に登録した社員にはない）
  createdAt: number;
};
/** 用意している手当（会社共通）。amount は標準の月額（社員に付けるときの初期値） */
export type AllowanceType = { id: string; name: string; amount: number };
/** 社員に付けた手当（月額は社員ごとに変えられる） */
export type EmpAllowance = { aid: string; amount: number };
export const ALLOWANCE_SUGGEST = ["役職手当", "通勤手当", "住宅手当", "家族手当", "資格手当", "皆勤手当", "深夜手当", "調整手当"];
/** 社員が受け取っている手当（用意している手当の順。削除された手当は含めない） */
export const empAllowances = (e: Pick<Employee, "allow">, types: AllowanceType[]) =>
  types.flatMap((t) => { const a = (e.allow ?? []).find((x) => x.aid === t.id); return a ? [{ ...t, amount: a.amount }] : []; });
/** 手当の合計（月額） */
export const allowanceTotal = (e: Pick<Employee, "allow">, types: AllowanceType[]) => empAllowances(e, types).reduce((q, a) => q + a.amount, 0);
/** 総支給（月額）＝ 基本給 ＋ 諸手当 */
export const grossPay = (e: Pick<Employee, "base" | "allow">, types: AllowanceType[]) => e.base + allowanceTotal(e, types);

const amountOf = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "")) : NaN);
const okAmount = (n: number) => Number.isInteger(n) && n >= 0 && n <= 10_000_000;
/** 用意している手当の一覧を確かめて整える（新しい手当には ID を付ける） */
export function checkAllowanceTypes(v: unknown): { ok: true; value: AllowanceType[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length > 50) return { ok: false, error: "手当は50件までにしてください。" };
  const out: AllowanceType[] = [];
  for (const x of v) {
    const r = (x ?? {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "", amount = amountOf(r.amount);
    if (!name || name.length > 20) return { ok: false, error: "手当の名前を入力してください（20文字まで）。" };
    if (out.some((t) => t.name === name)) return { ok: false, error: `「${name}」はもうあります。` };
    if (!okAmount(amount)) return { ok: false, error: `${name}：金額は0〜10,000,000円の整数で入力してください。` };
    out.push({ id: typeof r.id === "string" && /^t[0-9a-z]{1,20}$/.test(r.id) ? r.id : "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, amount });
  }
  return { ok: true, value: out };
}
/** 社員に付ける手当の一覧を確かめて整える */
export function checkEmpAllowances(v: unknown): EmpAllowance[] | null {
  if (!Array.isArray(v) || v.length > 50) return null;
  const out: EmpAllowance[] = [];
  for (const x of v) {
    const r = (x ?? {}) as Record<string, unknown>, amount = amountOf(r.amount);
    if (typeof r.aid !== "string" || !/^t[0-9a-z]{1,20}$/.test(r.aid) || !okAmount(amount)) return null;
    if (!out.some((a) => a.aid === r.aid)) out.push({ aid: r.aid, amount });
  }
  return out;
}
export type EmployeeInput = Omit<Employee, "id" | "createdAt">;
/** 店舗ID の形（lib/server/stores.ts の ID_RE と同じ） */
const STORE_ID = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;

/* ===== 月ごとの給与計算：登録手当以外の支給（インセンティブなど） ===== */
/** その月だけの支給・控除（インセンティブ・調整など）。amount はマイナスも可（控除・差し引き） */
export type PayExtra = { name: string; amount: number };
export const EXTRA_SUGGEST = ["インセンティブ", "売上達成賞与", "残業手当", "休日出勤手当", "交通費（実費）", "調整", "控除"];
/** その月の追加の支給を確かめて整える（20件まで。名前は20文字まで、金額は −10,000,000〜10,000,000 円の整数） */
export function checkPayExtras(v: unknown): { ok: true; value: PayExtra[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length > 20) return { ok: false, error: "追加の支給は20件までにしてください。" };
  const out: PayExtra[] = [];
  for (const x of v) {
    const r = (x ?? {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    const n = typeof r.amount === "number" ? r.amount : typeof r.amount === "string" && r.amount.trim() !== "" ? Number(r.amount.normalize("NFKC").replace(/[,\s円¥]/g, "").replace(/^[−ー－]/, "-")) : NaN;
    if (!name || name.length > 20) return { ok: false, error: "項目名を入力してください（20文字まで）。" };
    if (!Number.isInteger(n) || Math.abs(n) > 10_000_000) return { ok: false, error: `${name}：金額は −10,000,000〜10,000,000 円の整数で入力してください。` };
    out.push({ name, amount: n });
  }
  return { ok: true, value: out };
}
export const extrasTotal = (L: PayExtra[] | undefined) => (L ?? []).reduce((q, x) => q + x.amount, 0);

/* ===== 月ごとの給与：その月の手当・備考の変更と、月単位の登録 ===== */
/** その月に支給する手当（1行） */
export type PayAllow = { name: string; amount: number };
/** その月だけの変更：allow があれば登録手当の代わりにその月の手当として使う（なければ社員に登録している手当）。note は備考 */
export type PayEdit = { allow?: PayAllow[]; commute?: PayAllow[]; note?: string };
// commute：その月の交通費（社員カードの「✎ 編集」で登録）。入れたときは、社員に登録している手当のうち通勤手当など（名前に「通勤」「交通」）は手当に数えない
/** 給与計算に使う、社員ごとの勤務（全店舗の日計表から） */
export type PayWorkLite = { h: number; d: number; ot: number; otPaid: number; otPay: number };
/** 月単位で登録した給与の1人分（登録した時点の金額を残す） */
export type PayRow = {
  eid: string; name: string; position: string; store: string; storeName: string;
  base: number; allow: PayAllow[]; allowChanged: boolean; allowTotal: number;
  commute?: PayAllow[]; commuteTotal?: number; // その月に登録した交通費（登録していない月はなし）
  h: number; d: number; otH: number; otPay: number;
  extras: PayExtra[]; exTotal: number; gross: number; note: string;
};
/** 月単位で登録した給与 */
export type PayReg = { month: string; at: string; rows: PayRow[]; total: number };

/** その月の手当（その月だけの変更があればそれ、なければ社員に登録している手当） */
export const payAllowOf = (e: Pick<Employee, "allow">, types: AllowanceType[], ed?: PayEdit): PayAllow[] =>
  ed?.allow ?? empAllowances(e, types).map((a) => ({ name: a.name, amount: a.amount }));

/** 社員ごとの、その月の給与（画面の表示と登録で同じ計算）。総支給 ＝ 基本給 ＋ 手当 ＋ 残業代 ＋ 追加の支給 */
export function buildPayRows(list: Employee[], types: AllowanceType[], work: Record<string, PayWorkLite | undefined>,
  extras: Record<string, PayExtra[] | undefined>, edits: Record<string, PayEdit | undefined>, storeName: (id?: string) => string): PayRow[] {
  return list.map((e) => {
    const ed = edits[e.id], w = work[e.id], xs = extras[e.id] ?? [];
    const full = payAllowOf(e, types, ed), commute = ed?.commute;
    const allow = commute ? full.filter((a) => !isCommute(a.name)) : full; // 交通費を登録した月は、通勤手当などを二重に数えない
    const allowTotal = allow.reduce((q, a) => q + a.amount, 0), commuteTotal = (commute ?? []).reduce((q, a) => q + a.amount, 0);
    const exTotal = extrasTotal(xs), otPay = w?.otPay ?? 0;
    return {
      eid: e.id, name: e.name, position: e.position, store: e.store ?? "", storeName: e.store ? storeName(e.store) : "",
      base: e.base, allow, allowChanged: !!ed?.allow, allowTotal, ...(commute ? { commute, commuteTotal } : {}),
      h: w?.h ?? 0, d: w?.d ?? 0, otH: w?.otPaid ?? 0, otPay,
      extras: xs, exTotal, gross: e.base + allowTotal + commuteTotal + otPay + exTotal, note: ed?.note ?? "",
    };
  });
}
/** 交通費として分けて表示する項目（名前に「通勤」「交通」を含む手当・追加の支給） */
export const isCommute = (name: string) => /通勤|交通/.test(name);
/**
 * 給与の内訳を表示の順に分ける：交通費（通勤手当・交通費（実費）など）、手当（交通費以外の手当）、インセンティブ（交通費以外の追加の支給。調整・控除を含む）。
 * 合計は変わらない（交通費 ＋ 手当 ＋ インセンティブ ＝ 登録した交通費 ＋ 手当の合計 ＋ 追加の支給の合計）
 */
export function payParts(r: Pick<PayRow, "allow" | "extras" | "commute">) {
  const commute = [...(r.commute ?? []), ...r.allow.filter((a) => isCommute(a.name)), ...r.extras.filter((x) => isCommute(x.name))];
  const allow = r.allow.filter((a) => !isCommute(a.name)), incentive = r.extras.filter((x) => !isCommute(x.name));
  const sum = (L: { amount: number }[]) => L.reduce((q, x) => q + x.amount, 0);
  return { commute, commuteTotal: sum(commute), allow, allowTotal: sum(allow), incentive, incentiveTotal: sum(incentive) };
}
/** 登録した内容と今の計算が違う社員の ID（金額・手当・追加の支給・備考のどれかが違う。登録後に増えた・減った社員も含む） */
export function payDiff(reg: PayReg | null, rows: PayRow[]): string[] {
  if (!reg) return [];
  const key = (r: PayRow) => JSON.stringify([r.base, r.allow, r.commute ?? null, r.otPay, r.extras, r.gross, r.note]);
  const m = new Map(reg.rows.map((r) => [r.eid, key(r)]));
  const out = rows.filter((r) => m.get(r.eid) !== key(r)).map((r) => r.eid);
  reg.rows.forEach((r) => { if (!rows.some((x) => x.eid === r.eid)) out.push(r.eid); });
  return out;
}
/** その月の手当・交通費・備考の変更を確かめて整える（手当・交通費は20件まで・0〜10,000,000円、備考は200文字まで）。allow: null は登録手当に戻す、commute: null は交通費の登録をやめる */
export function checkPayEdit(v: unknown): { ok: true; value: PayEdit } | { ok: false; error: string } {
  const r = (v ?? {}) as Record<string, unknown>, out: PayEdit = {};
  for (const [k, what] of [["allow", "手当"], ["commute", "交通費"]] as const) {
    const raw = r[k];
    if (raw === undefined || raw === null) continue;
    if (!Array.isArray(raw) || raw.length > 20) return { ok: false, error: `${what}は20件までにしてください。` };
    const L: PayAllow[] = [];
    for (const x of raw) {
      const a = (x ?? {}) as Record<string, unknown>, name = typeof a.name === "string" ? a.name.trim() : "", amount = amountOf(a.amount);
      if (!name || name.length > 20) return { ok: false, error: `${what}の名前を入力してください（20文字まで）。` };
      if (!okAmount(amount)) return { ok: false, error: `${name}：金額は0〜10,000,000円の整数で入力してください。` };
      L.push({ name, amount });
    }
    out[k] = L;
  }
  const note = typeof r.note === "string" ? r.note.trim() : "";
  if (note.length > 200) return { ok: false, error: "備考は200文字までにしてください。" };
  if (note) out.note = note;
  return { ok: true, value: out };
}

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
  const store = str("store");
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
  if (!STORE_ID.test(store)) e.store = "在籍店舗を選んでください。";
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: { name, base, hired, address, birth, age, gender, position, store } };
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
