"use client";
import { useEffect, useMemo, useState } from "react";
import { yen } from "@/lib/logic";
import { TgCell, TgStore, diff, shiftMonth, suggest, unitOf } from "@/lib/targets";
import Loading from "./ui/Loading";
import Note from "./ui/Note";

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
/** 前の年との比較（同じ日数どうし）：c の実績と、c の1年前の同じ日数までの実績 */
const Yoy = ({ c, k, unit }: { c: TgCell | undefined; k: "sales" | "cust" | "unit"; unit: string }) => {
  if (!c) return null;
  const a = k === "unit" ? unitOf(c) : c[k], b = k === "unit" ? (c.lyCust ? c.lySales / c.lyCust : NaN) : k === "sales" ? c.lySales || NaN : c.lyCust || NaN;
  if (!Number.isFinite(b)) return null;
  return <div className="tg-yoy"><span className="lb">昨年比</span><Delta a={a} b={b} unit={unit} /></div>;
};
/** 実績のセル（途中の月は「◯日まで」） */
const Val = ({ c, k, unit }: { c: TgCell | undefined; k: "sales" | "cust" | "unit"; unit: string }) => {
  if (!c) return <span className="mute">データなし</span>;
  const v = k === "unit" ? unitOf(c) : c[k];
  return <>{Number.isFinite(v) ? yen(v) + unit : "–"}{k === "sales" && c.days < c.n ? <small className="tg-part">{c.days}日まで</small> : null}</>;
};

/** 目標設定（本部の全体管理画面のタブ）：店舗ごとに、昨年・前月・昨年の前月の実績と増減を見ながら、その月の売上・来客・客単価の目標を「編集」から入れる */
export default function TargetPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return ymOf(new Date(d.getFullYear(), d.getMonth() + 1, 1)); }); // 初めは来月
  const [stores, setStores] = useState<TgStore[] | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<{ id: string; d: Draft } | null>(null); // 編集画面（開いている店舗と入力中の値）
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [emsg, setEmsg] = useState("");

  useEffect(() => {
    let off = false;
    setStores(null); setErr(""); setMsg(""); setEdit(null);
    fetch(`/api/admin/targets?month=${month}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => {
        if (off) return;
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) { setErr("読み込めませんでした。"); return; }
        setStores(((await r.json()) as { stores: TgStore[] }).stores);
      })
      .catch(() => !off && setErr("サーバーに接続できません。"));
    return () => { off = true; };
  }, [month, onUnauthorized]);
  // Esc で編集画面を閉じる
  useEffect(() => {
    if (!edit) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) setEdit(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [edit, busy]);

  const list = stores ?? [];
  const sug = useMemo(() => Object.fromEntries(list.map((s) => [s.id, suggest(s)])), [list]);
  const open = (s: TgStore) => { setEmsg(""); setMsg(""); setEdit({ id: s.id, d: { s: String(s.cur.s || ""), c: String(s.cur.c || ""), u: String(s.cur.u || "") } }); };
  /** 売上・来客を変えたら、客単価は 売上 ÷ 来客 に合わせる（客単価だけ変えたいときは、そのあと客単価を直す） */
  const change = (k: keyof Draft, v: string) => setEdit((E) => {
    if (!E) return E;
    const d = { ...E.d, [k]: v };
    if (k !== "u") { const a = toN(d.s), b = toN(d.c); if (a && b) d.u = String(Math.round(a / b)); }
    return { ...E, d };
  });

  async function save() {
    if (!edit) return;
    const t = { s: toN(edit.d.s), c: toN(edit.d.c), u: toN(edit.d.u) };
    if (![t.s, t.c, t.u].every(Number.isFinite)) { setEmsg("数字を正しく入力してください（0以上の整数）。"); return; }
    setBusy(true); setEmsg("");
    try {
      const r = await fetch("/api/admin/targets", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month, targets: { [edit.id]: t } }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { saved?: string[] };
      if (!r.ok || !j.saved?.includes(edit.id)) { setEmsg("保存できませんでした。この店舗の日計表を一度開いてから、もう一度保存してください。"); return; }
      const nm = list.find((s) => s.id === edit.id)?.name ?? "";
      setStores((L) => (L ?? []).map((s) => (s.id === edit.id ? { ...s, cur: { ...t, set: true } } : s)));
      setEdit(null);
      setMsg(`${nm} の${jm(month)}の目標を保存しました。`);
    } catch { setEmsg("保存できませんでした。"); } finally { setBusy(false); }
  }

  const ly = shiftMonth(month, -12), pm = shiftMonth(month, -1), lypm = shiftMonth(month, -13);
  const es = edit ? list.find((s) => s.id === edit.id) ?? null : null;
  const eg = es ? sug[es.id] : null;
  const ets = edit ? toN(edit.d.s) : NaN, etc = edit ? toN(edit.d.c) : NaN, etu = edit ? toN(edit.d.u) : NaN;
  return (
    <section className="tgp">
      <h2>目標設定（{jm(month)}）</h2>
      <div className="acc-bar">
        <button onClick={() => setMonth(shiftMonth(month, -1))}>◀ 前の月</button>
        <label className="inline">目標の月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
        <button onClick={() => setMonth(shiftMonth(month, 1))}>次の月 ▶</button>
      </div>
      <p className="sub">
        {jm(month)}の目標を、2年前までの実績（一昨年・昨年の同月と前月）と、前月（{jm(pm)}）が昨年の前月からどれだけ増減したかを見ながら決めます。
        各月の「昨年比」は1年前の同じ月との比較（入力途中の月は同じ日数どうし）です。「目安」は 昨年同月 × 前月の昨年比 です。目標は各店舗の「編集」から入力します。
      </p>
      {err && <p className="warn">{err}</p>}
      {!stores && !err && <Loading />}
      {msg && <div className="okmsg">{msg}</div>}
      {stores && <>
        {list.length === 0 && <p className="sub">店舗がありません。</p>}
        <div className="tg-list">
          {list.map((s) => {
            const g = sug[s.id];
            const rows: { k: "sales" | "cust" | "unit"; label: string; unit: string; lyV: number; sg: number; tv: number }[] = [
              { k: "sales", label: "売上（税抜）", unit: "円", lyV: s.ly?.sales ?? NaN, sg: g.sales, tv: s.cur.s },
              { k: "cust", label: "来客", unit: "人", lyV: s.ly?.cust ?? NaN, sg: g.cust, tv: s.cur.c },
              { k: "unit", label: "客単価（税抜）", unit: "円", lyV: unitOf(s.ly), sg: g.unit, tv: s.cur.u },
            ];
            return (
              <div key={s.id} className="tg-card">
                <div className="tg-head">
                  <b>{s.name}</b>
                  <span className={"tg-st" + (s.cur.set ? " set" : "")}>{s.cur.set ? "目標設定済み" : "未設定（店舗の目標を表示中）"}</span>
                  <button className="primary" onClick={() => open(s)}>編集</button>
                </div>
                <div className="wrap">
                  <table className="yrtable tg-table">
                    <colgroup><col className="c0" /><col /><col /><col /><col /><col /><col /><col /></colgroup>
                    <thead><tr>
                      <th className="l">項目</th>
                      <th>一昨年の前月<div className="rt">{jm(shiftMonth(month, -25))}</div></th>
                      <th>一昨年同月<div className="rt">{jm(shiftMonth(month, -24))}</div></th>
                      <th>昨年の前月<div className="rt">{jm(lypm)}</div></th>
                      <th>昨年同月<div className="rt">{jm(ly)}</div></th>
                      <th>前月<div className="rt">{jm(pm)}</div></th>
                      <th>目安<div className="rt">{g.basis || "–"}</div></th>
                      <th className="tg-in">{jm(month)}の目標<div className="rt">昨年同月比</div></th>
                    </tr></thead>
                    <tbody>{rows.map((r) => (
                      <tr key={r.k}>
                        <td className="nm l">{r.label}</td>
                        <td className="c"><Val c={s.ly2pm} k={r.k} unit={r.unit} /></td>
                        <td className="c"><Val c={s.ly2} k={r.k} unit={r.unit} /></td>
                        <td className="c"><Val c={s.lypm} k={r.k} unit={r.unit} /><Yoy c={s.lypm} k={r.k} unit={r.unit} /></td>
                        <td className="c"><Val c={s.ly} k={r.k} unit={r.unit} /><Yoy c={s.ly} k={r.k} unit={r.unit} /></td>
                        <td className="c tg-pm"><Val c={s.pm} k={r.k} unit={r.unit} /><Yoy c={s.pm} k={r.k} unit={r.unit} /></td>
                        <td className="c tg-sg">{Number.isFinite(r.sg) ? yen(r.sg) + r.unit : "–"}</td>
                        <td className={"c tg-in tg-v" + (s.cur.set ? "" : " unset")}>{r.tv ? yen(r.tv) + r.unit : "–"}{r.tv ? <div className="tg-yoy"><Delta a={r.tv} b={r.lyV} unit={r.unit} /></div> : null}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
        <Note>
          保存した目標は、その店舗の{jm(month)}の日計表（月の設定・日割り目標・達成率）、シフト表の目標売上、ダッシュボードに使われます。店舗の日計表の「月の設定」から変えた場合も同じ目標が変わります。保存は操作ログに記録します。
        </Note>
      </>}

      {edit && es && eg && (
        <div className="emp-back" onClick={() => !busy && setEdit(null)}>
          <div className="emp-modal tg-modal" role="dialog" aria-modal="true" aria-label={`${es.name}の目標を編集`} onClick={(e) => e.stopPropagation()}>
            <h2>{es.name}：{jm(month)}の目標を編集</h2>
            <div className="tg-refw"><table className="yrtable tg-ref">
              <thead><tr><th className="l">参考</th><th>一昨年同月<div className="rt">{jm(shiftMonth(month, -24))}</div></th><th>昨年同月<div className="rt">{jm(ly)}</div></th><th>前月の昨年比</th><th>目安</th></tr></thead>
              <tbody>
                {([["sales", "売上（税抜）", "円", es.ly?.sales ?? NaN, es.pm?.sales ?? NaN, es.pm?.lySales || NaN, eg.sales, es.ly2?.sales ?? NaN], ["cust", "来客", "人", es.ly?.cust ?? NaN, es.pm?.cust ?? NaN, es.pm?.lyCust || NaN, eg.cust, es.ly2?.cust ?? NaN], ["unit", "客単価（税抜）", "円", unitOf(es.ly), unitOf(es.pm), es.pm && es.pm.lyCust ? es.pm.lySales / es.pm.lyCust : NaN, eg.unit, unitOf(es.ly2)]] as const).map(([k, label, u, lyv, pmv, pmly, sg, ly2v]) => (
                  <tr key={k}><td className="nm l">{label}</td><td className="c">{Number.isFinite(ly2v) ? yen(ly2v) + u : "–"}</td><td className="c">{Number.isFinite(lyv) ? yen(lyv) + u : "–"}</td><td className="c"><Delta a={pmv} b={pmly} unit={u} /></td><td className="c">{Number.isFinite(sg) ? yen(sg) + u : "–"}</td></tr>
                ))}
              </tbody>
            </table></div>
            {eg.basis && <Note>目安：{eg.basis}</Note>}
            <div className="tg-form">
              {([["s", "売上目標（税抜）", "円", ets, es.ly?.sales ?? NaN], ["c", "来客目標", "人", etc, es.ly?.cust ?? NaN], ["u", "客単価目標（税抜）", "円", etu, unitOf(es.ly)]] as const).map(([k, label, u, v, lyv]) => (
                <label key={k}>
                  <span className="lb">{label}</span>
                  <span className="in"><input inputMode="numeric" value={edit.d[k]} onChange={(e) => change(k, e.target.value)} autoFocus={k === "s"} /><span className="u">{u}</span></span>
                  <span className="cmp">{Number.isFinite(v) ? <>{yen(v)}{u}　</> : null}昨年同月比 <Delta a={v} b={lyv} unit={u} /></span>
                </label>
              ))}
            </div>
            {Number.isFinite(ets) && Number.isFinite(etc) && etc > 0 && Number.isFinite(etu) && Math.abs(ets / etc - etu) >= etu * 0.01 && <Note>売上 ÷ 来客 は {yen(ets / etc)}円で、客単価の目標（{yen(etu)}円）と違います。</Note>}
            <Note>売上・来客を入力すると、客単価は 売上 ÷ 来客 に自動で合わせます（そのあと客単価だけ直すこともできます）。</Note>
            {emsg && <p className="warn">{emsg}</p>}
            <div className="tools">
              <button onClick={() => setEdit({ ...edit, d: { s: String(eg.sales), c: String(eg.cust), u: String(eg.unit) } })} disabled={busy || !Number.isFinite(eg.sales)}>目安を入れる</button>
              <button onClick={() => setEdit(null)} disabled={busy}>キャンセル</button>
              <button className="primary" onClick={save} disabled={busy}>{busy ? "保存中…" : "保存"}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
