import { applyExt } from "@/lib/company";
import { Brk, MonthData, State, encodeBreaks, ensureMonth, initialState, mergeBreaks, parseBreaks, ptStepOf, wageAt } from "@/lib/logic";
import { PtDay, PtDetail, partDay } from "@/lib/parttime";
import { T_MAX, T_MIN } from "@/lib/shift";
import { auditReq } from "@/lib/server/audit";
import { readExt } from "@/lib/server/company";
import { configError } from "@/lib/server/guard";
import { json, readJson } from "@/lib/server/http";
import { editMonth } from "@/lib/server/monthEdit";
import { pipeline } from "@/lib/server/redis";
import { isAdmin } from "@/lib/server/session";
import { dataBase, getStore } from "@/lib/server/stores";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** アルバイト1人・1か月の、日ごとの勤務（日計表の入力値）と勤務時間・給与 */
function detail(store: string, storeName: string, month: string, S0: State, m: MonthData | null, pid: number): PtDetail | null {
  const S = { ...S0, month, data: m ? { [month]: m } : {} } as State;
  ensureMonth(S, month);
  const p = (S.parts ?? []).find((x) => x.id === pid);
  if (!p) return null;
  const wage = wageAt(p, month), step = ptStepOf(S), D = S.data[month], [y, mo] = month.split("-").map(Number), n = new Date(y, mo, 0).getDate();
  const days: PtDay[] = [];
  for (let d = 1; d <= n; d++) {
    const a = D.days[d] || {}, st = num(a["p" + pid + "st"]), en = num(a["p" + pid + "en"]), br = typeof a["p" + pid + "br"] === "string" ? (a["p" + pid + "br"] as string) : "";
    const x = st !== null && en !== null ? partDay(st, en, parseBreaks(br), wage, step) : { h: 0, hb: 0, rest: 0, pay: 0 };
    days.push({ d, w: new Date(y, mo - 1, d).getDay(), closed: !!D.closed[d], st, en, br, h: x.h, hb: x.hb, rest: x.rest, pay: x.pay });
  }
  return {
    store, storeName, month, pid, name: p.n || `アルバイト${pid}`, wage, step, days,
    total: Math.round(days.reduce((q, x) => q + x.pay, 0)), hours: Math.round(days.reduce((q, x) => q + x.h, 0) * 100) / 100,
  };
}

async function load(store: string, storeName: string, month: string, pid: number) {
  const [set, m] = ((await pipeline([["GET", dataBase(store) + "d:settings"], ["GET", dataBase(store) + "d:month:" + month]])) as (string | null)[]).map((r) => (r ? JSON.parse(r) : null));
  const ext = await readExt(true);
  const S = applyExt({ ...initialState(), ...(set ?? {}), month, data: {} } as State, ext); // 時給は日計表と同じ（会社設定を反映した店舗の設定）
  return detail(store, storeName, month, S, m as MonthData | null, pid);
}

/** アルバイト1人・1か月の勤務の内訳（本部のみ）：?store=&month=YYYY-MM&pid= */
export async function GET(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams, store = q.get("store") ?? "", month = q.get("month") ?? "", pid = Number(q.get("pid"));
  if (!MONTH.test(month) || !Number.isInteger(pid) || pid < 1) return json({ error: "bad_request" }, 400);
  try {
    const st = await getStore(store);
    if (!st) return json({ error: "not_found" }, 404);
    const d = await load(store, st.name, month, pid);
    if (!d) return json({ error: "not_found" }, 404);
    return json(d);
  } catch { return json({ error: "redis_error" }, 502); }
}

/**
 * 勤務の修正（本部のみ）：{ store, month, pid, days: [{ d, st, en, br: [[開始, 終了], …] }] }。
 * 送った日だけ、日計表のその人の開始・終了・休憩を置きかえる（st・en を空にするとその日の勤務を消す）。
 * 保存は日計表と同じ場所（版を上げる）なので、店舗で開いている日計表にも次の読み込みで反映される
 */
export async function PUT(req: Request) {
  const e = configError();
  if (e) return e;
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  const b = await readJson(req);
  const store = typeof b?.store === "string" ? b.store : "", month = typeof b?.month === "string" ? b.month : "", pid = Number(b?.pid);
  if (!MONTH.test(month) || !Number.isInteger(pid) || pid < 1 || !Array.isArray(b?.days) || b.days.length > 31) return json({ error: "bad_request" }, 400);
  const [, mo] = month.split("-").map(Number), n = new Date(Number(month.slice(0, 4)), mo, 0).getDate();
  const rows: { d: number; st: number | null; en: number | null; br: Brk[] }[] = [];
  for (const x of b.days as Record<string, unknown>[]) {
    const d = Number(x?.d), st = num(x?.st), en = num(x?.en);
    if (!Number.isInteger(d) || d < 1 || d > n) return json({ error: "invalid", message: "日付が正しくありません。" }, 400);
    if ((st === null) !== (en === null)) return json({ error: "invalid", message: `${mo}/${d}：開始と終了の両方を入力してください（消すときは両方を空に）。` }, 400);
    if (st !== null && en !== null && (st < T_MIN || en > T_MAX || !(en > st))) return json({ error: "invalid", message: `${mo}/${d}：時間は${T_MIN}〜${T_MAX}の間で、終了は開始より後にしてください。` }, 400);
    const raw = Array.isArray(x?.br) ? (x.br as unknown[]) : [];
    if (raw.length > 10) return json({ error: "invalid", message: `${mo}/${d}：休憩は10件までです。` }, 400);
    const br: Brk[] = [];
    for (const r of raw) {
      const s = num((r as unknown[])?.[0]), t = num((r as unknown[])?.[1]);
      if (s === null || t === null || !(t > s) || s < T_MIN || t > T_MAX) return json({ error: "invalid", message: `${mo}/${d}：休憩は開始と終了（終了は開始より後）で入力してください。` }, 400);
      br.push([s, t]);
    }
    if (st === null && br.length) return json({ error: "invalid", message: `${mo}/${d}：勤務のない日に休憩は入れられません。` }, 400);
    rows.push({ d, st, en, br: mergeBreaks(br) });
  }
  try {
    const stRec = await getStore(store);
    if (!stRec) return json({ error: "not_found" }, 404);
    const set = ((await pipeline([["GET", dataBase(store) + "d:settings"]])) as (string | null)[])[0];
    const person = (((set ? JSON.parse(set) : {}).parts ?? []) as { id: number; n: string }[]).find((p) => p.id === pid);
    if (!person) return json({ error: "not_found" }, 404);
    const changed = await editMonth(store, month, (m) => {
      let c = 0;
      rows.forEach(({ d, st, en, br }) => {
        const a = (m.days[d] ??= {}), ks = "p" + pid + "st", ke = "p" + pid + "en", kb = "p" + pid + "br", nb = encodeBreaks(br);
        if (num(a[ks]) === st && num(a[ke]) === en && (typeof a[kb] === "string" ? a[kb] : "") === nb) return;
        c++;
        if (st === null || en === null) { delete a[ks]; delete a[ke]; } else { a[ks] = st; a[ke] = en; }
        if (nb) a[kb] = nb; else delete a[kb];
      });
      return c;
    });
    if (changed) await auditReq(req, "アルバイト勤怠を修正（本部）", `${stRec.name}・${month}・${person.n}（${changed}日）`, store);
    return json({ ok: true, changed, detail: await load(store, stRec.name, month, pid) });
  } catch { return json({ error: "redis_error" }, 502); }
}
