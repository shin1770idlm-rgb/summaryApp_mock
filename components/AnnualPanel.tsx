"use client";
import { useEffect, useMemo, useState } from "react";
import { AnnualStore, AnnualSum, sumCells, yoySum } from "@/lib/annual";
import { yearMonths } from "@/lib/accounting";
import { yen } from "@/lib/logic";
import AnnualCharts from "./AnnualCharts";

const LS = "nikkei:annual-start"; // 開始月（1〜12）をこの端末に覚える
const startOf = (sm: number, y?: number) => {
  const now = new Date(), m = now.getMonth() + 1;
  const sy = y ?? (m >= sm ? now.getFullYear() : now.getFullYear() - 1);
  return `${sy}-${String(sm).padStart(2, "0")}`;
};
const rate = (a: number, b: number) => (b ? ((a / b) * 100).toFixed(1) + "%" : "–");

/** 昨年比（▲増・▼減。色だけに頼らない） */
function Yoy({ v }: { v: number }) {
  if (!Number.isFinite(v)) return <div className="rt">昨年比 –</div>;
  // 100%（昨年と同じ）は色なし。小数1桁で 100.0% に丸まるものも同じ扱い
  const r = Math.round(v * 10) / 10;
  return <div className={"rt yo " + (r > 100 ? "up" : r < 100 ? "dn" : "eq")}>昨年比 {v.toFixed(1)}% {r > 100 ? "▲" : r < 100 ? "▼" : "±"}</div>;
}
/** 1行分のセル（売上・来客・客単価・昨年・総飲食原価・食材原価・飲料原価・人件費・利益率）。prevSales：日計表のない月に、参考として昨年の売上を出す */
function Cells({ s, prevSales }: { s: AnnualSum; prevSales?: number }) {
  if (!s.n) return <td className="c none" colSpan={9}>日計表なし{prevSales ? `（昨年 ${yen(prevSales)}円）` : ""}</td>;
  const p = s.sales - s.cost, y = yoySum(s);
  return <>
    <td className="c">{yen(s.sales)}<div className="rt">税込 {yen(s.inc)}</div><Yoy v={y.sales} /></td>
    <td className="c">{yen(s.cust)}<Yoy v={y.cust} /></td>
    <td className="c">{s.cust ? yen(s.sales / s.cust) : "–"}{s.cust ? <div className="rt">税込 {yen(s.inc / s.cust)}</div> : null}<Yoy v={y.unit} /></td>
    <td className="c ly">{s.lySales ? yen(s.lySales) : "–"}<div className="rt">来客 {s.lyCust ? yen(s.lyCust) + "人" : "–"}</div><div className="rt">客単価 {Number.isFinite(y.unitLy) ? yen(y.unitLy) : "–"}</div></td>
    <td className="c">{yen(s.food)}<div className="rt">{rate(s.food, s.sales)}</div></td>
    <td className="c">{yen(s.shoku)}<div className="rt">{rate(s.shoku, s.sales)}</div></td>
    <td className="c">{yen(s.drink)}<div className="rt">{rate(s.drink, s.sales)}</div></td>
    <td className="c">{yen(s.labor)}<div className="rt">{rate(s.labor, s.sales)}</div></td>
    <td className={"c b " + (s.sales ? (p >= 0 ? "ok" : "ng") : "")}>{rate(p, s.sales)}<div className="rt">{yen(p)}円</div></td>
  </>;
}
const HEAD = <><th>売上(税抜)<div className="rt">税込</div></th><th>来客</th><th>客単価(税抜)<div className="rt">税込</div></th><th>昨年(税抜)<div className="rt">同じ日数の売上・来客</div></th><th>総飲食原価<div className="rt">原価率</div></th><th>食材原価<div className="rt">原価率</div></th><th>飲料原価<div className="rt">原価率</div></th><th>人件費<div className="rt">人件費率</div></th><th>利益率<div className="rt">利益</div></th></>;

/** 年間一覧（本部の全体管理画面のタブ）：全店舗の年間の売上・来客・客単価・原価・人件費・利益率 */
export default function AnnualPanel({ onUnauthorized, storeId }: { onUnauthorized: () => void; storeId?: string }) {
  const one = !!storeId; // 店舗の年間一覧（その店舗だけ）
  const [sm, setSm] = useState(4);
  const [start, setStart] = useState(() => startOf(4));
  const [stores, setStores] = useState<AnnualStore[] | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(storeId ?? "all"); // 月別の内訳を出す店舗
  useEffect(() => { try { const v = Number(localStorage.getItem(LS)); if (v >= 1 && v <= 12) { setSm(v); setStart(startOf(v)); } } catch { /* 初期値のまま */ } }, []);
  useEffect(() => {
    let off = false;
    setStores(null); setErr("");
    fetch(storeId ? `/api/stores/${encodeURIComponent(storeId)}/annual?start=${start}` : `/api/admin/annual?start=${start}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (off) return; if (r.status === 401) { onUnauthorized(); return; } if (r.status === 403) { setErr("年間一覧は店長・本部だけが見られます。"); return; } if (!r.ok) { setErr("読み込めませんでした。"); return; } setStores(((await r.json()) as { stores: AnnualStore[] }).stores); })
      .catch(() => !off && setErr("サーバーに接続できません。"));
    return () => { off = true; };
  }, [start, onUnauthorized, storeId]);

  const months = useMemo(() => yearMonths(start), [start]);
  const sy = Number(start.slice(0, 4));
  const pickMonth = (v: number) => { setSm(v); setStart(startOf(v)); try { localStorage.setItem(LS, String(v)); } catch { /* 無視 */ } };
  const label = `${sy}年${sm}月〜${months[11].slice(0, 4)}年${Number(months[11].slice(5))}月`;
  const list = stores ?? [];
  const all = sumCells(list.flatMap((s) => s.cells));
  const target = sel === "all" ? null : list.find((s) => s.id === sel);
  const byMonth = months.map((_, i) => (target ? sumCells([target.cells[i]]) : sumCells(list.map((s) => s.cells[i]))));
  const prevSales = months.map((_, i) => (target ? sumCells([target.prev?.[i] ?? null]) : sumCells(list.map((s) => s.prev?.[i] ?? null))).sales);
  const cur = startOf(new Date().getMonth() + 1, new Date().getFullYear());

  return (
    <section className="annual">
      <h2>年間一覧（{label}）</h2>
      <div className="acc-bar">
        <button onClick={() => setStart(startOf(sm, sy - 1))}>◀ 前の年</button>
        <label className="inline">何月スタート<select value={sm} onChange={(e) => pickMonth(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}月</option>)}</select></label>
        <button onClick={() => setStart(startOf(sm, sy + 1))}>次の年 ▶</button>
      </div>
      {err && <p className="warn">{err}</p>}
      {!stores && !err && <p className="sub">読み込み中…</p>}
      {stores && <>
        {!one && <div className="acc-bar">
          <label className="inline">グラフの対象<select value={sel} onChange={(e) => setSel(e.target.value)}><option value="all">全店舗</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>}
        <AnnualCharts months={months} stores={list} sel={sel} onPick={(id) => setSel(sel === id ? "all" : id)} />
        {!one && <>
        <h3>店舗別（年間合計）</h3>
        <div className="wrap">
          <table className="yrtable antable">
            <thead><tr><th className="l">店舗</th><th>入力のある月</th>{HEAD}</tr></thead>
            <tbody>
              {list.map((s) => { const t = sumCells(s.cells); return (
                <tr key={s.id} className={sel === s.id ? "on" : undefined} onClick={() => setSel(s.id)} title="クリックで月別の内訳を表示">
                  <td className="nm l">{s.name}</td><td className="c">{t.n}か月</td><Cells s={t} />
                </tr>); })}
              {list.length === 0 && <tr><td className="l" colSpan={11}>店舗がありません。</td></tr>}
            </tbody>
            <tfoot><tr className={sel === "all" ? "on" : undefined} onClick={() => setSel("all")}><th className="l">全店舗合計</th><th className="c">{list.length}店舗</th><Cells s={all} /></tr></tfoot>
          </table>
        </div>

        <h3>月別の内訳</h3>
        <div className="acc-bar">
          <label className="inline">店舗<select value={sel} onChange={(e) => setSel(e.target.value)}><option value="all">全店舗合計</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        </>}
        {one && <h3>月別の一覧</h3>}
        <div className="wrap">
          <table className="yrtable antable">
            <thead><tr><th className="l">月</th>{HEAD}</tr></thead>
            <tbody>
              {months.map((m, i) => (
                <tr key={m} className={m === cur ? "cur" : undefined}><td className="nm l">{m.slice(0, 4)}年{Number(m.slice(5))}月</td><Cells s={byMonth[i]} prevSales={prevSales[i]} /></tr>
              ))}
            </tbody>
            <tfoot><tr><th className="l">年間合計</th><Cells s={sumCells(target ? target.cells : list.flatMap((s) => s.cells))} /></tr></tfoot>
          </table>
        </div>
        <p className="note">
          売上・客単価は税抜で、下の小さい数字が税込です（税込は日計表の 内訳8%・内訳10%(税込) を入力した日はその合計、ほかの日は 実績売上(税込)）。総飲食原価＝食材原価＋飲料原価（現金・掛け払いの仕入れの合計）、率はいずれも売上に対する割合です。人件費は社員・アルバイトの合計、利益＝売上−経費合計（仕入れ・消耗品・その他・人件費・月額の経費）で、日計表・ダッシュボードと同じ計算です。
          昨年比は、昨年同月の「今年入力済みの日まで」の数字と比べます（日計表の「昨年同日」と同じ。入力途中の月も同じ日数で比較）。昨年の日計表がない月は「–」です。月額の経費は、その月の入力済みの日数の割合で日割りしています。日計表のない月は合計に含めません。{!one && "行をクリックすると、その店舗の月別の内訳を表示します。"}
        </p>
      </>}
    </section>
  );
}
