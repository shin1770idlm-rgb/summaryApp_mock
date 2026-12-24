/**
 * シフト表の計算（shift-next の lib/period.js を移植）。画面に依存しない。
 * シフトの値は "15-22"（開始-終了。0.5時間刻み、24時以降は 25 のように書く）または "休"。
 */
import type { Calc, MonthData, State } from "./logic";
import { wageAt } from "./logic";

export const WD = ["日", "月", "火", "水", "木", "金", "土"];
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const ymOf = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`; // m は 0〜11
/** 半月の期間を表すキー（m は 0〜11、h は 0=前半 / 1=後半）。shift-next と同じ形 */
export const pkey = (y: number, m: number, h: number) => `${y}-${m + 1}-${h}`;
export type Period = { y: number; m: number; h: number };

/**
 * 希望の提出期間（全店舗共通。本部の「全店舗設定」→「シフト提出期間の設定」で変えられる）。
 * 前半（1〜15日）・後半（16日〜末日）ごとに、受付の始まり a と提出期限 b を、その期間の月から見た月（-1＝前月・0＝当月）と日で持つ。
 * 日がその月にない（31日など）ときは月末にする
 */
export type WinEdge = { m: -1 | 0; d: number };
export type ShiftWin = { h0: { a: WinEdge; b: WinEdge }; h1: { a: WinEdge; b: WinEdge } };
/** 初めの設定：前半(1-15日)=前月8〜23日 / 後半(16日〜末)=前月24日〜当月7日 */
export const DEFAULT_WIN: ShiftWin = { h0: { a: { m: -1, d: 8 }, b: { m: -1, d: 23 } }, h1: { a: { m: -1, d: 24 }, b: { m: 0, d: 7 } } };
const edgeDate = (y: number, m: number, e: WinEdge, end: boolean) => {
  const d = Math.min(e.d, new Date(y, m + e.m + 1, 0).getDate());
  return end ? new Date(y, m + e.m, d, 23, 59, 59) : new Date(y, m + e.m, d);
};
/** その期間（y 年 m 月の前半 h=0／後半 h=1）の提出の受付期間 [始まり, 提出期限（その日の23:59:59）] */
export const win = (y: number, m: number, h: number, cfg: ShiftWin = DEFAULT_WIN): [Date, Date] => {
  const w = h ? cfg.h1 : cfg.h0;
  return [edgeDate(y, m, w.a, false), edgeDate(y, m, w.b, true)];
};
/** 設定の確認：日は1〜31、始まりは期限より前、期限はその期間が始まる前（前半は前月中、後半は当月15日まで）、ほかの期間の受付と重ならない */
export function checkShiftWin(c: unknown): { ok: true; value: ShiftWin } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const edge = (x: unknown, k: string): WinEdge => {
    const o = (x ?? {}) as { m?: unknown; d?: unknown };
    const m = Number(o.m), d = Number(o.d);
    if (m !== -1 && m !== 0) e[k] = "前月か当月を選んでください。";
    else if (!Number.isInteger(d) || d < 1 || d > 31) e[k] = "日は1〜31で入力してください。";
    return { m: m === 0 ? 0 : -1, d: Number.isInteger(d) ? d : 1 };
  };
  const o = (c ?? {}) as { h0?: { a?: unknown; b?: unknown }; h1?: { a?: unknown; b?: unknown } };
  const v: ShiftWin = { h0: { a: edge(o.h0?.a, "h0a"), b: edge(o.h0?.b, "h0b") }, h1: { a: edge(o.h1?.a, "h1a"), b: edge(o.h1?.b, "h1b") } };
  if (Object.keys(e).length) return { ok: false, errors: e };
  // 31日まである月（3月）と、2月を例に確かめる
  for (const [y, m] of [[2027, 2], [2027, 1], [2027, 0]]) {
    for (const h of [0, 1]) {
      const [a, b] = win(y, m, h, v), first = range(y, m, h)[0];
      if (a > b) e["h" + h] = "受付の始まりを、提出期限より前にしてください。";
      else if (b >= first) e["h" + h] = h ? "後半の提出期限は、当月15日までにしてください（後半は16日から始まります）。" : "前半の提出期限は、前月中にしてください（前半は1日から始まります）。";
    }
    // 受付が重ならないこと：前月後半 → 当月前半 → 当月後半 の順に並ぶ
    const p = win(y, m - 1, 1, v), q = win(y, m, 0, v), r = win(y, m, 1, v);
    if (!e.h0 && !e.h1 && (q[0] <= p[1] || r[0] <= q[1])) e.order = "前半と後半の受付期間が重なっています。前月後半の期限 → 前半の受付 → 前半の期限 → 後半の受付 の順になるようにしてください。";
  }
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: v };
}
/** 設定の説明（「前月8日〜前月23日」など） */
export const edgeLabel = (e: WinEdge) => `${e.m ? "前月" : "当月"}${e.d}日`;
/** 期間の日付の一覧 */
export const range = (y: number, m: number, h: number) => {
  const l = new Date(y, m + 1, 0).getDate();
  return [...Array(h ? l - 15 : 15)].map((_, i) => new Date(y, m, (h ? 16 : 1) + i));
};
/** サーバー（UTC）でも日本時間で判定できるよう、日本時間の日時を持つ Date を返す */
export const jstNow = () => new Date(Date.now() + 9 * 36e5 + new Date().getTimezoneOffset() * 6e4);
/** いま提出を受け付けている期間（なければ undefined） */
export function openPeriod(now = jstNow(), cfg: ShiftWin = DEFAULT_WIN): (Period & { a: Date; b: Date }) | undefined {
  for (let o = -1; o <= 2; o++) for (let h = 0; h < 2; h++) {
    const d = new Date(now.getFullYear(), now.getMonth() + o, 1), y = d.getFullYear(), m = d.getMonth(), [a, b] = win(y, m, h, cfg);
    if (now >= a && now <= b) return { y, m, h, a, b };
  }
  return undefined;
}
/** 期間を n 個ずらす（半月単位） */
export const shiftPeriod = ({ y, m, h }: Period, n: number): Period => {
  const a = y * 24 + m * 2 + h + n;
  return { y: Math.floor(a / 24), m: Math.floor((a % 24) / 2), h: a % 2 };
};
export const nowPeriod = (): Period => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth(), h: n.getDate() > 15 ? 1 : 0 }; };

/** 選べる時刻：13〜29.5（0.5刻み） */
export const TIMES = Array.from({ length: 34 }, (_, i) => 13 + i / 2);
export const lab = (v: number) => `${v}（${clock(v)}）`;

/* ---------- シフトの時間の手入力（半角数字・小数点） ---------- */
/** 入力できる時間の範囲（0＝0時 〜 36＝翌12時。24以降は翌日の時刻：25＝翌1時） */
export const T_MIN = 0, T_MAX = 36;
/** 時間（17.5 など）を時刻の表示（17:30）にする。分は四捨五入 */
export function clock(v: number) {
  const t = Math.round(v * 60), h = Math.floor(t / 60), m = t % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}
/** 全角の数字・小数点（．。）を半角にする */
export const toHalfNum = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[．。｡]/g, ".");
/**
 * 入力中の文字を整える：全角→半角にし、空白を除き、数字と小数点（1つ）以外は取り除く。
 * bad：入力できない文字（あれば、その入力は受け付けずにアラートを出す）
 */
export function cleanTimeInput(raw: string): { text: string; bad: string } {
  const h = toHalfNum(raw).replace(/[\s\u3000]+/g, ""); // 空白は黙って取り除く
  let text = "", bad = "", dot = false;
  for (const ch of h) {
    if (ch >= "0" && ch <= "9") text += ch;
    else if (ch === "." && !dot) { text += ch; dot = true; }
    else if ((ch === ":" || ch === "：") && !dot && !text.includes(":")) text += ":"; // 「17:30」の書き方も受け付ける
    else bad += ch;
  }
  return { text, bad };
}
/**
 * 時刻の書き方（「17:30」「17：30」「1730」「930」）を時間の数（17.5・9.5）の文字にする。
 * それ以外（「17.5」「25」など）はそのまま返す。分が60以上など読めないときは null
 */
export function timeText(raw: string): string | null {
  const s = toHalfNum(raw).normalize("NFKC").replace(/[\s]+/g, "");
  let h: number, m: number;
  const c = s.match(/^(\d{1,2}):(\d{1,2})$/), d = s.match(/^(\d{1,2})(\d{2})$/);
  if (c) { h = +c[1]; m = +c[2]; } else if (d && s.length >= 3) { h = +d[1]; m = +d[2]; } else return s.includes(":") ? null : s;
  if (m >= 60) return null;
  return String(Math.round((h + m / 60) * 100) / 100);
}
/** 入力した文字を時間にする（空・小数点だけ・範囲外・小数第3位以下は err）。「17:30」「1730」の書き方も受け付ける */
export function parseTime(text: string): { v: number; err?: undefined } | { v?: undefined; err: string } {
  if (!text || text === ".") return { err: "時間を入力してください。" };
  if (/[:：]/.test(text) || /^\d{3,4}$/.test(text)) {
    const t = timeText(text);
    if (t === null) return { err: "時刻は「17:30」のように、分を60未満で入力してください。" };
    text = t;
  }
  if (/\.\d{3,}$/.test(text)) return { err: "小数は第2位まで入力できます（例：17.5）。" };
  const v = Number(text);
  if (!Number.isFinite(v)) return { err: "時間を半角数字で入力してください。" };
  if (v < T_MIN || v > T_MAX) return { err: `${T_MIN}〜${T_MAX} の間で入力してください（24以降は翌日：25＝翌1時）。` };
  return { v };
}
/** 30分・15分の区切りでない小数（17.3 など）のときの注意 */
export const oddMinute = (v: number) => (v * 4) % 1 !== 0;
const ab = (v?: string) => (v && v.includes("-") ? v.split("-").map(Number) : null);
/** 勤務時間 */
export const hrs = (v?: string) => { const r = ab(v); return r ? r[1] - r[0] : 0; };
/** 22時以降の時間 */
export const nh = (v?: string) => { const r = ab(v); return r ? Math.max(0, r[1] - Math.max(r[0], 22)) : 0; };
/** アルバイトの給与（22時以降は1.25倍） */
export const cost = (v: string | undefined, w: number) => (hrs(v) + nh(v) * 0.25) * w;
export const yenS = (n: number) => "¥" + Math.round(n).toLocaleString("ja-JP");
/** 提出された希望の値が正しいか（13〜29.5、0.5刻み、終了>開始） */
export function validShift(v: string): boolean {
  const [a, b] = String(v).split("-").map(Number);
  return a >= 13 && b <= 29.5 && b > a && (a * 2) % 1 === 0 && (b * 2) % 1 === 0;
}

/* ---------- 日本の祝日（振替休日・国民の休日を含む。春分・秋分は近似式） ---------- */
const pad2 = (n: number) => String(n).padStart(2, "0");
const nthMon = (y: number, m: number, n: number) => 1 + ((8 - new Date(y, m, 1).getDay()) % 7) + (n - 1) * 7;
const hcache: Record<number, Set<string>> = {};
export function holidays(y: number) {
  if (hcache[y]) return hcache[y];
  const k = (m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`, s = new Set<string>(), t = y - 1980;
  const vernal = Math.floor(20.8431 + 0.242194 * t - Math.floor(t / 4)), autumn = Math.floor(23.2488 + 0.242194 * t - Math.floor(t / 4));
  ([[1, 1], [1, nthMon(y, 0, 2)], [2, 11], [3, vernal], [4, 29], [5, 3], [5, 4], [5, 5], [7, nthMon(y, 6, 3)], [9, nthMon(y, 8, 3)], [9, autumn], [10, nthMon(y, 9, 2)], [11, 3], [11, 23]] as [number, number][])
    .forEach(([m, d]) => s.add(k(m, d)));
  if (y >= 2016) s.add(k(8, 11));
  if (y >= 2020) s.add(k(2, 23));
  [...s].forEach((x) => { // 日曜と重なった祝日は、次の平日（祝日でない日）が振替休日
    const d = new Date(x + "T00:00:00");
    if (d.getDay() === 0) { const n = new Date(d); do { n.setDate(n.getDate() + 1); } while (s.has(iso(n))); s.add(iso(n)); }
  });
  for (let m = 0; m < 12; m++) for (let d = 1; d <= 31; d++) { // 前日と翌日が祝日の平日は国民の休日
    const c = new Date(y, m, d);
    if (c.getMonth() !== m || c.getDay() === 0 || s.has(iso(c))) continue;
    if (s.has(iso(new Date(y, m, d - 1))) && s.has(iso(new Date(y, m, d + 1)))) s.add(iso(c));
  }
  return (hcache[y] = s);
}
export const isHoliday = (d: Date) => holidays(d.getFullYear()).has(iso(d));

/* ---------- ポジションの色（10色） ---------- */
export const JC: [string, string][] = [["#2b7bc4", "#000000"], ["#cf3f3f", "#000000"], ["#f59a2e", "#000000"], ["#f5d742", "#000000"], ["#2e8540", "#000000"], ["#7e57c2", "#000000"], ["#3fb8c8", "#000000"], ["#d6458f", "#000000"], ["#a4cf3f", "#000000"], ["#9a6b3f", "#000000"]];
export const CN = ["青", "赤", "オレンジ", "黄", "緑", "紫", "水色", "ピンク", "黄緑", "茶"];
export const PAL = JC.length;
export type Duty = { name: string; c: number };
export const DEFAULT_DUTIES: Duty[] = ["ホール", "刺し場", "火口", "焼き場", "ドリンク", "フリー"].map((name, c) => ({ name, c }));

/* ---------- シフト表の人（社員・アルバイト） ---------- */
export type Member = { key: string; kind: "st" | "pt"; id: number; n: string; w: number; bg?: number; fs?: number };
/** シフト表に並べる人。key は "s1" / "p2"（日計表の勤務時間の項目名と同じ接頭辞）。並び順は S.order（なければ社員→アルバイト） */
export function members(S: State): Member[] {
  const all: Member[] = [
    ...S.staffs.map((p) => ({ key: "s" + p.id, kind: "st" as const, id: p.id, n: p.n, w: 0, bg: p.bg, fs: p.fs })),
    ...S.parts.map((p) => ({ key: "p" + p.id, kind: "pt" as const, id: p.id, n: p.n, w: wageAt(p, S.month), bg: p.bg, fs: p.fs })), // 時給は表示中の月の時給
  ];
  const ord = S.order ?? [];
  const pos = (k: string) => { const i = ord.indexOf(k); return i < 0 ? 1e6 + all.findIndex((x) => x.key === k) : i; };
  return all.sort((a, b) => pos(a.key) - pos(b.key));
}
/** スタッフ名の文字サイズ：指定がなければ、1行に収まる大きさに自動調整（8〜13px） */
const nameUnits = (n: string) => [...n].reduce((a, c) => a + (c.charCodeAt(0) < 256 ? 0.55 : 1), 0);
export const nameFs = (p: { n: string; fs?: number }) => p.fs || Math.max(8, Math.min(13, Math.floor(92 / Math.max(1, nameUnits(p.n)))));

/** 日付のシフト・ポジション */
const md = (S: State, d: Date) => S.data[ymOf(d.getFullYear(), d.getMonth())] as MonthData | undefined;
export const cellOf = (S: State, key: string, d: Date) => md(S, d)?.shifts?.[d.getDate()]?.[key] || "";
export const dutyOf = (S: State, key: string, d: Date) => md(S, d)?.duty?.[d.getDate()]?.[key] || "";

/**
 * 期間（前半・後半）の人件費。shift-next と同じ考え方：
 * - アルバイト：勤務時間 × 時給（22時以降は1.25倍）
 * - 社員：月間の社員人件費を日数で割り、前半・後半に配分。その半月の社員の出勤日数で割った額 × 係数
 *   （勤務10時間以上：1／5時間以上：0.5／5時間未満：0）
 * - 目標売上は、日計表と同じ日割り（曜日の重みつき、定休日を除く）
 */
export function shiftCost(S: State, c: Calc, y: number, m: number) {
  const ym = ymOf(y, m), M = members(S), mon = S.data[ym];
  const empM = mon?.shiftEmp ?? c.totSal;            // 社員の人件費（月間）：入力がなければ、日計表の社員給与の合計
  const nd0 = 15, nd1 = new Date(y, m + 1, 0).getDate() - 15, ndm = nd0 + nd1;
  const avg = ndm ? empM / ndm : 0, b = [avg * nd0, avg * nd1];
  const cell = (k: string, d: Date) => cellOf(S, k, d);
  const attendDays = (h: number) => range(y, m, h).reduce((x, d) => x + M.filter((p) => p.kind === "st" && hrs(cell(p.key, d)) > 0).length, 0);
  const ed = [attendDays(0), attendDays(1)];
  const per = [ed[0] > 0 ? b[0] / ed[0] : 0, ed[1] > 0 ? b[1] / ed[1] : 0];
  const factor = (hh: number) => (hh >= 10 ? 1 : hh >= 5 ? 0.5 : 0);
  const empOf = (p: Member, d: Date) => (p.kind === "st" ? per[d.getDate() > 15 ? 1 : 0] * factor(hrs(cell(p.key, d))) : 0);
  const empDay = (d: Date) => M.reduce((x, p) => x + empOf(p, d), 0);
  const partDay = (d: Date) => M.reduce((x, p) => x + (p.kind === "pt" ? cost(cell(p.key, d), p.w) : 0), 0);
  const albaH = (d: Date) => M.reduce((x, p) => x + (p.kind === "pt" ? hrs(cell(p.key, d)) : 0), 0);
  const dayCost = (d: Date) => partDay(d) + empDay(d);
  const sameMonth = S.month === ym;
  const tgt = (d: Date) => (sameMonth ? c.rows[d.getDate() - 1]?.tS ?? 0 : 0);
  const half = (h: number) => {
    const ds = range(y, m, h);
    const part = ds.reduce((x, d) => x + partDay(d), 0), emp = ds.reduce((x, d) => x + empDay(d), 0), sales = ds.reduce((x, d) => x + tgt(d), 0);
    return { part, emp, total: part + emp, sales };
  };
  return { empM, empOf, empDay, partDay, albaH, dayCost, tgt, h0: half(0), h1: half(1), nd0, nd1, ndm };
}

/** 年間給与（表示中の月を含む「12月〜翌年11月」）。アルバイトのみ */
export function yearPay(S: State, p: Member, y: number, m: number): number {
  if (p.kind !== "pt") return 0;
  const fy = m >= 11 ? y : y - 1;
  let t = 0;
  for (let k = 0; k < 12; k++) {
    const mm = (11 + k) % 12, yy = fy + Math.floor((11 + k) / 12);
    const sh = S.data[ymOf(yy, mm)]?.shifts ?? {};
    Object.values(sh).forEach((row) => { t += cost(row[p.key], p.w); });
  }
  return t;
}

/** 社員⇔アルバイトの変更：別の一覧に移し、シフト・ポジション・日計表の勤務時間の項目名を付け替える。新しい key を返す */
export function changeKind(S: State, key: string): string | null {
  const isSt = key.startsWith("s"), id = +key.slice(1);
  const from = isSt ? S.staffs : S.parts, to = isSt ? S.parts : S.staffs;
  const i = from.findIndex((p) => p.id === id);
  if (i < 0) return null;
  const [p] = from.splice(i, 1);
  const nid = Math.max(0, ...to.map((x) => x.id)) + 1;
  const np = { ...p, id: nid };
  if (isSt) { delete np.sal; np.w = np.w ?? 1200; } else { delete np.w; delete np.wh; np.sal = np.sal ?? 0; }
  to.push(np);
  const nk = (isSt ? "p" : "s") + nid;
  Object.values(S.data).forEach((mon) => {
    Object.values(mon.shifts ?? {}).forEach((row) => { if (key in row) { row[nk] = row[key]; delete row[key]; } });
    Object.values(mon.duty ?? {}).forEach((row) => { if (key in row) { row[nk] = row[key]; delete row[key]; } });
    Object.values(mon.days).forEach((a) => Object.keys(a).forEach((k) => {
      const mm = /^([sp])(\d+)(st|en|f|b|rf|rb|br)$/.exec(k);
      if (mm && mm[1] + mm[2] === key) { a[nk + mm[3]] = a[k]; delete a[k]; }
    }));
  });
  if (S.order) S.order = S.order.map((k) => (k === key ? nk : k));
  return nk;
}

/** 人を削除する（シフト・ポジション・日計表の勤務時間も消す） */
export function removeMember(S: State, key: string) {
  const id = +key.slice(1);
  if (key.startsWith("s")) S.staffs = S.staffs.filter((p) => p.id !== id); else S.parts = S.parts.filter((p) => p.id !== id);
  Object.values(S.data).forEach((mon) => {
    Object.values(mon.shifts ?? {}).forEach((row) => delete row[key]);
    Object.values(mon.duty ?? {}).forEach((row) => delete row[key]);
    Object.values(mon.days).forEach((a) => ["st", "en", "f", "b", "rf", "rb", "br"].forEach((k) => delete a[key + k]));
  });
  if (S.order) S.order = S.order.filter((k) => k !== key);
}
