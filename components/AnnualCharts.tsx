"use client";
import { useState } from "react";
import { AnnualStore, AnnualSum, sumCells, yoySum } from "@/lib/annual";
import { yen } from "@/lib/logic";

/** 系列の色（固定の順番。店舗はいつも同じ色：一覧の並び順で決める）。CSS 変数 --s1〜--s8（ライト／ダーク別） */
const SERIES = 8;
const col = (i: number) => `var(--s${(i % SERIES) + 1})`;

type Series = { name: string; color: string; values: (number | null)[]; dash?: boolean }; // dash：破線（昨年など、比べる相手の線）

/** 目盛り：0 を含む、きりのよい間隔 */
function ticks(min: number, max: number, n = 4) {
  if (min === max) max = min + 1;
  const raw = (max - min) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  const step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

const W = 640, H = 230, L = 64, R = 96, T = 12, B = 26;

/** 折れ線（月ごと）。ホバーで縦線と吹き出し。2系列以上は凡例、4系列までは線の右端に名前 */
function LineChart({ title, labels, series, fmt, axisFmt, zero = true, extra, ends: showEnds = true }: { ends?: boolean; title: string; labels: string[]; series: Series[]; fmt: (v: number) => string; axisFmt: (v: number) => string; zero?: boolean; extra?: (string | null)[] }) {
  const [hi, setHi] = useState<number | null>(null);
  const vals = series.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
  if (!vals.length) return <figure className="chart"><figcaption>{title}</figcaption><p className="sub empty">表示できるデータがありません。</p></figure>;
  const tk = ticks(zero ? Math.min(0, ...vals) : Math.min(...vals), Math.max(...vals));
  const y0 = tk[0], y1 = tk[tk.length - 1];
  const n = labels.length, pw = W - L - R, ph = H - T - B;
  const x = (i: number) => L + (n === 1 ? pw / 2 : (pw * i) / (n - 1));
  const y = (v: number) => T + ph - ((v - y0) / (y1 - y0)) * ph;
  const path = (vs: (number | null)[]) => { let d = "", pen = false; vs.forEach((v, i) => { if (v === null || !Number.isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; };
  // 右端の名前（4系列まで）：最後の値の位置。重なるときは少しずらす
  const ends = showEnds && series.length <= 4 ? series.map((s, k) => { let i = s.values.length - 1; while (i >= 0 && (s.values[i] === null || !Number.isFinite(s.values[i] as number))) i--; return { k, i, yy: i >= 0 ? y(s.values[i] as number) : NaN }; }).filter((e) => e.i >= 0).sort((a, b) => a.yy - b.yy) : [];
  ends.forEach((e, j) => { if (j && e.yy - ends[j - 1].yy < 13) e.yy = ends[j - 1].yy + 13; });
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.name}>{s.dash ? <i className="dash" style={{ borderColor: s.color }} /> : <i style={{ background: s.color }} />}{s.name}</span>)}</div>}
      <div className="plot-x"><div className="plot" onMouseLeave={() => setHi(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {tk.map((v) => <g key={v}><line className={"gl" + (v === 0 ? " zero" : "")} x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="ax" x={L - 6} y={y(v) + 4} textAnchor="end">{axisFmt(v)}</text></g>)}
          {labels.map((m, i) => <text key={m} className="ax" x={x(i)} y={H - 8} textAnchor="middle">{m}</text>)}
          {hi !== null && <line className="cross" x1={x(hi)} x2={x(hi)} y1={T} y2={T + ph} />}
          {series.map((s) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash ? "6 5" : undefined} />)}
          {series.map((s) => s.values.map((v, i) => (v !== null && Number.isFinite(v) && (hi === i || (s.values[i - 1] == null && s.values[i + 1] == null)) ? <circle key={s.name + i} cx={x(i)} cy={y(v)} r={hi === i ? 4.5 : 3} fill={s.color} stroke="var(--card)" strokeWidth={2} /> : null)))}
          {ends.map((e) => <text key={e.k} className="end" x={x(e.i) + 8} y={e.yy + 4}>{series[e.k].name}</text>)}
          {labels.map((m, i) => <rect key={m} x={x(i) - pw / Math.max(1, n - 1) / 2} y={0} width={pw / Math.max(1, n - 1)} height={H} fill="transparent" onMouseEnter={() => setHi(i)} />)}
        </svg>
        {hi !== null && (
          <div className="tip" style={{ left: `${(x(hi) / W) * 100}%`, transform: `translateX(${hi > n / 2 ? "-105%" : "5%"})` }}>
            <b>{labels[hi]}</b>
            {series.map((s) => <div key={s.name}><i style={{ background: s.color }} />{s.name}<span>{s.values[hi] === null || !Number.isFinite(s.values[hi] as number) ? "–" : fmt(s.values[hi] as number)}</span></div>)}
            {extra?.[hi] && <div className="ex">{extra[hi]}</div>}
          </div>
        )}
      </div></div>
    </figure>
  );
}

/** 横棒（店舗ごとの年間売上）。棒の右に金額と利益率。ホバーで吹き出し */
function StoreBars({ rows, onPick, sel }: { rows: { id: string; name: string; s: AnnualSum; color: string }[]; onPick: (id: string) => void; sel: string }) {
  const [hi, setHi] = useState<string | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.s.sales));
  if (!rows.length) return null;
  return (
    <figure className="chart sbars">
      <figcaption>店舗別の年間売上（税抜）と利益率</figcaption>
      <div className="hbars">
        {rows.map((r) => {
          const p = r.s.sales ? ((r.s.sales - r.s.cost) / r.s.sales) * 100 : NaN;
          return (
            <button key={r.id} className={"hbar" + (sel === r.id ? " on" : "")} onClick={() => onPick(r.id)} onMouseEnter={() => setHi(r.id)} onMouseLeave={() => setHi(null)} title="クリックで月別の内訳を表示">
              <span className="nm">{r.name}</span>
              <span className="track"><span className="fill" style={{ width: `${(r.s.sales / max) * 100}%`, background: r.color }} /></span>
              <span className="val">{yen(r.s.sales)}円<small>利益率 {Number.isFinite(p) ? p.toFixed(1) + "%" : "–"}・<YoyText v={yoySum(r.s).sales} /></small></span>
              {hi === r.id && <span className="tip">{r.name}：売上 {yen(r.s.sales)}円（税込 {yen(r.s.inc)}円）／来客 {yen(r.s.cust)}人／利益 {yen(r.s.sales - r.s.cost)}円</span>}
            </button>
          );
        })}
      </div>
    </figure>
  );
}

const pc = (a: number, b: number) => (b ? (a / b) * 100 : null);
const man = (v: number) => (v ? `${Math.round(v / 10000).toLocaleString("ja-JP")}万` : "0");

/** 年間一覧のグラフ：月別の売上、月別の率（原価率・人件費率・利益率）、店舗別の年間売上 */
/** 昨年比の文字（プラス＝緑 ▲、マイナス＝赤 ▼、同じ＝色なし。色だけに頼らず記号も付ける） */
function YoyText({ v }: { v: number }) {
  if (!Number.isFinite(v)) return <>昨年比 –</>;
  const r = Math.round(v * 10) / 10;
  return <span className={"yo " + (r > 100 ? "up" : r < 100 ? "dn" : "eq")}>昨年比 {v.toFixed(1)}%{r > 100 ? "▲" : r < 100 ? "▼" : ""}</span>;
}

/** allName：全体の呼び名（本部で運営会社を選んだときは会社名。ふだんは「全店舗」） */
/** unit：客単価の昨年対比のグラフも出す（店舗の年間一覧） */
export default function AnnualCharts({ months, stores, sel, onPick, allName = "全店舗", unit = false }: { months: string[]; stores: AnnualStore[]; sel: string; onPick: (id: string) => void; allName?: string; unit?: boolean }) {
  const labels = months.map((m) => `${Number(m.slice(5))}月`);
  const idx = new Map(stores.map((s, i) => [s.id, i]));
  const target = sel === "all" ? null : stores.find((s) => s.id === sel) ?? null;
  const monthSum = (i: number) => (target ? sumCells([target.cells[i]]) : sumCells(stores.map((s) => s.cells[i])));
  const sumN = months.map((_, i) => monthSum(i));

  // 月別の売上：全店舗なら店舗ごとの線（8店舗まで。それより多いときは全店舗合計の1本）、店舗を選んだらその店舗の1本
  let sales: Series[];
  if (target) sales = [{ name: target.name, color: col(idx.get(target.id) ?? 0), values: target.cells.map((c) => (c ? c.sales : null)) }];
  else if (stores.length <= SERIES) sales = stores.map((s, i) => ({ name: s.name, color: col(i), values: s.cells.map((c) => (c ? c.sales : null)) }));
  else sales = [{ name: `${allName}合計`, color: col(0), values: sumN.map((s) => (s.n ? s.sales : null)) }];

  const rates: Series[] = [
    { name: "総飲食原価率", color: col(0), values: sumN.map((s) => (s.n ? pc(s.food, s.sales) : null)) },
    { name: "人件費率", color: col(1), values: sumN.map((s) => (s.n ? pc(s.labor, s.sales) : null)) },
    { name: "利益率", color: col(2), values: sumN.map((s) => (s.n ? pc(s.sales - s.cost, s.sales) : null)) },
  ];
  // 昨年対比：今年（実線）と昨年同月（破線）。昨年は月全体の数字。吹き出しには同じ日数で比べた昨年比を出す
  const prevN = months.map((_, i) => (target ? sumCells([target.prev?.[i] ?? null]) : sumCells(stores.map((s) => s.prev?.[i] ?? null))));
  const ycol = target ? col(idx.get(target.id) ?? 0) : col(0);
  const yo = (f: (y: ReturnType<typeof yoySum>) => number) => sumN.map((s) => { if (!s.n) return null; const v = f(yoySum(s)); return Number.isFinite(v) ? `昨年比 ${v.toFixed(1)}%（同じ日数で比較）` : null; });
  const ySales: Series[] = [
    { name: "今年", color: ycol, values: sumN.map((s) => (s.n ? s.sales : null)) },
    { name: "昨年", color: "var(--mute)", values: prevN.map((s) => (s.n ? s.sales : null)), dash: true },
  ];
  const yCust: Series[] = [
    { name: "今年", color: ycol, values: sumN.map((s) => (s.n ? s.cust : null)) },
    { name: "昨年", color: "var(--mute)", values: prevN.map((s) => (s.n ? s.cust : null)), dash: true },
  ];
  // 客単価（税抜）＝売上÷来客。今年（実線）と昨年同月（破線）
  const per = (a: number, b: number) => (b > 0 ? a / b : null);
  const yUnit: Series[] = [
    { name: "今年", color: ycol, values: sumN.map((s) => (s.n ? per(s.sales, s.cust) : null)) },
    { name: "昨年", color: "var(--mute)", values: prevN.map((s) => (s.n ? per(s.sales, s.cust) : null)), dash: true },
  ];
  const bars = stores.map((s, i) => ({ id: s.id, name: s.name, s: sumCells(s.cells), color: col(i) })).filter((r) => r.s.n).sort((a, b) => b.s.sales - a.s.sales);
  const who = target ? target.name : allName;

  return (
    <>
    <div className="charts">
      <LineChart title={`売上の昨年対比（${who}・税抜）`} labels={labels} series={ySales} fmt={(v) => yen(v) + "円"} axisFmt={man} extra={yo((y) => y.sales)} ends={false} />
      <LineChart title={`来客の昨年対比（${who}）`} labels={labels} series={yCust} fmt={(v) => yen(v) + "人"} axisFmt={(v) => yen(v)} extra={yo((y) => y.cust)} ends={false} />
      {unit && <LineChart title={`客単価の昨年対比（${who}・税抜）`} labels={labels} series={yUnit} fmt={(v) => yen(v) + "円"} axisFmt={(v) => yen(v)} extra={yo((y) => y.unit)} ends={false} zero={false} />}
      {stores.length > 1 && <LineChart title={`月別の売上（税抜）${target ? (stores.length > 1 ? "：" + target.name : "")  : stores.length > SERIES ? `：${allName}合計` : "：店舗別"}`} labels={labels} series={sales} fmt={(v) => yen(v) + "円"} axisFmt={man} />}
      <LineChart title={`月別の原価率・人件費率・利益率（${who}）`} labels={labels} series={rates} fmt={(v) => v.toFixed(1) + "%"} axisFmt={(v) => v + "%"} />
    </div>
    {stores.length > 1 && <StoreBars rows={bars} sel={sel} onPick={onPick} />}
    </>
  );
}
