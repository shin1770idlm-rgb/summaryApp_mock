import { DEFAULT_WIN, checkShiftWin, edgeLabel } from "@/lib/shift";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { redis } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { SHIFTWIN, readShiftWin } from "@/lib/server/shiftwin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** シフト希望の提出期間（全店舗共通。本部のみ）：GET で今の設定、PUT { h0, h1 } で変更、PUT { reset: true } で初めの設定に戻す */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  return json({ win: await readShiftWin(), def: DEFAULT_WIN });
}

export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const r = b?.reset === true ? ({ ok: true, value: DEFAULT_WIN } as const) : checkShiftWin(b);
  if (!r.ok) return json({ error: "invalid", errors: r.errors }, 400);
  try {
    await redis(["SET", SHIFTWIN, JSON.stringify(r.value)]);
    const v = r.value;
    await auditReq(req, "シフト提出期間を変更", `前半：${edgeLabel(v.h0.a)}〜${edgeLabel(v.h0.b)}／後半：${edgeLabel(v.h1.a)}〜${edgeLabel(v.h1.b)}`);
    return json({ ok: true, win: v });
  } catch { return json({ error: "redis_error" }, 502); }
}
