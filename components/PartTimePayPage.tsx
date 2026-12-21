"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { yearMonths } from "@/lib/accounting";
import { PtData, PtDetail, breaksText, hm, parseBreaks, partDay } from "@/lib/parttime";
import { parseTime } from "@/lib/shift";
import { FitText } from "./VendorName";
import Loading from "./ui/Loading";
import Note from "./ui/Note";

type Phase = "loading" | "login" | "error" | "ready";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const hn = (v: number) => (Math.round(v * 10) / 10).toLocaleString("ja-JP", { maximumFractionDigits: 1 });
const LS = "nikkei:pt-year-start";
const WD = ["日", "月", "火", "水", "木", "金", "土"];
type Edit = { st: string; en: string; br: string };
/** 時刻の入力（「17」「17.5」「17:30」「1730」）を時間に。空は null、読めなければ undefined */
const tm = (t: string): number | null | undefined => { const x = t.trim(); if (!x) return null; const r = parseTime(x); return r.err ? undefined : r.v; };
/** 休憩の入力（「18:00-18:30、20-20.25」）を [開始, 終了] の一覧に。読めなければ文字（エラー） */
function brOf(t: string): [number, number][] | string {
  const out: [number, number][] = [];
  for (const part of t.split(/[,、，\s]+/).filter(Boolean)) {
    const m = part.split(/[-〜~ー－]/);
    if (m.length !== 2) return "休憩は「18:00-18:30」のように入力してください（複数は「、」で区切る）。";
    const a = tm(m[0]), b = tm(m[1]);
    if (a == null || b == null || !(b > a)) return "休憩は「18:00-18:30」のように、終了を開始より後にして入力してください。";
    out.push([a, b]);
  }
  return out;
}
const tx = (v: number | null) => (v === null ? "" : hm(v)); // 開始月（1〜12）をこの端末に覚える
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
  /* ----- 勤務の内訳ダイアログ（セルを押すと開く。日計表の入力値を表示・修正し、保存すると日計表にも反映） ----- */
  const [dlg, setDlg] = useState<{ store: string; month: string; pid: number } | null>(null);
  const [det, setDet] = useState<PtDetail | null>(null), [eds, setEds] = useState<Record<number, Edit>>({});
  const [allDays, setAllDays] = useState(false), [dBusy, setDBusy] = useState(false), [dMsg, setDMsg] = useState(""), [dOk, setDOk] = useState("");
  const setFrom = (d: PtDetail) => { setDet(d); setEds(Object.fromEntries(d.days.map((x) => [x.d, { st: tx(x.st), en: tx(x.en), br: breaksText(x.br) }]))); };
  async function openCell(store: string, month: string, pid: number) {
    setDlg({ store, month, pid }); setDet(null); setDMsg(""); setDOk(""); setAllDays(false);
    try {
      const r = await fetch(`/api/admin/parttime/day?store=${encodeURIComponent(store)}&month=${month}&pid=${pid}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setDMsg("勤務の内訳を読み込めませんでした。"); return; }
      setFrom((await r.json()) as PtDetail);
    } catch { setDMsg("サーバーに接続できません。"); }
  }
  /** 変えた日（元の値と違う日） */
  const dirtyDays = () => (det?.days ?? []).filter((x) => { const e = eds[x.d]; return e && (e.st !== tx(x.st) || e.en !== tx(x.en) || e.br !== breaksText(x.br)); });
  const closeDlg = () => { if (dBusy) return; if (dirtyDays().length && !window.confirm("修正した内容は保存されていません。閉じてよいですか？")) return; setDlg(null); setDet(null); };
  useEffect(() => {
    if (!dlg) return;
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape") closeDlg(); };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  async function saveDlg() {
    if (!dlg || !det || dBusy) return;
    const ch = dirtyDays();
    if (!ch.length) { setDMsg("修正した日がありません。"); return; }
    const days: { d: number; st: number | null; en: number | null; br: [number, number][] }[] = [];
    for (const x of ch) {
      const e = eds[x.d], st = tm(e.st), en = tm(e.en), br = brOf(e.br), lb = `${Number(det.month.slice(5))}/${x.d}`;
      if (st === undefined || en === undefined) { setDMsg(`${lb}：時刻は「17:30」「17.5」のように入力してください。`); return; }
      if ((st === null) !== (en === null)) { setDMsg(`${lb}：開始と終了の両方を入力してください（勤務を消すときは両方を空に）。`); return; }
      if (st !== null && en !== null && !(en > st)) { setDMsg(`${lb}：終了は開始より後にしてください（24以降は翌日：25:00＝翌1時）。`); return; }
      if (typeof br === "string") { setDMsg(`${lb}：${br}`); return; }
      if (st === null && br.length) { setDMsg(`${lb}：勤務のない日に休憩は入れられません。`); return; }
      days.push({ d: x.d, st, en, br });
    }
    setDBusy(true); setDMsg("");
    try {
      const r = await fetch("/api/admin/parttime/day", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...dlg, days }) });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { detail?: PtDetail; changed?: number; message?: string };
      if (!r.ok || !j.detail) { setDMsg(j.message ?? "保存できませんでした。"); return; }
      setFrom(j.detail); setDOk(`${j.changed ?? 0}日ぶんを保存し、${det.storeName}の日計表に反映しました。`);
      void reload();
    } catch { setDMsg("サーバーに接続できません。"); } finally { setDBusy(false); }
  }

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
  /** 保存のあと、表だけを読み直す（画面は「読み込み中」にしない） */
  const reload = async () => { try { const r = await fetch(`/api/admin/parttime?start=${start}`, { cache: "no-store", credentials: "same-origin" }); if (r.ok) setData((await r.json()) as PtData); } catch { /* 次に開いたときに読み直す */ } };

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
        {phase === "loading" || !data ? <Loading /> : (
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
              <colgroup><col className="pt-cs" />{months.map((m) => <col key={m} />)}<col className="pt-ct" /></colgroup>
              <thead><tr><th className="l">店舗</th>{months.map((m) => <th key={m} className={m === cur ? "cur" : ""}>{Number(m.slice(5))}月{m.slice(5) === "01" || m === months[0] ? <div className="yy">{m.slice(0, 4)}</div> : null}</th>)}<th>年間合計</th></tr></thead>
              <tbody>{stores.map((s) => <tr key={s.id}><td className="l pt-nm"><a href={`#pt-${s.id}`}><FitText text={s.name} max={12} min={8} /></a></td>{s.monthTotal.map((v, i) => <td key={i} className="c">{v ? yen(v) : ""}</td>)}<td className="c tot">{yen(s.total)}</td></tr>)}</tbody>
              <tfoot><tr><th className="l">合計</th>{monthAll.map((v, i) => <th key={i} className="c">{!v && months[i] > cur ? "" : yen(v)}</th>)}<th className="c">{yen(total)}</th></tr></tfoot>
            </table></div>
          </section>
        )}
        {stores.map((s) => (
          <section key={s.id} id={`pt-${s.id}`}>
            <h2 className="pt-h">{s.name}{s.hidden && <small>（非表示の店舗）</small>}<span className="pt-sum">年間合計 <b>{yen(s.total)}円</b></span></h2>
            {s.rows.length === 0 ? <p className="sub">この店舗にはアルバイトが登録されていません（日計表の「アルバイト勤怠」で登録します）。</p> : (
              <div className="wrap"><table className="atable yrtable pt-table">
                <colgroup><col className="pt-cn" /><col className="pt-cw" />{months.map((m) => <col key={m} />)}<col className="pt-ct" /></colgroup>
                <thead><tr><th className="l">氏名</th><th>時給</th>
                  {months.map((m, i) => <th key={m} className={m === cur ? "cur" : ""} title={s.months[i] ? undefined : "この月の日計表はまだありません"}>{Number(m.slice(5))}月{m.slice(5) === "01" || m === months[0] ? <div className="yy">{m.slice(0, 4)}</div> : null}</th>)}
                  <th>年間合計</th></tr></thead>
                <tbody>{s.rows.map((r) => (
                  <tr key={r.pid} className={r.total ? "" : "none"}>
                    <td className="l nm pt-nm"><FitText text={r.name} max={12} min={8} /></td><td className="c">{r.wage ? `${yen(r.wage)}円` : "–"}</td>
                    {r.cells.map((c, i) => months[i] > cur
                      ? <td key={i} className="c fut">{c ? yen(c.pay) : ""}</td>
                      : <td key={i} className="c pt-cell" role="button" tabIndex={0} title={`${r.name}・${Number(months[i].slice(5))}月の勤務の内訳を見る・修正する`}
                          onClick={() => void openCell(s.id, months[i], r.pid)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); void openCell(s.id, months[i], r.pid); } }}>
                          {c ? <>{yen(c.pay)}{showH && <div className="dd mute">{hn(c.h)}h</div>}</> : <span className="pt-add">＋</span>}</td>)}
                    <td className="c tot">{yen(r.total)}{showH && <div className="dd mute">{hn(r.hours)}h</div>}</td>
                  </tr>
                ))}</tbody>
                <tfoot><tr><th className="l" colSpan={2}>月の合計（{s.rows.filter((r) => r.total > 0).length}人）</th>{s.monthTotal.map((v, i) => <th key={i} className="c">{!v && months[i] > cur ? "" : yen(v)}</th>)}<th className="c">{yen(s.total)}</th></tr></tfoot>
              </table></div>
            )}
          </section>
        ))}
        {stores.length === 0 && <section><p className="sub">表示できる店舗がありません。</p></section>}
        <Note>表の金額のマスを押すと、その月の勤務の内訳（日計表の開始・終了・休憩）が開き、修正して保存すると日計表にも反映されます。給与は、各店舗の日計表の「アルバイト勤怠」に入力した勤務から、日計表のアルバイト人件費と同じ計算（0.5時間刻み、22時以降は時給の1.25倍、休憩の分を引く）で出した金額です（1円未満は四捨五入）。時給は今の時給で計算します。アルバイトは各店舗に今登録されている人で、その月に勤務がない月は空欄です。交通費などの手当は含みません。</Note>
      </>}

      {dlg && (
        <div className="emp-back" onClick={closeDlg}>
          <div className="emp-modal pt-dlg" role="dialog" aria-modal="true" aria-label="勤務の内訳" onClick={(ev) => ev.stopPropagation()}>
            {!det ? <><h2>勤務の内訳</h2>{dMsg ? <p className="warn">{dMsg}</p> : <Loading />}<div className="tools"><button onClick={closeDlg}>閉じる</button></div></> : (() => {
              const mo = Number(det.month.slice(5)), ch = dirtyDays().map((x) => x.d);
              // 入力中の値で、その日の勤務時間・給与を出し直す（保存前の確認用）
              const pv = det.days.map((x) => {
                const e = eds[x.d], st = tm(e?.st ?? ""), en = tm(e?.en ?? ""), br = brOf(e?.br ?? "");
                if (!e || !ch.includes(x.d)) return { h: x.h, pay: x.pay, bad: false };
                if (st == null || en == null || !(en > st) || typeof br === "string") return { h: 0, pay: 0, bad: st !== null || en !== null || !!(e.br.trim()) };
                const q = partDay(st, en, br, det.wage); return { h: q.h, pay: q.pay, bad: false };
              });
              const shown = det.days.filter((x, i) => allDays || x.st !== null || ch.includes(x.d) || pv[i].bad);
              const tot = pv.reduce((q, x) => q + x.pay, 0), th = pv.reduce((q, x) => q + x.h, 0);
              return <>
                <h2>{det.storeName}　{det.name}　{det.month.slice(0, 4)}年{mo}月の勤務</h2>
                <p className="sub">日計表の「アルバイト勤怠」の入力値です（時給 {yen(det.wage)}円）。修正して「保存して日計表に反映」を押すと、{det.storeName}の日計表にも反映されます。時刻は「17:30」「17.5」のどちらでも入力でき、24以降は翌日（25:00＝翌1時）。休憩は「18:00-18:30」、複数は「、」で区切ります。勤務を消すときは開始・終了を空にします。</p>
                <div className="acc-bar"><label className="inline chk"><input type="checkbox" checked={allDays} onChange={(ev) => setAllDays(ev.target.checked)} />勤務のない日も表示（勤務を追加するとき）</label>
                  <span className="pt-dsum">勤務 {hn(th)}h・給与 <b>{yen(tot)}円</b>{ch.length > 0 && <small>（未保存の修正 {ch.length}日）</small>}</span></div>
                <div className="wrap pt-dwrap"><table className="atable pt-dtable">
                  <thead><tr><th>日付</th><th>開始</th><th>終了</th><th>休憩</th><th>勤務時間</th><th>給与</th></tr></thead>
                  <tbody>{shown.map((x) => {
                    const i = det.days.indexOf(x), e = eds[x.d] ?? { st: "", en: "", br: "" }, set = (k: keyof Edit, v: string) => { setEds((m) => ({ ...m, [x.d]: { ...e, [k]: v } })); setDMsg(""); setDOk(""); };
                    return <tr key={x.d} className={(ch.includes(x.d) ? "chg " : "") + (x.w === 0 ? "sun" : x.w === 6 ? "sat" : "")}>
                      <td className="dt">{mo}/{x.d}（{WD[x.w]}）{x.closed && <small className="mute">休業</small>}</td>
                      <td><input type="text" inputMode="decimal" value={e.st} onChange={(ev) => set("st", ev.target.value)} aria-label={`${mo}/${x.d} 開始`} placeholder="17:00" /></td>
                      <td><input type="text" inputMode="decimal" value={e.en} onChange={(ev) => set("en", ev.target.value)} aria-label={`${mo}/${x.d} 終了`} placeholder="22:00" /></td>
                      <td><input type="text" className="br" value={e.br} onChange={(ev) => set("br", ev.target.value)} aria-label={`${mo}/${x.d} 休憩`} placeholder="なし" /></td>
                      <td className="n">{pv[i].bad ? <span className="ng">入力を確認</span> : pv[i].h ? `${hn(pv[i].h)}h` : ""}</td>
                      <td className="n">{pv[i].pay ? `${yen(pv[i].pay)}円` : ""}</td>
                    </tr>;
                  })}{shown.length === 0 && <tr><td colSpan={6} className="sub">この月の勤務はありません。「勤務のない日も表示」で追加できます。</td></tr>}</tbody>
                </table></div>
                {dMsg && <p className="warn">{dMsg}</p>}
                {dOk && <p className="okmsg">{dOk}</p>}
                <div className="tools"><button onClick={closeDlg} disabled={dBusy}>閉じる</button><button className="primary" disabled={dBusy || !ch.length} onClick={() => void saveDlg()}>{dBusy ? "保存中…" : "保存して日計表に反映"}</button></div>
              </>;
            })()}
          </div>
        </div>
      )}
    </main>
  );
}
