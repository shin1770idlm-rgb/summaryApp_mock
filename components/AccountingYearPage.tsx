"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { YearRow, yearCellState, yearMonths } from "@/lib/accounting";
import AccCellDialog, { CellSaved, CellTarget } from "./AccCellDialog";

type Phase = "loading" | "login" | "error" | "ready";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const LS = "nikkei:acc-year-start"; // 開始月（1〜12）をこの端末に覚える
/** 開始月を選んだとき、今日を含む12か月の開始の年月 */
function startOf(startMonth: number, base = new Date()) {
  const y = base.getFullYear(), m = base.getMonth() + 1;
  const sy = m >= startMonth ? y : y - 1;
  return `${sy}-${String(startMonth).padStart(2, "0")}`;
}
const STATE_LABEL = { none: "", empty: "未入力", nobill: "請求なし", ok: "", diff: "差異" } as const;

/** 経理管理の入力確認（本部のみ）：12か月分、取引先ごとに請求金額の入力を一覧で確かめる */
export default function AccountingYearPage() {
  const [sm, setSm] = useState(4);
  const [start, setStart] = useState(() => startOf(4));
  useEffect(() => { try { const v = Number(localStorage.getItem(LS)); if (v >= 1 && v <= 12) { setSm(v); setStart(startOf(v)); } } catch { /* 初期値のまま */ } }, []);
  const [phase, setPhase] = useState<Phase>("loading");
  const [rows, setRows] = useState<YearRow[]>([]);
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [open, setOpen] = useState<CellTarget | null>(null); // ダイアログで開いている取引先・月
  const [fStore, setFStore] = useState(""), [fKind, setFKind] = useState<"" | "monthly" | "credit" | "cash">(""), [onlyEmpty, setOnlyEmpty] = useState(false);

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const r = await fetch(`/api/admin/accounting/year?start=${start}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { rows: YearRow[]; stores: { id: string; name: string }[] };
      setRows(j.rows); setStores(j.stores); setPhase("ready");
    } catch { setPhase("error"); }
  }, [start]);
  useEffect(() => { void load(); }, [load]);

  const months = useMemo(() => yearMonths(start), [start]);
  /** ダイアログで保存したら、表のマスを直す */
  const onSaved = useCallback((x: CellSaved) => {
    const i = months.indexOf(x.target.month);
    if (i < 0) return;
    setRows((L) => L.map((r) => (r.store === x.target.store && r.cat === x.target.cat && r.vid === x.target.vid
      ? { ...r, cells: r.cells.map((c, j) => (j === i ? { amount: x.amount, none: x.none, ...(r.kind !== "monthly" ? { daily: x.daily } : {}) } : c)) } : r)));
  }, [months]);
  const now = new Date(), cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const sy = Number(start.slice(0, 4));
  const pickMonth = (v: number) => { setSm(v); const s = startOf(v); setStart(s); try { localStorage.setItem(LS, String(v)); } catch { /* 無視 */ } };
  const shift = (d: number) => setStart(`${sy + d}-${String(sm).padStart(2, "0")}`);

  const view = useMemo(() => rows.filter((r) => (!fStore || r.store === fStore) && (!fKind || r.kind === fKind)
    && (!onlyEmpty || r.cells.some((c, i) => months[i] <= cur && yearCellState(r.kind, c) === "empty"))), [rows, fStore, fKind, onlyEmpty, months, cur]);
  /** マスに出す金額：現金経費・掛け払いは日計表の合計（その月の日計表に入力した金額の合計）、月次の経費は請求金額 */
  const useDaily = (kind: string) => kind === "cash" || kind === "credit";
  const shown = (r: { kind: string }, c: { amount: number | null; daily?: number } | null | undefined) => (useDaily(r.kind) ? (c?.daily ?? 0) : c?.amount ?? 0);
  const colTotal = months.map((_, i) => view.reduce((q, r) => q + shown(r, r.cells[i]), 0));
  const okN = view.reduce((q, r) => q + (r.kind === "monthly" ? 0 : r.cells.filter((c) => yearCellState(r.kind, c) === "ok" && !c?.none).length), 0);
  const emptyN = view.reduce((q, r) => q + r.cells.filter((c, i) => months[i] <= cur && yearCellState(r.kind, c) === "empty").length, 0);
  const diffN = view.reduce((q, r) => q + r.cells.filter((c) => yearCellState(r.kind, c) === "diff").length, 0);
  const label = `${sy}年${sm}月〜${Number(months[11].slice(0, 4))}年${Number(months[11].slice(5))}月`;

  const head = <div className="top"><h1>経理管理　入力確認</h1><div className="topbtns"><a className="btnlink" href="/admin/accounting">← 経理管理へ</a></div></div>;
  if (phase === "login") return <main><h1>経理管理　入力確認</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）でログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  return (
    <main className="wide full acc">
      {head}
      <section>
        <div className="acc-bar">
          <label className="inline">何月スタート<select value={sm} onChange={(e) => pickMonth(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}月</option>)}</select></label>
          <span className="yrnav"><button onClick={() => shift(-1)} aria-label="前の12か月">◀</button><b>{label}</b><button onClick={() => shift(1)} aria-label="次の12か月">▶</button></span>
          <label className="inline">店舗<select value={fStore} onChange={(e) => setFStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">種類<select value={fKind} onChange={(e) => setFKind(e.target.value as "" | "monthly" | "credit" | "cash")}><option value="">すべて</option><option value="monthly">月次の経費</option><option value="credit">掛け払い</option><option value="cash">現金経費</option></select></label>
          <label className="inline chk"><input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} />未入力がある取引先だけ</label>
        </div>
        {phase === "loading" ? <p className="sub">読み込み中…</p> : (<>
          <div className="yr-sum"><span>取引先 {view.length}件</span><span className={emptyN ? "ng" : "ok"}>未入力 {emptyN}か所</span><span className={diffN ? "ng" : "ok"}>差異あり {diffN}か所</span><span className="ok">✓ 一致 {okN}か所</span></div>
          {view.length === 0 ? <p className="sub">この期間の取引先はありません。</p> : (
            <div className="wrap">
              <table className="yrtable">
                <thead><tr><th className="l">店舗</th><th className="l">分類</th><th className="l">取引先</th>
                  {months.map((m) => <th key={m} className={m === cur ? "cur" : ""}><a href={`/admin/accounting?month=${m}`} title="この月の経理管理を開く">{Number(m.slice(5))}月</a>{m.slice(5) === "01" || m === months[0] ? <div className="yy">{m.slice(0, 4)}</div> : null}</th>)}
                  <th>合計</th></tr></thead>
                <tbody>{view.map((r, ri) => (
                  <tr key={r.store + r.cat + r.vid} className={ri > 0 && view[ri - 1].store !== r.store ? "gap" : ""}>
                    <td className="l">{r.storeName}</td><td className="l">{r.catName}{r.kind === "credit" && <span className="kk">掛</span>}{r.kind === "cash" && <span className="kk cash">現金</span>}</td><td className="l nm">{r.name}</td>
                    {r.cells.map((c, i) => {
                      const st = yearCellState(r.kind, c), future = months[i] > cur;
                      const tip = c && r.kind === "credit" ? `日計表 ${yen(c.daily ?? 0)}円／請求書 ${c.none ? "請求なし" : c.amount === null ? "未入力" : yen(c.amount) + "円"}`
                        : c && r.kind === "cash" ? `日計表 ${yen(c.daily ?? 0)}円／経理の金額 ${c.amount === null ? "未入力" : yen(c.amount) + "円"}` : undefined;
                      const matched = st === "ok" && r.kind !== "monthly" && !c?.none; // 日計表の合計と一致（自動で ✓）
                      return (
                        <td key={i} className={`c st-${future && st === "empty" ? "future" : st}` + (c ? " pick" : "")} title={c ? `${tip ? tip + "\n" : ""}押すと入力・確認のダイアログを開きます` : undefined}
                          tabIndex={c ? 0 : undefined} role={c ? "button" : undefined}
                          onClick={c ? () => setOpen({ store: r.store, storeName: r.storeName, cat: r.cat, vid: r.vid, name: r.name, month: months[i] }) : undefined}
                          onKeyDown={c ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen({ store: r.store, storeName: r.storeName, cat: r.cat, vid: r.vid, name: r.name, month: months[i] }); } } : undefined}>
                          {useDaily(r.kind) ? (() => {
                            // 現金経費・掛け払い：日計表の合計を出し、経理の金額（現金経費）・請求書の金額（掛け払い）との照合を下に添える
                            if (st === "none" || (future && st === "empty" && !(c!.daily ?? 0))) return "";
                            const who = r.kind === "cash" ? "経理" : "請求書", d = (c!.none ? 0 : c!.amount ?? 0) - (c!.daily ?? 0);
                            return <>{yen(c!.daily ?? 0)}
                              {st === "empty" && <div className="dd">{who} 未入力</div>}
                              {st === "nobill" && <div className="dd mute">請求なし</div>}
                              {st === "diff" && <div className="dd">{c!.none ? "請求なし" : `${who} ${yen(c!.amount ?? 0)}`}（差 {yen(d)}）</div>}</>;
                          })() : <>
                            {st === "none" ? "" : c!.amount !== null ? yen(c!.amount) : future && st === "empty" ? "" : STATE_LABEL[st]}
                            {st === "diff" && c!.amount !== null && <div className="dd">差 {yen((c!.amount ?? 0) - (c!.daily ?? 0))}</div>}
                          </>}
                          {matched && <span className="ck" title="日計表の合計と一致">✓</span>}
                        </td>
                      );
                    })}
                    <td className="c tot">{yen(r.cells.reduce((q, c) => q + shown(r, c), 0))}</td>
                  </tr>
                ))}</tbody>
                <tfoot><tr><th className="l" colSpan={3}>月の合計</th>{colTotal.map((v, i) => <th key={i} className="c">{yen(v)}</th>)}<th className="c">{yen(colTotal.reduce((a, b) => a + b, 0))}</th></tr></tfoot>
              </table>
            </div>
          )}
          <p className="note">金額は、月次の経費は請求金額、掛け払い（「掛」）と現金経費（「現金」）は<b>日計表の合計金額</b>です（その月の日計表に入力した、その取引先の金額の合計。現金経費で支払いのない月は空欄）。掛け払いは請求書の金額、現金経費は経理管理の「現金経費の照合」で入れた経理の金額と照らし合わせ、違う月は「差異」として色を付けて「請求書 ○円（差 ○円）」「経理 ○円（差 ○円）」を添えます。まだ入れていない月は「請求書 未入力」「経理 未入力」、請求なしの月は「請求なし」と添えます。「未入力」は金額も「請求なし」も入っていない月（今月まで）、空欄はその月の日計表にその取引先がない月です。掛け払い・現金経費で、日計表の合計と経理の金額（請求書の金額）が<b>一致している月には自動で ✓</b> を付け、違う月は「差異」として色を付けます（マウスを合わせると内訳が出ます）。<b>金額のマスを押すと、その取引先・その月の入力と確認のダイアログが開きます</b>（日計表の日ごとの金額を見ながら入力でき、◀ ▶ で前後の月に移れます）。月の見出しを押すと、その月の経理管理を開きます。</p>
        </>)}
      </section>
      {open && <AccCellDialog target={open} months={months} onClose={() => setOpen(null)} onSaved={onSaved} onUnauthorized={() => { setOpen(null); setPhase("login"); }} />}
    </main>
  );
}
