"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ACC_CATS, CASH_CATS, CREDIT_CATS, PAY, YearRow, needsPm, yearCellState, yearMonths } from "@/lib/accounting";
import AccCellDialog, { CellSaved, CellTarget } from "./AccCellDialog";
import SimilarWarn from "./SimilarWarn";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import { addPendingVendor, useVendorNames } from "@/lib/useVendorNames";
import { VendorNameHint, VendorNearWarn, inVendorList, nearVendors } from "./VendorNameField";
import { readCache, writeCache } from "@/lib/cachedJson";

type Phase = "loading" | "login" | "error" | "ready";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const LS = "nikkei:acc-year-start"; // 開始月（1〜12）をこの端末に覚える
/** 開始月を選んだとき、今日を含む12か月の開始の年月 */
function startOf(startMonth: number, base = new Date()) {
  const y = base.getFullYear(), m = base.getMonth() + 1;
  const sy = m >= startMonth ? y : y - 1;
  return `${sy}-${String(startMonth).padStart(2, "0")}`;
}
/** 取引先を追加するときの分類（種類ごと。年間の表の並びと同じ：現金経費 → 掛け払い → 月次の経費） */
const CAT_OPTS = [
  { kind: "cash", label: "現金経費", cats: CASH_CATS },
  { kind: "credit", label: "掛け払い", cats: CREDIT_CATS },
  { kind: "monthly", label: "月次の経費", cats: ACC_CATS },
];
const STATE_LABEL = { none: "", empty: "未入力", nobill: "請求なし", ok: "", diff: "差異" } as const;

/** 経理管理の入力確認（本部のみ）：12か月分、取引先ごとに請求金額の入力を一覧で確かめる */
export default function AccountingYearPage() {
  const [vNames, reloadVNames] = useVendorNames(); // 取引先名の候補（経理管理の取引先一覧）
  /** 一覧にない名前で登録しようとしたときの、一覧の近い名前（もう一度押すと、このまま登録）と、一覧にも登録するか */
  const [vNear, setVNear] = useState<string[] | null>(null);
  const [toList, setToList] = useState(true);
  const [sm, setSm] = useState(4);
  const [start, setStart] = useState(() => startOf(4));
  useEffect(() => { try { const v = Number(localStorage.getItem(LS)); if (v >= 1 && v <= 12) { setSm(v); setStart(startOf(v)); } } catch { /* 初期値のまま */ } }, []);
  const [phase, setPhase] = useState<Phase>("loading");
  const [rows, setRows] = useState<YearRow[]>([]);
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [open, setOpen] = useState<CellTarget | null>(null); // ダイアログで開いている取引先・月
  const [fStore, setFStore] = useState(""), [fKind, setFKind] = useState<"" | "monthly" | "credit" | "cash">(""), [onlyEmpty, setOnlyEmpty] = useState(false);

  const load = useCallback(async () => {
    const ck = `hq:accyear:${start}`;
    const c = readCache<{ rows: YearRow[]; stores: { id: string; name: string }[] }>(ck);
    if (c) { setRows(c.rows); setStores(c.stores); setPhase("ready"); } else setPhase("loading"); // 前回の内容があれば先に出す
    try {
      const r = await fetch(`/api/admin/accounting/year?start=${start}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { rows: YearRow[]; stores: { id: string; name: string }[] };
      setRows(j.rows); setStores(j.stores); setPhase("ready"); writeCache(ck, j);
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

  /* ----- 取引先の追加（ダイアログで入力し、該当店舗の選んだ期間の各月に加えて、この表に行を挿入する） ----- */
  type VForm = { store: string; cat: string; name: string; pm: string; from: string; to: string };
  const [vf, setVf] = useState<VForm | null>(null);
  const [vErr, setVErr] = useState<Record<string, string>>({}), [vSim, setVSim] = useState<string[] | null>(null), [vBusy, setVBusy] = useState(false);
  const [vMsg, setVMsg] = useState(""), [flash, setFlash] = useState("");
  const openAdd = () => { setVNear(null); setToList(true); setVf({ store: fStore, cat: "", name: "", pm: "", from: months.includes(cur) ? cur : months[0], to: months[11] }); setVErr({}); setVSim(null); setVMsg(""); };
  const closeAdd = () => { if (vBusy) return; if (vf?.name.trim() && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return; setVf(null); };
  const setV = (p: Partial<VForm>) => { setVf((f) => (f ? { ...f, ...p } : f)); setVSim(null); setVErr((e) => { const n = { ...e }; Object.keys(p).forEach((k) => delete n[k]); return n; }); };
  async function addVendor(confirm = false) {
    if (!vf || vBusy) return;
    const er: Record<string, string> = {};
    if (!vf.store) er.store = "店舗を選んでください。";
    if (!vf.cat) er.cat = "分類を選んでください。";
    if (!vf.name.trim()) er.name = "取引先名を入力してください。";
    if (vf.cat && needsPm(vf.cat) && !vf.pm) er.pm = "支払い方法を選んでください。";
    if (vf.to < vf.from) er.to = "終了月は開始月以降を選んでください。";
    setVErr(er); if (Object.keys(er).length) return;
    const nm = vf.name.trim();
    // 取引先一覧にない名前で、一覧に近い名前があれば、先に知らせる（取引先一覧・日計表の登録と同じ）
    if (!vNear && !inVendorList(nm, vNames)) { const near = nearVendors(nm, vNames); if (near.length) { setVNear(near); return; } }
    setVBusy(true);
    try {
      const r = await fetch("/api/admin/accounting/vendor", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store: vf.store, cat: vf.cat, name: vf.name.trim(), pm: vf.pm, month: vf.from, until: vf.to, confirm }) });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { error?: string; errors?: Record<string, string>; names?: string[]; vid?: number; added?: string[] };
      if (j.error === "similar") { setVSim(j.names ?? []); return; }
      if (!r.ok) { setVErr(j.errors ?? { name: "登録できませんでした。もう一度お試しください。" }); return; }
      const sn = stores.find((x) => x.id === vf.store)?.name ?? "", cn = CAT_OPTS.flatMap((g) => g.cats).find((c) => c.key === vf.cat)?.name ?? "";
      // 取引先一覧にない取引先は、一覧にも「情報の入力待ち」として登録する（あとで取引先一覧で詳細を入れる）
      const listed = !inVendorList(nm, vNames) && toList && vNames ? await addPendingVendor(nm, `${sn}・${cn}（経理管理で登録）`) : false;
      if (listed) reloadVNames();
      setVMsg(`${sn}の${cn}に「${nm}」を登録しました（${(j.added ?? []).map((m) => Number(m.slice(5)) + "月").join("・")}）。各月の日計表にも表示されます。${listed ? "取引先一覧にも登録しました（取引先一覧で、担当者・支払い方法・振込先などを入れてください）。" : ""}`);
      setFlash(vf.store + vf.cat + j.vid);
      if (fStore && fStore !== vf.store) setFStore(vf.store);
      if (fKind && !CAT_OPTS.find((g) => g.kind === fKind)?.cats.some((c) => c.key === vf.cat)) setFKind("");
      setVf(null);
      await load();
    } catch { setVErr({ name: "サーバーに接続できません。" }); } finally { setVBusy(false); }
  }
  useEffect(() => { if (!flash || phase !== "ready") return; document.querySelector(".yrtable tr.newrow")?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [flash, phase]);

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
          <button type="button" className="primary yr-add" onClick={openAdd} disabled={phase !== "ready"}>＋ 取引先を追加</button>
        </div>
        {vMsg && <p className="okmsg">{vMsg}</p>}
        {phase === "loading" ? <Loading /> : (<>
          <div className="yr-sum"><span>取引先 {view.length}件</span><span className={emptyN ? "ng" : "ok"}>未入力 {emptyN}か所</span><span className={diffN ? "ng" : "ok"}>差異あり {diffN}か所</span><span className="ok">✓ 一致 {okN}か所</span></div>
          {view.length === 0 ? <p className="sub">この期間の取引先はありません。</p> : (
            <div className="wrap">
              <table className="yrtable">
                <thead><tr><th className="l">店舗</th><th className="l">分類</th><th className="l">取引先</th>
                  {months.map((m) => <th key={m} className={m === cur ? "cur" : ""}><a href={`/admin/accounting?month=${m}`} title="この月の経理管理を開く">{Number(m.slice(5))}月</a>{m.slice(5) === "01" || m === months[0] ? <div className="yy">{m.slice(0, 4)}</div> : null}</th>)}
                  <th>合計</th></tr></thead>
                <tbody>{view.map((r, ri) => (
                  <tr key={r.store + r.cat + r.vid} className={[ri > 0 && view[ri - 1].store !== r.store ? "gap" : "", flash === r.store + r.cat + r.vid ? "newrow" : ""].filter(Boolean).join(" ")}>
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
          <Note>金額は、月次の経費は請求金額、掛け払い（「掛」）と現金経費（「現金」）は<b>日計表の合計金額</b>です（その月の日計表に入力した、その取引先の金額の合計。現金経費で支払いのない月は空欄）。掛け払いは請求書の金額、現金経費は経理管理の「現金経費の照合」で入れた経理の金額と照らし合わせ、違う月は「差異」として色を付けて「請求書 ○円（差 ○円）」「経理 ○円（差 ○円）」を添えます。まだ入れていない月は「請求書 未入力」「経理 未入力」、請求なしの月は「請求なし」と添えます。「未入力」は金額も「請求なし」も入っていない月（今月まで）、空欄はその月の日計表にその取引先がない月です。掛け払い・現金経費で、日計表の合計と経理の金額（請求書の金額）が<b>一致している月には自動で ✓</b> を付け、違う月は「差異」として色を付けます（マウスを合わせると内訳が出ます）。<b>金額のマスを押すと、その取引先・その月の入力と確認のダイアログが開きます</b>（日計表の日ごとの金額を見ながら入力でき、◀ ▶ で前後の月に移れます）。月の見出しを押すと、その月の経理管理を開きます。</Note>
        </>)}
      </section>
      {vf && (
        <div className="emp-back" onClick={closeAdd}>
          <div className="emp-modal" role="dialog" aria-modal="true" aria-label="取引先を追加" onClick={(e) => e.stopPropagation()}>
            <h2>取引先を追加</h2>
            <p className="sub">選んだ店舗の日計表の、選んだ分類・期間の各月に取引先を加え、この表に行を追加します。</p>
            <div className="emp-form">
              <label>該当店舗<select value={vf.store} onChange={(e) => setV({ store: e.target.value })}><option value="">選んでください</option>{stores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{vErr.store && <span className="ferr">{vErr.store}</span>}</label>
              <label>分類<select value={vf.cat} onChange={(e) => setV({ cat: e.target.value, pm: needsPm(e.target.value) ? vf.pm : "" })}><option value="">選んでください</option>
                {CAT_OPTS.map((g) => <optgroup key={g.kind} label={g.label}>{g.cats.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</optgroup>)}</select>{vErr.cat && <span className="ferr">{vErr.cat}</span>}</label>
              <label>取引先名（取引先一覧から選ぶ・入力も可）<input type="text" maxLength={40} autoFocus list="accy-vnames" value={vf.name} onChange={(e) => { setV({ name: e.target.value }); setVNear(null); }} />{vErr.name && <span className="ferr">{vErr.name}</span>}
                <VendorNameHint name={vf.name} names={vNames} listId="accy-vnames" act="登録" onPick={(n) => { setV({ name: n }); setVNear(null); }} />
                {vf.name.trim() && vNames && !inVendorList(vf.name, vNames) && <span className="vreg-to"><input type="checkbox" checked={toList} onChange={(e) => setToList(e.target.checked)} />取引先一覧にも登録する（詳細はあとで取引先一覧で入力）</span>}</label>
              {vf.cat && needsPm(vf.cat) && <label>支払い方法<select value={vf.pm} onChange={(e) => setV({ pm: e.target.value })}><option value="">選んでください</option>{PAY.map((p) => <option key={p}>{p}</option>)}</select>{vErr.pm && <span className="ferr">{vErr.pm}</span>}</label>}
              <label>開始月<select value={vf.from} onChange={(e) => setV({ from: e.target.value, ...(vf.to < e.target.value ? { to: e.target.value } : {}) })}>{months.map((m) => <option key={m} value={m}>{Number(m.slice(0, 4))}年{Number(m.slice(5))}月</option>)}</select></label>
              <label>終了月<select value={vf.to} onChange={(e) => setV({ to: e.target.value })}>{months.filter((m) => m >= vf.from).map((m) => <option key={m} value={m}>{Number(m.slice(0, 4))}年{Number(m.slice(5))}月</option>)}</select>{(vErr.to || vErr.until) && <span className="ferr">{vErr.to || vErr.until}</span>}</label>
            </div>
            <VendorNearWarn near={vNear} act="登録して行を追加" onPick={(n) => { setV({ name: n }); setVNear(null); }} />
            <SimilarWarn what="取引先（この店舗・この期間）" names={vSim} act="登録" onGo={() => void addVendor(true)} onCancel={() => setVSim(null)} />
            <div className="tools"><button onClick={closeAdd} disabled={vBusy}>キャンセル</button><button className="primary" disabled={vBusy || !!vSim} onClick={() => void addVendor(false)}>{vBusy ? "登録中…" : "登録して行を追加"}</button></div>
            <Note>期間の各月の日計表に取引先が加わります（すでに同じ名前の取引先がある月は飛ばします）。金額は、追加した行のマスを押して入力・確認します。名前の変更・並べ替え・削除は、各店舗の日計表で行います。</Note>
          </div>
        </div>
      )}
      {open && <AccCellDialog target={open} months={months} onClose={() => setOpen(null)} onSaved={onSaved} onUnauthorized={() => { setOpen(null); setPhase("login"); }} />}
    </main>
  );
}
