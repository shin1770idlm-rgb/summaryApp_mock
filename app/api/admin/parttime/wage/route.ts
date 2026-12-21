import { setWageFrom, wageAt } from "@/lib/logic";
import { auditReq } from "@/lib/server/audit";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { EditError, editSettings } from "@/lib/server/monthEdit";
import { isAdmin } from "@/lib/server/session";
import { getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * アルバイトの時給を、その月から変える（本部のみ）：PUT { store, pid, month, w }。
 * それより前の月は今までの時給のまま。日計表の「アルバイト勤怠」で時給を変えたときと同じ時給の履歴（店舗の設定）に保存する
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const store = typeof b?.store === "string" ? b.store : "", month = typeof b?.month === "string" ? b.month : "", pid = Number(b?.pid), w = Number(b?.w);
  if (!MONTH.test(month) || !Number.isInteger(pid) || pid < 1 || !Number.isFinite(w) || w < 0 || w > 100000) return json({ error: "bad_request" }, 400);
  try {
    const st = await getStore(store);
    if (!st) return json({ error: "not_found" }, 404);
    const r = await editSettings(store, (s) => {
      const p = s.parts.find((x) => x.id === pid);
      if (!p) throw new EditError("not_found");
      const before = wageAt(p, month);
      setWageFrom(p, month, Math.round(w));
      return { name: p.n, before };
    });
    await auditReq(req, "アルバイトの時給を変更（本部）", `${st.name}・${r.name}・${month}から ${r.before}円→${Math.round(w)}円`, store);
    return json({ ok: true });
  } catch (err) {
    if (err instanceof EditError) return json({ error: err.code, message: err.code === "busy" ? "混み合っています。もう一度お試しください。" : "このアルバイトが見つかりません。" }, err.code === "busy" ? 409 : 404);
    return json({ error: "redis_error" }, 502);
  }
}
