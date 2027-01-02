import { SEED } from "./seed";

export type Vendor = { id: number; n: string; pm?: string; cls?: string };
/**
 * 社員・アルバイト。bg: シフト表の名前の背景色（0〜9）、fs: 名前の文字サイズ。
 * emp: 社員給与ページの社員ID（社員のみ）。つながっている社員は、氏名と給与を社員給与ページから取る（sal は保存しない）。
 * missing: 社員給与ページから削除された社員（表示用。保存しない）
 */
/** wh：アルバイトの時給の履歴（m の月から w の時給。月の順）。ないときは w を全部の月に使う */
export type WageStep = { m: string; w: number };
/** alw・alwM：社員給与ページの手当の月額（alwM はその月だけ変えた月）。社員給与ページとつながった社員に、画面で付ける（保存しない） */
export type Person = { id: number; n: string; sal?: number; alw?: number; alwM?: Record<string, number>; w?: number; wh?: WageStep[]; bg?: number; fs?: number; emp?: string; missing?: boolean };

/** その月の社員の手当（月額。社員給与ページの手当。その月だけの変更があればその金額） */
export const allowAt = (p: Pick<Person, "alw" | "alwM">, month: string) => p.alwM?.[month] ?? p.alw ?? 0;
/** その月の社員の月額の給与（基本給 ＋ 手当）。日計表の社員人件費の日割りのもと */
export const monthlyPayAt = (p: Pick<Person, "sal" | "alw" | "alwM">, month: string) => (p.sal || 0) + allowAt(p, month);

/** その月（YYYY-MM）のアルバイトの時給：履歴があれば、その月かそれより前で一番新しい時給。なければ w */
export function wageAt(p: Pick<Person, "w" | "wh">, month: string): number {
  const h = p.wh;
  if (!h?.length) return p.w || 0;
  let v: number | null = null;
  for (const x of h) if (x.m <= month) v = x.w;
  return v ?? h[0].w ?? p.w ?? 0;
}
/**
 * その月から時給を変える（それより前の月は今までの時給のまま。次に時給を変えた月があれば、その前の月まで）。
 * 履歴の初めには、今までの時給を「0000-01」から（すべての前の月）として残す。w は一番新しい時給にそろえる（シフトの見込みなどで使う）
 */
export function setWageFrom(p: Person, month: string, w: number) {
  const base = p.wh?.length ? p.wh.slice() : [{ m: "0000-01", w: p.w || 0 }];
  const i = base.findIndex((x) => x.m === month);
  if (i >= 0) base[i] = { m: month, w }; else base.push({ m: month, w });
  base.sort((a, b) => (a.m < b.m ? -1 : a.m > b.m ? 1 : 0));
  const out = base.filter((x, k) => k === 0 || x.w !== base[k - 1].w); // 前と同じ時給の段は省く
  p.w = out[out.length - 1].w;
  if (out.length <= 1) delete p.wh; else p.wh = out;
}
export type Day = Record<string, string | number>;
export type MonthData = {
  closed: Record<number, boolean>;
  days: Record<number, Day>;
  vends: Record<string, Vendor[]>;
  monthly: Record<string, number>; // 固定費・光熱費・広告費の月額（"fx_1" のように 項目_取引先ID）
  shifts?: Record<number, Record<string, string>>; // シフト予定：日 → { "s1": "15-24", "p2": "17.5-23", "p3": "休" }（s=社員, p=アルバイト）
  duty?: Record<number, Record<string, string>>;   // シフトのポジション：日 → { "s1": "ホール" }
  shiftEmp?: number;
  invoices?: Record<string, number>;               // 経理管理：掛け払いの取引先の請求書の金額（"rf_1" のように 項目_取引先ID）
  cashAcc?: Record<string, number>;                // 経理管理：現金経費の取引先の、経理が算出した支払い金額（"cf_1" のように 項目_取引先ID）。日計表の合計と照合する
  noBill?: Record<string, boolean>;                 // 経理管理：「請求なし」にした取引先（"fx_1" "rf_1" など）                                // シフト表の社員人件費（月間）。未入力なら日計表の社員給与の合計を使う
  stock?: Stock;                                    // 棚卸
  fin?: Record<number, DayFin>;                     // 営業実績入力の「完了」：日 → 完了した時刻と、その時の入力内容の目印
  draft?: Record<number, { at: string; by?: string }>; // 営業実績入力の「一時保存」：日 → 最後に一時保存した時刻（営業の途中の入力）
  vendsFrom?: string;                               // 取引先の一覧を引き継いだ月（YYYY-MM）。引き継ぎは新しい月で1回だけ
};
/** 営業実績入力で、確認して「完了」を押した記録。sig はその時の入力内容の目印（あとで内容が変わると合わなくなる） */
export type DayFin = { at: string; sig: string; by?: string };
/** 棚卸の品目（店舗共通の設定）。price は1単位あたりの仕入れ単価（税抜） */
/**
 * ing: 食材管理の食材ID（つながっている品目は、名前・取引先・単位・単価を食材管理から取る）
 * basis: 棚卸の数え方（order＝発注単位／use＝使用単位）。missing: 食材管理から消えた（表示用。保存しない）
 */
export type Item = { id: number; n: string; unit: string; cat: string; vendor: string; price: number; ing?: string; basis?: "order" | "use"; missing?: boolean;
  icat?: string; st?: string }; // icat: 食材管理の分類（食材管理とつながった品目）、st: 保存方法（冷蔵・冷凍・常温）
export type Stock = { counts: Record<number, Record<number, number>> }; // counts: 日 → { 品目ID: 数量 }
export type State = {
  month: string; store: string;
  salesT: number; custT: number; unitT: number;
  foodT: number; shokuT: number; drinkT: number; laborT: number; tax: number;
  minH: number; maxOT: number; maxMOT: number; otRate: number; holPay: number; holiday: number;
  staffs: Person[]; parts: Person[]; pw: string;
  items: Item[];
  ptStep?: number;                       // アルバイトの時給を何分ごとに加算するか（1・5・10・15・30・60。なし＝30分。本部の「アルバイト給与」で店舗ごとに決める）
  dayStart?: number;
  exec?: ExecPay[];            // 役員報酬（月額）の履歴。本部の「全店舗設定」だけが変える                     // 営業日の切り替え時刻（0〜11時。この時刻より前は前の日の営業。なし＝5時。店舗ごと・本部の「全店舗設定」で決める）
  salesInput?: "day";                    // 日計表の売上（現計・信計）の入力：day＝1日合計で入力、なし＝前半・後半に分けて入力（店舗ごと・全期間）
  stockOrder?: "custom" | "keys";        // 棚卸表の並び：custom＝自由な順番（items の並びのまま。店舗の全員で共通）、keys＝条件で並べる（自由な順番を一度使ったことがある）、なし＝条件で並べる
  duties: { name: string; c: number }[]; // シフトのポジション（c は色の番号 0〜9）
  order?: string[];                      // シフト表の並び順（"s1", "p2" …）
  mt?: Record<string, MonthTarget>;      // 月ごとの目標（"YYYY-MM" → 売上・来客・客単価）。ない月は salesT・custT・unitT を使う
  data: Record<string, MonthData>;
};
/** 月ごとの目標：s 売上（税抜・円）、c 来客（人）、u 客単価（税抜・円） */
export type MonthTarget = { s: number; c: number; u: number };
/** その月の目標（月ごとの目標がなければ、店舗の目標＝salesT・custT・unitT） */
export function targetsOf(S: State, month = S.month) {
  const t = S.mt?.[month];
  return { salesT: t ? t.s : S.salesT, custT: t ? t.c : S.custT, unitT: t ? t.u : S.unitT, set: !!t };
}
/** その月の目標を入れた State（計算用） */
export const forMonth = (S: State): State => { const t = targetsOf(S); return t.set ? { ...S, salesT: t.salesT, custT: t.custT, unitT: t.unitT } : S; };
/** その月の目標の一部を変える（まだ月ごとの目標がなければ、今の目標を写してから変える） */
export function setMonthTarget(d: State, month: string, patch: Partial<MonthTarget>) {
  const cur = targetsOf(d, month);
  d.mt = { ...(d.mt ?? {}), [month]: { s: cur.salesT, c: cur.custT, u: cur.unitT, ...patch } };
}
export const DOW = ["日", "月", "火", "水", "木", "金", "土"];
export const CATS: Record<string, string> = {
  cf: "食材（現金）", cd: "飲料（現金）", cs: "消耗品（現金）", ch: "店舗衛生（現金）", co: "その他（現金）",
  rf: "食材（掛け払い）", rd: "飲料（掛け払い）", ad: "広告費", fx: "固定費", ut: "光熱費", ro: "その他（掛け払い）",
  hm: "店舗衛生管理費", // 末尾に置く（seedの並びと対応させるため）
};
export const CAT_KEYS = Object.keys(CATS);
export const PM_CATS = ["rf", "rd", "ad", "fx", "ut", "ro", "hm"]; // 支払い方法を選ぶ項目
export const PAY = ["クレジットカード", "振り込み", "引き落とし"];
export const MONTHLY_CATS = ["fx", "ut", "ad", "hm"]; // 月に1回入力する経費
export const DAILY_VEND_CATS = CAT_KEYS.filter((c) => !MONTHLY_CATS.includes(c));
export const CLS_CATS = ["cf", "cd", "rf", "rd", "cs", "ch", "co", "ro"]; // 取引先の分類を選ぶ項目
export const CLASSES = ["肉", "魚", "野菜", "乾物、調味料", "飲料", "マグロ", "馬肉", "白レバー、地鶏", "日本酒", "グランドメニュー（ドリンク）", "修繕費", "消耗品", "食材（その他）", "コピー代", "店舗衛生費", "その他"];

export function swap<T>(L: T[], i: number, dir: number) {
  const j = i + dir;
  if (i < 0 || j < 0 || j >= L.length) return;
  [L[i], L[j]] = [L[j], L[i]];
}

/* ---------- 表示用の整形 ---------- */
export const yen = (v: number) => (Number.isFinite(v) ? Math.round(v).toLocaleString("ja-JP") : "–");
export const pct = (v: number) => (Number.isFinite(v) ? (v * 100).toFixed(1) + "%" : "–");
export const ach = (a: number, b: number) => (b > 0 && a > 0 ? a / b : NaN);
export const hn = (v: number) => Math.round(v * 100) / 100;
const num = (v: unknown) => +(v as number) || 0;

/* ---------- 初期データ ---------- */
export function emptyMonth(): MonthData {
  const vends: Record<string, Vendor[]> = {};
  CAT_KEYS.forEach((c) => (vends[c] = []));
  return { closed: {}, days: {}, vends, monthly: {}, shifts: {}, duty: {}, stock: { counts: {} } };
}

export function seedMonth(): MonthData {
  const m = emptyMonth();
  const base = ["c1", "c2", "g1", "g2", "x1", "x2", "o"];
  const mon: Record<string, { s: number; n: number }> = {};
  SEED.forEach((r, i) => {
    const a: Day = { w: r[19] as string };
    base.forEach((k, j) => { if (r[j]) a[k] = r[j] as number; });
    CAT_KEYS.slice(0, 11).forEach((c, j) => { // 元データの11項目（店舗衛生管理費は含まない）
      const v = +r[7 + j];
      if (!v) return;
      if (MONTHLY_CATS.includes(c)) { const q = (mon[c] ??= { s: 0, n: 0 }); q.s += v; q.n++; }
      else a[c + "_1"] = v;
    });
    m.days[i + 1] = a;
  });
  CAT_KEYS.forEach((c) => {
    const has = MONTHLY_CATS.includes(c) ? !!mon[c] : Object.values(m.days).some((a) => a[c + "_1"]);
    if (has) m.vends[c] = [{ id: 1, n: "取引先未設定", pm: PM_CATS.includes(c) ? "" : undefined }];
  });
  // 日割りで入っていた固定費などは、1日あたりの平均×30日の月額にする
  MONTHLY_CATS.forEach((c) => { if (mon[c]) m.monthly[c + "_1"] = Math.round((mon[c].s / mon[c].n) * 30); });
  return m;
}

/** 本番（Vercelなど）では、元のExcelの入力データ（seed）を入れない。デモ用に入れたいときだけ NEXT_PUBLIC_USE_SEED=true を設定する */
export const USE_SEED = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_USE_SEED === "true";

export function initialState(): State {
  return {
    month: "2026-11", store: "たくみっちゃん 南柏店",
    salesT: 6800000, custT: 2090, unitT: 3300,
    foodT: 35, shokuT: 21.5, drinkT: 13, laborT: 27, tax: 10,
    minH: 10, maxOT: 12, maxMOT: 20, otRate: 1494, holPay: 13000, holiday: 6,
    staffs: [], parts: [], pw: "", items: [],
    duties: ["ホール", "刺し場", "火口", "焼き場", "ドリンク", "フリー"].map((name, c) => ({ name, c })),
    // 条件を式のまま書くことで、本番ビルドでは seed のデータごと取り除かれる
    data: process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_USE_SEED === "true" ? { "2026-11": seedMonth() } : {},
  };
}

/**
 * 前の月の取引先を引き継ぐ：取引先がまだ1件もない月（経費の金額も入っていない。売上や勤務時間は入っていてよい）に、
 * 取引先がある、いちばん近い前の月の取引先の一覧（名前・支払い方法・区分。金額は引き継がない）を写す。
 * 取引先のIDもそのまま使うので、月をまたいでも同じ取引先として扱える。
 * 引き継いだら vendsFrom に元の月を残し、同じ月ではもう引き継がない（あとで全部消しても戻さない）。
 * 社員・アルバイトは店舗全体の名簿（S.staffs / S.parts）なので、月が変わってもそのまま残る
 */
function carryVends(S: State, month: string, m: MonthData) {
  if (m.vendsFrom) return;
  // 取引先がまだ1件もなく、経費の金額も入っていない月だけ（売上・来客・勤務時間などは入っていてよい）
  const blank = CAT_KEYS.every((c) => !m.vends[c]?.length) && !Object.keys(m.monthly ?? {}).length
    && !Object.values(m.days ?? {}).some((a) => Object.keys(a).some((k) => /^[a-z]{2,3}_\d+$/.test(k)));
  if (!blank) return;
  const from = Object.keys(S.data).filter((k) => /^\d{4}-\d{2}$/.test(k) && k < month).sort().reverse()
    .find((k) => CAT_KEYS.some((c) => S.data[k]?.vends?.[c]?.length));
  if (!from) return;
  const pv = S.data[from].vends;
  CAT_KEYS.forEach((c) => { m.vends[c] = (pv[c] ?? []).map((v) => ({ ...v })); });
  m.vendsFrom = from;
}

/** 月のデータが無ければ作り、足りない項目を補う（日割り入力だった固定費などは月額に直す） */
export function ensureMonth(S: State, month: string) {
  const m = (S.data[month] ??= emptyMonth());
  CAT_KEYS.forEach((c) => (m.vends[c] ??= []));
  carryVends(S, month, m);
  m.shifts ??= {};
  m.duty ??= {};
  S.duties ??= [];
  m.stock ??= { counts: {} };
  m.stock.counts ??= {};
  S.items ??= [];
  if (!m.monthly) {
    m.monthly = {};
    const [y, mo] = month.split("-").map(Number);
    const n = new Date(y, mo, 0).getDate();
    MONTHLY_CATS.forEach((c) => m.vends[c].forEach((v) => {
      const k = c + "_" + v.id;
      const vals = Object.values(m.days).map((a) => num(a[k])).filter((x) => x > 0);
      if (vals.length) m.monthly[k] = Math.round((vals.reduce((q, x) => q + x, 0) / vals.length) * n);
      Object.values(m.days).forEach((a) => delete a[k]);
    }));
  }
}

/* ---------- 数値入力の検証 ---------- */
/** 全角数字を半角にし、数字と小数点だけなら文字列を返す。それ以外の文字があれば null */
export function normalizeNum(raw: string): string | null {
  const s = raw.normalize("NFKC").replace(/[,\s]/g, "");
  return /^\d*\.?\d*$/.test(s) ? s : null;
}

/**
 * 足し算・引き算の式（"1200+850"、"３０００−５００" など）を計算する。数字だけならその値。
 * 全角・カンマ・空白・「円」は直して読む。式として読めない・結果がマイナスのときは null（小数は第2位まで）
 */
export function sumExpr(raw: string): number | null {
  const s = raw.normalize("NFKC").replace(/[−ー―‐]/g, "-").replace(/[,\s円¥]/g, "");
  if (!/^\d*\.?\d+([+-]\d*\.?\d+)*$/.test(s)) return null;
  let v = 0;
  for (const t of s.match(/[+-]?[^+-]+/g) ?? []) v += Number(t);
  if (!Number.isFinite(v) || v < 0) return null;
  return Math.round(v * 100) / 100;
}
/** 式（+ か - を含む）かどうか */
export const isExpr = (raw: string) => /\d\s*[+\-＋－−]\s*\d/.test(raw.normalize("NFKC"));

/* ---------- 取引先名の類似チェック ---------- */
const norm = (s: string) =>
  s.normalize("NFKC").toLowerCase()
    .replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)/g, "")
    .replace(/[\s\u3000・･\-ー_.,、。()]/g, "")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));

function lev(a: string, b: string) {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

export function similar(a: string, b: string) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 2) return false;
  if (x.includes(y) || y.includes(x)) return true;
  return lev(x, y) <= (Math.max(x.length, y.length) >= 6 ? 2 : 1);
}

/* ---------- 編集用パスワード（ブラウザ内の簡易確認） ---------- */
export async function hashPw(p: string) {
  const t = "nikkei-hyo:" + p;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
    return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return "d" + h;
}

/* ---------- 集計 ---------- */
const vsum = (m: MonthData, a: Day, c: string) =>
  (m.vends[c] || []).reduce((q, v) => q + num(a[c + "_" + v.id]), 0);
export const monthlyTotal = (m?: MonthData, cat?: string) =>
  Object.entries(m?.monthly ?? {}).reduce((q, [k, v]) => q + (!cat || k.startsWith(cat + "_") ? num(v) : 0), 0);

/** 分類ごとの仕入れ額（kind: 食材 / 飲料）。円グラフ用 */
export function pieData(S: State, kind: "food" | "drink") {
  const m = S.data[S.month];
  if (!m) return [];
  const acc: Record<string, number> = {};
  (kind === "food" ? ["cf", "rf"] : ["cd", "rd"]).forEach((c) => (m.vends[c] || []).forEach((v) => {
    const amt = Object.values(m.days).reduce((q, a) => q + num(a[c + "_" + v.id]), 0);
    if (amt > 0) { const k = v.cls || "未分類"; acc[k] = (acc[k] || 0) + amt; }
  }));
  return Object.entries(acc).map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
}

/** 勤務の開始・終了時刻（例: 15 と 24）から、22時までの前半と、22時以降の後半の時間に分ける */
export const NIGHT_START = 22;
export function splitHours(start: number, end: number) {
  if (!(end > start)) return { f: 0, b: 0 };
  return { f: Math.max(0, Math.min(end, NIGHT_START) - start), b: Math.max(0, end - Math.max(start, NIGHT_START)) };
}

/* ---------- 休憩時間（複数の時間帯） ---------- */
export type Brk = [number, number]; // [開始, 終了]（時刻。例: 18, 18.5）
/** "18-18.5,20-20.25" のように保存した休憩時間を読み取る */
export function parseBreaks(v: unknown): Brk[] {
  if (typeof v !== "string" || !v) return [];
  return v.split(",").map((x) => x.split("-").map(Number) as Brk).filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s);
}
export const encodeBreaks = (L: Brk[]) => L.map(([s, e]) => `${s}-${e}`).join(",");
/** 重なっている時間帯をまとめる（二重に数えない） */
export function mergeBreaks(L: Brk[]): Brk[] {
  const out: Brk[] = [];
  [...L].sort((a, b) => a[0] - b[0]).forEach(([s, e]) => {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e); else out.push([s, e]);
  });
  return out;
}
/** その日の休憩時間の合計 */
export const breakTotal = (L: Brk[]) => mergeBreaks(L).reduce((q, [s, e]) => q + (e - s), 0);
/** 勤務した時間帯の中にある休憩を、22時までと22時以降に分ける */
export function breakSplit(L: Brk[], ws: number, we: number) {
  let f = 0, b = 0;
  if (!(we > ws)) return { f, b };
  mergeBreaks(L).forEach(([s, e]) => { const x = splitHours(Math.max(s, ws), Math.min(e, we)); f += x.f; b += x.b; });
  return { f, b };
}

/** アルバイトの時給を加算する単位（分）。店舗ごと（本部の「アルバイト給与」で決める） */
export const PT_STEPS = [1, 5, 10, 15, 30, 60] as const;
export const PT_STEP_DEFAULT = 30;
/** 営業日の切り替え時刻（時）。0＝日付どおり。日をまたいで営業する店舗は、閉店後の時刻にする */
/**
 * 役員報酬（月額）：本部が「全店舗設定」で店舗ごとに決める。「○月から○円」の履歴で持ち、その月に効くのは from がその月以前で一番新しいもの。
 * 利益の計算（総経費・営業利益・利益率）だけに入れ、人件費・人件費率・FLには入れない
 */
export type ExecPay = { from: string; v: number };
export const EXEC_MAX = 100_000_000;
export function execAt(S: { exec?: ExecPay[] }, ym: string): number {
  let best: ExecPay | null = null;
  (S.exec ?? []).forEach((e) => { if (e && e.from <= ym && (!best || e.from > best.from)) best = e; });
  return best ? Math.max(0, Number((best as ExecPay).v) || 0) : 0;
}
/** 役員報酬の履歴を確かめてそろえる（月の形・金額・同じ月は後のもの・古い順）。正しくなければ null */
export function normExec(x: unknown): ExecPay[] | null {
  if (!Array.isArray(x) || x.length > 120) return null;
  const m = new Map<string, number>();
  for (const e of x) {
    const from = (e as ExecPay)?.from, v = Number((e as ExecPay)?.v);
    if (typeof from !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(from) || !Number.isInteger(v) || v < 0 || v > EXEC_MAX) return null;
    m.set(from, v);
  }
  return [...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([from, v]) => ({ from, v }));
}

export const DAY_STARTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
export const DAY_START_DEFAULT = 5;
export const dayStartOf = (S: { dayStart?: number }) => ((DAY_STARTS as readonly number[]).includes(S.dayStart as number) ? (S.dayStart as number) : DAY_START_DEFAULT);
/** now の営業日（切り替え時刻より前なら前の日）。日付だけを使うので正午の Date で返す。now は日本時間の時計（jstNow や端末の時計） */
export const bizDateOf = (now: Date, startHour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getHours() < startHour ? 1 : 0), 12);
export const ptStepOf = (S: { ptStep?: number }) => ((PT_STEPS as readonly number[]).includes(S.ptStep as number) ? (S.ptStep as number) : PT_STEP_DEFAULT);
/** 時間（h）を、min 分刻みにする（min 分に満たない端数は切り捨て） */
export const stepMin = (h: number, min: number) => (Math.floor(Math.round(h * 60) / min) * min) / 60; // 時刻は分単位で入るので、まず分に丸める（小数の誤差で1分減らないように）
/** 0.5時間刻みにする（0.5時間に満たない端数は切り捨て） */
export const step05 = (h: number) => Math.floor(h * 2 + 1e-9) / 2;

type Ly = { rows: any[]; monthly: number }; // eslint-disable-line @typescript-eslint/no-explicit-any

function core(S: State, ly: Ly | null) {
  const [y, mo] = S.month.split("-").map(Number), ptStep = ptStepOf(S);
  const n = new Date(y, mo, 0).getDate();
  const D = S.data[S.month] ?? emptyMonth();
  const nz = (v: unknown) => v !== undefined && v !== null && v !== "";
  const tx = 1 / (1 + S.tax / 100); // 売上は税込で入力し、税抜に換算して使う
  /** 税込 → 税抜（1円未満は切り捨て）。rate は税率（%）。割り算の誤差で 1円少なくならないよう、整数の比で計算する */
  const exTax = (v: number, rate: number) => { const x = (v * 100) / (100 + rate); return Math.trunc(x + (x >= 0 ? 1e-7 : -1e-7)); };
  let N = 0;
  for (let d = 1; d <= n; d++) if (!D.closed[d]) N++;
  const odd = N % 2 === 1;
  // 曜日ごとの基準値（元シートに合わせ、営業日数が奇数のとき土曜は1.7）
  const fac = (w: number) => (w >= 1 && w <= 4 ? 0.75 : w === 5 || w === 0 ? 1.25 : odd ? 1.7 : 1.5);
  let sS = 0, sC = 0;
  for (let d = 1; d <= n; d++)
    if (!D.closed[d] && N) { const f = fac(new Date(y, mo - 1, d).getDay()); sS += (S.salesT / N) * f; sC += (S.custT / N) * f; }

  const SL = S.staffs, PL = S.parts, wd = n - S.holiday;
  // 社員の月額（社員給与ページの基本給 ＋ 手当）。社員ごとに、月額 ÷ 所定の出勤日数（月の日数 − 社員公休日数）を1日分とする
  const totSal = SL.reduce((q, p) => q + monthlyPayAt(p, S.month), 0);
  const dayBase = (p: Person) => (wd > 0 ? monthlyPayAt(p, S.month) / wd : 0); // 社員1日あたりの基本額（基本給＋手当）
  // od: 残業のあった日と、その日の残業時間（最低勤務時間を超えた時間。上限をかける前）。本部の給与計算で残業代を出すのに使う
  const st: Record<number, { h: number; ot: number; d: number; cost: number; rest: number; od: { d: number; oh: number }[] }> = {};
  const pt: Record<number, { h: number; hb: number; cost: number; rest: number }> = {}; // hb：うち22時以降（深夜）の勤務時間
  SL.forEach((p) => (st[p.id] = { h: 0, ot: 0, d: 0, cost: 0, rest: 0, od: [] }));
  PL.forEach((p) => (pt[p.id] = { h: 0, hb: 0, cost: 0, rest: 0 }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: any[] = [];
  let last = 0;
  for (let d = 1; d <= n; d++) {
    const a = D.days[d] || {}, w = new Date(y, mo - 1, d).getDay(), cl = !!D.closed[d];
    const g = (k: string) => num(a[k]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r: any = { d, w, cl, a, sc: {}, pcs: {} };
    if (!cl && N) { const f = fac(w); r.tS = (S.salesT / N) * f - (sS - S.salesT) / N; r.tC = (S.custT / N) * f - (sC - S.custT) / N; }
    else { r.tS = 0; r.tC = 0; }
    r.ac = g("c1") + g("c2");
    r.cash = g("g1") + g("g2") + g("o");          // 現金売上（税込）
    // 実績売上：税率別（8%・10%）の対象売上を入力した日は、
    //   税率ごとに 消費税額＝対象売上(税込)−対象売上(税抜)、消費税額＝8%＋10%、実績売上(税抜)＝8%税込＋10%税込−消費税額、実績売上(税込)＝8%税込＋10%税込。
    //   税抜が未入力の税率は、税込から計算した税抜（1円未満切り捨て）を使い、税込が未入力の税率は税抜と同じ金額（消費税0）とみなす。
    // 税率別の入力がない日（以前のデータ）は、これまでどおり 実績売上(税抜)・消費税額（ex・ct）か、現計＋信計＋外売り から税抜を計算する
    r.t8 = g("t8"); r.t10 = g("t10"); r.e8 = g("e8"); r.e10 = g("e10");
    r.hasT = nz(a.t8) || nz(a.t10);
    r.hasN = r.hasT || nz(a.e8) || nz(a.e10);       // 税率別の入力がある日
    r.hasE = nz(a.ex);
    r.sum = r.cash + g("x1") + g("x2");              // 現計＋信計＋外売り（税込）
    if (r.hasN) {
      const pair = (inc: number, ex: number, hasInc: boolean, hasEx: boolean, rate: number) => {
        const e = hasEx ? ex : exTax(inc, rate), i = hasInc ? inc : e;
        return { i, e, tax: i - e };
      };
      const p8 = pair(r.t8, r.e8, nz(a.t8), nz(a.e8), 8), p10 = pair(r.t10, r.e10, nz(a.t10), nz(a.e10), 10);
      r.i8 = p8.i; r.x8 = p8.e; r.tax8 = p8.tax; r.i10 = p10.i; r.x10 = p10.e; r.tax10 = p10.tax;
      r.ct = r.tax8 + r.tax10;
      r.inc = r.i8 + r.i10;
      r.as = r.inc - r.ct;
      r.ex = r.as;
      r.tdiff = r.inc - r.sum;                         // 税率別の税込の合計 と 現計＋信計＋外売り の差（合わないときに知らせる）
    } else {
      r.i8 = 0; r.x8 = 0; r.tax8 = 0; r.i10 = 0; r.x10 = 0; r.tax10 = 0;
      r.ex = g("ex"); r.ct = g("ct");
      if (r.hasE) {
        r.as = r.ex;
        r.inc = r.ex + r.ct;
        r.tdiff = r.inc - r.sum;                       // 税抜＋消費税額 と 現計＋信計＋外売り の差
      } else {
        r.inc = r.sum;
        r.as = exTax(r.inc, S.tax);
        r.tdiff = 0;
      }
    }
    CAT_KEYS.forEach((c) => (r[c] = vsum(D, a, c)));
    r.out = r.cf + r.cd + r.cs + r.ch + r.co;
    r.remit = r.cash - r.out;
    r.food = r.cf + r.cd + r.rf + r.rd;

    let sc = 0, pc = 0, sumS = 0, sumP = 0, sumSf = 0, sumSb = 0, sumPf = 0, sumPb = 0, sumSr = 0, sumPr = 0; // sum*: その日の社員全員・アルバイト全員の合計勤務時間
    SL.forEach((p) => {
      const base = dayBase(p);
      const sws = g("s" + p.id + "st"), swe = g("s" + p.id + "en");
      const q = st[p.id], sh = splitHours(sws, swe), h = sh.f + sh.b; // h: 開始〜終了の時間（残業・半休の判定に使う）
      const sbrs = parseBreaks(a["s" + p.id + "br"]);
      q.rest += breakTotal(sbrs); // その日の休憩時間の合計
      // 表示する勤務時間は、勤務中の休憩を除いた時間
      const sbs = breakSplit(sbrs, sws, swe), nf = Math.max(0, sh.f - sbs.f), nb = Math.max(0, sh.b - sbs.b);
      sumS += nf + nb; sumSf += nf; sumSb += nb; sumSr += sbs.f + sbs.b;
      if (h <= 0) return;
      q.d++; q.h += nf + nb;
      const oh = Math.max(0, h - S.minH);
      let c1 = 0;
      if (q.d > wd) { // 休日出勤
        if (h >= S.minH) c1 = S.holPay; else if (h >= S.minH / 2) c1 = S.holPay / 2;
      } else if (h >= S.minH) { // 通常勤務（残業あり）
        const pay = Math.min(oh, S.maxOT, Math.max(0, S.maxMOT - q.ot));
        c1 = base + pay * S.otRate; q.ot += oh;
        if (oh > 0) q.od.push({ d, oh });
      } else if (h >= S.minH / 2) c1 = base / 2; // 半休
      r.sc[p.id] = c1; q.cost += c1; sc += c1;
    });
    PL.forEach((p) => {
      const ws = g("p" + p.id + "st"), we = g("p" + p.id + "en");
      const { f, b } = splitHours(ws, we);
      const brs = parseBreaks(a["p" + p.id + "br"]);
      pt[p.id].rest += breakTotal(brs); // その日の休憩時間の合計
      const w = wageAt(p, S.month), bs = breakSplit(brs, ws, we); // 時給はその月の時給（履歴があれば）
      // 表示する勤務時間は、勤務中の休憩を除いた時間
      const nf = Math.max(0, f - bs.f), nb = Math.max(0, b - bs.b);
      sumP += nf + nb; sumPf += nf; sumPb += nb; sumPr += bs.f + bs.b;
      if (f + b <= 0) return;
      // 店舗で決めた分（初めは30分）ごとに時給を加算する（端数は切り捨て）。後半（22時以降）は1.25倍。
      // 休憩は、22時までの休憩×通常時給＋22時以降の休憩×通常時給×1.25 を日給から引く
      const pf = Math.max(0, stepMin(f, ptStep) * w - bs.f * w), pb = Math.max(0, stepMin(b, ptStep) * w * 1.25 - bs.b * w * 1.25);
      r.pcs[p.id] = { f: pf, b: pb }; pt[p.id].h += nf + nb; pt[p.id].hb += nb; pt[p.id].cost += pf + pb; pc += pf + pb;
    });
    r.staff = sc; r.ab = pc; r.staffH = sumS; r.partH = sumP; r.staffHf = sumSf; r.staffHb = sumSb; r.partHf = sumPf; r.partHb = sumPb; r.staffR = sumSr; r.partR = sumPr;
    r.cost = r.out + r.rf + r.rd + r.ro + r.ab + r.staff;

    // 昨年同日（保存してある昨年のデータから取得）
    const p = ly?.rows[d - 1];
    r.hasLy = !!p;
    r.ly = p ? p.as : 0;
    r.ly1 = p ? exTax(num(p.a.g1) + num(p.a.x1), S.tax) : 0;
    r.ly2 = p ? exTax(num(p.a.g2) + num(p.a.x2), S.tax) : 0;
    r.lyc1 = p ? num(p.a.c1) : 0;
    r.lyc2 = p ? num(p.a.c2) : 0;
    r.lyc = r.lyc1 + r.lyc2;
    r.lyx = p ? p.cost : 0;
    if (r.as > 0) last = d;
    rows.push(r);
  }

  const SUMK = [...CAT_KEYS, "c1", "c2", "g1", "g2", "x1", "x2", "o", "t8", "t10", "e8", "e10", "i8", "x8", "tax8", "i10", "x10", "tax10", "ex", "ct", "sum", "inc", "tdiff", "tS", "tC", "ac", "cash", "as", "out", "remit", "cost", "food", "staff", "ab", "staffH", "partH", "staffHf", "staffHb", "partHf", "partHb", "staffR", "partR", "ly", "ly1", "ly2", "lyc", "lyc1", "lyc2"];
  const t: Record<string, number> = { doneS: 0, doneC: 0, doneLy: 0, doneLy1: 0, doneLy2: 0, doneLyc: 0, doneLyc1: 0, doneLyc2: 0, doneLyx: 0 };
  SUMK.forEach((k) => (t[k] = 0));
  let cs = 0, ct = 0, cc = 0;
  rows.forEach((r) => {
    if (r.d <= last) { // 入力済みの日までの累計
      cs += r.as; ct += r.tS; cc += r.ac;
      r.cumS = cs; r.cumT = ct; r.cumA = ct ? cs / ct : NaN; r.cumU = cc ? cs / cc : NaN;
      t.doneS += r.tS; t.doneC += r.tC;
      t.doneLy += r.ly; t.doneLy1 += r.ly1; t.doneLy2 += r.ly2;
      t.doneLyc += r.lyc; t.doneLyc1 += r.lyc1; t.doneLyc2 += r.lyc2; t.doneLyx += r.lyx;
    }
    SUMK.forEach((k) => (t[k] += k in r ? r[k] : num(r.a[k])));
  });
  // 固定費・光熱費・広告費は月額を、入力済みの日数ぶんだけ日割りで経費に入れる
  const frac = n ? last / n : 0;
  MONTHLY_CATS.forEach((c) => (t[c] = monthlyTotal(D, c) * frac));
  t.cost += MONTHLY_CATS.reduce((q, c) => q + t[c], 0);
  // 役員報酬（月額）も、月次の経費と同じく入力済みの日数ぶんだけ日割りで総経費に入れる（利益の計算だけ。人件費には入れない）
  t.exec = execAt(S, S.month) * frac;
  t.cost += t.exec;
  if (ly) t.doneLyx += ly.monthly * frac;
  return { rows, t, n, N, odd, last, st, pt, totSal, tx, hasLy: !!ly };
}

/** lyRows：昨年同月の日ごとの計算（すでに計算してあれば渡すと、もう一度計算しない。年間一覧など、たくさんの月を計算するときに速くする） */
export function calc(S: State, lyRows?: Ly["rows"] | null) {
  const [y, mm] = S.month.split("-");
  const pk = `${+y - 1}-${mm}`;
  const pm = S.data[pk];
  const ly = pm ? { rows: lyRows ?? core({ ...S, month: pk }, null).rows, monthly: monthlyTotal(pm) + execAt(S, pk) } : null;
  return core(forMonth(S), ly); // 目標はその月の目標（月ごとの目標があればそれ）
}
export type Calc = ReturnType<typeof calc>;
