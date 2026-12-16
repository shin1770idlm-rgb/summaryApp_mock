/**
 * 「今日やること」：店舗ページ（店舗の全員）と本部ダッシュボード（全店舗）に出す、やり残しの作業の判定。
 * 画面やサーバーに依存しない計算だけを置く（テストしやすいように）
 */
import type { HaccpCfg, HaccpDay } from "./haccp";
import type { MonthData } from "./logic";
import { range, validShift, win } from "./shift";

/** level：late＝期限を過ぎている（赤）、today＝今日やる（黄）、info＝お知らせ（青） */
export type TodoLevel = "late" | "today" | "info";
export type TodoPage = "daily" | "shift" | "inventory" | "haccp" | "submit";
export type TodoItem = { key: string; level: TodoLevel; title: string; detail?: string; page: TodoPage; mgr?: boolean };

/** 売上・来客の入力欄（1つでも入っていれば「入力済み」） */
const SALES_KEYS = ["c1", "c2", "g1", "g2", "x1", "x2", "o", "t8", "t10"];
const filled = (v: unknown) => v !== undefined && v !== null && v !== "";
export const hasSales = (m: MonthData | null | undefined, d: number) => { const a = m?.days?.[d]; return !!a && SALES_KEYS.some((k) => filled(a[k])); };
/** 勤務時間（社員・アルバイトの開始か終了）が1人でも入っているか */
export const hasWork = (m: MonthData | null | undefined, d: number) => { const a = m?.days?.[d]; return !!a && Object.keys(a).some((k) => /^[sp]\d+(st|en)$/.test(k) && filled(a[k])); };
/** その日にシフト（休み以外）が入っている人がいるか */
export const hasShift = (m: MonthData | null | undefined, d: number) => Object.values(m?.shifts?.[d] ?? {}).some((v) => v !== "休" && validShift(v));
export const isClosed = (m: MonthData | null | undefined, d: number) => !!m?.closed?.[d];
/** 棚卸を入れた日（数量が1つでもある日） */
export const countDays = (m: MonthData | null | undefined) => Object.entries(m?.stock?.counts ?? {}).filter(([, v]) => v && Object.keys(v).length > 0).map(([d]) => +d).sort((a, b) => a - b);

/** HACCPの1日分：確認していない項目と温度の数（0なら済み）。記録がまったくない日は total を返す */
export function haccpLeft(cfg: HaccpCfg, day: HaccpDay | undefined): { left: number; total: number } {
  const temps = cfg.fridges.length * cfg.times, total = cfg.items.length + temps;
  if (!day) return { left: total, total };
  const c = cfg.items.filter((it) => day.c?.[it.id] !== "o" && day.c?.[it.id] !== "x").length;
  let t = 0;
  cfg.fridges.forEach((f) => { for (let k = 0; k < cfg.times; k++) if (typeof day.t?.[`${f.id}_${k}`] !== "number") t++; });
  return { left: c + t, total };
}

/** 日付の計算（"YYYY-MM-DD"。時刻のずれを避けるため、正午で扱う） */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseYmd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (s: string, n: number) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const ymOfDate = (s: string) => s.slice(0, 7);
export const dayOf = (s: string) => +s.slice(8, 10);
export const md = (s: string) => `${+s.slice(5, 7)}/${dayOf(s)}`;
const WD = ["日", "月", "火", "水", "木", "金", "土"];
export const mdw = (s: string) => `${md(s)}（${WD[parseYmd(s).getDay()]}）`;
const lastDay = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m, 0).getDate(); };
const prevYm = (ym: string) => { const [y, m] = ym.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
const firstDate = (L: string[]) => (L.length ? L.sort()[0] : "");
const between = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 864e5);

export type StoreTodoInput = {
  today: string;                                    // 今日（日本時間の "YYYY-MM-DD"）
  manager: boolean;                                 // 店長・本部（シフト作成・責任者の確認なども出す）
  months: Record<string, MonthData | null>;         // 日計表の月（前月・今月・翌月。なければ null）
  haccpCfg: HaccpCfg;
  haccp: Record<string, Record<number, HaccpDay>>;  // HACCPの記録（月 → 日 → 記録）
  haccpSigned: Record<string, boolean>;             // 月 → 責任者の確認済みか
  reqCount?: number;                                // 受付中の期間に出たシフト希望の数（店長・本部）
  members?: number;                                 // シフトに出す人数（店長・本部）
};

/**
 * 店舗の「今日やること」。上から、期限を過ぎたもの → 今日やるもの → お知らせ の順に並べる。
 * - 日計表：昨日（とその前の6日）の売上・来客が未入力の日、勤務時間が未入力の日（シフトがあったのに）、今日の締めの入力
 * - HACCP：月末にまとめて入力する運用。月末3日前から今月の記録、月が明けたら先月の記録の抜け（10日まで）、先月の責任者の確認（店長）
 * - 棚卸：月末が近いのに今月の棚卸がない、月初なのに先月末の棚卸がない
 * - シフト：希望の提出期間（スタッフは提出、店長は提出の状況）、次の半月のシフトが未作成（店長）
 */
export function storeTodos(o: StoreTodoInput): TodoItem[] {
  const out: TodoItem[] = [];
  const mOf = (s: string) => o.months[ymOfDate(s)] ?? null;
  const today = o.today, ym = ymOfDate(today), dd = dayOf(today);

  /* ----- 日計表：直近7日（昨日まで）の未入力。使い始める前の日は数えない（最初に入力した日より後だけ） ----- */
  const first = firstDate(Object.entries(o.months).flatMap(([k, m]) => Object.keys(m?.days ?? {}).filter((d) => hasSales(m, +d)).map((d) => `${k}-${String(+d).padStart(2, "0")}`)));
  const noSales: string[] = [], noWork: string[] = [];
  for (let i = 7; i >= 1; i--) {
    const s = addDays(today, -i), m = mOf(s), d = dayOf(s);
    if (!first || s <= first || !m || isClosed(m, d)) continue;
    if (!hasSales(m, d)) noSales.push(s);
    else if (hasShift(m, d) && !hasWork(m, d)) noWork.push(s);
  }
  if (noSales.length) out.push({ key: "daily-sales", level: "late", page: "daily", title: `売上・来客が未入力の日があります（${noSales.length}日）`, detail: noSales.map(mdw).join("・") });
  if (noWork.length) out.push({ key: "daily-work", level: "late", page: "daily", title: `勤務時間が未入力の日があります（${noWork.length}日）`, detail: `${noWork.map(mdw).join("・")}。日計表の「シフト反映」で入れられます` });
  const mt = mOf(today);
  if (!isClosed(mt, dd) && !hasSales(mt, dd)) out.push({ key: "daily-today", level: "today", page: "daily", title: "今日の日計表（営業後に入力）", detail: "売上・来客・経費・勤務時間と休憩" });

  /* ----- HACCP：月末にまとめて入力する運用に合わせ、月の途中は抜けを出さない -----
   * 今月：月末の3日前から「今月の記録（月末）」として、まだ記録がない日・途中の日を出す（今日まで）。
   * 先月：月が明けたら、責任者が確認するまで（10日まで）抜けを「遅れ」で出す。
   * 使い始める前の日・店休日・責任者が確認した月は数えない */
  const hd = (s: string) => o.haccp[ymOfDate(s)]?.[dayOf(s)];
  const hFirst = firstDate(Object.entries(o.haccp).flatMap(([k, m]) => Object.keys(m ?? {}).map((d) => `${k}-${String(+d).padStart(2, "0")}`)));
  const pm = prevYm(ym), toEnd = lastDay(ym) - dd;
  const start = firstDate([first, hFirst].filter(Boolean)); // 使い始めた日（日計表かHACCPを最初に入れた日）
  const hGaps = (m: string, until: string) => {
    const none: string[] = [], part: string[] = [];
    for (let d = 1; d <= lastDay(m); d++) {
      const s = `${m}-${String(d).padStart(2, "0")}`;
      if (s < start || s > until || isClosed(o.months[m] ?? null, d)) continue;
      const day = hd(s);
      if (!day) none.push(s); else if (haccpLeft(o.haccpCfg, day).left > 0) part.push(s);
    }
    return { none, part };
  };
  const L = (a: string[]) => (a.length > 8 ? `${a.slice(0, 8).map(md).join("・")} ほか${a.length - 8}日` : a.map(md).join("・"));
  const gapText = (g: { none: string[]; part: string[] }) => ({
    head: [g.none.length && `記録がない日 ${g.none.length}日`, g.part.length && `途中の日 ${g.part.length}日`].filter(Boolean).join("・"),
    detail: [g.none.length && `記録なし：${L(g.none)}`, g.part.length && `途中：${L(g.part)}`].filter(Boolean).join("／"),
  });
  if (start && ym in o.haccp && !o.haccpSigned[ym] && toEnd <= 3) {
    const g = hGaps(ym, today), t = gapText(g);
    if (g.none.length || g.part.length) out.push({ key: "haccp-month-" + ym, level: "today", page: "haccp", title: `${+ym.slice(5)}月のHACCPの記録（月末に入力）：${t.head}`, detail: `${toEnd === 0 ? "今日が月末です。" : `月末まであと${toEnd}日。`}${t.detail}` });
  }
  if (start && pm in o.haccp && !o.haccpSigned[pm] && dd <= 10 && start <= `${pm}-${String(lastDay(pm)).padStart(2, "0")}`) {
    const g = hGaps(pm, `${pm}-${String(lastDay(pm)).padStart(2, "0")}`), t = gapText(g);
    if (g.none.length || g.part.length) out.push({ key: "haccp-month-" + pm, level: g.none.length ? "late" : "today", page: "haccp", title: `${+pm.slice(5)}月のHACCPの記録が終わっていません：${t.head}`, detail: t.detail });
  }
  if (o.manager && dd <= 10 && Object.keys(o.haccp[pm] ?? {}).length > 0 && !o.haccpSigned[pm]) {
    out.push({ key: "haccp-sign", level: "today", page: "haccp", mgr: true, title: `${+pm.slice(5)}月のHACCPの責任者の確認`, detail: "記録を見直して「この月の記録を確認した」を押します" });
  }

  /* ----- 棚卸 ----- */
  const left = lastDay(ym) - dd; // 月末まであと何日
  const lastWeek = (m: MonthData | null, ld: number) => countDays(m).some((d) => d >= ld - 6);
  if (left <= 3 && !lastWeek(mt, lastDay(ym))) out.push({ key: "stock-end", level: "today", page: "inventory", title: left === 0 ? "今日は月末：棚卸の日です" : `月末の棚卸（月末まであと${left}日）`, detail: "品目ごとに数量を数えて入れます" });
  if (dd <= 5 && pm in o.months && o.months[pm] && !lastWeek(o.months[pm], lastDay(pm)) && countDays(o.months[pm]).length === 0) {
    out.push({ key: "stock-prev", level: "late", page: "inventory", title: `${+pm.slice(5)}月末の棚卸が入っていません`, detail: "棚卸の画面で対象月を先月にして入れます" });
  }

  /* ----- シフト ----- */
  const now = parseYmd(today);
  for (let k = -1; k <= 2; k++) for (let h = 0; h < 2; h++) {
    const base = new Date(now.getFullYear(), now.getMonth() + k, 1), y = base.getFullYear(), m = base.getMonth(), [a, b] = win(y, m, h);
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
    if (t < a || t > b) continue;
    const name = `${m + 1}月${h ? "後半" : "前半"}`, rest = between(t, new Date(b.getFullYear(), b.getMonth(), b.getDate(), 12));
    const due = `${b.getMonth() + 1}/${b.getDate()}まで${rest === 0 ? "（今日まで）" : `（あと${rest}日）`}`;
    if (o.manager) out.push({ key: "shift-req", level: "info", page: "shift", mgr: true, title: `${name}のシフト希望の受付中：${o.reqCount ?? 0}人が提出${o.members ? `／${o.members}人` : ""}`, detail: due });
    else out.push({ key: "shift-req", level: rest <= 2 ? "today" : "info", page: "submit", title: `${name}のシフト希望を出してください`, detail: due });
  }
  if (o.manager) {
    const h = dd > 15 ? 1 : 0, nx = h ? { y: now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear(), m: (now.getMonth() + 1) % 12, h: 0 } : { y: now.getFullYear(), m: now.getMonth(), h: 1 };
    const days = range(nx.y, nx.m, nx.h), first = days[0], until = between(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12), new Date(first.getFullYear(), first.getMonth(), first.getDate(), 12));
    const nym = `${nx.y}-${String(nx.m + 1).padStart(2, "0")}`;
    if (until <= 7 && nym in o.months && !days.some((d) => hasShift(o.months[nym], d.getDate()))) {
      out.push({ key: "shift-make", level: until <= 3 ? "today" : "info", page: "shift", mgr: true, title: `${nx.m + 1}月${nx.h ? "後半" : "前半"}のシフトがまだありません`, detail: `${first.getMonth() + 1}/${first.getDate()}から（あと${until}日）` });
    }
  }
  const rank: Record<TodoLevel, number> = { late: 0, today: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** 今日の日付（日本時間の "YYYY-MM-DD"）。サーバー（UTC）でも日本の日付にする */
export const jstToday = (now = Date.now()) => new Date(now + 9 * 36e5).toISOString().slice(0, 10);
/** 店舗の「今日やること」に必要な月（前月・今月・翌月） */
export const todoMonths = (today: string) => { const ym = ymOfDate(today), [y, m] = ym.split("-").map(Number); return [prevYm(ym), ym, m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`]; };

/* ================= 本部の「要対応」（全店舗） ================= */

export type HqItem = { key: string; level: TodoLevel; title: string; detail?: string; href: string };
type Dep = { ok?: true; r?: number; a?: number };
export type HqInput = {
  id: string; today: string;
  store: TodoItem[];                                                     // storeTodos（manager: true）の結果
  acc?: { month: string; monthly: number; credit: number; cash: number; creditDiff: number; cashDiff: number }; // 前月の経理：未入力・差異の件数
  remit: { month: string; days: (number | null)[]; dep: Record<number, Dep> }[];  // 送金金額と入金チェック
  kpi?: { month: string; sales: number; foodRate: number; foodT: number; laborRate: number; laborT: number };
};
/** 店舗の作業のうち、本部が気にかけるもの（遅れ・未作成・責任者の確認） */
const HQ_STORE_KEYS = ["daily-sales", "daily-work", "haccp-sign", "stock-prev", "shift-make"];

/**
 * 1店舗分の「要対応」：日計表・HACCP・棚卸・シフトの遅れ、前月の経理の未入力と差異、入金チェックの残り、前月の原価率・人件費率の目標超え。
 * 押すとその画面へ移る（href）
 */
export function hqItems(o: HqInput): HqItem[] {
  const out: HqItem[] = [];
  o.store.filter((t) => HQ_STORE_KEYS.includes(t.key) || t.key.startsWith("haccp-month-")).forEach((t) => out.push({ key: t.key, level: t.level, title: t.title, detail: t.detail, href: `/stores/${o.id}/${t.page}` }));
  if (o.acc) {
    const a = o.acc, mo = +a.month.slice(5), pend = a.monthly + a.credit;
    if (pend) out.push({ key: "acc-pend", level: "today", title: `${mo}月の経理：請求金額の未入力 ${pend}件`, detail: [a.monthly && `月次の経費 ${a.monthly}件`, a.credit && `掛け払い ${a.credit}件`].filter(Boolean).join("・"), href: `/admin/accounting/pending?month=${a.month}` });
    if (a.cash) out.push({ key: "acc-cash", level: "today", title: `${mo}月の現金経費の照合：未入力 ${a.cash}件`, href: `/admin/accounting?month=${a.month}&tab=cash` });
    if (a.creditDiff) out.push({ key: "acc-cdiff", level: "late", title: `${mo}月の掛け払い：請求書と日計表の差異 ${a.creditDiff}件`, href: `/admin/accounting?month=${a.month}&tab=credit` });
    if (a.cashDiff) out.push({ key: "acc-kdiff", level: "late", title: `${mo}月の現金経費：経理の金額と日計表の差異 ${a.cashDiff}件`, href: `/admin/accounting?month=${a.month}&tab=cash` });
  }
  o.remit.forEach((r) => {
    let none = 0, diff = 0;
    r.days.forEach((v, i) => {
      if (v === null || `${r.month}-${String(i + 1).padStart(2, "0")}` >= o.today) return; // 今日より前の、送金のある日だけ
      const d = r.dep[i + 1];
      if (!d) none++;
      else if (d.a !== undefined) { if (d.a !== v) diff++; }
      else if (d.ok && d.r !== undefined && d.r !== v) none++; // 確認のあとに送金金額が変わった（要再確認）
    });
    const mo = +r.month.slice(5);
    if (diff) out.push({ key: "remit-diff-" + r.month, level: "late", title: `${mo}月の入金：送金金額と合わない日 ${diff}日`, href: `/admin/accounting/remit?month=${r.month}` });
    if (none) out.push({ key: "remit-" + r.month, level: "today", title: `${mo}月の入金チェックが済んでいない日 ${none}日`, href: `/admin/accounting/remit?month=${r.month}` });
  });
  if (o.kpi && o.kpi.sales > 0) {
    const k = o.kpi, mo = +k.month.slice(5), f = k.foodRate * 100, l = k.laborRate * 100;
    if (k.foodT > 0 && Number.isFinite(f) && f > k.foodT) out.push({ key: "rate-food", level: "info", title: `${mo}月の飲食原価率が目標を超えています：${f.toFixed(1)}%（目標 ${k.foodT}%）`, href: `/stores/${o.id}/fl` });
    if (k.laborT > 0 && Number.isFinite(l) && l > k.laborT) out.push({ key: "rate-labor", level: "info", title: `${mo}月の人件費率が目標を超えています：${l.toFixed(1)}%（目標 ${k.laborT}%）`, href: `/stores/${o.id}/fl` });
  }
  const rank: Record<TodoLevel, number> = { late: 0, today: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
