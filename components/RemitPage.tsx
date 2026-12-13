"use client";
import { useEffect, useState } from "react";

type Store = { id: string; name: string; has: boolean; days: (number | null)[]; closed: boolean[] };
type Phase = "loading" | "login" | "error" | "ready";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DOW = ["日", "月", "火", "水", "木", "金", "土"];
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const shift = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number); return ymOf(new Date(y, mo - 1 + k, 1)); };
const sum = (a: (number | null)[]) => a.reduce<number>((q, v) => q + (v ?? 0), 0);
/** 金額（マイナスは赤字で「−」。色だけに頼らない） */
const Amt = ({ v }: { v: number }) => <span className={v < 0 ? "ng" : undefined}>{v < 0 ? "−" + yen(-v) : yen(v)}</span>;

/** 送金一覧（本部のみ・経理管理）：全店舗の日ごとの送金金額（現金売上(税込) − 現金経費計）を1か月分並べる */
export default function RemitPage({ initialMonth }: { initialMonth?: string }) {
  const [month, setMonth] = useState(initialMonth && MONTH.test(initialMonth) ? initialMonth : ymOf(new Date()));
  const [phase, setPhase] = useState<Phase>("loading");
  const [stores, setStores] = useState<Store[]>([]);
  const [n, setN] = useState(30);

  useEffect(() => {
    let off = false;
    setPhase("loading");
    try { history.replaceState(null, "", `?month=${month}`); } catch { /* 無視 */ }
    fetch(`/api/admin/accounting/remit?month=${month}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => {
        if (off) return;
        if (r.status === 401) { setPhase("login"); return; }
        if (!r.ok) { setPhase("error"); return; }
        const j = (await r.json()) as { n: number; stores: Store[] };
        setStores(j.stores); setN(j.n); setPhase("ready");
      })
      .catch(() => !off && setPhase("error"));
    return () => { off = true; };
  }, [month]);

  const [y, m] = month.split("-").map(Number);
  const head = <div className="top"><h1>送金一覧</h1><div className="topbtns">
    <a className="btnlink" href={`/admin/accounting?month=${month}`}>← 経理管理へ</a>
    <a className="btnlink" href="/">本部（全体管理）へ</a></div></div>;
  if (phase === "login") return <main><h1>送金一覧</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  const days = Array.from({ length: n }, (_, i) => i + 1);
  const dayTotal = (i: number) => stores.reduce<number>((q, s) => q + (s.days[i] ?? 0), 0);
  const dayHas = (i: number) => stores.some((s) => s.days[i] !== null);
  const grand = stores.reduce<number>((q, s) => q + sum(s.days), 0);
  const today = new Date(), isCur = today.getFullYear() === y && today.getMonth() + 1 === m;

  return (
    <main className="wide rmt">
      {head}
      <section>
        <div className="acc-bar">
          <button onClick={() => setMonth(shift(month, -1))}>◀ 前の月</button>
          <label className="inline">月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <button onClick={() => setMonth(shift(month, 1))}>次の月 ▶</button>
          {phase === "ready" && <span className="sub">{y}年{m}月の送金合計：<b><Amt v={grand} />円</b></span>}
        </div>
        {phase === "error" && <p className="warn">読み込めませんでした。</p>}
        {phase === "loading" && <p className="sub">読み込み中…</p>}
        {phase === "ready" && (stores.length === 0 ? <p className="sub">店舗がありません。</p> : <>
          <div className="wrap rmt-wrap">
            <table className="yrtable rmt-table">
              <thead><tr>
                <th className="l dcol">日付</th>
                {stores.map((s) => <th key={s.id}>{s.name}{!s.has && <div className="rt">日計表なし</div>}</th>)}
                <th className="tot">全店舗合計</th>
              </tr></thead>
              <tbody>{days.map((d, i) => {
                const w = new Date(y, m - 1, d).getDay();
                return (
                  <tr key={d} className={(w === 0 ? "sun" : w === 6 ? "sat" : "") + (isCur && today.getDate() === d ? " cur" : "")}>
                    <td className="l dcol">{m}/{d}（{DOW[w]}）</td>
                    {stores.map((s) => (
                      <td key={s.id} className="c">{s.days[i] !== null ? <Amt v={s.days[i] as number} /> : <span className="mute">{s.closed[i] ? "休" : "–"}</span>}</td>
                    ))}
                    <td className="c tot">{dayHas(i) ? <Amt v={dayTotal(i)} /> : <span className="mute">–</span>}</td>
                  </tr>
                );
              })}</tbody>
              <tfoot><tr>
                <th className="l dcol">月合計</th>
                {stores.map((s) => <th key={s.id} className="c"><Amt v={sum(s.days)} /></th>)}
                <th className="c tot"><Amt v={grand} /></th>
              </tr></tfoot>
            </table>
          </div>
          <p className="note">
            送金金額は日計表と同じく 現金売上(税込) − 現金経費計 です（現金売上＝現計＋外売り）。現金売上も現金経費も入っていない日は「–」、店休日は「休」と表示します。マイナスは現金経費が現金売上より多い日です（赤字・「−」付き）。
          </p>
        </>)}
      </section>
    </main>
  );
}
