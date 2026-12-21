"use client";
import { useEffect, useMemo, useState } from "react";
import { AnnualStore, AnnualSum, sumCells, yoySum } from "@/lib/annual";
import { yearMonths } from "@/lib/accounting";
import { yen } from "@/lib/logic";
import AnnualCharts from "./AnnualCharts";
import { NO_COMPANY, addMonths, fiscalLabel, fiscalStart, fiscalStartMonth } from "@/lib/fiscal";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import { readCache, writeCache } from "@/lib/cachedJson";

type Company = { name: string; n: number; fiscalEnd: number | null };
type Res = { start: string; stores: AnnualStore[]; fiscalEnd?: number; fiscalSet?: boolean; companies?: Company[]; noCompany?: { n: number; fiscalEnd: number | null } | null };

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
function Cells({ s, prevSales, heat }: { s: AnnualSum; prevSales?: number; heat?: number }) {
  if (!s.n) return <td className="c none" colSpan={9}>日計表なし{prevSales ? `（昨年 ${yen(prevSales)}円）` : ""}</td>;
  const p = s.sales - s.cost, y = yoySum(s);
  return <>
    <td className="c k0" style={heat !== undefined && heat > 0 ? { background: `color-mix(in srgb, var(--acc) ${Math.round(heat * 22)}%, transparent)` } : undefined}>{yen(s.sales)}<div className="rt">税込 {yen(s.inc)}</div><Yoy v={y.sales} /></td>
    <td className="c k1">{yen(s.cust)}<Yoy v={y.cust} /></td>
    <td className="c k2">{s.cust ? yen(s.sales / s.cust) : "–"}{s.cust ? <div className="rt">税込 {yen(s.inc / s.cust)}</div> : null}<Yoy v={y.unit} /></td>
    <td className="c ly k3">{s.lySales ? yen(s.lySales) : "–"}<div className="rt">来客 {s.lyCust ? yen(s.lyCust) + "人" : "–"}</div><div className="rt">客単価 {Number.isFinite(y.unitLy) ? yen(y.unitLy) : "–"}</div></td>
    <td className="c k4">{yen(s.food)}<div className="rt">{rate(s.food, s.sales)}</div></td>
    <td className="c k5">{yen(s.shoku)}<div className="rt">{rate(s.shoku, s.sales)}</div></td>
    <td className="c k6">{yen(s.drink)}<div className="rt">{rate(s.drink, s.sales)}</div></td>
    <td className="c k7">{yen(s.labor)}<div className="rt">{rate(s.labor, s.sales)}</div></td>
    <td className={"c b k8 " + (s.sales ? (p >= 0 ? "ok" : "ng") : "")}>{rate(p, s.sales)}<div className="rt">{yen(p)}円</div></td>
  </>;
}
/** 表の列（表示する列を選ぶ） */
const COLS = ["売上", "来客", "客単価", "昨年", "総飲食原価", "食材原価", "飲料原価", "人件費", "利益率"];
const LSC = "nikkei:annual-hide"; // 隠した列をこの端末に覚える
const HEAD = <><th className="k0">売上(税抜)<div className="rt">税込</div></th><th className="k1">来客</th><th className="k2">客単価(税抜)<div className="rt">税込</div></th><th className="k3">昨年(税抜)<div className="rt">同じ日数の売上・来客</div></th><th className="k4">総飲食原価<div className="rt">原価率</div></th><th className="k5">食材原価<div className="rt">原価率</div></th><th className="k6">飲料原価<div className="rt">原価率</div></th><th className="k7">人件費<div className="rt">人件費率</div></th><th className="k8">利益率<div className="rt">利益</div></th></>;

/**
 * 年間一覧
 *  - 本部の全体管理画面のタブ：運営会社を選ぶと、その会社に属している店舗の年間の売上・来客・客単価・原価・人件費・利益率を出す（「何月スタート」も選べる）
 *  - 店舗の年間一覧（storeId あり）：その店舗の決算月の翌月から12か月を出す（決算月は本部の全体管理画面の「全店舗設定」で決める）
 */
export default function AnnualPanel({ onUnauthorized, storeId }: { onUnauthorized: () => void; storeId?: string }) {
  const one = !!storeId; // 店舗の年間一覧（その店舗だけ）
  const [sm, setSm] = useState(4);
  // 読み込む開始月。店舗の年間一覧は、はじめは空（サーバーが決算月から決める）
  const [q, setQ] = useState(() => (storeId ? "" : startOf(4)));
  const [res, setRes] = useState<Res | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(storeId ?? "all"); // 月別の内訳を出す店舗
  const [company, setCompany] = useState("");
  const [hide, setHide] = useState<number[]>([]); // 隠した列
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(LSC) ?? "[]"); if (Array.isArray(v)) setHide(v.filter((x) => Number.isInteger(x) && x >= 0 && x < COLS.length)); } catch { /* 全部出す */ } }, []);
  const toggleCol = (i: number) => setHide((h) => { const n = h.includes(i) ? h.filter((x) => x !== i) : [...h, i]; try { localStorage.setItem(LSC, JSON.stringify(n)); } catch { /* 覚えなくても使える */ } return n; }); // 本部：運営会社（"" はすべて、NO_COMPANY は未設定の店舗）
  useEffect(() => { if (one) return; try { const v = Number(localStorage.getItem(LS)); if (v >= 1 && v <= 12) { setSm(v); setQ(startOf(v)); } } catch { /* 初期値のまま */ } }, [one]);
  useEffect(() => {
    let off = false;
    setErr("");
    const ck = `${storeId ? storeId + ":annual" : "hq:annual"}:${q}:${company}`;
    setRes(readCache<Res>(ck)); // 前回の内容があれば先に出す
    const url = storeId ? `/api/stores/${encodeURIComponent(storeId)}/annual${q ? `?start=${q}` : ""}` : `/api/admin/annual?start=${q}${company ? `&company=${encodeURIComponent(company)}` : ""}`;
    fetch(url, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (off) return; if (r.status === 401) { onUnauthorized(); return; } if (r.status === 403) { setErr("年間一覧は店長・本部だけが見られます。"); return; } if (!r.ok) { setErr("読み込めませんでした。"); return; } const j = (await r.json()) as Res; setRes(j); writeCache(ck, j); })
      .catch(() => !off && setErr("サーバーに接続できません。"));
    return () => { off = true; };
  }, [q, company, onUnauthorized, storeId]);

  const stores = res?.stores ?? null;
  const start = res?.start ?? (q || startOf(4));
  const months = useMemo(() => yearMonths(start), [start]);
  const sy = Number(start.slice(0, 4)), smNow = Number(start.slice(5));
  const pickMonth = (v: number) => { setSm(v); setQ(startOf(v)); try { localStorage.setItem(LS, String(v)); } catch { /* 無視 */ } };
  const shift = (k: number) => setQ(addMonths(start, k * 12));
  // 本部：運営会社を選んだら、所属店舗の決算月（そろっているとき）に合わせて、いまの事業年度から出す
  const [companyList, setCompanyList] = useState<Company[]>([]);
  const [noCompany, setNoCompany] = useState<Res["noCompany"]>(null);
  useEffect(() => { if (res?.companies) { setCompanyList(res.companies); setNoCompany(res.noCompany ?? null); } }, [res]);
  const pickCompany = (v: string) => {
    setCompany(v); setSel("all");
    const f = v === NO_COMPANY ? noCompany?.fiscalEnd : companyList.find((c) => c.name === v)?.fiscalEnd;
    if (v && f) { setSm(fiscalStartMonth(f)); setQ(fiscalStart(f)); }
  };
  const coFiscal = company === NO_COMPANY ? noCompany?.fiscalEnd : company ? companyList.find((c) => c.name === company)?.fiscalEnd : undefined;
  const label = `${sy}年${smNow}月〜${months[11].slice(0, 4)}年${Number(months[11].slice(5))}月`;
  const list = stores ?? [];
  const all = sumCells(list.flatMap((s) => s.cells));
  const target = sel === "all" ? null : list.find((s) => s.id === sel);
  const byMonth = months.map((_, i) => (target ? sumCells([target.cells[i]]) : sumCells(list.map((s) => s.cells[i]))));
  const prevSales = months.map((_, i) => (target ? sumCells([target.prev?.[i] ?? null]) : sumCells(list.map((s) => s.prev?.[i] ?? null))).sales);
  const cur = startOf(new Date().getMonth() + 1, new Date().getFullYear());
  const maxM = Math.max(0, ...byMonth.map((b) => b.sales)); // 月別の売上の色の濃さ（いちばん多い月が一番濃い）
  const allName = company === NO_COMPANY ? "運営会社未設定の店舗" : company || "全店舗";

  return (
    <section className={"annual" + hide.map((i) => " hk" + i).join("")}>
      <h2>年間一覧（{label}）</h2>
      {!one && <div className="acc-bar an-co">
        <label className="inline">運営会社<select value={company} onChange={(e) => pickCompany(e.target.value)}>
          <option value="">すべての運営会社（全店舗）</option>
          {companyList.map((c) => <option key={c.name} value={c.name}>{c.name}（{c.n}店舗{c.fiscalEnd ? `・${c.fiscalEnd}月決算` : ""}）</option>)}
          {noCompany && <option value={NO_COMPANY}>運営会社が未設定の店舗（{noCompany.n}店舗）</option>}
        </select></label>
        {company && coFiscal ? <span className="sub">{fiscalLabel(coFiscal)}</span> : company && coFiscal === null ? <span className="sub">所属店舗の決算月がそろっていません</span> : null}
      </div>}
      <div className="acc-bar">
        <button onClick={() => shift(-1)} disabled={!res}>◀ 前の年</button>
        {one
          ? <span className="an-fy">{res?.fiscalEnd ? fiscalLabel(res.fiscalEnd) : "　"}{res && !res.fiscalSet && <small>（決算月が未設定のため3月決算として表示）</small>}</span>
          : <label className="inline">何月スタート<select value={sm} onChange={(e) => pickMonth(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}月</option>)}</select></label>}
        <button onClick={() => shift(1)} disabled={!res}>次の年 ▶</button>
      </div>
      {err && <p className="warn">{err}</p>}
      {!stores && !err && <Loading />}
      {stores && <>
        {!one && <div className="acc-bar">
          <label className="inline">グラフの対象<select value={sel} onChange={(e) => setSel(e.target.value)}><option value="all">{allName}</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>}
        <AnnualCharts months={months} stores={list} sel={sel} onPick={(id) => setSel(sel === id ? "all" : id)} allName={allName} unit={one} />
        <div className="an-cols" role="group" aria-label="表に出す列">
          <span>表に出す列</span>
          {COLS.map((c, i) => <button key={c} type="button" className={"an-col" + (hide.includes(i) ? "" : " on")} aria-pressed={!hide.includes(i)} onClick={() => toggleCol(i)}>{hide.includes(i) ? "" : "✓ "}{c}</button>)}
        </div>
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
              {list.length === 0 && <tr><td className="l" colSpan={11}>{company ? "この運営会社に属している店舗がありません。" : "店舗がありません。"}</td></tr>}
            </tbody>
            <tfoot><tr className={sel === "all" ? "on" : undefined} onClick={() => setSel("all")}><th className="l">{allName}合計</th><th className="c">{list.length}店舗</th><Cells s={all} /></tr></tfoot>
          </table>
        </div>

        <h3>月別の内訳</h3>
        <div className="acc-bar">
          <label className="inline">店舗<select value={sel} onChange={(e) => setSel(e.target.value)}><option value="all">{allName}合計</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        </>}
        {one && <h3>月別の一覧</h3>}
        <div className="wrap">
          <table className="yrtable antable">
            <thead><tr><th className="l">月</th>{HEAD}</tr></thead>
            <tbody>
              {months.map((m, i) => (
                <tr key={m} className={m === cur ? "cur" : undefined}><td className="nm l">{m.slice(0, 4)}年{Number(m.slice(5))}月</td><Cells s={byMonth[i]} prevSales={prevSales[i]} heat={maxM > 0 ? byMonth[i].sales / maxM : 0} /></tr>
              ))}
            </tbody>
            <tfoot><tr><th className="l">年間合計</th><Cells s={sumCells(target ? target.cells : list.flatMap((s) => s.cells))} /></tr></tfoot>
          </table>
        </div>
        <Note>
          売上・客単価は税抜で、下の小さい数字が税込です（税込は日計表の 内訳8%・内訳10%(税込) を入力した日はその合計、ほかの日は 実績売上(税込)）。総飲食原価＝食材原価＋飲料原価（現金・掛け払いの仕入れの合計）、率はいずれも売上に対する割合です。人件費は社員・アルバイトの合計、利益＝売上−経費合計（仕入れ・消耗品・その他・人件費・月額の経費）で、日計表・ダッシュボードと同じ計算です。
          昨年比は、昨年同月の「今年入力済みの日まで」の数字と比べます（日計表の「昨年同日」と同じ。入力途中の月も同じ日数で比較）。昨年の日計表がない月は「–」です。月額の経費は、その月の入力済みの日数の割合で日割りしています。日計表のない月は合計に含めません。{!one && "行をクリックすると、その店舗の月別の内訳を表示します。運営会社を選ぶと、その会社に属している店舗だけを集計し、所属店舗の決算月がそろっていれば、その決算月の翌月から始まる今の事業年度を出します（運営会社・決算月は「全店舗設定」で登録します）。"}{one && "決算月の翌月から12か月を出します（決算月は本部の全体管理画面の「全店舗設定」で決めます）。"}
        </Note>
      </>}
    </section>
  );
}
