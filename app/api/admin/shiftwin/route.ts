import { DEFAULT_WIN, type ShiftWin, UNIT_LABEL, WD, checkShiftWin, slotNames, winLine } from "@/lib/shift";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { isAdmin } from "@/lib/server/session";
import { readShiftWins, writeShiftWin } from "@/lib/server/shiftwin";
import { listStores } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * シフト希望の提出期間（店舗ごと。本部のみ）
 * GET：全店舗の設定 { stores: { 店舗ID: 設定 }, def: 初めの設定 }
 * PUT { stores: [店舗ID…], unit, e, wd, wk }：選んだ店舗の設定（1回分の日数と受付期間）を変える／PUT { stores: [...], reset: true }：初めの設定に戻す
 */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  try {
    const ids = (await listStores()).map((s) => s.id);
    return json({ stores: await readShiftWins(ids), def: DEFAULT_WIN });
  } catch { return json({ error: "redis_error" }, 502); }
}

const label = (v: ShiftWin) => `${UNIT_LABEL[v.unit]}${v.unit === "week" ? `（${WD[v.wd]}曜から）：${winLine(v, 0)}` : "：" + v.e.map((_, i) => `${slotNames(v.unit)[i].replace(/（.*$/, "")} ${winLine(v, i)}`).join("／")}`;

export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const ids = Array.isArray(b?.stores) ? [...new Set((b.stores as unknown[]).filter((x): x is string => typeof x === "string"))] : [];
  if (!ids.length) return json({ error: "no_store", errors: { save: "店舗を選んでください。" } }, 400);
  const r = b?.reset === true ? ({ ok: true, value: DEFAULT_WIN } as const) : checkShiftWin(b);
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    const all = await listStores(), names = new Map(all.map((s) => [s.id, s.name]));
    if (ids.some((id) => !names.has(id))) return json({ error: "no_store", errors: { save: "見つからない店舗があります。画面を開き直してください。" } }, 400);
    await Promise.all(ids.map((id) => writeShiftWin(id, r.value)));
    await auditReq(req, "シフト提出期間を変更", `${ids.map((id) => names.get(id)).join("・")}：${label(r.value)}`);
    return json({ ok: true, win: r.value, stores: ids });
  } catch { return json({ error: "redis_error" }, 502); }
}
