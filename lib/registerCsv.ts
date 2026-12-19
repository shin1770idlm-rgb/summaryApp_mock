/**
 * レジの「日別売上」CSV（日付・客数・売上高・現計・信計・その他…）を読み、日計表の入力に変える。
 * 1ファイル＝1か月分。日付は「11/1(日)」の形で年がないので、年は選んでもらう（曜日から見当を付ける）。
 * 日計表へは：来客＝客数（前半の欄）、現計(税込)＝現計、信計(税込)＝信計＋その他、内訳10%・8%(税込)＝税率別の売上高。
 * 前半・後半の区別は CSV にないので、すべて前半の欄に入れる
 */

export type RegisterRow = {
  m: number; d: number; dow: string;
  cust: number;   // 客数
  inc: number;    // 売上高(税込)
  exc: number;    // 売上高(税抜)
  cash: number;   // 現計(税込金額)
  card: number;   // 信計(税込金額)
  other: number;  // その他(税込金額)
  t10: number;    // 売上高(税込・10%対象)
  t8: number;     // 売上高(税込・8%対象)
};
export type RegisterFile = { month: number; rows: RegisterRow[]; warn: string[] };

/** 日計表に入れる項目（その日の値） */
export type ImportDay = { c1: number; g1: number; x1: number; t10: number; t8: number };
/** 取り込みで上書きする、日計表の売上・来客の欄（前半・後半・外売りも含む） */
export const SALES_KEYS = ["c1", "c2", "g1", "g2", "x1", "x2", "o", "t8", "t10", "ex", "ct"] as const;

/** CSV の1行を項目に分ける（"…" の中のカンマ・改行・"" に対応） */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c !== "")) out.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== "")) out.push(row);
  return out;
}

const COLS = {
  date: "日付", cust: "客数", inc: "売上高(税込)", exc: "売上高(税抜)",
  cash: "現計(税込金額)", card: "信計(税込金額)", other: "その他(税込金額)",
  t10: "売上高(税込・10%対象)", t8: "売上高(税込・8%対象)",
} as const;
const REQUIRED: (keyof typeof COLS)[] = ["date", "cust", "inc", "cash", "card"];

const n = (v: string | undefined) => { const x = Number(String(v ?? "").replace(/[,¥\s]/g, "")); return Number.isFinite(x) ? x : 0; };

/** レジの日別売上 CSV を読む。形が違うときは Error（理由つき） */
export function readRegisterCsv(text: string): RegisterFile {
  const t = parseCsv(text);
  if (t.length < 2) throw new Error("CSV にデータの行がありません。");
  const head = t[0].map((h) => h.trim());
  const at: Partial<Record<keyof typeof COLS, number>> = {};
  (Object.keys(COLS) as (keyof typeof COLS)[]).forEach((k) => { const i = head.indexOf(COLS[k]); if (i >= 0) at[k] = i; });
  const miss = REQUIRED.filter((k) => at[k] === undefined).map((k) => `「${COLS[k]}」`);
  if (miss.length) throw new Error(`レジの日別売上の CSV ではないようです（${miss.join("・")} の列がありません）。`);
  const get = (r: string[], k: keyof typeof COLS) => (at[k] === undefined ? 0 : n(r[at[k] as number]));
  const rows: RegisterRow[] = [], warn: string[] = [];
  t.slice(1).forEach((r, i) => {
    const ds = (r[at.date as number] ?? "").trim();
    if (!ds || ds === "合計") return;
    const m = /^(\d{1,2})\/(\d{1,2})(?:\((.)\))?/.exec(ds);
    if (!m) { warn.push(`${i + 2}行目：日付「${ds}」が読めないため飛ばしました。`); return; }
    rows.push({
      m: +m[1], d: +m[2], dow: m[3] ?? "",
      cust: get(r, "cust"), inc: get(r, "inc"), exc: get(r, "exc"),
      cash: get(r, "cash"), card: get(r, "card"), other: get(r, "other"),
      t10: get(r, "t10"), t8: get(r, "t8"),
    });
  });
  if (!rows.length) throw new Error("日付の行がありません。");
  const months = [...new Set(rows.map((r) => r.m))];
  if (months.length > 1) throw new Error(`1つのファイルに複数の月（${months.join("月・")}月）が入っています。1か月ずつ取り込んでください。`);
  const seen = new Set<number>();
  rows.forEach((r) => { if (seen.has(r.d)) warn.push(`${r.m}/${r.d} が2回あります（後の行を使います）。`); seen.add(r.d); });
  rows.forEach((r) => { const s = r.cash + r.card + r.other; if (Math.abs(s - r.inc) >= 1) warn.push(`${r.m}/${r.d}：現計＋信計＋その他（${s.toLocaleString("ja-JP")}円）が売上高（${r.inc.toLocaleString("ja-JP")}円）と違います。`); });
  return { month: months[0], rows, warn };
}

const DOW = ["日", "月", "火", "水", "木", "金", "土"];
/** 曜日が全部合う年のうち、今月以前で一番新しい年（見つからなければ今年か去年） */
export function guessYear(f: RegisterFile, now = new Date()): number {
  const cy = now.getFullYear(), cm = now.getMonth() + 1;
  const withDow = f.rows.filter((r) => r.dow);
  for (let y = cy; y >= cy - 15; y--) {
    if (y === cy && f.month > cm) continue;
    if (withDow.every((r) => DOW[new Date(y, f.month - 1, r.d).getDay()] === r.dow)) return y;
  }
  return f.month > cm ? cy - 1 : cy;
}
/** その年で曜日が合わない日（警告用） */
export const dowMismatch = (f: RegisterFile, y: number) => f.rows.filter((r) => r.dow && DOW[new Date(y, f.month - 1, r.d).getDay()] !== r.dow);

/** 日計表に入れる値。売上も客数もない日（休業日など）は入れない */
export function toImportDays(f: RegisterFile): Record<number, ImportDay> {
  const out: Record<number, ImportDay> = {};
  f.rows.forEach((r) => {
    if (!r.inc && !r.cust) return;
    out[r.d] = { c1: r.cust, g1: r.cash, x1: r.card + r.other, t10: r.t10, t8: r.t8 };
  });
  return out;
}

/** 日計表のその日に、売上・来客の入力がすでにあるか */
export const hasSales = (a: Record<string, string | number> | undefined) => !!a && SALES_KEYS.some((k) => a[k] !== undefined && a[k] !== "" && Number(a[k]) !== 0);

/** 税込 → 税抜（1円未満は切り捨て。日計表の計算と同じ） */
const exTax = (v: number, rate: number) => { const x = (v * 100) / (100 + rate); return Math.trunc(x + (x >= 0 ? 1e-7 : -1e-7)); };

/** 取り込む値を日計表の1日分に入れる（売上・来客の欄は入れ直し、ほかの入力はそのまま） */
export function mergeDay(a: Record<string, string | number> | undefined, v: ImportDay): Record<string, string | number> {
  const out: Record<string, string | number> = { ...(a ?? {}) };
  SALES_KEYS.forEach((k) => delete out[k]);
  out.c1 = String(v.c1); out.g1 = String(v.g1); out.x1 = String(v.x1);
  if (v.t10 || v.t8) {
    out.t10 = String(v.t10); out.t8 = String(v.t8); // 税率別の売上（以前の内訳の欄。元のデータとして残す）
    // 日計表の 実績売上（税抜）と消費税額：8%・10%をそれぞれ税抜にして（1円未満切り捨て）足し、税込との差を消費税額にする
    const ex = exTax(v.t8, 8) + exTax(v.t10, 10);
    out.ex = String(ex); out.ct = String(v.t8 + v.t10 - ex);
  }
  return out;
}

/** サーバー側の検証：日（1〜月末）と、0 以上の整数（上限つき）だけ通す */
export function checkImportDays(v: unknown, days: number): Record<number, ImportDay> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<number, ImportDay> = {};
  const ok = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e9;
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    const d = Number(k);
    if (!Number.isInteger(d) || d < 1 || d > days || !raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (!(["c1", "g1", "x1", "t10", "t8"] as const).every((f) => ok(r[f]))) return null;
    out[d] = { c1: r.c1 as number, g1: r.g1 as number, x1: r.x1 as number, t10: r.t10 as number, t8: r.t8 as number };
  }
  return Object.keys(out).length ? out : null;
}
