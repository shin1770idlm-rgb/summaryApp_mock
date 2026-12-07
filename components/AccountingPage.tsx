"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ACC_CATS, AccRow, CREDIT_CATS, CreditRow, PAY, creditDiff, needsPm, parseAmount } from "@/lib/accounting";

type Phase = "loading" | "login" | "ready" | "error";
type Store = { id: string; name: string };
type Save = "saving" | "saved" | "error";
const thisMonth = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; };
const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
const rk = (r: Pick<AccRow, "store" | "cat" | "vid">) => `${r.store}|${r.cat}|${r.vid}`;
const ERR: Record<string, string> = {
  bad_amount: "金額は0以上の整数（円）で入力してください。", no_vendor: "この取引先は、日計表で削除されています。一覧を更新してください。",
  busy: "日計表の保存と重なりました。もう一度入力してください。", not_found: "店舗が見つかりません。",
};

/** 請求金額の入力欄：入力中は文字のまま持ち、欄を離れたとき（Enter）に保存する */
function AmountInput({ value, onSave, state }: { value: number | null; onSave: (v: string) => void; state?: Save }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null ? "" : yen(value));
  const commit = () => {
    if (draft === null) return;
    const cur = value === null ? "" : String(value), next = draft.normalize("NFKC").replace(/[,\s円¥]/g, "");
    setDraft(null);
    if (next !== cur) onSave(draft);
  };
  return (
    <span className="amt">
      <input type="text" inputMode="numeric" value={shown} placeholder="未入力" aria-label="請求金額（円）"
        onFocus={() => setDraft(value === null ? "" : String(value))} onChange={(e) => setDraft(e.target.value)}
        onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setDraft(null); (e.target as HTMLInputElement).blur(); } }} />
      <span className={"st st-" + (state ?? "")}>{state === "saving" ? "保存中…" : state === "saved" ? "保存済み" : state === "error" ? "失敗" : ""}</span>
    </span>
  );
}

/** 差異の表示（請求書 − 日計表）。0 は一致、プラスは請求書のほうが多い */
function Diff({ v }: { v: number | null }) {
  if (v === null) return <span className="mute">–</span>;
  if (v === 0) return <span className="ok">0円</span>;
  return <span className="ng b">{v > 0 ? "+" : "−"}{yen(Math.abs(v))}円</span>;
}
const STATE = (r: CreditRow) => { const d = creditDiff(r); return d === null ? "未入力" : d === 0 ? "一致" : "差異あり"; };

/** 経理管理画面（本部のみ）：月次経費の請求金額の入力と取引先の登録、掛け払いの取引先の請求書の照合 */
export default function AccountingPage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [month, setMonth] = useState(thisMonth);
  const [stores, setStores] = useState<Store[]>([]);
  const [rows, setRows] = useState<AccRow[]>([]);
  const [fStore, setFStore] = useState(""), [fCat, setFCat] = useState(""), [q, setQ] = useState(""), [onlyEmpty, setOnlyEmpty] = useState(false);
  const [saves, setSaves] = useState<Record<string, Save>>({});
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [form, setForm] = useState({ store: "", cat: "", name: "", pm: "", amount: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [similarNames, setSimilarNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"monthly" | "credit">("monthly");
  const [credit, setCredit] = useState<CreditRow[]>([]);
  const [cStore, setCStore] = useState(""), [cCat, setCCat] = useState(""), [cq, setCq] = useState(""), [cOnly, setCOnly] = useState<"" | "diff" | "empty">("");

  const load = useCallback(async (mo: string) => {
    try {
      const r = await fetch(`/api/admin/accounting?month=${mo}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { stores: Store[]; rows: AccRow[]; credit?: CreditRow[] };
      setStores(j.stores); setRows(j.rows); setCredit(j.credit ?? []); setSaves({}); setPhase("ready");
    } catch { setPhase("error"); }
  }, []);
  useEffect(() => { void load(month); }, [load, month]);

  async function saveAmount(r: AccRow, raw: string) {
    const amount = parseAmount(raw);
    if (Number.isNaN(amount)) { setMsg({ t: ERR.bad_amount, bad: true }); return; }
    const k = rk(r);
    setSaves((s) => ({ ...s, [k]: "saving" })); setMsg(null);
    const res = await fetch("/api/admin/accounting/amount", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ store: r.store, month, cat: r.cat, vid: r.vid, amount }) }).catch(() => null);
    if (res?.status === 401) { setPhase("login"); return; }
    if (!res?.ok) {
      const j = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      setSaves((s) => ({ ...s, [k]: "error" }));
      setMsg({ t: `${r.storeName}・${r.name}：${ERR[j?.error ?? ""] ?? "保存できませんでした。"}`, bad: true });
      return;
    }
    setRows((L) => L.map((x) => (rk(x) === k ? { ...x, amount } : x)));
    setSaves((s) => ({ ...s, [k]: "saved" }));
  }

  /** 請求書の金額を保存する（日計表の金額は変えない） */
  async function saveInvoice(r: CreditRow, raw: string) {
    const amount = parseAmount(raw);
    if (Number.isNaN(amount)) { setMsg({ t: ERR.bad_amount, bad: true }); return; }
    const k = "c|" + rk(r);
    setSaves((s) => ({ ...s, [k]: "saving" })); setMsg(null);
    const res = await fetch("/api/admin/accounting/invoice", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ store: r.store, month, cat: r.cat, vid: r.vid, amount }) }).catch(() => null);
    if (res?.status === 401) { setPhase("login"); return; }
    if (!res?.ok) {
      const j = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      setSaves((s) => ({ ...s, [k]: "error" }));
      setMsg({ t: `${r.storeName}・${r.name}：${ERR[j?.error ?? ""] ?? "保存できませんでした。"}`, bad: true });
      return;
    }
    setCredit((L) => L.map((x) => (rk(x) === rk(r) ? { ...x, invoice: amount } : x)));
    setSaves((s) => ({ ...s, [k]: "saved" }));
  }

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
      await load(month);
    } finally { setBusy(false); }
  }

  const view = useMemo(() => {
    const qq = q.trim().normalize("NFKC").toLowerCase();
    return rows.filter((r) => (!fStore || r.store === fStore) && (!fCat || r.cat === fCat) && (!onlyEmpty || r.amount === null)
      && (!qq || r.name.normalize("NFKC").toLowerCase().includes(qq)));
  }, [rows, fStore, fCat, q, onlyEmpty]);
  const total = view.reduce((s, r) => s + (r.amount ?? 0), 0);
  const empty = view.filter((r) => r.amount === null).length;
  const byStore = useMemo(() => stores.map((s) => {
    const L = view.filter((r) => r.store === s.id);
    return { ...s, n: L.length, sum: L.reduce((a, r) => a + (r.amount ?? 0), 0), cats: ACC_CATS.map((c) => L.filter((r) => r.cat === c.key).reduce((a, r) => a + (r.amount ?? 0), 0)) };
  }).filter((s) => s.n > 0), [stores, view]);
  const [y, mo] = month.split("-");
  const cview = useMemo(() => {
    const qq = cq.trim().normalize("NFKC").toLowerCase();
    return credit.filter((r) => (!cStore || r.store === cStore) && (!cCat || r.cat === cCat)
      && (!qq || r.name.normalize("NFKC").toLowerCase().includes(qq))
      && (cOnly === "" || (cOnly === "empty" ? r.invoice === null : (creditDiff(r) ?? 0) !== 0)));
  }, [credit, cStore, cCat, cq, cOnly]);
  const cDaily = cview.reduce((a, r) => a + r.daily, 0);
  const cInv = cview.filter((r) => r.invoice !== null).reduce((a, r) => a + (r.invoice ?? 0), 0);
  const cDailyIn = cview.filter((r) => r.invoice !== null).reduce((a, r) => a + r.daily, 0); // 請求書が入力済みの取引先の、日計表の合計
  const cDiffN = cview.filter((r) => (creditDiff(r) ?? 0) !== 0).length, cEmpty = cview.filter((r) => r.invoice === null).length;

  const head = <div className="top"><h1>経理管理</h1><a className="btnlink" href="/">← 本部（全体管理）へ</a></div>;
  if (phase === "loading") return <main>{head}<p className="sub">読み込み中…</p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>経理管理</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  return (
    <main className="wide acc">
      {head}
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "monthly"} className={tab === "monthly" ? "on" : ""} onClick={() => { setTab("monthly"); setMsg(null); }}>月次の経費（固定費など）</button>
        <button role="tab" aria-selected={tab === "credit"} className={tab === "credit" ? "on" : ""} onClick={() => { setTab("credit"); setMsg(null); }}>掛け払いの照合（請求書）</button>
      </div>
      {tab === "credit" ? <>
      <section>
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={cStore} onChange={(e) => setCStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">分類<select value={cCat} onChange={(e) => setCCat(e.target.value)}><option value="">すべての分類</option>{CREDIT_CATS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
          <label className="inline">取引先<input type="text" value={cq} onChange={(e) => setCq(e.target.value)} placeholder="名前で絞り込み" /></label>
          <label className="inline">表示<select value={cOnly} onChange={(e) => setCOnly(e.target.value as "" | "diff" | "empty")}><option value="">すべて</option><option value="diff">差異ありだけ</option><option value="empty">請求書が未入力だけ</option></select></label>
          <button onClick={() => load(month)}>最新の状態に更新</button>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="sl">日計表の合計（{y}年{+mo}月）</div><div className="sv">{yen(cDaily)}円</div><div className="ss">表示中 {cview.length}件</div></div>
          <div className="kpi"><div className="sl">請求書の合計</div><div className="sv">{yen(cInv)}円</div><div className="ss">入力済み {cview.length - cEmpty}件 ／ 未入力 {cEmpty}件</div></div>
          <div className="kpi"><div className="sl">差異（請求書 − 日計表）</div><div className={"sv " + (cInv - cDailyIn === 0 ? "ok" : "ng")}>{cInv - cDailyIn > 0 ? "+" : cInv - cDailyIn < 0 ? "−" : ""}{yen(Math.abs(cInv - cDailyIn))}円</div><div className="ss">差異がある取引先 {cDiffN}件（請求書が入力済みのものだけで比べます）</div></div>
        </div>
        {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
        {cview.length === 0 ? <p className="sub">{credit.length ? "条件に合う取引先はありません。" : `${y}年${+mo}月の掛け払いの取引先は、まだどの店舗の日計表にもありません。`}</p> : (
          <div className="wrap">
            <table className="atable ctable">
              <colgroup><col className="c-store" /><col className="c-cat" /><col /><col className="c-num" /><col className="c-amt" /><col className="c-num" /><col className="c-st" /></colgroup>
              <thead><tr><th>店舗名</th><th>分類</th><th className="acc-vn">取引先</th><th>日計表の合計</th><th>請求書の金額（円）</th><th>差異</th><th>状態</th></tr></thead>
              <tbody>{cview.map((r) => { const st = STATE(r); return (
                <tr key={rk(r)} className={st === "差異あり" ? "diff" : st === "未入力" ? "empty" : ""}>
                  <td>{r.storeName}</td><td>{r.catName}</td>
                  <td className="acc-vn">{r.name}{r.pm && <div className="pk">{r.pm}</div>}</td>
                  <td className="num">{yen(r.daily)}円<div className="pk">{r.days}日分</div></td>
                  <td><AmountInput value={r.invoice} state={saves["c|" + rk(r)]} onSave={(v) => saveInvoice(r, v)} /></td>
                  <td className="num"><Diff v={creditDiff(r)} /></td>
                  <td><span className={"tag " + (st === "一致" ? "ok" : st === "差異あり" ? "ng" : "")}>{st}</span></td>
                </tr>
              ); })}</tbody>
              <tfoot><tr><td colSpan={3}>合計</td><td className="num">{yen(cDaily)}円</td><td className="num">{yen(cInv)}円</td><td className="num"><Diff v={cInv - cDailyIn} /></td><td /></tr></tfoot>
            </table>
          </div>
        )}
        <p className="note">日計表の合計は、各店舗の日計表に日々入力された、その取引先の金額の月合計です（日計表に入力した金額のまま）。請求書の金額を入力すると、差異（請求書 − 日計表）を出します。差異がある場合は、店舗の日計表の入力漏れ・入力ミスか、請求書の内容を確認してください。請求書の金額を入れても、日計表の金額や計算は変わりません。</p>
      </section>
      </> : <>
      <section>
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={fStore} onChange={(e) => setFStore(e.target.value)}><option value="">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">分類<select value={fCat} onChange={(e) => setFCat(e.target.value)}><option value="">すべての分類</option>{ACC_CATS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
          <label className="inline">取引先<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で絞り込み" /></label>
          <label className="inline"><input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} /> 未入力だけ</label>
          <button onClick={() => load(month)}>最新の状態に更新</button>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="sl">{y}年{+mo}月の請求金額の合計</div><div className="sv">{yen(total)}円</div><div className="ss">表示中 {view.length}件</div></div>
          <div className="kpi"><div className="sl">金額が未入力の取引先</div><div className={"sv " + (empty ? "ng" : "ok")}>{empty}件</div><div className="ss">{empty ? "「未入力だけ」で絞り込めます" : "すべて入力済みです"}</div></div>
        </div>
        {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
        {view.length === 0 ? <p className="sub">{rows.length ? "条件に合う取引先はありません。" : `${y}年${+mo}月の月次経費の取引先は、まだどの店舗にもありません。下の「取引先の登録」から登録できます。`}</p> : (
          <div className="wrap">
            <table className="atable">
              <colgroup><col className="c-store" /><col className="c-cat" /><col /><col className="c-pm" /><col className="c-amt" /></colgroup>
              <thead><tr><th>店舗名</th><th>分類</th><th className="acc-vn">取引先</th><th>支払い方法</th><th>請求金額（円）</th></tr></thead>
              <tbody>{view.map((r) => (
                <tr key={rk(r)} className={r.amount === null ? "empty" : ""}>
                  <td>{r.storeName}</td><td>{r.catName}</td><td className="acc-vn">{r.name}</td><td>{r.pm || "–"}</td>
                  <td><AmountInput value={r.amount} state={saves[rk(r)]} onSave={(v) => saveAmount(r, v)} /></td>
                </tr>
              ))}</tbody>
              <tfoot><tr><td colSpan={4}>合計</td><td className="num">{yen(total)}円</td></tr></tfoot>
            </table>
          </div>
        )}
        <p className="note">金額は、欄を離れるか Enter を押すと保存され、各店舗の日計表の「月次の経費（月額）」に入ります（同じデータです）。空にすると未入力に戻ります。日計表を開いている人の画面には、1分ほどで反映されます。</p>
      </section>

      {byStore.length > 0 && (
        <section>
          <h2>店舗別の合計（{y}年{+mo}月）</h2>
          <div className="wrap">
            <table className="atable sum">
              <thead><tr><th>店舗名</th>{ACC_CATS.map((c) => <th key={c.key}>{c.name}</th>)}<th>合計</th></tr></thead>
              <tbody>{byStore.map((s) => <tr key={s.id}><td>{s.name}</td>{s.cats.map((v, i) => <td key={i} className="num">{yen(v)}円</td>)}<td className="num b">{yen(s.sum)}円</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h2>取引先の登録（{y}年{+mo}月）</h2>
        <div className="emp-form">
          <label>該当店舗<select value={form.store} onChange={(e) => setForm({ ...form, store: e.target.value })}><option value="">選んでください</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{errs.store && <span className="ferr">{errs.store}</span>}</label>
          <label>分類<select value={form.cat} onChange={(e) => setForm({ ...form, cat: e.target.value })}><option value="">選んでください</option>{ACC_CATS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select>{errs.cat && <span className="ferr">{errs.cat}</span>}</label>
          <label>取引先名<input type="text" maxLength={40} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setSimilarNames(null); }} />{errs.name && <span className="ferr">{errs.name}</span>}</label>
          {(!form.cat || needsPm(form.cat)) && <label>支払い方法<select value={form.pm} onChange={(e) => setForm({ ...form, pm: e.target.value })}><option value="">選んでください</option>{PAY.map((p) => <option key={p}>{p}</option>)}</select>{errs.pm && <span className="ferr">{errs.pm}</span>}</label>}
          <label>請求金額（任意・円）<input type="text" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="あとで入力できます" />{errs.amount && <span className="ferr">{errs.amount}</span>}</label>
        </div>
        {similarNames && (
          <div className="warn">似た名称の取引先があります：「{similarNames.join("」「")}」。このまま登録しますか？
            <button className="primary" onClick={() => addVendor(true)}>このまま登録</button><button onClick={() => setSimilarNames(null)}>やめる</button>
          </div>
        )}
        <div className="tools"><button className="primary" disabled={busy || !!similarNames} onClick={() => addVendor(false)}>登録して日計表に反映</button></div>
        <p className="note">登録した取引先は、選んだ店舗の日計表の「月次の経費（月額）」の、選んだ分類に加わります（対象月：{y}年{+mo}月）。名前の変更・並べ替え・削除は、各店舗の日計表で行います。</p>
      </section>
      </>}
    </main>
  );
}
