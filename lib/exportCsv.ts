/**
 * データ出力：日計表を、画面と同じ項目・同じ並び・同じ名前のまま CSV にする（1日1行、最後に月合計の行）。
 * 1ファイル＝1店舗の1か月。Excel でそのまま開けるよう、UTF-8（BOM付き）・改行 CRLF。
 * 金額は桁区切りなしの数値、率は % の数値（例：32.5）、時間は時間単位の小数（例：7.5）
 */
import { CATS, DOW, State, Vendor, ach, breakSplit, breakTotal, calc, parseBreaks, splitHours } from "./logic";

type Cell = string | number | null | undefined;
/**
 * 1セルを CSV にする。文字（取引先名・スタッフ名など）が = + - @ やタブ・改行で始まるときは、
 * Excel が式として動かさないよう、先頭に ' を付ける（CSV インジェクション対策。数値はそのまま）
 */
const esc = (v: Cell) => {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** 表を CSV の文字列にする（先頭に BOM） */
export const toCsv = (head: string[], rows: Cell[][]) => "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";

const r0 = (v: number) => (Number.isFinite(v) ? Math.round(v) : "");
const h2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : "");
const pc = (v: number) => (Number.isFinite(v) ? Math.round(v * 1000) / 10 : ""); // 比率 → %（小数1桁）
const div = (a: number, b: number) => (b ? a / b : NaN);
const num = (v: unknown) => +(v as number) || 0;
const hhmm = (h: unknown) => { if (h === undefined || h === null || h === "") return ""; const m = Math.round(num(h) * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };

/** 日計表の画面に出る経費の項目（上から順） */
const DAY_CATS = ["cf", "cd", "cs", "ch", "co", "rf", "rd", "ro"];

/* eslint-disable @typescript-eslint/no-explicit-any */
type Col = { h: string; d: (r: any) => Cell; t: Cell };

/** 1店舗・1か月の日計表を CSV にする（S.month が対象の月）。給与・人件費も出す */
export function dayTableCsv(S: State): string {
  const c = calc(S), t = c.t, mo = S.month, D = S.data[mo];
  const x = (r: any, k: string) => num(r.a[k]);
  const cols: Col[] = [];
  const add = (h: string, d: (r: any) => Cell, tot: Cell = "") => cols.push({ h, d, t: tot });
  const half = (h: string, k1: string, k2: string, f: (r: any, k: string) => Cell, tf: (k: string) => Cell) => { add(h + "_前半", (r) => f(r, k1), tf(k1)); add(h + "_後半", (r) => f(r, k2), tf(k2)); };
  const ly = (v: number) => (c.hasLy ? r0(v) : "");

  // 表の上の見出し
  add("日付", (r) => `${mo}-${String(r.d).padStart(2, "0")}`, "月合計");
  add("曜日", (r) => DOW[r.w]);
  add("店休日", (r) => (r.cl ? "休" : ""));
  add("天候", (r) => (r.a.w as string) ?? "");
  // 来客
  add("目標来客", (r) => (r.cl ? "休" : r0(r.tC)), r0(t.tC));
  const dayMode = S.salesInput === "day"; // 1日合計で入力する店舗：来客・現計・信計を1日の数で出す（前半・後半の列は出さない）
  if (dayMode) add("来客", (r) => x(r, "c1") + x(r, "c2"), t.c1 + t.c2);
  else half("来客", "c1", "c2", (r, k) => x(r, k), (k) => t[k]);
  add("実績来客", (r) => r.ac, t.ac);
  add("来客達成率(%)", (r) => pc(ach(r.ac, r.tC)), pc(ach(t.ac, t.doneC)));
  if (!dayMode) half("昨年来客", "lyc1", "lyc2", (r, k) => (r.hasLy ? r0(r[k]) : ""), (k) => ly(t[k]));
  add("昨年来客計", (r) => (r.hasLy ? r0(r.lyc) : ""), ly(t.lyc));
  add("昨年来客対比(%)", (r) => pc(ach(r.ac, r.lyc)), pc(ach(t.ac, t.doneLyc)));
  // 売上
  add("目標売上(税抜)", (r) => (r.cl ? "休" : r0(r.tS)), r0(t.tS));
  // 売上：日計表と同じ並び
  if (dayMode) {
    add("現計(税込)", (r) => x(r, "g1") + x(r, "g2"), t.g1 + t.g2);
    add("信計(税込)", (r) => x(r, "x1") + x(r, "x2"), t.x1 + t.x2);
  } else {
    half("現計(税込)", "g1", "g2", (r, k) => x(r, k), (k) => t[k]);
    half("信計(税込)", "x1", "x2", (r, k) => x(r, k), (k) => t[k]);
    add("売上計(税込)_前半", (r) => x(r, "g1") + x(r, "x1"), t.g1 + t.x1);
    add("売上計(税込)_後半", (r) => x(r, "g2") + x(r, "x2"), t.g2 + t.x2);
  }
  add("外売り(税込)", (r) => x(r, "o"), t.o);
  // 税率別の売上（日計表と同じ並び。税抜が未入力の日は、税込から計算した税抜）
  add("8%対象売上(税込)", (r) => (r.hasN ? r.i8 : ""), t.i8);
  add("8%対象売上(税抜)", (r) => (r.hasN ? r.x8 : ""), t.x8);
  add("8%消費税額", (r) => (r.hasN ? r.tax8 : ""), t.tax8);
  add("10%対象売上(税込)", (r) => (r.hasN ? r.i10 : ""), t.i10);
  add("10%対象売上(税抜)", (r) => (r.hasN ? r.x10 : ""), t.x10);
  add("10%消費税額", (r) => (r.hasN ? r.tax10 : ""), t.tax10);
  add("消費税額", (r) => (r.hasN || r.hasE ? r.ct : ""), t.ct);
  add("実績売上(税抜)", (r) => r.as, t.as);
  add("実績売上(税込)", (r) => r.inc, t.inc);
  add("売上達成率(%)", (r) => pc(ach(r.as, r.tS)), pc(ach(t.as, t.doneS)));
  if (!dayMode) half("昨年売上(税抜)", "ly1", "ly2", (r, k) => (r.hasLy ? r0(r[k]) : ""), (k) => ly(t[k]));
  add("昨年売上計", (r) => (r.hasLy ? r0(r.ly) : ""), ly(t.ly));
  add("昨年売上対比(%)", (r) => pc(ach(r.as, r.ly)), pc(ach(t.as, t.doneLy)));
  // 客単価
  add("客単価(税抜)", (r) => (r.ac && r.as ? r0(r.as / r.ac) : ""), r0(div(t.as, t.ac)));
  const du = (g: number, cc: number) => r0(div(g * c.tx, cc));
  if (!dayMode) {
    add("詳細客単価_前半", (r) => du(x(r, "g1") + x(r, "x1"), x(r, "c1")), du(t.g1 + t.x1, t.c1));
    add("詳細客単価_後半", (r) => du(x(r, "g2") + x(r, "x2"), x(r, "c2")), du(t.g2 + t.x2, t.c2));
    add("昨年客単価_前半", (r) => (r.hasLy ? r0(div(r.ly1, r.lyc1)) : ""), c.hasLy ? r0(div(t.ly1, t.lyc1)) : "");
    add("昨年客単価_後半", (r) => (r.hasLy ? r0(div(r.ly2, r.lyc2)) : ""), c.hasLy ? r0(div(t.ly2, t.lyc2)) : "");
  }
  add("昨年客単価計", (r) => (r.hasLy ? r0(div(r.ly, r.lyc)) : ""), c.hasLy ? r0(div(t.ly, t.lyc)) : "");
  // 現金
  add("飲食原価", (r) => r0(r.food), r0(t.food));
  add("人件費", (r) => r0(r.staff + r.ab), r0(t.staff + t.ab)); // 社員＋アルバイト
  add("FL(%)", (r) => pc(div(r.food + r.staff + r.ab, r.as)), pc(div(t.food + t.staff + t.ab, t.as)));
  add("粗利益（人件費含む）", (r) => r0(r.as - r.food - r.staff - r.ab), r0(t.as - t.food - t.staff - t.ab)); // 実績売上(税抜)−飲食原価−人件費
  add("現金経費計", (r) => r.out, t.out);
  add("現金売上(税込)", (r) => r.cash, t.cash);
  add("送金金額", (r) => r.remit, t.remit);
  // 経費（取引先ごと → 合計）
  DAY_CATS.forEach((cat) => {
    const vv = (D?.vends?.[cat] ?? []) as Vendor[];
    vv.forEach((v) => { const k = cat + "_" + v.id; add(`${CATS[cat]}_${v.n}`, (r) => (r.a[k] === undefined || r.a[k] === "" ? "" : x(r, k)), c.rows.reduce((q: number, r: any) => q + x(r, k), 0)); });
    add(`${CATS[cat]}_合計`, (r) => r[cat], t[cat]);
  });
  add("飲食原価(経費の下)", (r) => r0(r.food), r0(t.food)); // 日計表の2か所目の「飲食原価」（同じ値）
  add("当日飲食原価率(%)", (r) => pc(div(r.food, r.as)), pc(div(t.food, t.as)));
  // 勤怠（社員 → アルバイト）
  (["st", "pt"] as const).forEach((kind) => {
    const L = kind === "st" ? S.staffs : S.parts, pre = kind === "st" ? "s" : "p", kn = kind === "st" ? "社員" : "アルバイト";
    const key = kind === "st" ? "staff" : "ab", hk = kind === "st" ? "staffH" : "partH", hr = kind === "st" ? "staffR" : "partR";
    L.forEach((m) => {
      const q = (kind === "st" ? c.st[m.id] : c.pt[m.id]) as { h: number; cost: number; rest: number; ot?: number; d?: number } | undefined;
      const sk = pre + m.id + "st", ek = pre + m.id + "en", bk = pre + m.id + "br", nm = `${kn}_${m.n}`;
      const work = (r: any) => {
        const ws = x(r, sk), we = x(r, ek);
        if (r.a[sk] === undefined || r.a[sk] === "" || !(we > ws)) return "";
        const sh = splitHours(ws, we), bs = breakSplit(parseBreaks(r.a[bk]), ws, we);
        return h2(Math.max(0, sh.f - bs.f) + Math.max(0, sh.b - bs.b));
      };
      add(nm + "_開始時間", (r) => hhmm(r.a[sk]));
      add(nm + "_終了時間", (r) => hhmm(r.a[ek]));
      add(nm + "_勤務時間", work, h2(q?.h ?? 0));
      add(nm + "_休憩時間", (r) => { const b = breakTotal(parseBreaks(r.a[bk])); return b ? h2(b) : ""; }, h2(q?.rest ?? 0));
      if (kind === "st") add(nm + "_給与", (r) => r0(r.sc[m.id] || 0), r0(q?.cost ?? 0));
      else { add(nm + "_給与_前半", (r) => r0(r.pcs[m.id]?.f || 0)); add(nm + "_給与_後半", (r) => r0(r.pcs[m.id]?.b || 0), r0(q?.cost ?? 0)); }
    });
    add(kn + "人件費", (r) => r0(r[key]), r0(t[key]));
    add(kn + "_前半の合計勤務時間", (r) => h2(r[hk + "f"]), h2(t[hk + "f"]));
    add(kn + "_後半の合計勤務時間", (r) => h2(r[hk + "b"]), h2(t[hk + "b"]));
    add(kn + "合計勤務時間", (r) => h2(r[hk]), h2(t[hk]));
    add(kn + "合計休憩時間", (r) => h2(r[hr]), h2(t[hr]));
    add(kn + "人件費率(%)", (r) => pc(div(r[key], r.as)), pc(div(t[key], t.as)));
  });
  add("人件費計", (r) => r0(r.staff + r.ab), r0(t.staff + t.ab));
  add("人件費率(%)", (r) => pc(div(r.staff + r.ab, r.as)), pc(div(t.staff + t.ab, t.as)));

  return toCsv(cols.map((k) => k.h), [...c.rows.map((r: any) => cols.map((k) => k.d(r))), cols.map((k) => k.t)]);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** ファイル名に使えない文字を除く */
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() || "店舗";
/** 1店舗・1か月のファイル名（例：南柏店_日計表_2026-11.csv） */
export const dayTableFile = (store: string, month: string) => `${safeName(store)}_日計表_${month}.csv`;

/** from〜to の "YYYY-MM"（最大36か月） */
export function monthsBetween(from: string, to: string): string[] {
  const [fy, fm] = from.split("-").map(Number), [ty, tm] = to.split("-").map(Number);
  const out: string[] = [];
  for (let y = fy, m = fm; (y < ty || (y === ty && m <= tm)) && out.length < 36; m === 12 ? (y++, m = 1) : m++) out.push(`${y}-${String(m).padStart(2, "0")}`);
  return out;
}
