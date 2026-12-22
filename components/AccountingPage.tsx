"use client";
import SimilarWarn from "./SimilarWarn";
import AccCellDialog, { CellTarget } from "./AccCellDialog";
import { useEffect, useMemo, useState } from "react";
import { type AccRow, type CashRow, type CreditRow, ACC_CATS, PAY, cashDiff, cashState, creditDiff, needsPm, pendingCash, pendingCredit, pendingMonthly } from "@/lib/accounting";
import { AmountInput, Diff, ERR, rk, thisMonth, useAccounting, yen } from "./AccParts";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import { addPendingVendor, useVendorNames } from "@/lib/useVendorNames";
import { VendorNameHint, VendorNearWarn, inVendorList, nearVendors } from "./VendorNameField";

type Kind = "monthly" | "credit" | "cash";
const KIND_LABEL: Record<Kind, string> = { monthly: "月次の経費", credit: "掛け払い", cash: "現金経費" };
type Item = { kind: Kind; r: AccRow | CreditRow | CashRow };
/** 経理の入力が済んでいないか：月次の経費・掛け払いは金額も「請求なし」もないもの、現金経費は経理の金額がないもの（日計表で支払いのない支払先は対象外） */
const pending = (x: Item) => (x.kind === "monthly" ? pendingMonthly(x.r as AccRow) : x.kind === "credit" ? pendingCredit(x.r as CreditRow) : pendingCash(x.r as CashRow));
/** 入力の対象か（現金経費で日計表に支払いがないものは対象外） */
const target = (x: Item) => x.kind !== "cash" || cashState(x.r as CashRow) !== "支払いなし";
const ik = (x: Item) => x.kind + "|" + rk(x.r);

/**
 * 経理管理画面（本部のみ）：月次の経費・掛け払い・現金経費の金額を、1つの一覧でまとめて入力する。
 * 入力が済んだ行（金額を入れた・「請求なし」にした）は一覧から消え、未入力の行がなくなるまで残る（差異があっても、金額を入れたら消える）。
 * 「入力済みも表示」で、消えた行も出して直せる
 */
export default function AccountingPage({ initialMonth, initialKind, initialShow }: { initialMonth?: string; initialKind?: string; initialShow?: string }) {
  const [vNames, reloadVNames] = useVendorNames(); // 取引先名の候補（経理管理の取引先一覧）
  /** 一覧にない名前で登録しようとしたときの、一覧の近い名前（もう一度押すと、このまま登録）と、一覧にも登録するか */
  const [vNear, setVNear] = useState<string[] | null>(null);
  const [toList, setToList] = useState(true);
  const [month, setMonth] = useState(() => (initialMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(initialMonth) ? initialMonth : thisMonth()));
  const { phase, setPhase, stores, rows, credit, cash, msg, setMsg, load, save, saveState } = useAccounting(month);
  const [fStore, setFStore] = useState(""), [fKind, setFKind] = useState<"" | Kind>(() => (initialKind === "monthly" || initialKind === "credit" || initialKind === "cash" ? initialKind : "")), [q, setQ] = useState("");
  const [showDone, setShowDone] = useState(initialShow === "all");
  const [form, setForm] = useState({ store: "", cat: "", name: "", pm: "", amount: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [similarNames, setSimilarNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [vOpen, setVOpen] = useState(false); // 取引先の登録ダイアログ
  const [cell, setCell] = useState<CellTarget | null>(null); // 入力と確認のダイアログで開いている取引先
  const fCat = "";

  const all: Item[] = useMemo(() => [
    ...rows.map((r) => ({ kind: "monthly" as Kind, r })),
    ...credit.map((r) => ({ kind: "credit" as Kind, r })),
    ...cash.map((r) => ({ kind: "cash" as Kind, r })),
  ].filter(target), [rows, credit, cash]);
  const qq = q.trim().normalize("NFKC").toLowerCase();
  const inScope = all.filter((x) => (!fStore || x.r.store === fStore) && (!fKind || x.kind === fKind) && (!qq || x.r.name.normalize("NFKC").toLowerCase().includes(qq)));
  // 入力を済ませた行は、保存が終わるまで一覧に残す（Enter で次の行へ移る間に行がずれないように）。保存が終わったら消す
  const view = inScope.filter((x) => showDone || pending(x) || saveState(x.kind === "monthly" ? "amount" : x.kind === "credit" ? "invoice" : "cash", x.r) === "saving");
  const left = all.filter(pending).length, leftHere = inScope.filter(pending).length;
  const doneN = all.length - left;
  const kindLeft = (k: Kind) => all.filter((x) => x.kind === k && pending(x)).length;

  /* ----- まとめて「請求なし」：未入力の取引先を選んで、一度に請求なしにする（月次の経費・掛け払い） ----- */
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  useEffect(() => { setSel(new Set()); }, [month]);
  const toggleSel = (k: string) => setSel((x) => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const canNone = (x: Item) => x.kind !== "cash" && pending(x);
  async function bulkNone() {
    const targets = view.filter((x) => sel.has(ik(x)) && canNone(x));
    if (!targets.length || bulkBusy) return;
    if (!window.confirm(`選んだ ${targets.length}件 を「請求なし」（この月は請求がない）にします。よろしいですか？\n（あとで「入力済みも表示」から1件ずつ取り消せます）`)) return;
    setBulkBusy(true);
    try { for (const x of targets) await save(x.kind === "monthly" ? "amount" : "invoice", x.r, null, true); } finally { setBulkBusy(false); }
    setSel(new Set());
    setMsg({ t: `${targets.length}件を「請求なし」にしました。` });
  }
  const pendNone = view.filter(canNone), selN = pendNone.filter((x) => sel.has(ik(x))).length;

  async function addVendor(confirm = false) {
    if (busy) return;
    const nm = form.name.trim();
    // 取引先一覧にない名前で、一覧に近い名前があれば、先に知らせる（取引先一覧・日計表の登録と同じ）
    if (nm && !vNear && !inVendorList(nm, vNames)) { const near = nearVendors(nm, vNames); if (near.length) { setVNear(near); return; } }
    setBusy(true); setErrs({}); setMsg(null);
    try {
      const res = await fetch("/api/admin/accounting/vendor", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, month, confirm }) });
      if (res.status === 401) { setPhase("login"); return; }
      const j = (await res.json().catch(() => ({}))) as { error?: string; errors?: Record<string, string>; names?: string[] };
      if (j.error === "similar") { setSimilarNames(j.names ?? []); return; }
      if (!res.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg({ t: ERR[j.error ?? ""] ?? "登録できませんでした。", bad: true }); return; }
      const sn = stores.find((s) => s.id === form.store)?.name ?? "", cn = ACC_CATS.find((c) => c.key === form.cat)?.name ?? "";
      // 取引先一覧にない取引先は、一覧にも「情報の入力待ち」として登録する（あとで取引先一覧で詳細を入れる）
      const listed = !inVendorList(nm, vNames) && toList && vNames ? await addPendingVendor(nm, `${sn}・${y}年${+mo}月・${cn}（経理管理で登録）`) : false;
      if (listed) reloadVNames();
      setMsg({ t: `${sn}の${cn}に「${nm}」を登録しました。日計表の「月次の経費（月額）」にも表示されます。${listed ? "取引先一覧にも登録しました（取引先一覧で、担当者・支払い方法・振込先などを入れてください）。" : ""}` });
      setSimilarNames(null);
      setForm({ ...form, name: "", amount: "" }); setVNear(null);
      setVOpen(false);
      await load();
    } finally { setBusy(false); }
  }

  /** 取引先名を押すと、その月の入力と確認のダイアログを開く */
  const Open = ({ r }: { r: { store: string; storeName: string; cat: string; vid: number; name: string } }) => (
    <button type="button" className="acc-open" title="日計表の日ごとの金額を見ながら、入力と確認ができます" onClick={() => setCell({ store: r.store, storeName: r.storeName, cat: r.cat, vid: r.vid, name: r.name, month })}>{r.name}</button>
  );
  const openV = () => { setVOpen(true); setErrs({}); setSimilarNames(null); setMsg(null); setVNear(null); setToList(true); setForm((f) => ({ ...f, store: f.store || fStore, cat: f.cat || fCat })); };
  const closeV = () => {
    if (busy) return;
    if ((form.name || form.amount) && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return;
    setVOpen(false); setForm({ ...form, name: "", amount: "" }); setErrs({}); setSimilarNames(null); setMsg(null);
  };
  const [y, mo] = month.split("-");
  // 月次の経費の店舗別の合計（入力済みの金額）
  const byStore = useMemo(() => stores.map((s) => {
    const L = rows.filter((r) => r.store === s.id);
    return { ...s, n: L.length, sum: L.reduce((a, r) => a + (r.amount ?? 0), 0), cats: ACC_CATS.map((c) => L.filter((r) => r.cat === c.key).reduce((a, r) => a + (r.amount ?? 0), 0)) };
  }).filter((s) => s.n > 0), [stores, rows]);

  const head = <div className="top"><h1>経理管理</h1><div className="topbtns">
    <a className="btnlink" href="/admin/accounting/vendors">取引先一覧</a>
    <a className="btnlink" href="/admin/accounting/annual">入力確認（年間）</a>
    <a className="btnlink" href="/admin/accounting/trend">取引先別推移</a>
    <a className="btnlink" href={`/admin/accounting/remit?month=${month}`}>送金一覧</a>
    <a className="btnlink" href="/">← 本部（全体管理）へ</a></div></div>;
  if (phase === "loading") return <main>{head}<Loading /></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>経理管理</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  const pct = all.length ? Math.round((doneN / all.length) * 100) : 100;
  return (
    <main className="wide acc">
      {head}
      <section className="acc-one">
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={fStore} onChange={(e) => setFStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">区分<select value={fKind} onChange={(e) => setFKind(e.target.value as "" | Kind)}><option value="">すべて</option>{(["monthly", "credit", "cash"] as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}（未入力 {kindLeft(k)}）</option>)}</select></label>
          <label className="inline">取引先<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で絞り込み" /></label>
          <label className="inline"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> 入力済みも表示</label>
          <button onClick={() => load()}>最新の状態に更新</button>
          <button className="primary acc-addbtn" onClick={openV}>＋ 取引先を登録</button>
        </div>

        <div className={"acc-prog" + (left ? "" : " done")}>
          {left ? <>
            <div className="acc-prog-h"><b>{y}年{+mo}月：未入力 <span className="ng">{left}件</span></b><span>入力済み {doneN} ／ 全 {all.length}件（{pct}%）</span></div>
            <div className="tp-bar"><i style={{ width: `${pct}%` }} /></div>
            <div className="acc-prog-k">{(["monthly", "credit", "cash"] as Kind[]).map((k) => <span key={k}>{KIND_LABEL[k]} {kindLeft(k)}件</span>)}</div>
          </> : <div className="acc-prog-h"><b className="ok">✓ {y}年{+mo}月は、すべての取引先の入力が済みました（{all.length}件）</b></div>}
        </div>
        {msg && !vOpen && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}

        {pendNone.length > 0 && (
          <div className="bulkbar">
            <span>請求がない月は「請求なし」にできます：</span>
            <button type="button" onClick={() => setSel(new Set(pendNone.map(ik)))}>表示中の未入力（月次の経費・掛け払い）をすべて選ぶ</button>
            {selN > 0 && <button type="button" onClick={() => setSel(new Set())}>選択を外す</button>}
            <button type="button" className="primary" disabled={!selN || bulkBusy} onClick={() => void bulkNone()}>{bulkBusy ? "保存中…" : `選んだ ${selN}件を「請求なし」にする`}</button>
          </div>
        )}

        {view.length === 0 ? (
          left === 0 ? <div className="acc-clear">✓ 未入力の取引先はありません。{doneN > 0 && "「入力済みも表示」で、入力した内容を確かめたり直したりできます。"}</div>
            : <p className="sub">条件に合う未入力の取引先はありません（ほかの店舗・区分に {left - leftHere}件 残っています）。</p>
        ) : (
          <div className="wrap">
            <table className="atable ctable acc-all">
              <colgroup><col className="c-kind" /><col className="c-store" /><col className="c-cat" /><col /><col className="c-num" /><col className="c-amt" /><col className="c-num" /></colgroup>
              <thead><tr><th>区分</th><th>店舗名</th><th>分類</th><th className="acc-vn">取引先・支払先</th><th>日計表の合計</th><th>金額（円）</th><th>差異</th></tr></thead>
              <tbody>{view.map((x) => {
                const p = pending(x), r = x.r, key = ik(x);
                const daily = x.kind === "monthly" ? null : (r as CreditRow | CashRow).daily;
                const diff = x.kind === "credit" ? creditDiff(r as CreditRow) : x.kind === "cash" ? cashDiff(r as CashRow) : null;
                return (
                  <tr key={key} className={p ? "empty" : "match"}>
                    <td><span className={"acc-kind k-" + x.kind}>{KIND_LABEL[x.kind]}</span></td>
                    <td>{p && x.kind !== "cash" ? <label className="bulk-ck"><input type="checkbox" checked={sel.has(key)} onChange={() => toggleSel(key)} aria-label={`${r.storeName}・${r.name}を選ぶ`} />{r.storeName}</label> : r.storeName}</td>
                    <td>{r.catName}</td>
                    <td className="acc-vn"><Open r={r} />{"pm" in r && r.pm && <div className="pk">{r.pm}</div>}</td>
                    <td className="num">{daily === null ? <span className="mute">–</span> : <>{yen(daily)}円<div className="pk">{(r as CreditRow).days}日分</div></>}</td>
                    <td>{x.kind === "monthly"
                      ? <AmountInput value={(r as AccRow).amount} none={(r as AccRow).none} state={saveState("amount", r)} onSave={(v) => save("amount", r, v)} onNone={(on) => save("amount", r, on ? null : "", on)} />
                      : x.kind === "credit"
                        ? <AmountInput label="請求書の金額（円）" value={(r as CreditRow).invoice} none={(r as CreditRow).none} state={saveState("invoice", r)} onSave={(v) => save("invoice", r, v)} onNone={(on) => save("invoice", r, on ? null : "", on)} />
                        : <AmountInput noNone label="経理が算出した金額（円）" value={(r as CashRow).acc} none={false} state={saveState("cash", r)} onSave={(v) => save("cash", r, v)} onNone={() => {}} />}</td>
                    <td className="num"><Diff v={diff} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
        <Note>月次の経費（固定費・光熱費・広告費・店舗衛生管理費）は請求金額、掛け払いは請求書の金額、現金経費は領収書などから経理が算出した金額を入力します（Enter で保存して次の行へ移ります）。入力した行（請求がない月は「請求なし」）は一覧から消え、未入力の行がなくなるまで残ります。日計表の合計との差異があっても、金額を入れた時点で入力済みになります（差異は「入力済みも表示」や「入力確認（年間）」で確かめられます）。取引先名を押すと、日計表の日ごとの金額を見ながら入力・確認できます。現金経費で日計表に支払いがない支払先は対象外です。</Note>
      </section>

      {byStore.length > 0 && (
        <section>
          <h2>月次の経費の店舗別の合計（{y}年{+mo}月）</h2>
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
              <label>取引先名（取引先一覧から選ぶ・入力も可）<input type="text" maxLength={40} autoFocus list="acc-vnames" value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setSimilarNames(null); setVNear(null); }} />{errs.name && <span className="ferr">{errs.name}</span>}
                <VendorNameHint name={form.name} names={vNames} listId="acc-vnames" act="登録" onPick={(n) => { setForm({ ...form, name: n }); setVNear(null); setSimilarNames(null); }} />
                {form.name.trim() && vNames && !inVendorList(form.name, vNames) && <span className="vreg-to"><input type="checkbox" checked={toList} onChange={(e) => setToList(e.target.checked)} />取引先一覧にも登録する（詳細はあとで取引先一覧で入力）</span>}</label>
              {(!form.cat || needsPm(form.cat)) && <label>支払い方法<select value={form.pm} onChange={(e) => setForm({ ...form, pm: e.target.value })}><option value="">選んでください</option>{PAY.map((p) => <option key={p}>{p}</option>)}</select>{errs.pm && <span className="ferr">{errs.pm}</span>}</label>}
              <label>請求金額（任意・円）<input type="text" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="あとで入力できます" />{errs.amount && <span className="ferr">{errs.amount}</span>}</label>
            </div>
            <VendorNearWarn near={vNear} act="登録して日計表に反映" onPick={(n) => { setForm({ ...form, name: n }); setVNear(null); setSimilarNames(null); }} />
            <SimilarWarn what="取引先（この店舗・この月）" names={similarNames} act="登録" onGo={() => void addVendor(true)} onCancel={() => setSimilarNames(null)} />
            {msg?.bad && <div className="warn">{msg.t}</div>}
            <div className="tools"><button onClick={closeV} disabled={busy}>キャンセル</button><button className="primary" disabled={busy || !!similarNames} onClick={() => addVendor(false)}>登録して日計表に反映</button></div>
            <Note>登録した取引先は、選んだ店舗の日計表の「月次の経費（月額）」の、選んだ分類に加わります（対象月：{y}年{+mo}月）。名前の変更・並べ替え・削除は、各店舗の日計表で行います。</Note>
          </div>
        </div>
      )}
      {cell && <AccCellDialog target={cell} onClose={() => { setCell(null); void load(); }} onSaved={() => {}} onUnauthorized={() => { setCell(null); setPhase("login"); }} />}
    </main>
  );
}
