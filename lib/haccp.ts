/**
 * HACCP（HACCPの考え方を取り入れた衛生管理）の記録。
 * 厚生労働省・日本食品衛生協会の「小規模な一般飲食店向け」手引書の記録表にならい、
 * 1か月分を「日ごとの行」で記録する：一般衛生管理の確認（良・否）、冷蔵・冷凍庫の温度、重要管理（グループごと）の確認、特記事項、確認者。
 * 店舗ごとに、確認項目・冷蔵冷凍庫・温度の記録回数を変えられる（店長・本部）。月末に責任者が確認する
 */

export type HaccpItem = { id: string; name: string; group: "general" | "important"; hint?: string };
export type Fridge = { id: string; name: string; max: number }; // max：この温度以下なら適正（℃）
export type HaccpCfg = { items: HaccpItem[]; fridges: Fridge[]; times: 1 | 2 };
export type Mark = "o" | "x";
/** 1日分の記録。c：確認（項目ID → 良 o／否 x）、t：温度（"冷蔵庫ID_回" → ℃）、note：特記事項（否のときの対応など）、by：確認者 */
export type HaccpDay = { c?: Record<string, Mark>; t?: Record<string, number>; note?: string; by?: string; at?: string };
export type HaccpSign = { by: string; at: string; note?: string };

export const GROUP_LABEL: Record<HaccpItem["group"], string> = { general: "一般衛生管理", important: "重要管理" };
export const TIME_LABEL = (times: number, k: number) => (times === 1 ? "" : k === 0 ? "開店前" : "閉店後");

/** はじめの設定（手引書の記録表の項目） */
export const DEFAULT_CFG: HaccpCfg = {
  items: [
    { id: "g1", name: "原材料の受入の確認", group: "general", hint: "外観・におい・包装の状態・表示（期限・保存方法）・品温を確認" },
    { id: "g2", name: "交差汚染・二次汚染の防止", group: "general", hint: "生肉・魚と調理済み食品を分けて保管・取り扱い、まな板・包丁を使い分け" },
    { id: "g3", name: "器具等の洗浄・消毒・殺菌", group: "general", hint: "使った器具を洗浄・消毒し、乾燥させて保管" },
    { id: "g4", name: "トイレの洗浄・消毒", group: "general", hint: "便座・水洗レバー・ドアノブなどを清掃・消毒" },
    { id: "g5", name: "従業員の健康管理等", group: "general", hint: "下痢・嘔吐・発熱・手指の傷がないか、清潔な服装か" },
    { id: "g6", name: "手洗いの実施", group: "general", hint: "トイレの後・調理の前・生の食材を触った後などに手洗い" },
    { id: "h1", name: "第1グループ（非加熱のもの）", group: "important", hint: "冷蔵品を冷たいまま提供：冷蔵庫から出したらすぐ提供（刺身・冷奴など）" },
    { id: "h2", name: "第2グループ（加熱するもの）", group: "important", hint: "中心まで十分に加熱：火の強さ・時間・見た目・肉汁で確認（唐揚げ・焼き魚など）" },
    { id: "h3", name: "第3グループ（加熱後冷却・再加熱するもの）", group: "important", hint: "冷却は速やかに、再加熱は中心まで十分に（カレー・煮物など）" },
  ],
  fridges: [
    { id: "f1", name: "冷蔵庫", max: 10 },
    { id: "f2", name: "冷凍庫", max: -15 },
  ],
  times: 1,
};

const ID_RE = /^[a-z][a-z0-9]{0,8}$/;
const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) : "");
/** 設定の検証（項目40・冷蔵冷凍庫10まで） */
export function checkCfg(v: unknown): HaccpCfg | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  if (!Array.isArray(b.items) || !Array.isArray(b.fridges) || b.items.length > 40 || b.fridges.length > 10) return null;
  const items: HaccpItem[] = [], fridges: Fridge[] = [], ids = new Set<string>();
  for (const x of b.items) {
    const o = (x ?? {}) as Record<string, unknown>, id = String(o.id ?? ""), name = str(o.name, 40);
    if (!ID_RE.test(id) || ids.has(id) || !name || (o.group !== "general" && o.group !== "important")) return null;
    ids.add(id); items.push({ id, name, group: o.group, ...(str(o.hint, 120) ? { hint: str(o.hint, 120) } : {}) });
  }
  for (const x of b.fridges) {
    const o = (x ?? {}) as Record<string, unknown>, id = String(o.id ?? ""), name = str(o.name, 20), max = Number(o.max);
    if (!ID_RE.test(id) || ids.has(id) || !name || !Number.isFinite(max) || max < -60 || max > 30) return null;
    ids.add(id); fridges.push({ id, name, max: Math.round(max * 10) / 10 });
  }
  const times = b.times === 2 ? 2 : 1;
  return { items, fridges, times };
}
/** 1日分の記録の検証（項目・温度のキーは形だけ確かめる。温度は −60〜60℃、0.1℃単位） */
export function checkDay(v: unknown): HaccpDay | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>, out: HaccpDay = {};
  if (b.c !== undefined) {
    if (!b.c || typeof b.c !== "object") return null;
    const c: Record<string, Mark> = {};
    for (const [k, m] of Object.entries(b.c as Record<string, unknown>)) {
      if (!ID_RE.test(k) || (m !== "o" && m !== "x")) return null;
      c[k] = m;
    }
    if (Object.keys(c).length > 40) return null;
    out.c = c;
  }
  if (b.t !== undefined) {
    if (!b.t || typeof b.t !== "object") return null;
    const t: Record<string, number> = {};
    for (const [k, x] of Object.entries(b.t as Record<string, unknown>)) {
      const n = Number(x);
      if (!/^[a-z][a-z0-9]{0,8}_[01]$/.test(k) || typeof x !== "number" || !Number.isFinite(n) || n < -60 || n > 60) return null;
      t[k] = Math.round(n * 10) / 10;
    }
    if (Object.keys(t).length > 20) return null;
    out.t = t;
  }
  const note = str(b.note, 300), by = str(b.by, 20);
  if (note) out.note = note;
  if (by) out.by = by;
  return out;
}
/** 温度が適正か（記録がなければ null） */
export const tempOk = (f: Fridge, v: number | undefined) => (v === undefined || !Number.isFinite(v) ? null : v <= f.max);
/** その日の記録に「否」や温度の逸脱があるか */
export function dayIssues(cfg: HaccpCfg, d: HaccpDay | undefined) {
  if (!d) return { bad: 0, missing: true };
  let bad = 0;
  cfg.items.forEach((it) => { if (d.c?.[it.id] === "x") bad++; });
  cfg.fridges.forEach((f) => { for (let k = 0; k < cfg.times; k++) if (tempOk(f, d.t?.[`${f.id}_${k}`]) === false) bad++; });
  const filled = cfg.items.some((it) => d.c?.[it.id]) || Object.keys(d.t ?? {}).length > 0;
  return { bad, missing: !filled };
}
