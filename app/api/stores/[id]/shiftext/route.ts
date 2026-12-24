import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { canManage, storeRole } from "@/lib/server/session";
import { readShiftWin, writeShiftExt } from "@/lib/server/shiftwin";
import { auditReq } from "@/lib/server/audit";
import { later } from "@/lib/server/later";
import { getStore } from "@/lib/server/stores";
import { type ShiftWin, dayEnd, extMax, extState, extTotal, jstNow, periodFromKey, periodLabel, range, wallStr } from "@/lib/shift";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };
const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
const hm = (d: Date) => `${md(d)} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * シフト希望の提出期限の延長（店長・本部）。画面で見ていた状態を base（延長の日数）・baseC（締め切った日時。なければ空）で送る。
 * - 延ばす：{ key, base, baseC, add }。延長後の期限は、その期間の最終日まで（合計31日まで）。締め切った後に延ばし直すときは、締め切った日から数える
 * - 締め切る：{ key, base, baseC, close: true }。延長した分の受付中（元の期限を過ぎ、延長後の期限より前）だけ。押した時点で受付を終える
 * - 取り消す：{ key, base, baseC, reset: true }。元の期限に戻す
 * 期間が終わった後は変えられない。ほかの人が先に変えていたら 409（cur・curC にいまの状態）
 */
export async function POST(req: Request, ctx: Ctx) {
  const e = configError();
  if (e) return e;
  const { id } = await ctx.params;
  const [role, st] = await Promise.all([storeRole(req, id), getStore(id).catch(() => undefined)]);
  if (!role || st === null) return json({ error: "unauthorized" }, 401);
  if (st === undefined) return json({ error: "redis_error" }, 502);
  if (!canManage(role)) return json({ error: "forbidden" }, 403);
  const b = await readJson(req);
  const key = typeof b?.key === "string" ? b.key : "", base = Number(b?.base), baseC = typeof b?.baseC === "string" ? b.baseC : "";
  const reset = b?.reset === true, close = b?.close === true, add = Number(b?.add);
  if (!Number.isInteger(base) || base < 0 || (!reset && !close && (!Number.isInteger(add) || add < 1))) return json({ error: "bad_request" }, 400);
  let cfg: ShiftWin;
  try { cfg = await readShiftWin(id); } catch { return json({ error: "redis_error" }, 502); }
  const p = periodFromKey(key, cfg);
  if (!p) return json({ error: "bad_period" }, 400);
  const now = jstNow(), s = extState(p, cfg, now), curC = cfg.xc?.[key] ?? "";
  if (s.cur !== base || curC !== baseC) return json({ error: "conflict", cur: s.cur, curC }, 409);
  const ds = range(p.y, p.m, p.h, cfg);
  if (now > dayEnd(ds[ds.length - 1])) return json({ error: "ended" }, 400);
  if (reset && !s.cur) return json({ ok: true, win: cfg });
  let total = 0, c = "";
  if (close) {
    if (!s.inExt) return json({ error: s.closed ? "already_closed" : !s.cur ? "not_extended" : now <= s.b0 ? "before_base" : "not_open" }, 400);
    total = s.cur; c = wallStr(now);
  } else if (!reset) {
    total = extTotal(p, cfg, add);
    const max = extMax(p, cfg);
    if (total > max) return json({ error: "too_long", max, cur: s.cur }, 400);
  }
  // 終わって60日以上たった期間の延長は、ついでに消す
  const stale = Object.keys(cfg.x || {}).filter((k) => { const q = periodFromKey(k, cfg); if (!q) return true; const r = range(q.y, q.m, q.h, cfg); return k !== key && now.getTime() - dayEnd(r[r.length - 1]).getTime() > 60 * 864e5; });
  try { if (!(await writeShiftExt(id, key, { d: base, c: baseC }, total, c, stale))) return json({ error: "conflict", cur: s.cur, curC }, 409); } catch { return json({ error: "redis_error" }, 502); }
  const x = { ...(cfg.x || {}) }, xc = { ...(cfg.xc || {}) };
  stale.forEach((k) => { delete x[k]; delete xc[k]; });
  if (total) x[key] = total; else delete x[key];
  if (c) xc[key] = c; else delete xc[key];
  const win: ShiftWin = { ...cfg, x, xc };
  const was = s.closed ? `締め切り ${hm(s.closed)}` : `期限 ${md(s.end)}`;
  const [action, detail] = close ? ["シフト提出期限の延長を途中で締め切り", `${was} → ${hm(now)} に締め切り（延長 ${s.cur}日のうち）`]
    : reset ? ["シフト提出期限の延長を取り消し", `${was} → 期限 ${md(s.b0)}`]
    : ["シフト提出期限を延長", `${was} → 期限 ${md(dayEnd(s.b0, total))}（延長 合計${total}日）`];
  later(() => auditReq(req, action, `${periodLabel(p, cfg)}：${detail}`, id));
  return json({ ok: true, win });
}
