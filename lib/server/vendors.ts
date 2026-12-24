import { accRowsOf, vendorMonthTotal } from "@/lib/accounting";
import { CATS, CAT_KEYS, MONTHLY_CATS, type MonthData } from "@/lib/logic";
import { EMPTY_VENDOR, VENDOR_MAX, type VendorRec, type VendorUsage, type VendorUse, normVendor, vendorKey } from "@/lib/vendors";
import { pipeline, redis } from "./redis";
import { P, dataBase, listStores } from "./stores";

/** 業者一覧（会社共通）：業者ごとに1つのフィールド（ハッシュ）に保存する。本部だけが見る・変える */
export const VEND = P + "vendors";
const coll = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });

export async function readVendors(): Promise<VendorRec[]> {
  const raw = await redis(["HGETALL", VEND]);
  const vals: string[] = Array.isArray(raw) ? raw.filter((_, i) => i % 2 === 1).map(String) : Object.values((raw ?? {}) as Record<string, string>);
  return vals.map((v) => normVendor(JSON.parse(v) as VendorRec)).sort((a, b) => coll.compare(a.name, b.name));
}

/** 自動追加しない名前（自動で追加した取引先を経理担当者が削除したもの。表記ゆれを除いた名前） */
export const VEND_IGNORE = VEND + ":ignore";

/** 今月から n か月前まで（日本時間。新しい順）。ふつうは今月と前月 */
export function recentMonths(now = Date.now(), n = 2): string[] {
  const d = new Date(now + 9 * 3600e3);
  let y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  const out: string[] = [];
  for (let i = 0; i < n; i++) { out.push(`${y}-${String(m).padStart(2, "0")}`); m--; if (m === 0) { m = 12; y--; } }
  return out;
}

/**
 * 日計表での取引先の使われ方（取引先一覧の「日計表」の詳細）：全店舗の months（新しい順）の日計表から、
 * 取引先名（表記ゆれを除いた名前）ごとに、店舗・経費の項目・支払い方法・取引先の分類・各月の金額を集める
 */
export async function dailyVendorUsage(months: string[] = recentMonths(Date.now(), 3)): Promise<VendorUsage> {
  const stores = await listStores();
  const byKey: Record<string, VendorUse[]> = {};
  if (!stores.length || !months.length) return { months, byKey };
  const raw = (await pipeline(stores.flatMap((s) => months.map((m) => ["GET", dataBase(s.id) + "d:month:" + m])))) as (string | null)[];
  const rows = new Map<string, VendorUse & { k: string }>();
  stores.forEach((s, si) => months.forEach((m, mi) => {
    const t = raw[si * months.length + mi];
    if (!t) return;
    let md: MonthData; try { md = JSON.parse(t) as MonthData; } catch { return; }
    CAT_KEYS.forEach((cat) => (md.vends?.[cat] ?? []).forEach((v) => {
      const k = vendorKey(v.n);
      if (!v.n?.trim() || !k) return;
      const id = `${s.id}|${cat}|${k}`;
      let r = rows.get(id);
      if (!r) { r = { k, store: s.id, storeName: s.name, cat, catName: CATS[cat] ?? cat, pm: v.pm ?? "", cls: v.cls ?? "", last: m, amounts: months.map(() => null) }; rows.set(id, r); }
      if (m > r.last) { r.last = m; r.pm = v.pm ?? r.pm; r.cls = v.cls ?? r.cls; } // 支払い方法・分類は一番新しい月のもの
      else if (m === r.last || !r.pm) { r.pm ||= v.pm ?? ""; r.cls ||= v.cls ?? ""; }
      const a = MONTHLY_CATS.includes(cat) ? md.monthly?.[cat + "_" + v.id] : vendorMonthTotal(md, cat, v.id).sum;
      r.amounts[mi] = (r.amounts[mi] ?? 0) + (a === undefined || a === null ? 0 : +a || 0);
    }));
  }));
  for (const r of rows.values()) { const { k, ...u } = r; (byKey[k] ??= []).push(u); }
  Object.values(byKey).forEach((L) => L.sort((a, b) => a.storeName.localeCompare(b.storeName, "ja") || CAT_KEYS.indexOf(a.cat) - CAT_KEYS.indexOf(b.cat)));
  return { months, byKey };
}

/**
 * 日計表に入力がある取引先を、取引先一覧に自動で追加する（なければ）。
 * 入力がある＝月次の経費は金額が入っている、掛け払い・現金経費は日計表にその月の金額がある。
 * 対象は全店舗の、渡した月（ふつうは今月と前月）。追加した取引先は「情報の入力待ち」になり、経理担当者が担当者・電話番号などを入れて保存すると済みになる。
 * 経理担当者が削除した名前は、もう自動では追加しない。同時に何度も走らないように、短いロックをかける
 */
export async function syncDailyVendors(months: string[] = recentMonths(), opt: { every?: number } = {}): Promise<number> {
  // every（秒）：前の確認からこの秒数がたっていなければ、確認しない（本部のトップなど、何度も開く画面を速くする）
  if (opt.every && (await redis(["SET", VEND + ":synced", "1", "NX", "EX", opt.every])) === null) return 0;
  const lock = VEND + ":synclock";
  if ((await redis(["SET", lock, "1", "NX", "EX", "20"])) === null) return 0;
  try {
    const stores = await listStores();
    if (!stores.length || !months.length) return 0;
    const raw = (await pipeline(stores.flatMap((s) => months.map((m) => ["GET", dataBase(s.id) + "d:month:" + m])))) as (string | null)[];
    const found = new Map<string, { name: string; src: string }>();
    stores.forEach((s, si) => months.forEach((m, mi) => {
      const t = raw[si * months.length + mi];
      if (!t) return;
      let md: MonthData; try { md = JSON.parse(t) as MonthData; } catch { return; }
      const { rows, credit, cash } = accRowsOf(s, md);
      const where = (cat: string) => `${s.name}・${Number(m.slice(0, 4))}年${Number(m.slice(5))}月・${cat}`;
      const add = (name: string, cat: string) => { const k = vendorKey(name); if (name.trim() && k && !found.has(k)) found.set(k, { name: name.trim(), src: where(cat) }); };
      rows.forEach((r) => { if (r.amount !== null) add(r.name, r.catName); });
      credit.forEach((r) => { if (r.daily !== 0) add(r.name, r.catName); });
      cash.forEach((r) => { if (r.daily !== 0) add(r.name, r.catName); });
    }));
    if (!found.size) return 0;
    const [list, ign] = await Promise.all([readVendors(), redis(["SMEMBERS", VEND_IGNORE]) as Promise<string[] | null>]);
    const have = new Set(list.map((v) => vendorKey(v.name))), skip = new Set(ign ?? []);
    const todo = [...found.entries()].filter(([k]) => !have.has(k) && !skip.has(k)).slice(0, Math.max(0, VENDOR_MAX - list.length));
    if (!todo.length) return 0;
    const now = Date.now(), cmds: string[][] = [];
    const last = (await redis(["INCRBY", VEND + ":seq", todo.length])) as number; // 番号はまとめて取る（1回の通信）
    for (const [i, [, f]] of todo.entries()) {
      const n = last - todo.length + 1 + i;
      const v: VendorRec = { ...EMPTY_VENDOR, id: "v" + n, name: f.name.slice(0, 60), createdAt: now, updatedAt: now, auto: { src: f.src, at: now } };
      cmds.push(["HSET", VEND, v.id, JSON.stringify(v)]);
    }
    await pipeline(cmds);
    return cmds.length;
  } finally { await redis(["DEL", lock]).catch(() => {}); }
}
