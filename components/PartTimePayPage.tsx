"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { yearMonths } from "@/lib/accounting";
import type { PtData } from "@/lib/parttime";

type Phase = "loading" | "login" | "error" | "ready";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const hn = (v: number) => (Math.round(v * 10) / 10).toLocaleString("ja-JP", { maximumFractionDigits: 1 });
const LS = "nikkei:pt-year-start"; // 開始月（1〜12）をこの端末に覚える
/** 開始月を選んだとき、今日を含む12か月の開始の年月 */
function startOf(startMonth: number, base = new Date()) {
  const y = base.getFullYear(), m = base.getMonth() + 1;
  return `${m >= startMonth ? y : y - 1}-${String(startMonth).padStart(2, "0")}`;
}

/**
 * アルバイト給与（本部のみ。社員給与ページから開く別ページ）：店舗ごとに、アルバイトスタッフの各月の給与と年間合計を一覧にする。
 * 給与は各店舗の日計表の「アルバイト勤怠」から、日計表のアルバイト人件費と同じ計算で出す
 */
export default function PartTimePayPage() {
  const [sm, setSm] = useState(4);
  const [start, setStart] = useState(() => startOf(4));
  useEffect(() => { try { const v = Number(localStorage.getItem(LS)); if (v >= 1 && v <= 12) { setSm(v); setStart(startOf(v)); } } catch { /* 初期値のまま */ } }, []);
  const [phase, setPhase] = useState<Phase>("loading");
  const [data, setData] = useState<PtData | null>(null);
  const [fStore, setFStore] = useState(""), [showH, setShowH] = useState(false), [showHidden, setShowHidden] = useState(false);

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const r = await fetch(`/api/admin/parttime?start=${start}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      setData((await r.json()) as PtData); setPhase("ready");
    } catch { setPhase("error"); }
  }, [start]);
  useEffect(() => { void load(); }, [load]);

  const months = useMemo(() => yearMonths(start), [start]);
  const now = new Date(), cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const sy = Number(start.slice(0, 4));
  const pickMonth = (v: number) => { setSm(v); setStart(startOf(v)); try { localStorage.setItem(LS, String(v)); } catch { /* 無視 */ } };
  const shift = (d: number) => setStart(`${sy + d}-${String(sm).padStart(2, "0")}`);
  const label = `${sy}年${sm}月〜${Number(months[11].slice(0, 4))}年${Number(months[11].slice(5))}月`;

  const stores = (data?.stores ?? []).filter((s) => (showHidden || !s.hidden) && (!fStore || s.id === fStore));
  const total = stores.reduce((q, s) => q + s.total, 0);
  const people = stores.reduce((q, s) => q + s.rows.filter((r) => r.total > 0).length, 0);
  const monthAll = months.map((_, i) => stores.reduce((q, s) => q + s.monthTotal[i], 0));
  const hiddenN = (data?.stores ?? []).filter((s) => s.hidden).length;

  const head = <div className="top"><h1>アルバイト給与（店舗別・年間）</h1><div className="topbtns">
    <a className="btnlink" href="/admin/employees">← 社員給与へ</a><a className="btnlink" href="/">← 本部（全体管理）へ</a></div></div>;
  if (phase === "login") return <main><h1>アルバイト給与</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）でログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  return (
    <main className="wide full acc pt">
      {head}
      <section>
        <div className="acc-bar">
          <label className="inline">何月スタート<select value={sm} onChange={(e) => pickMonth(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}月</option>)}</select></label>
          <span className="yrnav"><button onClick={() => shift(-1)} aria-label="前の12か月">◀</button><b>{label}</b><button onClick={() => shift(1)} aria-label="次の12か月">▶</button></span>
          <label className="inline">店舗<select value={fStore} onChange={(e) => setFStore(e.target.value)}><option value="">すべての店舗</option>{(data?.stores ?? []).filter((s) => showHidden || !s.hidden).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline chk"><input type="checkbox" checked={showH} onChange={(e) => setShowH(e.target.checked)} />勤務時間も表示</label>
          {hiddenN > 0 && <label className="inline chk"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />非表示の店舗も表示（{hiddenN}）</label>}
        </div>
        {phase === "loading" || !data ? <p className="sub">読み込み中…</p> : (
          <div className="kpis pt-kpis">
            <div className="kpi"><div className="sl">アルバイト給与の年間合計</div><div className="sv">{yen(total)}円</div><div className="ss">{fStore ? stores[0]?.name : `${stores.length}店舗`}・{label}</div></div>
            <div className="kpi"><div className="sl">月平均</div><div className="sv">{yen(total / Math.max(1, months.filter((m) => m <= cur).length))}円</div><div className="ss">今月までの{months.filter((m) => m <= cur).length}か月で平均</div></div>
            <div className="kpi"><div className="sl">給与のあったアルバイト</div><div className="sv">{people}人</div><div className="ss">期間中に勤務のあった人数</div></div>
          </div>
        )}
      </section>

      {phase === "ready" && data && <>
        {stores.length > 1 && (
          <section>
            <h2>店舗ごとの月合計</h2>
            <div className="wrap"><table className="atable yrtable pt-table">
              <thead><tr><th className="l">店舗</th>{months.map((m) => <th key={m} className={m === cur ? "cur" : ""}>{Number(m.slice(5))}月{m.slice(5) === "01" || m === months[0] ? <div className="yy">{m.slice(0, 4)}</div> : null}</th>)}<th>年間合計</th></tr></thead>
              <tbody>{stores.map((s) => <tr key={s.id}><td className="l"><a href={`#pt-${s.id}`}>{s.name}</a></td>{s.monthTotal.map((v, i) => <td key={i} className="c">{v ? yen(v) : ""}</td>)}<td className="c tot">{yen(s.total)}</td></tr>)}</tbody>
              <tfoot><tr><th className="l">合計</th>{monthAll.map((v, i) => <th key={i} className="c">{!v && months[i] > cur ? "" : yen(v)}</th>)}<th className="c">{yen(total)}</th></tr></tfoot>
            </table></div>
          </section>
        )}
        {stores.map((s) => (
          <section key={s.id} id={`pt-${s.id}`}>
            <h2 className="pt-h">{s.name}{s.hidden && <small>（非表示の店舗）</small>}<span className="pt-sum">年間合計 <b>{yen(s.total)}円</b></span></h2>
            {s.rows.length === 0 ? <p className="sub">この店舗にはアルバイトが登録されていません（日計表の「アルバイト勤怠」で登録します）。</p> : (
              <div className="wrap"><table className="atable yrtable pt-table">
                <thead><tr><th className="l">氏名</th><th>時給</th>
                  {months.map((m, i) => <th key={m} className={m === cur ? "cur" : ""} title={s.months[i] ? undefined : "この月の日計表はまだありません"}>{Number(m.slice(5))}月{m.slice(5) === "01" || m === months[0] ? <div className="yy">{m.slice(0, 4)}</div> : null}</th>)}
                  <th>年間合計</th></tr></thead>
                <tbody>{s.rows.map((r) => (
                  <tr key={r.pid} className={r.total ? "" : "none"}>
                    <td className="l nm">{r.name}</td><td className="c">{r.wage ? `${yen(r.wage)}円` : "–"}</td>
                    {r.cells.map((c, i) => <td key={i} className={"c" + (months[i] > cur ? " fut" : "")}>{c ? <>{yen(c.pay)}{showH && <div className="dd mute">{hn(c.h)}h</div>}</> : ""}</td>)}
                    <td className="c tot">{yen(r.total)}{showH && <div className="dd mute">{hn(r.hours)}h</div>}</td>
                  </tr>
                ))}</tbody>
                <tfoot><tr><th className="l" colSpan={2}>月の合計（{s.rows.filter((r) => r.total > 0).length}人）</th>{s.monthTotal.map((v, i) => <th key={i} className="c">{!v && months[i] > cur ? "" : yen(v)}</th>)}<th className="c">{yen(s.total)}</th></tr></tfoot>
              </table></div>
            )}
          </section>
        ))}
        {stores.length === 0 && <section><p className="sub">表示できる店舗がありません。</p></section>}
        <p className="note">給与は、各店舗の日計表の「アルバイト勤怠」に入力した勤務から、日計表のアルバイト人件費と同じ計算（0.5時間刻み、22時以降は時給の1.25倍、休憩の分を引く）で出した金額です（1円未満は四捨五入）。時給は今の時給で計算します。アルバイトは各店舗に今登録されている人で、その月に勤務がない月は空欄です。交通費などの手当は含みません。</p>
      </>}
    </main>
  );
}
