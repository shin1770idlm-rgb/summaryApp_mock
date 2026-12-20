/**
 * 食材管理（本部）：会社共通の食材の一覧と単価。棚卸の品目は、ここから追加でき、在庫金額はここの単価で計算する。
 * 項目は「最新版_食材価格一覧表.xlsx」の「食材一覧表」シートと同じ。
 */
import type { Item, State } from "./logic";

export type Ingredient = {
  id: string;
  no: number | null;        // No（一覧表の No。追加した食材は自動で採番）
  active: boolean;          // 使用フラグ
  vendor: string;           // 業者名
  name: string;             // 商品名
  cat?: string;             // 分類（食材管理の分類の一覧から選ぶ。空は未分類）
  storage?: string;         // 保存方法（冷蔵・冷凍・常温。空は未設定）
  detail: string;           // 詳細商品名
  orderUnit: string;        // 発注規格単位（本・pc・kg など）
  price: number | null;     // 納品価格（発注単位あたり）
  perPack: number | null;   // 規格あたり入数
  gramsPerPack: number | null;  // 規格あたりの g数（ml数）
  gramsPerPiece: number | null; // 単体あたりの g数
  useUnit: string;          // 使用単位（g・ml・個・本 など）
  unitPrice: number | null; // 使用単位あたりの価格
  note: string;             // 備考
  order: number;            // 並び順
  src?: IngSource;          // 店舗の棚卸画面から登録した食材（どの店舗がいつ登録したか）
};
/** 店舗の棚卸画面から登録した食材の登録元 */
export type IngSource = { store: string; storeName: string; at: string };
export type IngredientInput = Omit<Ingredient, "id" | "order" | "unitPrice" | "src">;
/** 保存方法の選択肢 */
export const STORAGES = ["冷蔵", "冷凍", "常温"];
/** 分類の初期値（本部の食材管理で追加・削除できる） */
export const DEFAULT_ING_CATS = ["肉", "魚", "野菜", "乾物・調味料", "飲料", "消耗品", "その他"];
/** 分類の一覧を確かめて整える（重複と空を除き、1つ20文字・100個まで） */
export function checkIngCats(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > 100) return null;
  const out: string[] = [];
  for (const x of v) { if (typeof x !== "string") return null; const s = x.trim(); if (!s || s.length > 20) return null; if (!out.includes(s)) out.push(s); }
  return out;
}
export const UNIT_SUGGEST = ["本", "pc", "kg", "個", "回分", "cs", "缶", "ml", "枚", "束", "g", "食", "尾", "袋", "箱"];

/**
 * 使用単位あたりの価格（一覧表の計算と同じ。一覧表の492品目すべてで一致することを確認済み）
 * - 使用単位が g・ml：納品価格 ÷ 規格あたりの g数（発注単位が kg で g数がなければ 1000g）
 * - 使用単位が発注単位と同じ：納品価格
 * - 入数があり、発注単位が kg でない：納品価格 ÷ 入数
 * - 単体あたりの g数があれば：納品価格 ÷（規格あたりの g数 ÷ 単体あたりの g数）
 * - それ以外：入数で割る、入数もなければ納品価格
 */
export function calcUnitPrice(x: Pick<Ingredient, "price" | "perPack" | "gramsPerPack" | "gramsPerPiece" | "orderUnit" | "useUnit">): number | null {
  const { price, perPack: per, gramsPerPiece: gp, orderUnit: ou, useUnit: use } = x;
  if (price === null || !Number.isFinite(price)) return null;
  const g = x.gramsPerPack || (ou === "kg" ? 1000 : null);
  if (use === "g" || use === "ml") return g ? price / g : price;
  if (use === ou) return price;
  if (per && ou !== "kg") return price / per;
  if (gp && g) return price / (g / gp);
  if (per) return price / per;
  return price;
}

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).normalize("NFKC").replace(/[,\s円¥]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};
/**
 * 入力を確かめて整える。問題があれば項目ごとのエラー文を返す。
 * 必ず入れるのは商品名だけ。納品価格・発注単位・使用単位などは未入力でも登録でき（店舗の棚卸画面からの登録など）、
 * 未入力の食材は本部の全体管理・食材管理の「未入力のある食材」で確認して入力する
 */
export function checkIngredient(b: Record<string, unknown> | null): { ok: true; value: IngredientInput } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const str = (k: string, max: number) => { const v = typeof b?.[k] === "string" ? (b![k] as string).trim() : ""; if (v.length > max) e[k] = `${max}文字までにしてください。`; return v; };
  const name = str("name", 60), vendor = str("vendor", 40), detail = str("detail", 80), orderUnit = str("orderUnit", 10), useUnit = str("useUnit", 10), note = str("note", 120), cat = str("cat", 20), storage = str("storage", 10);
  if (storage && !STORAGES.includes(storage)) e.storage = "保存方法を選んでください。";
  if (!name) e.name = "商品名を入力してください。";
  const price = numOrNull(b?.price), perPack = numOrNull(b?.perPack), gramsPerPack = numOrNull(b?.gramsPerPack), gramsPerPiece = numOrNull(b?.gramsPerPiece), no = numOrNull(b?.no);
  ([["price", price, 10_000_000], ["perPack", perPack, 100_000], ["gramsPerPack", gramsPerPack, 1_000_000], ["gramsPerPiece", gramsPerPiece, 100_000], ["no", no, 1_000_000]] as const)
    .forEach(([k, v, max]) => { if (v !== null && (!Number.isFinite(v) || v < 0 || v > max)) e[k] = `0〜${max.toLocaleString("ja-JP")}の数で入力してください。`; });
  if (Object.keys(e).length) return { ok: false, errors: e };
  return { ok: true, value: { no: no === null ? null : Math.round(no), active: b?.active !== false, vendor, name, cat, storage, detail, orderUnit, price, perPack, gramsPerPack, gramsPerPiece, useUnit, note } };
}

/* ---------- 未入力の確認 ---------- */
/** 未入力を確認する項目：納品価格（金額）・発注単位（発注ロット）・使用単位 */
export type MissingKey = "price" | "orderUnit" | "useUnit";
export const MISSING_KEYS: MissingKey[] = ["price", "orderUnit", "useUnit"];
export const MISSING_LABEL: Record<MissingKey, string> = { price: "金額", orderUnit: "発注単位", useUnit: "使用単位" };
/** 食材の未入力の項目（なければ空） */
export function ingMissing(g: Pick<Ingredient, "price" | "orderUnit" | "useUnit">): MissingKey[] {
  const out: MissingKey[] = [];
  if (g.price === null || g.price === undefined || !Number.isFinite(g.price)) out.push("price");
  if (!(g.orderUnit ?? "").trim()) out.push("orderUnit");
  if (!(g.useUnit ?? "").trim()) out.push("useUnit");
  return out;
}

/* ---------- 棚卸の品目とのつながり ---------- */
/** 棚卸の数え方：order＝発注単位（本・pc・kg…）で数え、納品価格で金額にする／use＝使用単位（g・ml…）で数え、使用単位あたりの価格で金額にする */
export type Basis = "order" | "use";
export const BASIS_LABEL: Record<Basis, string> = { order: "発注単位", use: "使用単位" };
export const ingUnit = (g: Ingredient, b: Basis) => (b === "use" ? g.useUnit : g.orderUnit) || "個";
export const ingPrice = (g: Ingredient, b: Basis) => (b === "use" ? g.unitPrice ?? calcUnitPrice(g) : g.price) ?? 0;
/** 店舗に渡す食材（一覧表の項目のうち、棚卸に必要なもの） */
export type IngRef = Pick<Ingredient, "id" | "active" | "vendor" | "name" | "detail" | "orderUnit" | "useUnit" | "price" | "unitPrice" | "cat" | "storage">;

/**
 * 棚卸の金額の計算に使う状態：食材管理とつながった品目は、名前・取引先・単位・単価を食材管理から取る。
 * 食材管理から消えた品目は、保存されている値のまま計算し、missing を付ける。保存されている状態そのものは変えない
 */
export function applyIngredients(S: State, list: IngRef[] | null): State {
  if (!list) return S;
  const by = new Map(list.map((g) => [g.id, g]));
  return {
    ...S,
    items: S.items.map((it): Item => {
      if (!it.ing) return it;
      const g = by.get(it.ing), b = it.basis ?? "order";
      if (!g) return { ...it, missing: true };
      return { ...it, n: g.name, vendor: g.vendor, unit: ingUnit(g as Ingredient, b), price: ingPrice(g as Ingredient, b), icat: g.cat ?? "", st: g.storage ?? "" };
    }),
  };
}

/* ---------- 棚卸表の並び替え ---------- */
export type SortKey = "name" | "vendor" | "cat" | "st";
export const SORT_LABEL: Record<SortKey, string> = { name: "50音順", vendor: "業者ごと", cat: "分類ごと", st: "保存方法ごと" };
export const SORT_KEYS: SortKey[] = ["name", "vendor", "cat", "st"];
/** 品目の分類：食材管理とつながった品目は食材管理の分類、手入力の品目は棚卸の分類（食材・飲料・消耗品） */
export const itemCat = (it: Item) => (it.ing ? it.icat || "未分類" : it.cat || "未分類");
export const itemSt = (it: Item) => it.st || "未設定";
export const itemVendor = (it: Item) => it.vendor || "業者なし";
const coll = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });
/**
 * 優先順に並べた並び方で、品目を並べる。1番目の並び方で同じなら2番目、さらに同じなら3番目…で比べる。
 * 分類は食材管理の分類の順（そのあと棚卸の分類、未分類は最後）、保存方法は 冷蔵・冷凍・常温・未設定 の順、業者と品目名は50音順
 */
export function sortItems(items: Item[], keys: SortKey[], cats: string[], itemCats: string[]): Item[] {
  const catRank = (c: string) => { if (c === "未分類") return 9999; const i = cats.indexOf(c); if (i >= 0) return i; const j = itemCats.indexOf(c); return j >= 0 ? 1000 + j : 2000; };
  const stRank = (s: string) => { const i = STORAGES.indexOf(s); return i < 0 ? 99 : i; };
  const cmp: Record<SortKey, (a: Item, b: Item) => number> = {
    name: (a, b) => coll.compare(a.n, b.n),
    vendor: (a, b) => (a.vendor ? 0 : 1) - (b.vendor ? 0 : 1) || coll.compare(a.vendor, b.vendor),
    cat: (a, b) => catRank(itemCat(a)) - catRank(itemCat(b)) || coll.compare(itemCat(a), itemCat(b)),
    st: (a, b) => stRank(itemSt(a)) - stRank(itemSt(b)),
  };
  return [...items].sort((a, b) => { for (const k of keys) { const r = cmp[k](a, b); if (r) return r; } return a.id - b.id; });
}
/** 並び方の見出しに使う値 */
export const groupOf = (k: SortKey, it: Item) => (k === "vendor" ? itemVendor(it) : k === "cat" ? itemCat(it) : k === "st" ? itemSt(it) : "");
