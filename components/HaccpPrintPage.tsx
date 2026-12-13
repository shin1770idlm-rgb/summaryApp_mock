"use client";
import { useEffect, useState } from "react";
import { GROUP_LABEL, HaccpCfg, HaccpDay, HaccpItem, HaccpSign, TIME_LABEL, tempOk } from "@/lib/haccp";
import StoreShell from "./StoreShell";

const DOW = ["日", "月", "火", "水", "木", "金", "土"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Month = { month: string; cfg: HaccpCfg; days: Record<number, HaccpDay>; sign: HaccpSign | null; d0: number; d1: number };

/** from〜to（YYYY-MM-DD）に含まれる月と、その月の最初・最後の日（最大13か月） */
function monthsIn(from: string, to: string): { month: string; d0: number; d1: number }[] {
  const a = new Date(from + "T00:00:00"), b = new Date(to + "T00:00:00"), out: { month: string; d0: number; d1: number }[] = [];
  for (let c = new Date(a.getFullYear(), a.getMonth(), 1); c <= b && out.length < 13; c = new Date(c.getFullYear(), c.getMonth() + 1, 1)) {
    const y = c.getFullYear(), m = c.getMonth() + 1, last = new Date(y, m, 0).getDate();
    out.push({ month: `${y}-${String(m).padStart(2, "0")}`, d0: y === a.getFullYear() && m === a.getMonth() + 1 ? a.getDate() : 1, d1: y === b.getFullYear() && m === b.getMonth() + 1 ? b.getDate() : last });
  }
  return out;
}
export const validRange = (from: string, to: string) => DATE.test(from) && DATE.test(to) && !Number.isNaN(Date.parse(from)) && !Number.isNaN(Date.parse(to)) && from <= to && (Date.parse(to) - Date.parse(from)) / 864e5 <= 366;

/**
 * HACCP の記録の印刷用ページ（PDF 出力）。指定した期間の記録表を、月ごとに改ページして並べる（A4 横）。
 * ブラウザの印刷で送信先を「PDFに保存」にすると PDF になる
 */
export default function HaccpPrintPage({ id, from, to }: { id: string; from: string; to: string }) {
  return <StoreShell id={id} title="HACCP 記録（PDF）">{({ name }) => <Sheets id={id} name={name} from={from} to={to} />}</StoreShell>;
}

function Sheets({ id, name, from, to }: { id: string; name: string; from: string; to: string }) {
  const ok = validRange(from, to);
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [list, setList] = useState<Month[]>([]);
  useEffect(() => {
    if (!ok) return;
    let off = false;
    Promise.all(monthsIn(from, to).map(async (x) => {
      const r = await fetch(`/api/stores/${id}/haccp?month=${x.month}`, { cache: "no-store", credentials: "same-origin" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { cfg: HaccpCfg; days: Record<number, HaccpDay>; sign: HaccpSign | null };
      return { ...j, ...x } as Month; // 月・期間はこちらで決めたものを使う
    })).then((L) => { if (!off) { setList(L); setPhase("ready"); } }).catch(() => !off && setPhase("error"));
    return () => { off = true; };
  }, [id, from, to, ok]);
  useEffect(() => {
    if (phase !== "ready") return;
    const prev = document.title;
    document.title = `${name}_HACCP記録_${from.replace(/-/g, "")}-${to.replace(/-/g, "")}`; // PDF に保存するときのファイル名になる
    const t = setTimeout(() => window.print(), 400); // 開いたら印刷の画面を出す
    return () => { clearTimeout(t); document.title = prev; };
  }, [phase, name, from, to]);

  if (!ok) return <main><h1>HACCP 記録（PDF）</h1><p className="warn">期間が正しくありません（開始日〜終了日、最大1年）。HACCP の画面から選び直してください。</p><p><a className="btnlink" href={`/stores/${id}/haccp`}>← HACCP へ</a></p></main>;
  if (phase === "error") return <main><h1>HACCP 記録（PDF）</h1><p className="warn big">読み込めませんでした。</p></main>;
  if (phase === "loading") return <main><h1>HACCP 記録（PDF）</h1><p className="sub">読み込み中…</p></main>;
  const fmt = (s: string) => s.replace(/-/g, "/");
  return (
    <div className="hc hcp">
      <div className="stp-bar noprint">
        <button className="primary" onClick={() => window.print()}>PDFで保存（印刷）</button>
        <span className="sub">印刷の画面で、送信先（プリンター）を「PDFに保存」にして保存してください。用紙は A4 横、月ごとに改ページします。</span>
        <a className="btnlink" href={`/stores/${id}/haccp`}>← HACCP へ</a>
      </div>
      {list.map((x) => <Sheet key={x.month} x={x} name={name} />)}
      <p className="hcp-foot printonly">期間：{fmt(from)} 〜 {fmt(to)}</p>
    </div>
  );
}

/** 1か月分（期間内の日だけ）の記録表 */
function Sheet({ x, name }: { x: Month; name: string }) {
  const [y, m] = x.month.split("-").map(Number);
  const { cfg, days, sign } = x;
  const groups: HaccpItem["group"][] = ["general", "important"];
  const items = groups.flatMap((gk) => cfg.items.filter((it) => it.group === gk));
  const tKeys = Array.from({ length: cfg.times }, (_, k) => k);
  const ds = Array.from({ length: x.d1 - x.d0 + 1 }, (_, i) => x.d0 + i);
  return (
    <section className="hcp-page">
      <h2>{name}　HACCP 記録表（{y}年{m}月{x.d0 !== 1 || x.d1 !== new Date(y, m, 0).getDate() ? `　${m}/${x.d0}〜${m}/${x.d1}` : ""}）</h2>
      <table className="hc-table">
        <thead>
          <tr>
            <th rowSpan={2} className="d">日付</th>
            {groups.map((gk) => { const k = cfg.items.filter((it) => it.group === gk).length; return k ? <th key={gk} colSpan={k}>{GROUP_LABEL[gk]}</th> : null; })}
            {cfg.fridges.length > 0 && <th colSpan={cfg.fridges.length * cfg.times}>温度（℃）</th>}
            <th rowSpan={2} className="nt">特記事項（否・逸脱の内容と対応）</th>
            <th rowSpan={2} className="by">確認者</th>
          </tr>
          <tr>
            {items.map((it) => <th key={it.id} className="it">{it.name}</th>)}
            {cfg.fridges.flatMap((f) => tKeys.map((i) => <th key={f.id + i} className="it">{f.name}{TIME_LABEL(cfg.times, i) && <><br />{TIME_LABEL(cfg.times, i)}</>}<br /><small>{f.max}℃以下</small></th>))}
          </tr>
        </thead>
        <tbody>{ds.map((d) => {
          const r = days[d], w = new Date(y, m - 1, d).getDay();
          return (
            <tr key={d} className={w === 0 ? "sun" : w === 6 ? "sat" : ""}>
              <td className="d">{m}/{d}（{DOW[w]}）</td>
              {items.map((it) => { const v = r?.c?.[it.id]; return <td key={it.id} className={"mk " + (v ?? "")}>{v === "o" ? "○" : v === "x" ? "×" : ""}</td>; })}
              {cfg.fridges.flatMap((f) => tKeys.map((i) => { const v = r?.t?.[`${f.id}_${i}`]; return <td key={f.id + i} className={"tp" + (tempOk(f, v) === false ? " x" : "")}>{v ?? ""}</td>; }))}
              <td className="nt">{r?.note ?? ""}</td>
              <td className="by">{r?.by ?? ""}</td>
            </tr>
          );
        })}</tbody>
      </table>
      <div className="hc-signbox"><b>責任者の確認（月末）</b>{sign ? <span>{sign.by}（{new Date(sign.at).toLocaleDateString("ja-JP")}）{sign.note ? `：${sign.note}` : ""}</span> : <span className="mute">未確認</span>}</div>
    </section>
  );
}
