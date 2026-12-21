"use client";
import { useMemo, useState } from "react";
import { AccRow, CreditRow, MONTH_RE, pendingCredit, pendingMonthly } from "@/lib/accounting";
import { AmountInput, rk, thisMonth, useAccounting, yen } from "./AccParts";
import Loading from "./ui/Loading";
import Note from "./ui/Note";

type Item = { kind: "amount"; r: AccRow } | { kind: "invoice"; r: CreditRow };
const KIND = { amount: "月次の経費", invoice: "掛け払い" } as const;

/**
 * 経理管理の未入力一覧（本部のみ）：月次の経費の請求金額・掛け払いの請求書の金額のどちらも、
 * 金額も「請求なし」も入っていない取引先を、店舗ごとに並べる。その場で入力でき、入力したものは「入力済み」になる
 */
export default function AccountingPendingPage({ initialMonth }: { initialMonth?: string }) {
  const [month, setMonth] = useState(initialMonth && MONTH_RE.test(initialMonth) ? initialMonth : thisMonth);
  const { phase, stores, rows, credit, msg, load, save, saveState } = useAccounting(month);
  const [fStore, setFStore] = useState(""), [fKind, setFKind] = useState<"" | "amount" | "invoice">("");

  // 未入力のもの ＋ この画面で入力したばかりのもの（入力済みとして残し、確認できるようにする）
  const items = useMemo(() => {
    const L: Item[] = [
      ...rows.filter((r) => pendingMonthly(r) || saveState("amount", r)).map((r) => ({ kind: "amount" as const, r })),
      ...credit.filter((r) => pendingCredit(r) || saveState("invoice", r)).map((r) => ({ kind: "invoice" as const, r })),
    ];
    return L.filter((x) => (!fStore || x.r.store === fStore) && (!fKind || x.kind === fKind));
  }, [rows, credit, fStore, fKind, saveState]);
  const isPending = (x: Item) => (x.kind === "amount" ? pendingMonthly(x.r) : pendingCredit(x.r));
  const total = rows.length + credit.length;
  const pend = rows.filter(pendingMonthly).length + credit.filter(pendingCredit).length;
  const perStore = stores.map((s) => {
    const m = rows.filter((r) => r.store === s.id), c = credit.filter((r) => r.store === s.id);
    return { ...s, mAll: m.length, mPend: m.filter(pendingMonthly).length, cAll: c.length, cPend: c.filter(pendingCredit).length };
  }).filter((s) => s.mAll + s.cAll > 0);
  const [y, mo] = month.split("-");

  const head = (
    <div className="top"><h1>経理管理　未入力一覧</h1>
      <div className="topbtns"><a className="btnlink" href="/admin/accounting">← 経理管理へ</a><a className="btnlink" href="/">本部（全体管理）へ</a></div>
    </div>
  );
  if (phase === "loading") return <main>{head}<Loading /></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>経理管理　未入力一覧</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  const groups = stores.map((s) => ({ s, L: items.filter((x) => x.r.store === s.id) })).filter((g) => g.L.length);
  return (
    <main className="wide acc">
      {head}
      <section>
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={fStore} onChange={(e) => setFStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">区分<select value={fKind} onChange={(e) => setFKind(e.target.value as "" | "amount" | "invoice")}><option value="">すべて</option><option value="amount">月次の経費</option><option value="invoice">掛け払い（請求書）</option></select></label>
          <button onClick={() => load()}>最新の状態に更新</button>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="sl">{y}年{+mo}月の未入力</div><div className={"sv " + (pend ? "ng" : "ok")}>{pend}件</div>
            <div className="ss">月次の経費 {rows.filter(pendingMonthly).length}件 ／ 掛け払い {credit.filter(pendingCredit).length}件</div></div>
          <div className="kpi"><div className="sl">入力の進み具合</div><div className="sv">{total ? Math.floor(((total - pend) / total) * 100) : 100}%</div>
            <div className="ss">入力済み {total - pend}件 ／ 全 {total}件（「請求なし」を含む）</div></div>
        </div>
        {perStore.length > 0 && (
          <div className="wrap">
            <table className="atable ptable">
              <thead><tr><th>店舗名</th><th>月次の経費（未入力／全体）</th><th>掛け払い（未入力／全体）</th><th>状況</th></tr></thead>
              <tbody>{perStore.map((s) => { const n = s.mPend + s.cPend; return (
                <tr key={s.id} className={n ? "empty" : ""}>
                  <td>{s.name}</td><td className="num">{s.mPend}／{s.mAll}件</td><td className="num">{s.cPend}／{s.cAll}件</td>
                  <td>{n ? <span className="tag ng">未入力 {n}件</span> : <span className="tag ok">すべて入力済み</span>}</td>
                </tr>
              ); })}</tbody>
            </table>
          </div>
        )}
        {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
      </section>

      {groups.length === 0 ? (
        <section><p className="sub">{total ? `${y}年${+mo}月は、${fStore || fKind ? "この条件では" : ""}すべて入力済みです。` : `${y}年${+mo}月は、月次の経費・掛け払いの取引先がまだありません。`}</p></section>
      ) : groups.map(({ s, L }) => (
        <section key={s.id}>
          <h2>{s.name}（未入力 {L.filter(isPending).length}件）</h2>
          <div className="wrap">
            <table className="atable ptable">
              <colgroup><col className="c-cat" /><col className="c-cat" /><col /><col className="c-num" /><col className="c-amt" /><col className="c-st" /></colgroup>
              <thead><tr><th>区分</th><th>分類</th><th className="acc-vn">取引先</th><th>日計表の合計</th><th>金額（円）</th><th>状態</th></tr></thead>
              <tbody>{L.map((x) => { const p = isPending(x); return (
                <tr key={x.kind + rk(x.r)} className={p ? "empty" : "done"}>
                  <td>{KIND[x.kind]}</td><td>{x.r.catName}</td>
                  <td className="acc-vn">{x.r.name}{x.r.pm && <div className="pk">{x.r.pm}</div>}</td>
                  <td className="num">{x.kind === "invoice" ? <>{yen(x.r.daily)}円<div className="pk">{x.r.days}日分</div></> : <span className="mute">–</span>}</td>
                  <td>{x.kind === "amount"
                    ? <AmountInput value={x.r.amount} none={x.r.none} state={saveState("amount", x.r)} onSave={(v) => save("amount", x.r, v)} onNone={(on) => save("amount", x.r, on ? null : "", on)} />
                    : <AmountInput label="請求書の金額（円）" value={x.r.invoice} none={x.r.none} state={saveState("invoice", x.r)} onSave={(v) => save("invoice", x.r, v)} onNone={(on) => save("invoice", x.r, on ? null : "", on)} />}</td>
                  <td>{p ? <span className="tag ng">未入力</span> : <span className="tag ok">{x.r.none ? "請求なし" : "入力済み"}</span>}</td>
                </tr>
              ); })}</tbody>
            </table>
          </div>
        </section>
      ))}
      <section>
        <Note>この一覧には、金額も「請求なし」も入っていない取引先を、店舗ごとに出しています。その場で金額を入れるか「請求なし」を押すと「入力済み」になり、「最新の状態に更新」を押すと一覧から消えます。月次の経費の金額は日計表の月額に入り、掛け払いの金額は請求書の金額として差異の確認に使います（経理管理の「掛け払いの照合」タブ）。</Note>
      </section>
    </main>
  );
}
