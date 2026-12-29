/**
 * シフト表の計算（shift-next の lib/period.js を移植）。画面に依存しない。
 * シフトの値は "15-22"（開始-終了。0.5時間刻み、24時以降は 25 のように書く）または "休"。
 */
import type { Calc, MonthData, State } from "./logic";
import { wageAt } from "./logic";

export const WD = ["日", "月", "火", "水", "木", "金", "土"];
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const ymOf = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`; // m は 0〜11
/**
 * シフトの期間（店舗ごと。本部の「全店舗設定」で決める）。1回分の日数は、
 *  half＝半月（1〜15日・16日〜末日）／ten＝10日ごと（1〜10日・11〜20日・21日〜末日）／month＝1か月／week＝1週間（店舗ごとに決めた曜日から。月末で区切る）。
 * 期間は { y, m（0〜11）, h（その月の何番目の期間か。0から） } で表す
 */
export type ShiftUnit = "half" | "ten" | "month" | "week";
export const UNITS: ShiftUnit[] = ["week", "ten", "half", "month"];
export const UNIT_LABEL: Record<ShiftUnit, string> = { week: "1週間", ten: "10日ごと", half: "半月", month: "1か月" };
export const UNIT_NOTE: Record<ShiftUnit, string> = { week: "決めた曜日から7日間（月をまたぐ週は月末で区切ります）", ten: "1〜10日・11〜20日・21日〜末日", half: "1〜15日・16日〜末日", month: "1日〜末日" };
export type Period = { y: number; m: number; h: number };

/**
 * 希望の提出期間。半月・10日ごと・1か月は、期間ごとに受付の始まり a と提出期限 b を、その期間の月から見た月（-1＝前月・0＝当月）と日で持つ（e[期間の番号]）。
 * 日がその月にない（31日など）ときは月末にする。1週間は、期間の開始日の wk.a 日前から wk.b 日前（その日の23:59）まで受け付ける
 */
export type WinEdge = { m: -1 | 0; d: number };
export type WinPair = { a: WinEdge; b: WinEdge };
export type ShiftWin = {
  unit: ShiftUnit; e: WinPair[]; wd: number; wk: { a: number; b: number };
  /** 提出期限の延長（期間のキー → 延ばした日数の合計）。店長・本部がシフト表から延ばす。設定とは別に保存し、読むときに付ける */
  x?: Record<string, number>;
  /** 延長の途中で締め切った日時（期間のキー → 日本時間の "YYYY-MM-DDTHH:mm:ss"）。あればその時点で受付を終える */
  xc?: Record<string, string>;
};
const E = (am: -1 | 0, ad: number, bm: -1 | 0, bd: number): WinPair => ({ a: { m: am, d: ad }, b: { m: bm, d: bd } });
/** 期間の日数を変えたときの初めの受付期間 */
export const DEFAULT_EDGES: Record<Exclude<ShiftUnit, "week">, WinPair[]> = {
  half: [E(-1, 8, -1, 23), E(-1, 24, 0, 7)],
  ten: [E(-1, 12, -1, 22), E(-1, 23, 0, 3), E(0, 4, 0, 11)],
  month: [E(-1, 5, -1, 20)],
};
export const DEFAULT_WK = { a: 13, b: 7 };
/** 初めの設定：半月。前半(1-15日)=前月8〜23日 / 後半(16日〜末)=前月24日〜当月7日 */
export const DEFAULT_WIN: ShiftWin = { unit: "half", e: DEFAULT_EDGES.half, wd: 1, wk: DEFAULT_WK };
/** 設定を、別の日数に切り替える（受付期間はその日数の初めの設定にする） */
export const withUnit = (w: ShiftWin, unit: ShiftUnit): ShiftWin => ({ ...w, unit, e: unit === "week" ? [] : w.unit === unit ? w.e : DEFAULT_EDGES[unit] });

/** その月の期間の開始日（日にち）の一覧 */
export const starts = (y: number, m: number, cfg: ShiftWin = DEFAULT_WIN): number[] => {
  if (cfg.unit === "half") return [1, 16];
  if (cfg.unit === "ten") return [1, 11, 21];
  if (cfg.unit === "month") return [1];
  const l = new Date(y, m + 1, 0).getDate(), out = [1];
  for (let d = 2; d <= l; d++) if (new Date(y, m, d).getDay() === cfg.wd) out.push(d);
  return out;
};
/** その月の期間の数 */
export const periodCount = (y: number, m: number, cfg: ShiftWin = DEFAULT_WIN) => starts(y, m, cfg).length;
/** 期間の日付の一覧 */
export const range = (y: number, m: number, h: number, cfg: ShiftWin = DEFAULT_WIN) => {
  const s = starts(y, m, cfg), a = s[Math.min(h, s.length - 1)], b = h + 1 < s.length ? s[h + 1] - 1 : new Date(y, m + 1, 0).getDate();
  return [...Array(b - a + 1)].map((_, i) => new Date(y, m, a + i));
};
/** 期間を表すキー。半月は今までと同じ形（2026-12-0＝12月前半）。ほかは日数の頭文字と開始日（2026-12-t11＝12月11日からの10日、2026-12-w7＝12月7日からの週、2026-12-m1＝12月） */
export const pkey = (y: number, m: number, h: number, cfg: ShiftWin = DEFAULT_WIN) =>
  cfg.unit === "half" ? `${y}-${m + 1}-${h}` : `${y}-${m + 1}-${cfg.unit[0]}${starts(y, m, cfg)[h] ?? 1}`;
export const PKEY_RE = /^\d{4}-([1-9]|1[0-2])-([01]|[twm]([1-9]|[12]\d|3[01]))$/;
/** 期間の名前（前半・上旬・第2週 など。1か月は空） */
export const periodName = ({ h }: Period, cfg: ShiftWin = DEFAULT_WIN) =>
  cfg.unit === "half" ? (h ? "後半" : "前半") : cfg.unit === "ten" ? ["上旬", "中旬", "下旬"][h] ?? "" : cfg.unit === "week" ? `第${h + 1}週` : "";
/** 「2027年1月 前半（1日〜15日）」のような説明 */
export const periodLabel = (p: Period, cfg: ShiftWin = DEFAULT_WIN, withYear = true) => {
  const ds = range(p.y, p.m, p.h, cfg), n = periodName(p, cfg), a = ds[0], b = ds[ds.length - 1];
  const dd = (d: Date) => cfg.unit === "week" ? `${d.getDate()}日（${WD[d.getDay()]}）` : `${d.getDate()}日`;
  return `${withYear ? `${p.y}年` : ""}${p.m + 1}月${n ? " " + n : ""}（${dd(a)}〜${dd(b)}）`;
};
/** 「1月前半」のような短い名前 */
export const periodShort = (p: Period, cfg: ShiftWin = DEFAULT_WIN) => {
  if (cfg.unit === "week") { const ds = range(p.y, p.m, p.h, cfg); return `${p.m + 1}/${ds[0].getDate()}〜${p.m + 1}/${ds[ds.length - 1].getDate()}`; }
  return `${p.m + 1}月${periodName(p, cfg)}`;
};

const edgeDate = (y: number, m: number, e: WinEdge, end: boolean) => {
  const d = Math.min(e.d, new Date(y, m + e.m + 1, 0).getDate());
  return end ? new Date(y, m + e.m, d, 23, 59, 59) : new Date(y, m + e.m, d);
};
/** その期間の、延長する前の受付期間 [始まり, 提出期限（その日の23:59:59）] */
export const baseWin = (y: number, m: number, h: number, cfg: ShiftWin = DEFAULT_WIN): [Date, Date] => {
  if (cfg.unit === "week") {
    const s = starts(y, m, cfg)[h] ?? 1;
    return [new Date(y, m, s - cfg.wk.a), new Date(y, m, s - cfg.wk.b, 23, 59, 59)];
  }
  const w = cfg.e[h] ?? cfg.e[cfg.e.length - 1];
  return [edgeDate(y, m, w.a, false), edgeDate(y, m, w.b, true)];
};
/** その期間の提出期限を延ばした日数（延ばしていなければ 0） */
export const extOf = (p: Period, cfg: ShiftWin = DEFAULT_WIN) => cfg.x?.[pkey(p.y, p.m, p.h, cfg)] ?? 0;
/** d の n 日後の 23:59:59 */
export const dayEnd = (d: Date, n = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 23, 59, 59);
/** 日本時間の日時（jstNow の形の Date）を "YYYY-MM-DDTHH:mm:ss" にする／戻す（サーバーと画面で同じ日時になる） */
const z2 = (n: number) => String(n).padStart(2, "0");
export const wallStr = (d: Date) => `${d.getFullYear()}-${z2(d.getMonth() + 1)}-${z2(d.getDate())}T${z2(d.getHours())}:${z2(d.getMinutes())}:${z2(d.getSeconds())}`;
export const WALL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;
export const wallParse = (s: string): Date | null => { const r = WALL_RE.exec(s); return r ? new Date(+r[1], +r[2] - 1, +r[3], +r[4], +r[5], +r[6]) : null; };
/** 延長の途中で締め切った日時（締め切っていなければ null） */
export const closedAt = (p: Period, cfg: ShiftWin = DEFAULT_WIN): Date | null => { const c = cfg.xc?.[pkey(p.y, p.m, p.h, cfg)]; return c ? wallParse(c) : null; };
/** その期間の提出の受付期間 [始まり, 提出期限（その日の23:59:59。延長していれば延ばした後。延長の途中で締め切っていれば、その日時）] */
export const win = (y: number, m: number, h: number, cfg: ShiftWin = DEFAULT_WIN): [Date, Date] => {
  const [a, b] = baseWin(y, m, h, cfg), n = extOf({ y, m, h }, cfg), c = n ? closedAt({ y, m, h }, cfg) : null;
  const e = n ? dayEnd(b, n) : b;
  return [a, c && c < e ? c : e];
};
/** 日にちの差（a から b まで何日。時刻は見ない） */
export const dayDiff = (a: Date, b: Date) => Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime() - new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()) / 864e5);
/**
 * 延長の状態：cur＝延ばした日数の合計、closed＝途中で締め切った日時、
 * inExt＝いま延長した分の受付中（元の期限を過ぎ、延長後の期限より前で、締め切っていない）＝締め切れる
 */
export function extState(p: Period, cfg: ShiftWin = DEFAULT_WIN, now = jstNow()) {
  const b0 = baseWin(p.y, p.m, p.h, cfg)[1], cur = extOf(p, cfg), closed = cur ? closedAt(p, cfg) : null, end = cur ? dayEnd(b0, cur) : b0;
  return { b0, cur, closed, end, inExt: cur > 0 && !closed && now > b0 && now <= end };
}
/** 延ばした後の日数の合計（締め切った後に延ばし直すときは、締め切った日から数える） */
export const extTotal = (p: Period, cfg: ShiftWin, add: number) => {
  const { b0, cur, closed } = extState(p, cfg);
  return closed ? Math.max(0, dayDiff(b0, closed)) + add : cur + add;
};
/** 延ばせる日数の合計の上限（延長後の期限は、その期間の最終日まで。31日まで） */
export const EXT_MAX = 31;
export const extMax = (p: Period, cfg: ShiftWin = DEFAULT_WIN) => {
  const b = baseWin(p.y, p.m, p.h, cfg)[1], ds = range(p.y, p.m, p.h, cfg), last = ds[ds.length - 1];
  const n = Math.round((new Date(last.getFullYear(), last.getMonth(), last.getDate()).getTime() - new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()) / 864e5);
  return Math.max(0, Math.min(EXT_MAX, n));
};
/** 期間のキーから期間を戻す（いまの設定の日数で作ったキーでなければ null） */
export function periodFromKey(key: string, cfg: ShiftWin = DEFAULT_WIN): Period | null {
  const r = /^(\d{4})-(\d{1,2})-/.exec(key);
  if (!r || !PKEY_RE.test(key)) return null;
  const y = +r[1], m = +r[2] - 1;
  for (let h = 0; h < periodCount(y, m, cfg); h++) if (pkey(y, m, h, cfg) === key) return { y, m, h };
  return null;
}
/** 設定の説明（「前月8日」など） */
export const edgeLabel = (e: WinEdge) => `${e.m ? "前月" : "当月"}${e.d}日`;
/** 期間ごとの受付期間の短い説明（「前月8日〜前月23日」「開始日の13日前〜7日前」） */
export const winLine = (w: ShiftWin, i: number) => w.unit === "week" ? `開始日の${w.wk.a}日前〜${w.wk.b}日前` : w.e[i] ? `${edgeLabel(w.e[i].a)}〜${edgeLabel(w.e[i].b)}` : "";
/** 期間ごとの名前（設定の画面で使う） */
export const slotNames = (unit: ShiftUnit): string[] =>
  unit === "half" ? ["前半（1日〜15日）", "後半（16日〜末日）"] : unit === "ten" ? ["上旬（1日〜10日）", "中旬（11日〜20日）", "下旬（21日〜末日）"] : unit === "month" ? ["1か月（1日〜末日）"] : ["各週"];

/**
 * 設定の確認（以前の { h0, h1 } の形も半月として受け付ける）。
 * 半月・10日ごと・1か月：日は1〜31、始まりは期限より前、期限はその期間が始まる前、前の期間の受付と重ならない。
 * 1週間：曜日は日〜土、期限は開始日の1〜60日前、受付の始まりは期限と同じ日かそれより前（60日前まで）
 */
export function checkShiftWin(c: unknown): { ok: true; value: ShiftWin } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const o = (c ?? {}) as { unit?: unknown; e?: unknown; wd?: unknown; wk?: { a?: unknown; b?: unknown }; h0?: unknown; h1?: unknown };
  const old = o.unit === undefined && o.h0 !== undefined;
  const unit: ShiftUnit = old ? "half" : (UNITS as unknown[]).includes(o.unit) ? (o.unit as ShiftUnit) : (e.unit = "日数を選んでください。", "half");
  const edge = (x: unknown, k: string): WinEdge => {
    const q = (x ?? {}) as { m?: unknown; d?: unknown };
    const m = Number(q.m), d = Number(q.d);
    if (m !== -1 && m !== 0) e[k] = "前月か当月を選んでください。";
    else if (!Number.isInteger(d) || d < 1 || d > 31) e[k] = "日は1〜31で入力してください。";
    return { m: m === 0 ? 0 : -1, d: Number.isInteger(d) ? d : 1 };
  };
  const wd = o.wd === undefined ? 1 : Number(o.wd);
  if (!Number.isInteger(wd) || wd < 0 || wd > 6) e.wd = "曜日を選んでください。";
  const wa = o.wk?.a === undefined ? DEFAULT_WK.a : Number(o.wk.a), wb = o.wk?.b === undefined ? DEFAULT_WK.b : Number(o.wk.b);
  if (unit === "week") {
    if (!Number.isInteger(wb) || wb < 1 || wb > 60) e.wkb = "提出期限は、開始日の1〜60日前で入力してください。";
    if (!Number.isInteger(wa) || wa < 1 || wa > 60) e.wka = "受付の始まりは、開始日の1〜60日前で入力してください。";
    else if (!e.wkb && wa < wb) e.wk = "受付の始まりを、提出期限と同じ日かそれより前にしてください（○日前の数を大きく）。";
  }
  const n = unit === "week" ? 0 : DEFAULT_EDGES[unit].length;
  const raw = old ? [o.h0, o.h1] : Array.isArray(o.e) ? o.e : [];
  if (unit !== "week" && raw.length !== n) e.unit = e.unit ?? "期間の数が合いません。";
  const list: WinPair[] = unit === "week" ? [] : [...Array(n)].map((_, i) => {
    const x = (raw[i] ?? {}) as { a?: unknown; b?: unknown };
    return { a: edge(x.a, `p${i}a`), b: edge(x.b, `p${i}b`) };
  });
  const v: ShiftWin = { unit, e: list, wd: e.wd ? 1 : wd, wk: { a: Number.isInteger(wa) ? wa : DEFAULT_WK.a, b: Number.isInteger(wb) ? wb : DEFAULT_WK.b } };
  if (Object.keys(e).length) return { ok: false, errors: e };
  if (unit !== "week") {
    // 31日まである月（3月）と、2月・1月を例に確かめる
    for (const [y, m] of [[2027, 2], [2027, 1], [2027, 0]]) {
      for (let h = 0; h < n; h++) {
        const [a, b] = win(y, m, h, v), first = range(y, m, h, v)[0];
        if (a > b) e["p" + h] = "受付の始まりを、提出期限より前にしてください。";
        else if (b >= first) e["p" + h] = `提出期限は、その期間が始まる${first.getDate() === 1 ? "前（前月中）" : `${first.getDate()}日より前`}にしてください。`;
      }
      // 受付が重ならないこと：前月の最後の期間 → この月の期間 の順に並ぶ
      const seq = [win(y, m - 1, n - 1, v), ...[...Array(n)].map((_, h) => win(y, m, h, v))];
      if (!Object.keys(e).length && seq.some((w, i) => i > 0 && w[0] <= seq[i - 1][1])) e.order = "期間ごとの受付期間が重なっています。前の期間の提出期限 → 次の期間の受付の始まり の順になるようにしてください。";
    }
  }
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: v };
}
/** 保存されている設定を読む（以前の形も読む。おかしいときは null） */
export const parseShiftWin = (x: unknown): ShiftWin | null => { const r = checkShiftWin(x); return r.ok ? r.value : null; };

/** サーバー（UTC）でも日本時間で判定できるよう、日本時間の日時を持つ Date を返す */
export const jstNow = () => new Date(Date.now() + 9 * 36e5 + new Date().getTimezoneOffset() * 6e4);
/** いま提出を受け付けている期間（開始日の早い順。1週間で月末に区切った週などは、2つ以上重なることがある） */
export function openPeriods(now = jstNow(), cfg: ShiftWin = DEFAULT_WIN): (Period & { a: Date; b: Date })[] {
  const out: (Period & { a: Date; b: Date })[] = [];
  for (let o = -1; o <= 3; o++) {
    const d = new Date(now.getFullYear(), now.getMonth() + o, 1), y = d.getFullYear(), m = d.getMonth();
    for (let h = 0; h < periodCount(y, m, cfg); h++) { const [a, b] = win(y, m, h, cfg); if (now >= a && now <= b) out.push({ y, m, h, a, b }); }
  }
  return out;
}
/** いま提出を受け付けている期間（なければ undefined。2つ以上あるときは開始日の早いほう） */
export const openPeriod = (now = jstNow(), cfg: ShiftWin = DEFAULT_WIN) => openPeriods(now, cfg)[0];
/** 期間を n 個ずらす */
export const shiftPeriod = (p: Period, n: number, cfg: ShiftWin = DEFAULT_WIN): Period => {
  let { y, m, h } = p;
  h = Math.min(h, periodCount(y, m, cfg) - 1);
  for (let i = 0; i < Math.abs(n); i++) {
    if (n > 0) { h++; if (h >= periodCount(y, m, cfg)) { m++; if (m > 11) { m = 0; y++; } h = 0; } }
    else { h--; if (h < 0) { m--; if (m < 0) { m = 11; y--; } h = periodCount(y, m, cfg) - 1; } }
  }
  return { y, m, h };
};
/** その日を含む期間 */
export const periodOf = (d: Date, cfg: ShiftWin = DEFAULT_WIN): Period => {
  const y = d.getFullYear(), m = d.getMonth(), s = starts(y, m, cfg);
  let h = 0; s.forEach((x, i) => { if (x <= d.getDate()) h = i; });
  return { y, m, h };
};
export const nowPeriod = (cfg: ShiftWin = DEFAULT_WIN): Period => periodOf(new Date(), cfg);

/** 選べる時刻：13〜29.5（0.5刻み） */
export const TIMES = Array.from({ length: 34 }, (_, i) => 13 + i / 2);
export const lab = (v: number) => (v >= 24 ? `${clock(v)}（翌${clock(v - 24)}）` : clock(v));

/* ---------- シフトの時間の手入力（半角数字・小数点） ---------- */
/** 入力できる時間の範囲（0＝0時 〜 36＝翌12時。24以降は翌日の時刻：25＝翌1時） */
export const T_MIN = 0, T_MAX = 36;
/** 時間（17.5 など）を時刻の表示（17:30）にする。分は四捨五入 */
export function clock(v: number) {
  const t = Math.round(v * 60), h = Math.floor(t / 60), m = t % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}
/**
 * 時刻の4桁入力（日計表の勤務時間・休憩、シフトの時間で共通）。1600＝16:00、1615＝16:15、0930＝9:30、2530＝翌1:30。
 * 打ちやすいよう、1〜2桁は時だけ（16＝16:00）、3桁は先頭1桁が時（930＝9:30）としても読む
 */
/** 時間の数（17.5）を4桁の文字（"1730"）に。空・読めない値は "" */
export const toHHMM = (v: number | string | null | undefined): string => {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return "";
  const t = Math.round(n * 60), h = Math.floor(t / 60), m = t % 60;
  return String(h).padStart(2, "0") + String(m).padStart(2, "0");
};
/** 入力を半角数字だけにする（全角は半角に、「:」「：」と空白は黙って取り除く）。ほかの文字は bad */
export function hhmmDigits(raw: string): { text: string; bad: string } {
  let text = "", bad = "";
  for (const ch of toHalfNum(raw).normalize("NFKC")) {
    if (ch >= "0" && ch <= "9") text += ch;
    else if (!/[:\s]/.test(ch)) bad += ch;
  }
  return { text: text.slice(0, 4), bad };
}
/** 4桁（または1〜3桁）の入力を時間の数に。分が60以上・範囲外などは err */
export function parseHHMM(text: string, max = T_MAX): { v: number; err?: undefined } | { v?: undefined; err: string } {
  text = String(text ?? "");
  if (!/^\d{1,4}$/.test(text)) return { err: "4桁の数字で入力してください（例：1600＝16:00）。" };
  const h = text.length <= 2 ? Number(text) : Number(text.slice(0, text.length - 2)), m = text.length <= 2 ? 0 : Number(text.slice(-2));
  if (m >= 60) return { err: `「${text}」の分（下2桁）は00〜59で入力してください。` };
  const v = h + m / 60;
  if (v > max) return { err: `${max}:00 までで入力してください（日をまたぐときは 2500＝翌1:00）。` };
  return { v: Math.round(v * 10000) / 10000 };
}
/** 時刻を step 分の区切りに繰り上げる（15分ごとなら 17:18 → 17:30。区切りちょうどはそのまま） */
export const ceilStep = (v: number, step: number) => (step > 1 ? (Math.ceil(Math.round(v * 60) / step) * step) / 60 : Math.round(v * 60) / 60);
/** 時刻の表示（17.5 → "17:30"。空は ""） */
export const hhmmText = (v: number | string | null | undefined) => { const t = toHHMM(v); return t ? `${Number(t.slice(0, 2))}:${t.slice(2)}` : ""; };
/** シフトの値（"17.5-22"）の表示（"17:30-22:00"。休はそのまま） */
export const shiftText = (v: string) => (v && v.includes("-") ? v.split("-").map((x) => hhmmText(x)).join("-") : v);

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
/** 短い金額（1万円以上は「16.4万」「128万」。表を縮小したとき用） */
export const yenK = (n: number) => { const a = Math.abs(n); return a >= 1e4 ? (n < 0 ? "-" : "") + (a >= 1e6 ? Math.round(a / 1e4) : Math.round(a / 1e3) / 10) + "万" : yenS(n); };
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
