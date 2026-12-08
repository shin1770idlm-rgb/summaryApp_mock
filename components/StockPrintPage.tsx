"use client";
import { useEffect, useState } from "react";
import type { StockLine } from "@/lib/ops";

type Sheet = { id: string; name: string; lines: StockLine[]; byCat: Record<string, { n: number; value: number }>; total: number; days: number[]; uncounted: number };
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const qtyS = (v: number) => (Math.round(v * 100) / 100).toLocaleString("ja-JP");
const priceS = (v: number) => (Math.round(v * 100) / 100).toLocaleString("ja-JP", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/**
 * 棚卸表の印刷用ページ（本部のみ。税理士提出用）。ブラウザの印刷で「PDFに保存」を選ぶと PDF になる。
 * 店舗ごとに改ページする（A4 縦）
 */
export default function StockPrintPage({ month, store }: { month: string; store: string }) {
  const [phase, setPhase] = useState<"loading" | "login" | "error" | "ready">("loading");
  const [sheets, setSheets] = useState<Sheet[]>([]);
  useEffect(() => {
    fetch(`/api/admin/tax/stock?month=${encodeURIComponent(month)}&store=${encodeURIComponent(store)}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => {
        if (r.status === 401) { setPhase("login"); return; }
        if (!r.ok) { setPhase("error"); return; }
        setSheets(((await r.json()) as { stores: Sheet[] }).stores); setPhase("ready");
      }).catch(() => setPhase("error"));
  }, [month, store]);
  useEffect(() => {
    if (phase !== "ready") return;
    const [y, m] = month.split("-");
    const prev = document.title;
    document.title = `${sheets.length === 1 ? sheets[0].name : "全店舗"}_${y}_${m}棚卸表`; // PDF に保存するときのファイル名になる
    return () => { document.title = prev; };
  }, [phase, sheets, month]);

  if (phase === "login") return <main><h1>棚卸表</h1><p className="sub">本部（全体管理）でログインしてから、もう一度開いてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;
  if (phase === "error") return <main><h1>棚卸表</h1><p className="warn big">読み込めませんでした。</p></main>;
  if (phase === "loading") return <main><h1>棚卸表</h1><p className="sub">読み込み中…</p></main>;
  const [y, m] = month.split("-").map(Number), last = new Date(y, m, 0).getDate();
  return (
    <div className="stp">
      <div className="stp-bar noprint">
        <button className="primary" onClick={() => window.print()}>PDFで保存（印刷）</button>
        <span className="sub">印刷の画面で、送信先（プリンター）を「PDFに保存」にして保存してください。用紙は A4 縦です。</span>
        <a className="btnlink" href="/admin/tax">← 税理士提出シートへ</a>
      </div>
      {sheets.map((s) => (
        <section key={s.id} className="stp-page">
          <header className="stp-head">
            <h1>棚卸表</h1>
            <div className="stp-meta">
              <div><b>{s.name}</b></div>
              <div>{y}年{m}月（{m}月{last}日現在）</div>
              <div>棚卸日：{s.days.length ? s.days.map((d) => `${m}/${d}`).join("・") : "なし"}</div>
            </div>
          </header>
          {s.lines.length === 0 ? <p className="stp-none">この月の棚卸の記録はありません。</p> : (
            <table className="stp-table">
              <thead><tr><th>分類</th><th>品目</th><th>取引先</th><th>単位</th><th className="n">単価（円）</th><th className="n">数量</th><th className="n">金額（円）</th><th>棚卸日</th></tr></thead>
              <tbody>{s.lines.map((l, i) => (
                <tr key={l.id} className={i > 0 && s.lines[i - 1].cat !== l.cat ? "gap" : ""}>
                  <td>{l.cat}</td><td>{l.name}</td><td>{l.vendor || "–"}</td><td>{l.unit}</td>
                  <td className="n">{priceS(l.price)}</td><td className="n">{qtyS(l.qty)}</td><td className="n">{yen(l.value)}</td><td>{m}/{l.day}</td>
                </tr>
              ))}</tbody>
              <tfoot>
                {Object.entries(s.byCat).map(([c, v]) => <tr key={c} className="sub"><td colSpan={6}>{c}　小計（{v.n}品目）</td><td className="n">{yen(v.value)}</td><td /></tr>)}
                <tr className="tot"><td colSpan={6}>合計（{s.lines.length}品目）</td><td className="n">{yen(s.total)}</td><td /></tr>
              </tfoot>
            </table>
          )}
          <p className="stp-note">金額 ＝ 単価（税抜）× 数量。各品目は、その月の最後に棚卸した日の数量です。{s.uncounted > 0 ? `この月に棚卸していない品目が ${s.uncounted}品目 あります（表に含めていません）。` : ""}</p>
        </section>
      ))}
    </div>
  );
}
