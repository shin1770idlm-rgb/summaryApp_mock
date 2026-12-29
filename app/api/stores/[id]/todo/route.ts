import { DEFAULT_CFG, HaccpCfg, HaccpDay } from "@/lib/haccp";
import { type MonthData, bizDateOf, dayStartOf } from "@/lib/logic";
import { iso, jstNow, openPeriods, pkey } from "@/lib/shift";
import { readShiftWin } from "@/lib/server/shiftwin";
import { jstToday, storeTodos, todoMonths } from "@/lib/todo";
import { configError } from "@/lib/server/guard";
import { json } from "@/lib/server/http";
import { pipeline } from "@/lib/server/redis";
import { canManage, storeRole } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };
const parse = <T,>(v: unknown): T | null => { try { return v ? (JSON.parse(String(v)) as T) : null; } catch { return null; } };
/** HGETALL の結果（[field, value, …] の並び、またはオブジェクト）を組にする */
const pairsOf = (hv: unknown): [string, unknown][] => Array.isArray(hv) ? hv.flatMap((x, k) => (k % 2 === 0 ? [[String(x), hv[k + 1]] as [string, unknown]] : [])) : Object.entries((hv ?? {}) as Record<string, unknown>);

/**
 * 店舗ページの「今日やること」（この店舗にログインしていれば、スタッフも）。
 * 日付はサーバーの日本時間で決める（端末の時計がずれていても同じ結果にするため）
 */
export async function GET(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const role = await storeRole(req, id);
  if (!role) return json({ error: "unauthorized" }, 401);
  try {
    // 店舗があるかの確認と、シフトの期間の設定は同時に読む（通信の往復を減らす）
    const [st, shiftWin] = await Promise.all([getStore(id), readShiftWin(id)]);
    if (!st) return json({ error: "unauthorized" }, 401);
    const P = dataBase(id), today = jstToday(), months = todoMonths(today), mgr = canManage(role);
    const ops = openPeriods(jstNow(), shiftWin), opKeys = mgr ? ops.map((q) => pkey(q.y, q.m, q.h, shiftWin)) : [];
    const cmds: (string | number)[][] = [
      ...months.map((m) => ["GET", P + "d:month:" + m]),
      ["GET", P + "haccp:cfg"],
      ...months.slice(0, 2).map((m) => ["HGETALL", P + "haccp:" + m]),
      ["GET", P + "d:settings"],
      ...opKeys.map((k) => ["HLEN", P + "req:" + k]),
    ];
    const res = await pipeline(cmds);
    const md: Record<string, MonthData | null> = {};
    months.forEach((m, i) => (md[m] = parse<MonthData>(res[i])));
    const cfg = parse<HaccpCfg>(res[3]) ?? DEFAULT_CFG;
    const haccp: Record<string, Record<number, HaccpDay>> = {}, signed: Record<string, boolean> = {};
    months.slice(0, 2).forEach((m, i) => {
      const days: Record<number, HaccpDay> = {};
      pairsOf(res[4 + i]).forEach(([k, v]) => { if (k === "sign") signed[m] = !!parse(v); else { const d = parse<HaccpDay>(v); if (d) days[Number(k)] = d; } });
      haccp[m] = days;
    });
    const set = parse<{ staffs?: unknown[]; parts?: unknown[]; dayStart?: number }>(res[6]);
    const dayStart = dayStartOf(set ?? {}), bizToday = iso(bizDateOf(jstNow(), dayStart)); // 今日の営業日（日付が変わる時刻より前は前の日）
    const items = storeTodos({
      shiftWin,
      today, bizToday, manager: mgr, months: md, haccpCfg: cfg, haccp, haccpSigned: signed,
      reqCounts: mgr ? Object.fromEntries(opKeys.map((k, i) => [k, Number(res[7 + i] ?? 0)])) : undefined,
      members: mgr ? (set?.staffs?.length ?? 0) + (set?.parts?.length ?? 0) : undefined,
    });
    return json({ today, bizToday, dayStart, items });
  } catch { return json({ error: "redis_error" }, 502); }
}
