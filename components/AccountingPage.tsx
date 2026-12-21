"use client";
import SimilarWarn from "./SimilarWarn";
import AccCellDialog, { CellTarget } from "./AccCellDialog";
import { useEffect, useMemo, useState } from "react";
import { type AccRow, type CreditRow, ACC_CATS, CASH_CATS, CREDIT_CATS, PAY, cashDiff, cashState, creditDiff, creditState, needsPm, pendingCash, pendingCredit, pendingMonthly } from "@/lib/accounting";
import { AmountInput, Diff, ERR, rk, thisMonth, useAccounting, yen } from "./AccParts";
import Loading from "./ui/Loading";
import Note from "./ui/Note";

const STATE = creditState;
/** 照合の結果：一致は自動で ✓（緑）、差異ありは赤、未入力は灰色 */
function Check({ st }: { st: string }) {
  if (st === "一致") return <span className="chk-ok" title="日計表の合計と一致しています">✓ 一致</span>;
  return <span className={"tag " + (st === "請求なし" || st === "支払いなし" ? "ok" : st === "差異あり" ? "ng" : "")}>{st}</span>;
}

/** 経理管理画面（本部のみ）：月次経費の請求金額の入力と取引先の登録、掛け払いの取引先の請求書の照合 */
export default function AccountingPage({ initialMonth, initialTab }: { initialMonth?: string; initialTab?: string }) {
  const [month, setMonth] = useState(() => (initialMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(initialMonth) ? initialMonth : thisMonth()));
  const { phase, setPhase, stores, rows, credit, cash, msg, setMsg, load, save, saveState } = useAccounting(month);
  const [fStore, setFStore] = useState(""), [fCat, setFCat] = useState(""), [q, setQ] = useState(""), [onlyEmpty, setOnlyEmpty] = useState(false);
  const [form, setForm] = useState({ store: "", cat: "", name: "", pm: "", amount: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [similarNames, setSimilarNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [vOpen, setVOpen] = useState(false); // 取引先の登録ダイアログ
  const [cell, setCell] = useState<CellTarget | null>(null); // 入力と確認のダイアログで開いている取引先
  const [tab, setTab] = useState<"monthly" | "credit" | "cash">(() => (initialTab === "credit" || initialTab === "cash" ? initialTab : "monthly"));
  const [kStore, setKStore] = useState(""), [kCat, setKCat] = useState(""), [kq, setKq] = useState(""), [kOnly, setKOnly] = useState<"" | "diff" | "empty" | "ok">("");
  const [cStore, setCStore] = useState(""), [cCat, setCCat] = useState(""), [cq, setCq] = useState(""), [cOnly, setCOnly] = useState<"" | "diff" | "empty" | "ok">("");
  const pendingN = rows.filter(pendingMonthly).length + credit.filter(pendingCredit).length;
  /* ----- まとめて「請求なし」：未入力の取引先を選んで、一度に請求なしにする（月次の経費・掛け払い） ----- */
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  useEffect(() => { setSel(new Set()); }, [tab, month]);
  const toggleSel = (k: string) => setSel((x) => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  async function bulkNone(kind: "amount" | "invoice", L: (AccRow | CreditRow)[]) {
    const targets = L.filter((r) => sel.has(rk(r)) && (kind === "amount" ? pendingMonthly(r as AccRow) : pendingCredit(r as CreditRow)));
    if (!targets.length || bulkBusy) return;
    if (!window.confirm(`選んだ ${targets.length}件 を「請求なし」（この月は請求がない）にします。よろしいですか？\n（あとで1件ずつ取り消せます）`)) return;
    setBulkBusy(true);
    try { for (const r of targets) await save(kind, r, null, true); } finally { setBulkBusy(false); }
    setSel(new Set());
    setMsg({ t: `${targets.length}件を「請求なし」にしました。` });
  }
  /** 選ぶ・まとめて請求なし のバー */
  const BulkBar = ({ kind, L }: { kind: "amount" | "invoice"; L: (AccRow | CreditRow)[] }) => {
    const pend = L.filter((r) => (kind === "amount" ? pendingMonthly(r as AccRow) : pendingCredit(r as CreditRow)));
    const n = pend.filter((r) => sel.has(rk(r))).length;
    if (!pend.length) return null;
    return (
      <div className="bulkbar">
        <span>未入力 {pend.length}件：</span>
        <button type="button" onClick={() => setSel(new Set(pend.map(rk)))}>表示中の未入力をすべて選ぶ</button>
        {n > 0 && <button type="button" onClick={() => setSel(new Set())}>選択を外す</button>}
        <button type="button" className="primary" disabled={!n || bulkBusy} onClick={() => void bulkNone(kind, L)}>{bulkBusy ? "保存中…" : `選んだ ${n}件を「請求なし」にする`}</button>
      </div>
    );
  };
  /** 店舗名のマス：未入力の行にはチェックボックスを付ける */
  const StoreCell = ({ r, pend }: { r: AccRow | CreditRow; pend: boolean }) => (
    <td>{pend ? <label className="bulk-ck"><input type="checkbox" checked={sel.has(rk(r))} onChange={() => toggleSel(rk(r))} aria-label={`${r.storeName}・${r.name}を選ぶ`} />{r.storeName}</label> : r.storeName}</td>
  );

  async function addVendor(confirm = false) {
    if (busy) return;
    setBusy(true); setErrs({}); setMsg(null);
    try {
      const res = await fetch("/api/admin/accounting/vendor", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, month, confirm }) });
      if (res.status === 401) { setPhase("login"); return; }
      const j = (await res.json().catch(() => ({}))) as { error?: string; errors?: Record<string, string>; names?: string[] };
      if (j.error === "similar") { setSimilarNames(j.names ?? []); return; }
      if (!res.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg({ t: ERR[j.error ?? ""] ?? "登録できませんでした。", bad: true }); return; }
      const sn = stores.find((s) => s.id === form.store)?.name ?? "";
      setMsg({ t: `${sn}の${ACC_CATS.find((c) => c.key === form.cat)?.name}に「${form.name.trim()}」を登録しました。日計表の「月次の経費（月額）」にも表示されます。` });
      setSimilarNames(null);
      setForm({ ...form, name: "", amount: "" });
      setVOpen(false);
      await load();
    } finally { setBusy(false); }
  }

  /** 取引先名を押すと、その月の入力と確認のダイアログを開く */
  const Open = ({ r }: { r: { store: string; storeName: string; cat: string; vid: number; name: string } }) => (
    <button type="button" className="acc-open" title="日計表の日ごとの金額を見ながら、入力と確認ができます" onClick={() => setCell({ store: r.store, storeName: r.storeName, cat: r.cat, vid: r.vid, name: r.name, month })}>{r.name}</button>
  );
  const openV = () => { setVOpen(true); setErrs({}); setSimilarNames(null); setMsg(null); setForm((f) => ({ ...f, store: f.store || fStore, cat: f.cat || fCat })); };
  const closeV = () => {
    if (busy) return;
    if ((form.name || form.amount) && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return;
    setVOpen(false); setForm({ ...form, name: "", amount: "" }); setErrs({}); setSimilarNames(null); setMsg(null);
  };
  const view = useMemo(() => {
    const qq = q.trim().normalize("NFKC").toLowerCase();
    return rows.filter((r) => (!fStore || r.store === fStore) && (!fCat || r.cat === fCat) && (!onlyEmpty || pendingMonthly(r))
      && (!qq || r.name.normalize("NFKC").toLowerCase().includes(qq)));
  }, [rows, fStore, fCat, q, onlyEmpty]);
  const total = view.reduce((s, r) => s + (r.amount ?? 0), 0);
  const empty = view.filter(pendingMonthly).length;
  const byStore = useMemo(() => stores.map((s) => {
    const L = view.filter((r) => r.store === s.id);
    return { ...s, n: L.length, sum: L.reduce((a, r) => a + (r.amount ?? 0), 0), cats: ACC_CATS.map((c) => L.filter((r) => r.cat === c.key).reduce((a, r) => a + (r.amount ?? 0), 0)) };
  }).filter((s) => s.n > 0), [stores, view]);
  const [y, mo] = month.split("-");
  const cview = useMemo(() => {
    const qq = cq.trim().normalize("NFKC").toLowerCase();
    return credit.filter((r) => (!cStore || r.store === cStore) && (!cCat || r.cat === cCat)
      && (!qq || r.name.normalize("NFKC").toLowerCase().includes(qq))
      && (cOnly === "" || (cOnly === "empty" ? pendingCredit(r) : cOnly === "ok" ? creditState(r) === "一致" : creditState(r) === "差異あり")));
  }, [credit, cStore, cCat, cq, cOnly]);
  const cDaily = cview.reduce((a, r) => a + r.daily, 0);
  const cInv = cview.filter((r) => !pendingCredit(r)).reduce((a, r) => a + (r.invoice ?? 0), 0); // 請求なしは0円
  const cDailyIn = cview.filter((r) => !pendingCredit(r)).reduce((a, r) => a + r.daily, 0); // 請求書が入力済みの取引先の、日計表の合計
  const cDiffN = cview.filter((r) => creditState(r) === "差異あり").length, cEmpty = cview.filter(pendingCredit).length;
  // 現金経費の照合：日計表の合計と、経理が算出した金額
  const kview = useMemo(() => {
    const qq = kq.trim().normalize("NFKC").toLowerCase();
    return cash.filter((r) => (!kStore || r.store === kStore) && (!kCat || r.cat === kCat)
      && (!qq || r.name.normalize("NFKC").toLowerCase().includes(qq))
      && (kOnly === "" || (kOnly === "empty" ? pendingCash(r) : kOnly === "ok" ? cashState(r) === "一致" : cashState(r) === "差異あり")));
  }, [cash, kStore, kCat, kq, kOnly]);
  const kDaily = kview.reduce((a, r) => a + r.daily, 0), kAcc = kview.reduce((a, r) => a + (r.acc ?? 0), 0);
  const kDailyIn = kview.filter((r) => r.acc !== null).reduce((a, r) => a + r.daily, 0);
  const kDiffN = kview.filter((r) => cashState(r) === "差異あり").length, kEmpty = kview.filter(pendingCash).length, kOk = kview.filter((r) => cashState(r) === "一致").length;
  const kTarget = kview.filter((r) => cashState(r) !== "支払いなし").length;

  const head = <div className="top"><h1>経理管理</h1><div className="topbtns">
    <a className={"btnlink" + (pendingN ? " pend" : "")} href={`/admin/accounting/pending?month=${month}`}>未入力一覧{phase === "ready" ? `（${pendingN}件）` : ""}</a>
    <a className="btnlink" href="/admin/accounting/annual">入力確認（年間）</a>
    <a className="btnlink" href="/admin/accounting/trend">取引先別推移</a>
    <a className="btnlink" href={`/admin/accounting/remit?month=${month}`}>送金一覧</a>
    <a className="btnlink" href="/">← 本部（全体管理）へ</a></div></div>;
  if (phase === "loading") return <main>{head}<Loading /></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>経理管理</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  return (
    <main className="wide acc">
      {head}
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "monthly"} className={tab === "monthly" ? "on" : ""} onClick={() => { setTab("monthly"); setMsg(null); }}>月次の経費（固定費など）</button>
        <button role="tab" aria-selected={tab === "credit"} className={tab === "credit" ? "on" : ""} onClick={() => { setTab("credit"); setMsg(null); }}>掛け払いの照合（請求書）</button>
        <button role="tab" aria-selected={tab === "cash"} className={tab === "cash" ? "on" : ""} onClick={() => { setTab("cash"); setMsg(null); }}>現金経費の照合</button>
      </div>
      {tab === "cash" ? <>
      <section>
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={kStore} onChange={(e) => setKStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">分類<select value={kCat} onChange={(e) => setKCat(e.target.value)}><option value="">すべての分類</option>{CASH_CATS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
          <label className="inline">支払先<input type="text" value={kq} onChange={(e) => setKq(e.target.value)} placeholder="名前で絞り込み" /></label>
          <label className="inline">表示<select value={kOnly} onChange={(e) => setKOnly(e.target.value as "" | "diff" | "empty" | "ok")}><option value="">すべて</option><option value="diff">差異ありだけ</option><option value="empty">経理の金額が未入力だけ</option><option value="ok">一致（✓）だけ</option></select></label>
          <button onClick={() => load()}>最新の状態に更新</button>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="sl">日計表の合計（{y}年{+mo}月）</div><div className="sv">{yen(kDaily)}円</div><div className="ss">表示中 {kview.length}件</div></div>
          <div className="kpi"><div className="sl">経理が算出した金額の合計</div><div className="sv">{yen(kAcc)}円</div><div className="ss">入力済み {kTarget - kEmpty}件 ／ 未入力 {kEmpty}件</div></div>
          <div className="kpi"><div className="sl">照合の結果</div><div className="sv"><span className="ok">✓ {kOk}件</span> 一致</div><div className="ss">差異あり {kDiffN}件・未入力 {kEmpty}件（差異の合計 {kAcc - kDailyIn > 0 ? "+" : kAcc - kDailyIn < 0 ? "−" : ""}{yen(Math.abs(kAcc - kDailyIn))}円）</div></div>
        </div>
        {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
        {kview.length === 0 ? <p className="sub">{cash.length ? "条件に合う支払先はありません。" : `${y}年${+mo}月の現金経費の支払先は、まだどの店舗の日計表にもありません。`}</p> : (
          <div className="wrap">
            <table className="atable ctable">
              <colgroup><col className="c-store" /><col className="c-cat" /><col /><col className="c-num" /><col className="c-amt" /><col className="c-num" /><col className="c-st" /></colgroup>
              <thead><tr><th>店舗名</th><th>分類</th><th className="acc-vn">支払先</th><th>日計表の合計</th><th>経理が算出した金額（円）</th><th>差異</th><th>照合</th></tr></thead>
              <tbody>{kview.map((r) => { const st = cashState(r); return (
                <tr key={rk(r)} className={st === "差異あり" ? "diff" : st === "未入力" ? "empty" : st === "一致" ? "match" : ""}>
                  <td>{r.storeName}</td><td>{r.catName}</td>
                  <td className="acc-vn"><Open r={r} /></td>
                  <td className="num">{yen(r.daily)}円<div className="pk">{r.days}日分</div></td>
                  <td><AmountInput noNone label="経理が算出した金額（円）" value={r.acc} none={false} state={saveState("cash", r)} onSave={(v) => save("cash", r, v)} onNone={() => {}} /></td>
                  <td className="num"><Diff v={cashDiff(r)} /></td>
                  <td><Check st={st} /></td>
                </tr>
              ); })}</tbody>
              <tfoot><tr><td colSpan={3}>合計</td><td className="num">{yen(kDaily)}円</td><td className="num">{yen(kAcc)}円</td><td className="num"><Diff v={kAcc - kDailyIn} /></td><td /></tr></tfoot>
            </table>
          </div>
        )}
        <Note>日計表の合計は、各店舗の日計表に日々入力された、その支払先の現金の支払いの月合計です。経理が領収書などから算出した金額を入力すると（Enter で保存して次の行へ移ります）、差異（経理の金額 − 日計表）を出し、<b>一致していれば自動で ✓ が付きます</b>。差異がある場合は、店舗の日計表の入力漏れ・入力ミスか、領収書を確認してください。日計表に支払いがなく、経理の金額も入れていない支払先は「支払いなし」で、照合の対象外です。経理の金額を入れても、日計表の金額や計算は変わりません。</Note>
      </section>
      </> : tab === "credit" ? <>
      <section>
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={cStore} onChange={(e) => setCStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">分類<select value={cCat} onChange={(e) => setCCat(e.target.value)}><option value="">すべての分類</option>{CREDIT_CATS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
          <label className="inline">取引先<input type="text" value={cq} onChange={(e) => setCq(e.target.value)} placeholder="名前で絞り込み" /></label>
          <label className="inline">表示<select value={cOnly} onChange={(e) => setCOnly(e.target.value as "" | "diff" | "empty" | "ok")}><option value="">すべて</option><option value="diff">差異ありだけ</option><option value="empty">請求書が未入力だけ</option><option value="ok">一致（✓）だけ</option></select></label>
          <button onClick={() => load()}>最新の状態に更新</button>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="sl">日計表の合計（{y}年{+mo}月）</div><div className="sv">{yen(cDaily)}円</div><div className="ss">表示中 {cview.length}件</div></div>
          <div className="kpi"><div className="sl">請求書の合計</div><div className="sv">{yen(cInv)}円</div><div className="ss">入力済み {cview.length - cEmpty}件 ／ 未入力 {cEmpty}件</div></div>
          <div className="kpi"><div className="sl">差異（請求書 − 日計表）</div><div className={"sv " + (cInv - cDailyIn === 0 ? "ok" : "ng")}>{cInv - cDailyIn > 0 ? "+" : cInv - cDailyIn < 0 ? "−" : ""}{yen(Math.abs(cInv - cDailyIn))}円</div><div className="ss">差異がある取引先 {cDiffN}件（請求書が入力済みのものだけで比べます）</div></div>
        </div>
        {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
        <BulkBar kind="invoice" L={cview} />
        {cview.length === 0 ? <p className="sub">{credit.length ? "条件に合う取引先はありません。" : `${y}年${+mo}月の掛け払いの取引先は、まだどの店舗の日計表にもありません。`}</p> : (
          <div className="wrap">
            <table className="atable ctable">
              <colgroup><col className="c-store" /><col className="c-cat" /><col /><col className="c-num" /><col className="c-amt" /><col className="c-num" /><col className="c-st" /></colgroup>
              <thead><tr><th>店舗名</th><th>分類</th><th className="acc-vn">取引先</th><th>日計表の合計</th><th>請求書の金額（円）</th><th>差異</th><th>照合</th></tr></thead>
              <tbody>{cview.map((r) => { const st = STATE(r); return (
                <tr key={rk(r)} className={st === "差異あり" ? "diff" : st === "未入力" ? "empty" : st === "一致" ? "match" : ""}>
                  <StoreCell r={r} pend={pendingCredit(r)} /><td>{r.catName}</td>
                  <td className="acc-vn"><Open r={r} />{r.pm && <div className="pk">{r.pm}</div>}</td>
                  <td className="num">{yen(r.daily)}円<div className="pk">{r.days}日分</div></td>
                  <td><AmountInput label="請求書の金額（円）" value={r.invoice} none={r.none} state={saveState("invoice", r)} onSave={(v) => save("invoice", r, v)} onNone={(on) => save("invoice", r, on ? null : "", on)} /></td>
                  <td className="num"><Diff v={creditDiff(r)} /></td>
                  <td><Check st={st} /></td>
                </tr>
              ); })}</tbody>
              <tfoot><tr><td colSpan={3}>合計</td><td className="num">{yen(cDaily)}円</td><td className="num">{yen(cInv)}円</td><td className="num"><Diff v={cInv - cDailyIn} /></td><td /></tr></tfoot>
            </table>
          </div>
        )}
        <Note>日計表の合計は、各店舗の日計表に日々入力された、その取引先の金額の月合計です（日計表に入力した金額のまま）。請求書の金額を入力すると（Enter で保存して次の行へ移ります）、差異（請求書 − 日計表）を出し、<b>一致していれば自動で ✓ が付きます</b>。請求書が来ない月は「請求なし」を押してください（請求書0円として比べるため、日計表に金額があれば差異になります）。差異がある場合は、店舗の日計表の入力漏れ・入力ミスか、請求書の内容を確認してください。請求書の金額を入れても、日計表の金額や計算は変わりません。</Note>
      </section>
      </> : <>
      <section>
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={fStore} onChange={(e) => setFStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">分類<select value={fCat} onChange={(e) => setFCat(e.target.value)}><option value="">すべての分類</option>{ACC_CATS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
          <label className="inline">取引先<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で絞り込み" /></label>
          <label className="inline"><input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} /> 未入力だけ（請求なしを除く）</label>
          <button onClick={() => load()}>最新の状態に更新</button>
          <button className="primary acc-addbtn" onClick={openV}>＋ 取引先を登録</button>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="sl">{y}年{+mo}月の請求金額の合計</div><div className="sv">{yen(total)}円</div><div className="ss">表示中 {view.length}件</div></div>
          <div className="kpi"><div className="sl">金額が未入力の取引先</div><div className={"sv " + (empty ? "ng" : "ok")}>{empty}件</div><div className="ss">{empty ? "「未入力だけ」で絞り込めます" : "すべて入力済みです"}</div></div>
        </div>
        {msg && !vOpen && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
        <BulkBar kind="amount" L={view} />
        {view.length === 0 ? <p className="sub">{rows.length ? "条件に合う取引先はありません。" : `${y}年${+mo}月の月次経費の取引先は、まだどの店舗にもありません。「＋ 取引先を登録」から登録できます。`}</p> : (
          <div className="wrap">
            <table className="atable">
              <colgroup><col className="c-store" /><col className="c-cat" /><col /><col className="c-pm" /><col className="c-amt" /></colgroup>
              <thead><tr><th>店舗名</th><th>分類</th><th className="acc-vn">取引先</th><th>支払い方法</th><th>請求金額（円）</th></tr></thead>
              <tbody>{view.map((r) => (
                <tr key={rk(r)} className={pendingMonthly(r) ? "empty" : ""}>
                  <StoreCell r={r} pend={pendingMonthly(r)} /><td>{r.catName}</td><td className="acc-vn"><Open r={r} /></td><td>{r.pm || "–"}</td>
                  <td><AmountInput value={r.amount} none={r.none} state={saveState("amount", r)} onSave={(v) => save("amount", r, v)} onNone={(on) => save("amount", r, on ? null : "", on)} /></td>
                </tr>
              ))}</tbody>
              <tfoot><tr><td colSpan={4}>合計</td><td className="num">{yen(total)}円</td></tr></tfoot>
            </table>
          </div>
        )}
        <Note>取引先名を押すと、日計表の日ごとの金額を見ながら入力・確認できるダイアログが開きます（◀ ▶ で前後の月にも移れます）。請求がない月は「請求なし」を押すと、0円として入力済みになります（もう一度押すと取り消し）。金額は、欄を離れるか Enter を押すと保存され（Enter で次の行の入力欄へ移ります。Shift＋Enter で前の行）、各店舗の日計表の「月次の経費（月額）」に入ります（同じデータです）。空にすると未入力に戻ります。日計表を開いている人の画面には、1分ほどで反映されます。</Note>
      </section>

      {byStore.length > 0 && (
        <section>
          <h2>店舗別の合計（{y}年{+mo}月）</h2>
          <div className="wrap">
            <table className="atable acc-sum">
              <thead><tr><th>店舗名</th>{ACC_CATS.map((c) => <th key={c.key}>{c.name}</th>)}<th>合計</th></tr></thead>
              <tbody>{byStore.map((s) => <tr key={s.id}><td>{s.name}</td>{s.cats.map((v, i) => <td key={i} className="num">{yen(v)}円</td>)}<td className="num b">{yen(s.sum)}円</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      {vOpen && (
        <div className="emp-back" onClick={closeV}>
          <div className="emp-modal" role="dialog" aria-label="取引先を登録" onClick={(e) => e.stopPropagation()}>
            <h2>取引先を登録（{y}年{+mo}月）</h2>
            <div className="emp-form">
              <label>該当店舗<select value={form.store} onChange={(e) => { setForm({ ...form, store: e.target.value }); setSimilarNames(null); }}><option value="">選んでください</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{errs.store && <span className="ferr">{errs.store}</span>}</label>
              <label>分類<select value={form.cat} onChange={(e) => { setForm({ ...form, cat: e.target.value }); setSimilarNames(null); }}><option value="">選んでください</option>{ACC_CATS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select>{errs.cat && <span className="ferr">{errs.cat}</span>}</label>
              <label>取引先名<input type="text" maxLength={40} autoFocus value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setSimilarNames(null); }} />{errs.name && <span className="ferr">{errs.name}</span>}</label>
              {(!form.cat || needsPm(form.cat)) && <label>支払い方法<select value={form.pm} onChange={(e) => setForm({ ...form, pm: e.target.value })}><option value="">選んでください</option>{PAY.map((p) => <option key={p}>{p}</option>)}</select>{errs.pm && <span className="ferr">{errs.pm}</span>}</label>}
              <label>請求金額（任意・円）<input type="text" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="あとで入力できます" />{errs.amount && <span className="ferr">{errs.amount}</span>}</label>
            </div>
            <SimilarWarn what="取引先（この店舗・この月）" names={similarNames} act="登録" onGo={() => void addVendor(true)} onCancel={() => setSimilarNames(null)} />
            {msg?.bad && <div className="warn">{msg.t}</div>}
            <div className="tools"><button onClick={closeV} disabled={busy}>キャンセル</button><button className="primary" disabled={busy || !!similarNames} onClick={() => addVendor(false)}>登録して日計表に反映</button></div>
            <Note>登録した取引先は、選んだ店舗の日計表の「月次の経費（月額）」の、選んだ分類に加わります（対象月：{y}年{+mo}月）。名前の変更・並べ替え・削除は、各店舗の日計表で行います。</Note>
          </div>
        </div>
      )}
      </>}
      {cell && <AccCellDialog target={cell} onClose={() => { setCell(null); void load(); }} onSaved={() => {}} onUnauthorized={() => { setCell(null); setPhase("login"); }} />}
    </main>
  );
}
