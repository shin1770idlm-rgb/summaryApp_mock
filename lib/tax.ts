/**
 * 税理士提出シート：日計表の現金売上と現金の経費（取引先ごと）を、日付順に並べる。
 * 列は「たくみっちゃん南柏店_2026_11税理士提出シート.xlsx」と同じ：
 * 日付・業者・分類・税率・インボイス・出金金額・現金売上・送金金額・換算
 */
import { MonthData, Vendor } from "./logic";
import { Cell, Sheet } from "./xlsx";

/** 現金で払う経費の項目と、提出シートでの分類名・税率の初期値 */
export const TAX_CATS: { key: string; cls: string; rate: TaxRate }[] = [
  { key: "cf", cls: "食材", rate: 8 },
  { key: "cd", cls: "飲料", rate: 10 },
  { key: "cs", cls: "備品", rate: 10 },
  { key: "ch", cls: "店舗衛生", rate: 10 },
  { key: "co", cls: "諸経費", rate: null },
];
export type TaxRate = 8 | 10 | null; // null は税率なし（対象外）
/** 取引先ごとの設定（会社共通。分類と取引先名で決まる） */
export type TaxVendor = { rate: TaxRate; inv: boolean };
export const taxKey = (cat: string, name: string) => `${cat}:${name.trim()}`;
export const defaultTaxVendor = (cat: string): TaxVendor => { const c = TAX_CATS.find((x) => x.key === cat); return { rate: c ? c.rate : 10, inv: true }; };
export function checkTaxVendor(b: Record<string, unknown> | null): { key: string; value: TaxVendor } | null {
  const key = typeof b?.key === "string" ? b.key : "";
  if (!/^(cf|cd|cs|ch|co):.{1,60}$/.test(key)) return null;
  const rate = b?.rate === 8 || b?.rate === 10 ? b.rate : b?.rate === null ? null : undefined;
  if (rate === undefined || typeof b?.inv !== "boolean") return null;
  return { key, value: { rate, inv: b.inv } };
}

/** 業者の欄：取引先名の後ろに（分類）を付ける。名前にすでに括弧があれば付けない */
export const vendorLabel = (name: string, cls: string) => (/[（(]/.test(name) ? name : `${name}（${cls}）`);

export type TaxLine = {
  day: number; first: boolean;             // first: その日の1行目（日付・売上・送金を書く行）
  cat?: string; vendor?: string; label?: string; cls?: string; rate?: TaxRate; inv?: boolean; out?: number;
  cash?: number; remit?: number;
};
export type TaxSheet = { lines: TaxLine[]; out: number; cash: number; remit: number; vendors: { key: string; cat: string; cls: string; name: string }[] };

const num = (v: unknown) => +(v as number) || 0;
const daysIn = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(y, m, 0).getDate(); };

/** 1店舗・1か月分の行を作る。売上も経費もない日も、日付の行は出す */
export function buildTaxSheet(month: string, m: MonthData | null, settings: Record<string, TaxVendor>): TaxSheet {
  const lines: TaxLine[] = [], vmap = new Map<string, { key: string; cat: string; cls: string; name: string }>();
  let tOut = 0, tCash = 0, tRemit = 0;
  for (let d = 1; d <= daysIn(month); d++) {
    const a = m?.days?.[d] ?? {};
    const cash = num(a.g1) + num(a.g2) + num(a.o);
    const ex: TaxLine[] = [];
    TAX_CATS.forEach(({ key, cls }) => ((m?.vends?.[key] ?? []) as Vendor[]).forEach((v) => {
      const amt = num(a[key + "_" + v.id]);
      if (!amt) return;
      const name = (v.n || "").trim() || "取引先未設定", k = taxKey(key, name), st = settings[k] ?? defaultTaxVendor(key);
      vmap.set(k, { key: k, cat: key, cls, name });
      ex.push({ day: d, first: false, cat: key, vendor: name, label: vendorLabel(name, cls), cls, rate: st.rate, inv: st.inv, out: amt });
    }));
    const out = ex.reduce((q, x) => q + (x.out ?? 0), 0), remit = cash - out;
    tOut += out; tCash += cash; tRemit += remit;
    if (!ex.length) ex.push({ day: d, first: true });
    Object.assign(ex[0], { first: true, cash, remit });
    lines.push(...ex);
  }
  return { lines, out: tOut, cash: tCash, remit: tRemit, vendors: [...vmap.values()] };
}

export const TAX_HEAD = ["日付", "業者", "分類", "税率", "インボイス", "出金金額", "現金売上", "送金金額", "換算"];
/** Excel のシートにする（提出シートと同じ列。最後に合計の行） */
export function taxSheetToXlsx(name: string, month: string, t: TaxSheet): Sheet {
  const [y, mo] = month.split("-").map(Number);
  const rows: Cell[][] = [TAX_HEAD];
  t.lines.forEach((l) => rows.push([
    l.first ? { date: [y, mo, l.day] } : null, l.label ?? null, l.cls ?? null,
    l.rate ? { pct: l.rate / 100 } : null, l.label ? (l.inv ? "○" : null) : null, l.out ?? null,
    l.first ? l.cash : null, l.first ? l.remit : null, l.first ? 0 : null,
  ]));
  rows.push([null, "合計", null, null, null, t.out, t.cash, t.remit, null]);
  return { name, rows, widths: [12, 30, 10, 7, 10, 12, 12, 12, 8] };
}
export const taxFileName = (storeName: string, month: string) => `${storeName}_${month.replace("-", "_")}税理士提出シート.xlsx`;
