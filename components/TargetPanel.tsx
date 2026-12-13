"use client";
import { useEffect, useMemo, useState } from "react";
import { yen } from "@/lib/logic";
import { TgCell, TgStore, diff, shiftMonth, suggest, unitOf } from "@/lib/targets";

type Draft = { s: string; c: string; u: string };
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const jm = (m: string) => `${m.slice(0, 4)}年${Number(m.slice(5))}月`;
const toN = (v: string) => { const x = Number(String(v).replace(/[,，\s]/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))); return Number.isFinite(x) && x >= 0 ? Math.round(x) : NaN; };

/** 増減（▲増・▼減。色だけに頼らない）：率と差 */
function Delta({ a, b, unit }: { a: number; b: number; unit: string }) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !b) return <span className="mute">–</span>;
  const x = diff(a, b), up = x.d >= 0;
  return <span className={"tg-d " + (up ? "up" : "dn")}>{up ? "▲" : "▼"} {Math.abs(x.r).toFixed(1)}%<small>{up ? "+" : "−"}{yen(Math.abs(x.d))}{unit}</small></span>;
}
/** 実績のセル（途中の月は「◯日まで」） */
const Val = ({ c, k, unit }: { c: TgCell; k: "sales" | "cust" | "unit"; unit: string }) => {
  if (!c) return <span className="mute">データなし</span>;
  const v = k === "unit" ? unitOf(c) : c[k];
  return <>{Number.isFinite(v) ? yen(v) + unit : "–"}{k === "sales" && c.days < c.n ? <small className="tg-part">{c.days}日まで</small> : null}</>;
};

/** 目標設定（本部の全体管理画面のタブ）：店舗ごとに、昨年・前月・昨年の前月の実績と増減を見ながら、その月の売上・来客・客単価の目標を入れる */
export default function TargetPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return ymOf(new Date(d.getFullYear(), d.getMonth() + 1, 1)); }); // 初めは来月
  const [stores, setStores] = useState<TgStore[] | null>(null);
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = (m: string) => {
    setStores(null); setErr(""); setMsg("");
    fetch(`/api/admin/targets?month=${m}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => {
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) { setErr("読み込めませんでした。"); return; }
        const L = ((await r.json()) as { stores: TgStore[] }).stores;
        setStores(L);
        setDraft(Object.fromEntries(L.map((s) => [s.id, { s: String(s.cur.s || ""), c: String(s.cur.c || ""), u: String(s.cur.u || "") }])));
      })
      .catch(() => setErr("サーバーに接続できません。"));
  };
  useEffect(() => { load(month); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = stores ?? [];
  const sug = useMemo(() => Object.fromEntries(list.map((s) => [s.id, suggest(s)])), [list]);
  const changed = list.filter((s) => { const d = draft[s.id]; return d && (toN(d.s) !== s.cur.s || toN(d.c) !== s.cur.c || toN(d.u) !== s.cur.u || !s.cur.set); });
  const dirty = list.filter((s) => { const d = draft[s.id]; return d && (toN(d.s) !== s.cur.s || toN(d.c) !== s.cur.c || toN(d.u) !== s.cur.u); });
  const invalid = changed.filter((s) => { const d = draft[s.id]; return ![d.s, d.c, d.u].every((v) => Number.isFinite(toN(v))); });

  /** 売上・来客を変えたら、客単価は 売上 ÷ 来客 に合わせる（客単価だけ変えたいときは、そのあと客単価を直す） */
  const edit = (id: string, k: keyof Draft, v: string) => setDraft((D) => {
    const d = { ...D[id], [k]: v };
    if (k !== "u") { const s = toN(d.s), c = toN(d.c); if (s && c) d.u = String(Math.round(s / c)); }
    return { ...D, [id]: d };
  });
  const fill = (ids: string[]) => setDraft((D) => {
    const n = { ...D };
    ids.forEach((id) => { const g = sug[id]; if (g && Number.isFinite(g.sales)) n[id] = { s: String(g.sales), c: String(g.cust), u: String(g.unit) }; });
    return n;
  });

  async function save() {
    const targets = Object.fromEntries(changed.map((s) => [s.id, { s: toN(draft[s.id].s), c: toN(draft[s.id].c), u: toN(draft[s.id].u) }]));
    if (!Object.keys(targets).length || invalid.length) return;
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/admin/targets", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month, targets }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { saved?: string[]; failed?: string[] };
      if (!r.ok) { setMsg("保存できませんでした。"); return; }
      const nm = (id: string) => list.find((s) => s.id === id)?.name ?? id;
      setStores((L) => (L ?? []).map((s) => (j.saved?.includes(s.id) ? { ...s, cur: { ...targets[s.id], set: true } } : s)));
      setMsg(`${jm(month)}の目標を保存しました（${(j.saved ?? []).map(nm).join("・")}）。${j.failed?.length ? `保存できなかった店舗：${j.failed.map(nm).join("・")}（日計表を一度開いてから、もう一度保存してください）` : ""}`);
    } catch { setMsg("保存できませんでした。"); } finally { setBusy(false); }
  }

  const ly = shiftMonth(month, -12), pm = shiftMonth(month, -1), lypm = shiftMonth(month, -13);
  return (
    <section className="tgp">
      <h2>目標設定（{jm(month)}）</h2>
      <div className="acc-bar">
        <button onClick={() => setMonth(shiftMonth(month, -1))}>◀ 前の月</button>
        <label className="inline">目標の月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
        <button onClick={() => setMonth(shiftMonth(month, 1))}>次の月 ▶</button>
      </div>
      <p className="sub">
        {jm(month)}の目標を、昨年同月（{jm(ly)}）と、前月（{jm(pm)}）が昨年の前月（{jm(lypm)}）からどれだけ増減したかを見ながら決めます。
        「目安」は 昨年同月 × 前月の昨年比 です（前月が途中なら同じ日数どうしで比較）。
      </p>
      {err && <p className="warn">{err}</p>}
      {!stores && !err && <p className="sub">読み込み中…</p>}
      {stores && <>
        <div className="tools">
          <button onClick={() => fill(list.map((s) => s.id))} disabled={!list.length}>全店舗に目安を入れる</button>
          <button className="primary" onClick={save} disabled={busy || !changed.length || invalid.length > 0}>{busy ? "保存中…" : `目標を保存（${changed.length}店舗）`}</button>
        </div>
        {invalid.length > 0 && <p className="warn">数字が正しくない店舗があります：{invalid.map((s) => s.name).join("・")}</p>}
        {msg && <div className={/できません/.test(msg) ? "warn" : "okmsg"}>{msg}</div>}
        {list.length === 0 && <p className="sub">店舗がありません。</p>}
        <div className="tg-list">
          {list.map((s) => {
            const g = sug[s.id], d = draft[s.id] ?? { s: "", c: "", u: "" };
            const ts = toN(d.s), tc = toN(d.c), tu = toN(d.u);
            const pmLyUnit = s.pm && s.pm.lyCust ? s.pm.lySales / s.pm.lyCust : NaN;
            const rows: { k: "sales" | "cust" | "unit"; label: string; unit: string; pmLy: number; pmV: number; lyV: number; sg: number; tv: number; dk: keyof Draft; step: number }[] = [
              { k: "sales", label: "売上（税抜）", unit: "円", pmLy: s.pm?.lySales || NaN, pmV: s.pm?.sales ?? NaN, lyV: s.ly?.sales ?? NaN, sg: g.sales, tv: ts, dk: "s", step: 10000 },
              { k: "cust", label: "来客", unit: "人", pmLy: s.pm?.lyCust || NaN, pmV: s.pm?.cust ?? NaN, lyV: s.ly?.cust ?? NaN, sg: g.cust, tv: tc, dk: "c", step: 10 },
              { k: "unit", label: "客単価（税抜）", unit: "円", pmLy: pmLyUnit, pmV: unitOf(s.pm), lyV: unitOf(s.ly), sg: g.unit, tv: tu, dk: "u", step: 10 },
            ];
            const isDirty = dirty.some((x) => x.id === s.id);
            return (
              <div key={s.id} className={"tg-card" + (isDirty ? " dirty" : "")}>
                <div className="tg-head">
                  <b>{s.name}</b>
                  <span className="sub">{s.cur.set ? `保存済みの目標：売上 ${yen(s.cur.s)}円・来客 ${yen(s.cur.c)}人・客単価 ${yen(s.cur.u)}円` : `この月の目標は未設定（今は店舗の目標 売上 ${yen(s.cur.s)}円・来客 ${yen(s.cur.c)}人・客単価 ${yen(s.cur.u)}円 を使用）`}</span>
                  {isDirty && <span className="tg-mark">未保存</span>}
                  <button onClick={() => fill([s.id])} disabled={!Number.isFinite(g.sales)}>目安を入れる</button>
                </div>
                <div className="wrap">
                  <table className="yrtable tg-table">
                    <thead><tr>
                      <th className="l">項目</th>
                      <th>昨年の前月<div className="rt">{jm(lypm)}</div></th>
                      <th>前月<div className="rt">{jm(pm)}</div></th>
                      <th>前月の昨年比<div className="rt">同じ日数で比較・増減</div></th>
                      <th>昨年同月<div className="rt">{jm(ly)}</div></th>
                      <th>目安<div className="rt">{g.basis || "–"}</div></th>
                      <th className="tg-in">{jm(month)}の目標</th>
                      <th>目標の昨年同月比<div className="rt">増減</div></th>
                    </tr></thead>
                    <tbody>{rows.map((r) => (
                      <tr key={r.k}>
                        <td className="nm l">{r.label}</td>
                        <td className="c"><Val c={s.lypm} k={r.k} unit={r.unit} /></td>
                        <td className="c"><Val c={s.pm} k={r.k} unit={r.unit} /></td>
                        <td className="c"><Delta a={r.pmV} b={r.pmLy} unit={r.unit} />{s.pm && s.pm.days < s.pm.n && Number.isFinite(r.pmLy) ? <small className="tg-part">昨年 {yen(r.pmLy)}{r.unit}（{s.pm.days}日まで）</small> : null}</td>
                        <td className="c"><Val c={s.ly} k={r.k} unit={r.unit} /></td>
                        <td className="c tg-sg">{Number.isFinite(r.sg) ? yen(r.sg) + r.unit : "–"}</td>
                        <td className="c tg-in"><input inputMode="numeric" value={d[r.dk]} onChange={(e) => edit(s.id, r.dk, e.target.value)} aria-label={`${s.name} ${r.label}の目標`} /><span className="u">{r.unit}</span></td>
                        <td className="c"><Delta a={r.tv} b={r.lyV} unit={r.unit} /></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                {Number.isFinite(ts) && Number.isFinite(tc) && tc > 0 && Number.isFinite(tu) && Math.abs(ts / tc - tu) >= tu * 0.01 && <p className="note tg-note">売上 ÷ 来客 は {yen(ts / tc)}円で、客単価の目標（{yen(tu)}円）と違います。</p>}
              </div>
            );
          })}
        </div>
        <p className="note">
          保存した目標は、その店舗の{jm(month)}の日計表（月の設定・日割り目標・達成率）、シフト表の目標売上、ダッシュボードに使われます。店舗の日計表の「月の設定」から変えた場合も同じ目標が変わります。
          売上・来客を入力すると、客単価は 売上 ÷ 来客 に自動で合わせます（そのあと客単価だけ直すこともできます）。保存は操作ログに記録します。
        </p>
      </>}
    </section>
  );
}
