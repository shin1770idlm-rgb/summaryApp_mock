"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { yearMonths } from "@/lib/accounting";
import { PtCell, PtData, PtDetail, PtStore, breaksText, chkSame, parseBreaks, partDay } from "@/lib/parttime";
import { toast } from "@/lib/toast";
import { parseTime, toHHMM } from "@/lib/shift";
import HHMMInput from "./HHMMInput";
import { FitText } from "./VendorName";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import PtStepDialog from "./PtStepDialog";

type Phase = "loading" | "login" | "error" | "ready";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const hn = (v: number) => (Math.round(v * 10) / 10).toLocaleString("ja-JP", { maximumFractionDigits: 1 });
const LS = "nikkei:pt-year-start";
const WD = ["日", "月", "火", "水", "木", "金", "土"];
type Edit = { st: string; en: string; br: string };
/** 時刻の入力（4桁の「1730」。「17」「17:30」も読む）を時間に。空は null、読めなければ undefined */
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
/** マスの確認の状態：none 勤務なし／todo 未確認／ok 確認済み／chg 確認後に変更あり */
type Ck = "none" | "todo" | "ok" | "chg";
const ckOf = (c: PtCell): Ck => (!c ? "none" : !c.chk ? "todo" : chkSame(c, c.chk) ? "ok" : "chg");
const md = (t: number) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const tx = (v: number | null) => (v === null ? "" : toHHMM(v)); // 開始・終了は4桁の数字（1730）で入力する // 開始月（1〜12）をこの端末に覚える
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
  const [stepOpen, setStepOpen] = useState(false); // 時給の計算単位（店舗ごと）のダイアログ
  const [fStore, setFStore] = useState(""), [onlyTodo, setOnlyTodo] = useState(false), [showHidden, setShowHidden] = useState(false);
  /* ----- 勤務の内訳ダイアログ（セルを押すと開く。日計表の入力値を表示・修正し、保存すると日計表にも反映） ----- */
  const [dlg, setDlg] = useState<{ store: string; month: string; pid: number } | null>(null);
  const [det, setDet] = useState<PtDetail | null>(null), [eds, setEds] = useState<Record<number, Edit>>({});
  const [wEd, setWEd] = useState(""), [allDays, setAllDays] = useState(false), [dBusy, setDBusy] = useState(false), [dMsg, setDMsg] = useState(""), [dOk, setDOk] = useState("");
  const setFrom = (d: PtDetail) => { setDet(d); setWEd(String(d.wage)); setEds(Object.fromEntries(d.days.map((x) => [x.d, { st: tx(x.st), en: tx(x.en), br: breaksText(x.br) }]))); };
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
      if (st === undefined || en === undefined) { setDMsg(`${lb}：時刻は4桁の数字で入力してください（例：1730＝17:30、分は00〜59）。`); return; }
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

  /** その月から時給を変える（前の月は今までの時給のまま）。変えたあと、内訳と表を読み直す */
  async function saveWage() {
    if (!dlg || !det || dBusy) return;
    const w = Number(wEd);
    if (wEd.trim() === "" || !Number.isFinite(w) || w < 0) { setDMsg("時給を数字で入力してください。"); return; }
    if (Math.round(w) === det.wage) { setDMsg("時給が変わっていません。"); return; }
    if (dirtyDays().length) { setDMsg("先に勤務の修正を保存するか、元に戻してから時給を変えてください。"); return; }
    setDBusy(true); setDMsg(""); setDOk("");
    try {
      const r = await fetch("/api/admin/parttime/wage", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ store: dlg.store, pid: dlg.pid, month: dlg.month, w }) });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { message?: string };
      if (!r.ok) { setDMsg(j.message ?? "時給を保存できませんでした。"); return; }
      const d = await fetch(`/api/admin/parttime/day?store=${encodeURIComponent(dlg.store)}&month=${dlg.month}&pid=${dlg.pid}`, { cache: "no-store", credentials: "same-origin" });
      if (d.ok) setFrom((await d.json()) as PtDetail);
      setDOk(`${Number(dlg.month.slice(5))}月からの時給を${yen(w)}円にしました（それより前の月は今までの時給のまま）。日計表のアルバイト人件費も、この時給で計算します。`);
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

  /** 経理の確認を付ける・外す（画面はすぐ変え、保存できなければ元に戻す） */
  async function setChk(store: string, mi: number, pids: number[], on: boolean) {
    if (!data || !pids.length) return;
    const st = data.stores.find((x) => x.id === store), month = data.months[mi];
    if (!st) return;
    const items = pids.map((pid) => { const c = st.rows.find((r) => r.pid === pid)?.cells[mi]; return c ? { pid, pay: c.pay, h: c.h, hb: c.hb } : null; }).filter((x): x is { pid: number; pay: number; h: number; hb: number } => !!x);
    if (!items.length) return;
    const at = Date.now();
    setData((d) => d && { ...d, stores: d.stores.map((x) => x.id !== store ? x : { ...x, rows: x.rows.map((r) => {
      const it = items.find((q) => q.pid === r.pid);
      if (!it || !r.cells[mi]) return r;
      const cells = r.cells.slice(), c = { ...r.cells[mi]! };
      if (on) c.chk = { pay: it.pay, h: it.h, hb: it.hb, at }; else delete c.chk;
      cells[mi] = c; return { ...r, cells };
    }) }) });
    try {
      const r = await fetch("/api/admin/parttime/check", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ store, month, on, items: on ? items : items.map((x) => ({ pid: x.pid })) }) });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) throw new Error();
      if (items.length > 1) toast(`${st.name}・${Number(month.slice(5))}月の${items.length}人を確認済みにしました`);
    } catch { toast("確認を保存できませんでした。もう一度お試しください。", "error"); void reload(); }
  }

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
  /** 確認の対象（今月までで勤務のあるマス）と、そのうちまだ確認が済んでいないもの（未確認・確認後に変更あり） */
  const todoOf = (s: PtStore) => { let all = 0, todo = 0; s.rows.forEach((r) => r.cells.forEach((c, i) => { if (!c || months[i] > cur) return; all++; if (ckOf(c) !== "ok") todo++; })); return { all, todo }; };
  const ckAll = stores.reduce((q, s) => { const t = todoOf(s); return { all: q.all + t.all, todo: q.todo + t.todo }; }, { all: 0, todo: 0 });
  const rowTodo = (cells: PtCell[]) => cells.some((c, i) => months[i] <= cur && c && ckOf(c) !== "ok");

  const head = <div className="top"><h1>アルバイト給与（店舗別・年間）</h1><div className="topbtns">
    {phase === "ready" && data && <button type="button" className="primary" onClick={() => setStepOpen(true)} title="アルバイトの時給を何分ごとに加算するかを、店舗ごとに決めます">時給の計算単位（店舗ごと）</button>}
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
          <label className="inline chk"><input type="checkbox" checked={onlyTodo} onChange={(e) => setOnlyTodo(e.target.checked)} />未確認のスタッフだけ表示</label>
          {hiddenN > 0 && <label className="inline chk"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />非表示の店舗も表示（{hiddenN}）</label>}
        </div>
        {phase === "loading" || !data ? <Loading /> : (
          <div className="kpis pt-kpis">
            <div className="kpi"><div className="sl">アルバイト給与の年間合計</div><div className="sv">{yen(total)}円</div><div className="ss">{fStore ? stores[0]?.name : `${stores.length}店舗`}・{label}</div></div>
            <div className="kpi"><div className="sl">月平均</div><div className="sv">{yen(total / Math.max(1, months.filter((m) => m <= cur).length))}円</div><div className="ss">今月までの{months.filter((m) => m <= cur).length}か月で平均</div></div>
            <div className="kpi"><div className="sl">給与のあったアルバイト</div><div className="sv">{people}人</div><div className="ss">期間中に勤務のあった人数</div></div>
            <div className={"kpi pt-ckpi" + (ckAll.all && !ckAll.todo ? " done" : "")}><div className="sl">経理の確認</div>
              <div className="sv">{ckAll.all && !ckAll.todo ? <>✓ すべて確認済み</> : <>未確認 {ckAll.todo}件</>}</div>
              <div className="ss">今月までの{ckAll.all}件のうち確認済み {ckAll.all - ckAll.todo}件</div></div>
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
        {stores.map((s) => {
          const t = todoOf(s), rows = onlyTodo ? s.rows.filter((r) => rowTodo(r.cells)) : s.rows;
          const mH = months.map((_, i) => s.rows.reduce((q, r) => q + (r.cells[i]?.h ?? 0), 0)), mB = months.map((_, i) => s.rows.reduce((q, r) => q + (r.cells[i]?.hb ?? 0), 0));
          const yH = s.rows.reduce((q, r) => q + r.hours, 0), yB = s.rows.reduce((q, r) => q + r.night, 0);
          return (
          <section key={s.id} id={`pt-${s.id}`}>
            <h2 className="pt-h">{s.name}{s.hidden && <small>（非表示の店舗）</small>}
              {t.all > 0 && (t.todo ? <span className="pt-badge todo">未確認 {t.todo}件</span> : <span className="pt-badge ok">✓ すべて確認済み</span>)}
              <span className="pt-step" title="時給を加算する単位（「時給の計算単位（店舗ごと）」で変えられます）">時給は{s.step === 60 ? "1時間" : `${s.step}分`}ごとに計算</span>
              <span className="pt-sum">年間合計 <b>{yen(s.total)}円</b></span></h2>
            {s.rows.length === 0 ? <p className="sub">この店舗にはアルバイトが登録されていません（日計表の「アルバイト勤怠」で登録します）。</p>
              : rows.length === 0 ? <p className="sub">この店舗の確認はすべて済んでいます。</p> : (
              <div className="wrap"><table className="atable yrtable pt-table pt-staff">
                <colgroup><col className="pt-cn" /><col className="pt-cw" /><col className="pt-cl" />{months.map((m) => <col key={m} />)}<col className="pt-ct" /></colgroup>
                <thead><tr><th className="l">氏名</th><th title="一番新しい時給">今の時給</th><th className="pt-lb"></th>
                  {months.map((m, i) => <th key={m} className={m === cur ? "cur" : ""} title={s.months[i] ? undefined : "この月の日計表はまだありません"}>{Number(m.slice(5))}月{m.slice(5) === "01" || m === months[0] ? <div className="yy">{m.slice(0, 4)}</div> : null}</th>)}
                  <th>年間合計</th></tr></thead>
                <tbody>{rows.map((r) => {
                  const okN = r.cells.filter((c, i) => months[i] <= cur && ckOf(c) === "ok").length, allN = r.cells.filter((c, i) => months[i] <= cur && c).length;
                  return (
                  <tr key={r.pid} className={r.total ? "" : "none"}>
                    <td className="l nm pt-nm"><FitText text={r.name} max={12} min={8} /></td><td className="c">{r.wage ? `${yen(r.wage)}円` : "–"}</td>
                    <td className="pt-lb"><div className="pt-ln">給与</div><div className="pt-ln">総時間</div><div className="pt-ln">うち深夜</div><div className="pt-ln">時給</div><div className="pt-ln">確認</div></td>
                    {r.cells.map((c, i) => {
                      const nm = `${r.name}・${Number(months[i].slice(5))}月`;
                      if (months[i] > cur) return <td key={i} className="c fut">{c ? yen(c.pay) : ""}</td>;
                      const k = ckOf(c);
                      return <td key={i} className={"c pt-cell ck-" + k}>
                        <button type="button" className="pt-open" onClick={() => void openCell(s.id, months[i], r.pid)} title={`${nm}の勤務の内訳を見る・修正する`}>
                          {c ? <><div className="pt-ln pay">{yen(c.pay)}</div><div className="pt-ln">{hn(c.h)}h</div><div className="pt-ln nt">{c.hb ? `${hn(c.hb)}h` : "–"}</div></> : <><div className="pt-ln"><span className="pt-add">＋</span></div><div className="pt-ln" /><div className="pt-ln" /></>}
                          {(() => { const w = r.wages?.[i] ?? r.wage, pw = i > 0 ? r.wages?.[i - 1] : undefined, up = pw !== undefined && w !== pw;
                            return <div className={"pt-ln wg" + (up ? " chg" : "")} title={up ? `${Number(months[i].slice(5))}月から時給が変わりました（${yen(pw!)}円 → ${yen(w)}円）` : undefined}>{up ? (w > pw! ? "↑" : "↓") : ""}{yen(w)}</div>; })()}
                        </button>
                        <div className="pt-ln">{c && <button type="button" className={"pt-ck " + k} aria-pressed={k === "ok"}
                          title={k === "ok" ? `確認済み（${md(c.chk!.at)}）。押すと確認を外します`
                            : k === "chg" ? `確認したあとに勤務が変わりました（確認時：${yen(c.chk!.pay)}円・${hn(c.chk!.h)}h・深夜${hn(c.chk!.hb)}h）。押すと今の内容で確認済みにします`
                            : `${nm}を確認済みにする`}
                          aria-label={k === "ok" ? `${nm}の確認を外す` : `${nm}を確認済みにする`}
                          onClick={() => void setChk(s.id, i, [r.pid], k !== "ok")}>{k === "chg" ? "!" : "✓"}</button>}</div>
                      </td>;
                    })}
                    <td className="c tot"><div className="pt-ln pay">{yen(r.total)}</div><div className="pt-ln">{hn(r.hours)}h</div><div className="pt-ln nt">{r.night ? `${hn(r.night)}h` : "–"}</div><div className="pt-ln" />
                      <div className={"pt-ln pt-cnt" + (allN && okN === allN ? " ok" : "")}>{allN ? `${okN}/${allN}` : ""}</div></td>
                  </tr>);
                })}</tbody>
                <tfoot><tr><th className="l" colSpan={2}>月の合計（{s.rows.filter((r) => r.total > 0).length}人）</th>
                  <th className="pt-lb"><div className="pt-ln">給与</div><div className="pt-ln">総時間</div><div className="pt-ln">うち深夜</div><div className="pt-ln">時給</div><div className="pt-ln">確認</div></th>
                  {s.monthTotal.map((v, i) => {
                    if (months[i] > cur) return <th key={i} className="c">{v ? yen(v) : ""}</th>;
                    const td = s.rows.filter((r) => { const k = ckOf(r.cells[i]); return k === "todo" || k === "chg"; }), has = s.rows.some((r) => r.cells[i]);
                    return <th key={i} className="c">
                      <div className="pt-ln pay">{yen(v)}</div><div className="pt-ln">{mH[i] ? `${hn(mH[i])}h` : ""}</div><div className="pt-ln nt">{mB[i] ? `${hn(mB[i])}h` : ""}</div><div className="pt-ln" />
                      <div className="pt-ln">{td.length ? <button type="button" className="pt-ckall" title={`${Number(months[i].slice(5))}月の未確認${td.length}人をまとめて確認済みにする`} onClick={() => void setChk(s.id, i, td.map((r) => r.pid), true)}>まとめて✓</button> : has ? <span className="pt-cdone">✓ 済</span> : ""}</div>
                    </th>;
                  })}
                  <th className="c"><div className="pt-ln pay">{yen(s.total)}</div><div className="pt-ln">{hn(yH)}h</div><div className="pt-ln nt">{yB ? `${hn(yB)}h` : ""}</div><div className="pt-ln" /><div className="pt-ln" /></th></tr></tfoot>
              </table></div>
            )}
          </section>);
        })}
        {stores.length === 0 && <section><p className="sub">表示できる店舗がありません。</p></section>}
        <Note>各スタッフのマスには、上から給与・総勤務時間（休憩を除く）・うち深夜（22時以降）の時間が出ます。マスの下の「✓」を押すと確認済みになり、マスが緑になります（もう一度押すと外れます）。確認したあとに日計表の勤務が変わると、マスが黄色の「!」になるので、内容を見て「!」を押し直してください。月の合計の「まとめて✓」で、その月の未確認のスタッフをまとめて確認済みにできます。表の金額を押すと、その月の勤務の内訳（日計表の開始・終了・休憩）が開き、修正して保存すると日計表にも反映されます。給与は、各店舗の日計表の「アルバイト勤怠」に入力した勤務から、日計表のアルバイト人件費と同じ計算（0.5時間刻み、22時以降は時給の1.25倍、休憩の分を引く）で出した金額です（1円未満は四捨五入）。時給は各月の時給で計算します（時給を変えた月から新しい時給。マスの「時給」の行で、変わった月に↑↓が付きます。勤務の内訳から、その月以降の時給を変えられます）。アルバイトは各店舗に今登録されている人で、その月に勤務がない月は空欄です。交通費などの手当は含みません。</Note>
      </>}

      {stepOpen && data && <PtStepDialog stores={data.stores} onClose={() => setStepOpen(false)} onChanged={() => void reload()} onUnauthorized={() => setPhase("login")} />}
      {dlg && (
        <div className="emp-back" onClick={closeDlg}>
          <div className="emp-modal pt-dlg" role="dialog" aria-modal="true" aria-label="勤務の内訳" onClick={(ev) => ev.stopPropagation()}>
            {!det ? <><h2>勤務の内訳</h2>{dMsg ? <p className="warn">{dMsg}</p> : <Loading />}<div className="tools"><button onClick={closeDlg}>閉じる</button></div></> : (() => {
              const mo = Number(det.month.slice(5)), ch = dirtyDays().map((x) => x.d);
              // 入力中の値で、その日の勤務時間・給与を出し直す（保存前の確認用）
              const pv = det.days.map((x) => {
                const e = eds[x.d], st = tm(e?.st ?? ""), en = tm(e?.en ?? ""), br = brOf(e?.br ?? "");
                if (!e || !ch.includes(x.d)) return { h: x.h, hb: x.hb ?? 0, pay: x.pay, bad: false };
                if (st == null || en == null || !(en > st) || typeof br === "string") return { h: 0, hb: 0, pay: 0, bad: st !== null || en !== null || !!(e.br.trim()) };
                const q = partDay(st, en, br, det.wage, det.step); return { h: q.h, hb: q.hb, pay: q.pay, bad: false };
              });
              const shown = det.days.filter((x, i) => allDays || x.st !== null || ch.includes(x.d) || pv[i].bad);
              const tot = pv.reduce((q, x) => q + x.pay, 0), th = pv.reduce((q, x) => q + x.h, 0), tb = pv.reduce((q, x) => q + x.hb, 0);
              return <>
                <h2>{det.storeName}　{det.name}　{det.month.slice(0, 4)}年{mo}月の勤務</h2>
                <div className="pt-wage"><label className="inline">{mo}月の時給<input type="number" inputMode="numeric" min={0} step={10} value={wEd} onChange={(ev) => { setWEd(ev.target.value); setDMsg(""); setDOk(""); }} onKeyDown={(ev) => { if (ev.key === "Enter") void saveWage(); }} aria-label={`${mo}月からの時給`} />円</label>
                  <button disabled={dBusy || wEd === String(det.wage)} onClick={() => void saveWage()}>{mo}月から変更</button>
                  <small className="mute">変えると、{mo}月以降（次に時給を変えた月の前まで）をこの時給で計算します。前の月は今までの時給のままです。</small></div>
                <p className="sub">日計表の「アルバイト勤怠」の入力値です（{mo}月の時給 {yen(det.wage)}円）。修正して「保存して日計表に反映」を押すと、{det.storeName}の日計表にも反映されます。開始・終了は4桁の数字で入力します（1730＝17:30。開始を4桁打つと終了へ移ります）。24時以降は翌日（2500＝翌1:00）。休憩は「1800-1830」（18:00-18:30 とも書けます）、複数は「、」で区切ります。勤務を消すときは開始・終了を空にします。</p>
                <div className="acc-bar"><label className="inline chk"><input type="checkbox" checked={allDays} onChange={(ev) => setAllDays(ev.target.checked)} />勤務のない日も表示（勤務を追加するとき）</label>
                  <span className="pt-dsum">勤務 {hn(th)}h（うち深夜 {hn(tb)}h）・給与 <b>{yen(tot)}円</b>{ch.length > 0 && <small>（未保存の修正 {ch.length}日）</small>}</span></div>
                <div className="wrap pt-dwrap"><table className="atable pt-dtable">
                  <thead><tr><th>日付</th><th>開始</th><th>終了</th><th>休憩</th><th>勤務時間</th><th>うち深夜</th><th>給与</th></tr></thead>
                  <tbody>{shown.map((x) => {
                    const i = det.days.indexOf(x), e = eds[x.d] ?? { st: "", en: "", br: "" }, set = (k: keyof Edit, v: string) => { setEds((m) => ({ ...m, [x.d]: { ...e, [k]: v } })); setDMsg(""); setDOk(""); };
                    return <tr key={x.d} className={(ch.includes(x.d) ? "chg " : "") + (x.w === 0 ? "sun" : x.w === 6 ? "sat" : "")}>
                      <td className="dt">{mo}/{x.d}（{WD[x.w]}）{x.closed && <small className="mute">休業</small>}</td>
                      <td><HHMMInput text group={`pt${x.d}`} value={e.st} onChange={(v) => set("st", v)} label={`${mo}/${x.d} 開始`} /></td>
                      <td><HHMMInput text group={`pt${x.d}`} value={e.en} onChange={(v) => set("en", v)} label={`${mo}/${x.d} 終了`} /></td>
                      <td><input type="text" className="br" value={e.br} onChange={(ev) => set("br", ev.target.value)} aria-label={`${mo}/${x.d} 休憩`} placeholder="なし" /></td>
                      <td className="n">{pv[i].bad ? <span className="ng">入力を確認</span> : pv[i].h ? `${hn(pv[i].h)}h` : ""}</td>
                      <td className="n">{pv[i].hb ? `${hn(pv[i].hb)}h` : ""}</td>
                      <td className="n">{pv[i].pay ? `${yen(pv[i].pay)}円` : ""}</td>
                    </tr>;
                  })}{shown.length === 0 && <tr><td colSpan={7} className="sub">この月の勤務はありません。「勤務のない日も表示」で追加できます。</td></tr>}</tbody>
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
