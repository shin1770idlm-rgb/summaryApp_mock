/**
 * スタッフが保存する1か月分のデータを、サーバー側で絞る。
 * スタッフが変えられるのは、日々の入力（売上・経費・勤怠など）、休業日、取引先の一覧、棚卸の数量だけ。
 * 月次の経費（月額）、請求書の金額・請求なし、シフト表、勤務の割り当て、そのほかの項目は、保存済みの値のまま残す
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const DAY = /^([1-9]|[12]\d|3[01])$/;            // 日（1〜31）
const DAY_KEY = /^[a-z][a-z0-9_]{0,23}$/;         // 1日の入力のキー（c1・g1・cf_3・s2st など）
const okPrim = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e10) || (typeof v === "string" && v.length <= 200) || typeof v === "boolean";

/** 日々の入力：{ 日: { キー: 値 } }。形がおかしければ null */
function checkDays(v: unknown): Obj | null {
  if (!isObj(v)) return null;
  const out: Obj = {};
  for (const [d, day] of Object.entries(v)) {
    if (!DAY.test(d) || !isObj(day) || Object.keys(day).length > 400) return null;
    const o: Obj = {};
    for (const [k, x] of Object.entries(day)) { if (x === null) continue; if (!DAY_KEY.test(k) || !okPrim(x)) return null; o[k] = x; }
    out[d] = o;
  }
  return out;
}
/** 休業日：{ 日: true } */
function checkClosed(v: unknown): Obj | null {
  if (v === undefined) return {};
  if (!isObj(v)) return null;
  const out: Obj = {};
  for (const [d, x] of Object.entries(v)) { if (!DAY.test(d) || typeof x !== "boolean" && typeof x !== "number") return null; if (x) out[d] = x; }
  return out;
}
/** 取引先：{ 項目: [{ id, n, ... }] } */
function checkVends(v: unknown): Obj | null {
  if (!isObj(v)) return null;
  const out: Obj = {};
  for (const [c, list] of Object.entries(v)) {
    if (!/^[a-z]{2,3}$/.test(c) || !Array.isArray(list) || list.length > 200) return null;
    const L: Obj[] = [];
    for (const x of list) {
      if (!isObj(x) || typeof x.id !== "number" || !Number.isInteger(x.id) || typeof x.n !== "string" || x.n.length > 60) return null;
      const o: Obj = {};
      for (const [k, y] of Object.entries(x)) { if (!/^[a-zA-Z]{1,12}$/.test(k) || (y !== undefined && y !== null && !okPrim(y))) return null; o[k] = y; }
      L.push(o);
    }
    out[c] = L;
  }
  return out;
}
/** 棚卸の数量：{ 日: { 品目ID: 数量 } } */
function checkCounts(v: unknown): Obj | null {
  if (v === undefined) return {};
  if (!isObj(v)) return null;
  const out: Obj = {};
  for (const [d, day] of Object.entries(v)) {
    if (!DAY.test(d) || !isObj(day)) return null;
    const o: Obj = {};
    for (const [k, x] of Object.entries(day)) { if (x === null) continue; if (!/^\d{1,9}$/.test(k) || typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 1e7) return null; o[k] = x; }
    out[d] = o;
  }
  return out;
}

/**
 * スタッフが送ってきた月のデータ（sent）と保存済みのデータ（cur）から、保存するデータを作る。
 * 送ってきたデータの形がおかしければ null
 */
export function staffMonth(cur: Obj | null, sent: unknown): Obj | null {
  if (!isObj(sent)) return null;
  const days = checkDays(sent.days), closed = checkClosed(sent.closed), vends = checkVends(sent.vends);
  const counts = checkCounts(isObj(sent.stock) ? sent.stock.counts : undefined);
  if (!days || !closed || !vends || !counts) return null;
  // まだ保存されていない月は、スタッフが変えられない部分を空にして作る（前の月から引き継いだ月額と、取引先を引き継いだ月の印だけは受け取る）
  const base: Obj = cur ?? { monthly: checkMonthly(sent.monthly) ?? {}, shifts: {}, duty: {}, ...(typeof sent.vendsFrom === "string" && /^\d{4}-\d{2}$/.test(sent.vendsFrom) ? { vendsFrom: sent.vendsFrom } : {}) };
  const stock = isObj(base.stock) ? base.stock : {};
  return { ...base, days, closed, vends, stock: { ...stock, counts } };
}
function checkMonthly(v: unknown): Obj | null {
  if (!isObj(v)) return null;
  const out: Obj = {};
  for (const [k, x] of Object.entries(v)) { if (!/^[a-z]{2,3}_\d{1,9}$/.test(k) || typeof x !== "number" || !Number.isFinite(x)) return null; out[k] = x; }
  return out;
}
