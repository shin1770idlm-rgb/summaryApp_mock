"use client";
import { Fragment, useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ACCT_TYPES, CLOSE_DAYS, EMPTY_VENDOR, FEE_BY, PAY_DAYS, VENDOR_FIELDS, VENDOR_LIMITS, VENDOR_PAY, VendorFields, VendorRec, type VendorUsage, bankLine, telHref, vendorKey, vendorMissing, vendorPending } from "@/lib/vendors";
import { AlertBar } from "./NumInput";
import { CASH_CATS } from "@/lib/accounting";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

type Phase = "loading" | "login" | "ready" | "error";
type Form = VendorFields;
const EMPTY: Form = EMPTY_VENDOR;
/** 現金経費の分類（日計表） */
const CASH_KEYS = new Set(CASH_CATS.map((c) => c.key));
const toForm = (v: VendorRec): Form => Object.fromEntries(VENDOR_FIELDS.map((k) => [k, v[k] ?? ""])) as Form;
const norm = (s: string) => s.normalize("NFKC").toLowerCase();

/** 取引先の入力欄（追加と編集で共通） */
function Fields({ f, set, errs, onEnter, idp }: { f: Form; set: (f: Form) => void; errs: Record<string, string>; onEnter: () => void; idp: string }) {
  const E = ({ k }: { k: string }) => (errs[k] ? <span className="ferr">{errs[k]}</span> : null);
  const key = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter(); };
  /** 1行の入力欄 */
  const T = (k: keyof Form, label: string, o: { ph?: string; type?: string; im?: "tel" | "numeric" | "email"; list?: string; req?: boolean; id?: string } = {}) => (
    <label>{o.req ? <span>{label}<span className="vd-req">必須</span></span> : label}
      <input id={o.id} type={o.type ?? "text"} inputMode={o.im} list={o.list} maxLength={VENDOR_LIMITS[k]} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} onKeyDown={key} placeholder={o.ph} /><E k={k} />
    </label>
  );
  const S = (k: keyof Form, label: string, L: readonly string[]) => (
    <label>{label}
      <select value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })}><option value="">選んでください</option>{L.map((x) => <option key={x}>{x}</option>)}{f[k] && !L.includes(f[k]) && <option>{f[k]}</option>}</select><E k={k} />
    </label>
  );
  return (
    <div className="vd-form2">
      <datalist id="vd-close">{CLOSE_DAYS.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="vd-payday">{PAY_DAYS.map((x) => <option key={x} value={x} />)}</datalist>
      <fieldset><legend>連絡先</legend><div className="vd-form">
        {T("name", "取引先名", { req: true, id: idp + "-name", ph: "例：肉の山本" })}
        {T("contact", "担当者", { ph: "例：山本 様（営業）" })}
        {T("phone", "電話番号（代表）", { type: "tel", im: "tel", ph: "例：04-7100-1234" })}
        {T("contactPhone", "担当者電話番号", { type: "tel", im: "tel", ph: "例：090-1234-5678" })}
        {T("email", "メールアドレス", { type: "email", im: "email", ph: "例：order@example.co.jp" })}
      </div></fieldset>
      <fieldset><legend>支払い</legend><div className="vd-form">
        {S("payMethod", "支払い方法", VENDOR_PAY)}
        {T("closeDay", "締め日", { list: "vd-close", ph: "例：月末・20日" })}
        {T("payDay", "支払日", { list: "vd-payday", ph: "例：翌月末" })}
        {S("feeBy", "振込手数料", FEE_BY)}
      </div></fieldset>
      <fieldset><legend>振込先{f.payMethod === "振り込み" ? "" : <small>（振り込みのとき）</small>}</legend><div className="vd-form">
        {T("bankName", "銀行名", { ph: "例：千葉銀行" })}
        {T("bankBranch", "支店名", { ph: "例：柏支店" })}
        {S("acctType", "口座種別", ACCT_TYPES)}
        {T("acctNo", "口座番号", { im: "numeric", ph: "例：1234567" })}
        {T("acctHolder", "口座名義（カナ）", { ph: "例：カ）ニクノヤマモト" })}
      </div></fieldset>
      <fieldset><legend>そのほか</legend><div className="vd-form">
        {T("invoiceNo", "インボイス登録番号", { ph: "例：T1234567890123" })}
        <label className="wide">備考
          <textarea rows={2} maxLength={VENDOR_LIMITS.note} value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} placeholder="発注方法・定休日・最低発注金額など" /><E k="note" />
        </label>
      </div></fieldset>
    </div>
  );
}

/**
 * 取引先一覧（経理管理・本部のみ）：会社共通の取引先（＝食材管理の業者）の、取引先名・担当者・電話番号・備考。
 * 食材管理の業者名は、この一覧から選ぶ。一覧にない業者名は本部ダッシュボードの要対応に出る（データは今までの業者一覧と同じ）
 */
export default function AccVendorsPage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [list, setList] = useState<VendorRec[]>([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<{ id: string; f: Form; errs: Record<string, string> } | null>(null);
  const [delArmed, setDelArmed] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false); // 取引先の追加ダイアログ

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/vendors", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { vendors: VendorRec[] };
      setList(j.vendors); setPhase("ready");
    } catch { setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  /** 日計表での使われ方（店舗・経費の項目・支払い方法・分類・直近3か月の金額）。一覧とは別に読む */
  const [usage, setUsage] = useState<VendorUsage | null>(null);
  const [useOpen, setUseOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (phase !== "ready") return;
    fetch("/api/admin/vendors/usage", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.ok) setUsage((await r.json()) as VendorUsage); })
      .catch(() => {});
  }, [phase, list]);
  const usesOf = (name: string) => usage?.byKey[vendorKey(name)] ?? [];
  /** 日計表で現金経費（食材（現金）・ドリンク（現金）など）にだけ登録のある取引先（直近3か月）。表示・非表示を切り替えられる */
  const isCash = (name: string) => { const u = usesOf(name); return u.length > 0 && u.every((x) => CASH_KEYS.has(x.cat)); };
  const CASH_PREF = "nikkei-hyo-next-v1:vendors-show-cash";
  const [showCash, setShowCash] = useState(true);
  useEffect(() => { try { if (localStorage.getItem(CASH_PREF) === "0") setShowCash(false); } catch { /* 使えなければいつも表示 */ } }, []);
  const toggleCash = (on: boolean) => { setShowCash(on); try { localStorage.setItem(CASH_PREF, on ? "1" : "0"); } catch { /* 覚えられなくても切り替えはできる */ } };

  const send = (url: string, method: string, body?: unknown) =>
    fetch(url, { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

  async function add() {
    if (busy) return;
    setBusy(true); setErrs({}); setMsg(null);
    try {
      const r = await send("/api/admin/vendors", "POST", form);
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string>; vendor?: VendorRec };
      if (!r.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg({ t: "追加できませんでした。", bad: true }); return; }
      setMsg({ t: `「${j.vendor?.name}」を追加しました。` }); setForm(EMPTY); setAdding(false); await load();
    } finally { setBusy(false); }
  }
  async function saveEdit() {
    if (!edit || busy) return;
    setBusy(true);
    try {
      const r = await send(`/api/admin/vendors/${edit.id}`, "PUT", edit.f);
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string> };
      if (!r.ok) { setEdit({ ...edit, errs: j.errors ?? { name: "保存できませんでした。" } }); return; }
      setMsg({ t: `「${edit.f.name.trim()}」を保存しました。` }); setEdit(null); await load();
    } finally { setBusy(false); }
  }
  async function remove(v: VendorRec) {
    if (delArmed !== v.id) { setDelArmed(v.id); return; }
    setDelArmed(null);
    const r = await send(`/api/admin/vendors/${v.id}`, "DELETE");
    if (r.status === 401) { setPhase("login"); return; }
    setMsg(r.ok ? { t: `「${v.name}」を削除しました。` } : { t: "削除できませんでした。", bad: true });
    await load();
  }
  /** 追加のダイアログを開く（name を渡すと業者名を入れた状態で開く） */
  const openAdd = (name = "") => { setForm({ ...EMPTY, name }); setErrs({}); setMsg(null); setAdding(true); setTimeout(() => document.getElementById("vd-add-name")?.focus(), 0); };
  const closeAdd = () => {
    if (busy) return;
    if (Object.values(form).some((v) => typeof v === "string" && v.trim()) && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return;
    setAdding(false); setForm(EMPTY); setErrs({});
  };

  // ダッシュボードの「取引先一覧にありません」から来たとき（?add=名前）：その名前を入れて追加のダイアログを開く
  const [fromDash, setFromDash] = useState(false);
  useEffect(() => {
    if (phase !== "ready" || fromDash) return;
    setFromDash(true);
    try {
      const u = new URL(window.location.href), name = u.searchParams.get("add"), eid = u.searchParams.get("edit");
      if (!name && !eid) return;
      u.searchParams.delete("add"); u.searchParams.delete("edit"); window.history.replaceState(null, "", u.pathname + u.search + u.hash);
      // ?edit=取引先ID（ダッシュボードの「取引先情報を入力してください」から）：その取引先の編集を開く
      const ev = eid ? list.find((v) => v.id === eid) : undefined;
      if (ev) { setEdit({ id: ev.id, f: toForm(ev), errs: {} }); setTimeout(() => document.getElementById("vd-e-" + ev.id + "-name")?.closest("tr")?.scrollIntoView({ block: "center" }), 50); return; }
      if (name && !list.some((v) => vendorKey(v.name) === vendorKey(name))) openAdd(name.slice(0, 60));
    } catch { /* URL が読めなければ何もしない */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  /** 日計表から自動で追加して、まだ情報を入れていない取引先だけを出す */
  /** 情報が足りない取引先（自動追加して入力待ち、または担当者・電話番号・支払い方法・締め日・支払日・振込先のどれかが空）だけを出す */
  const [onlyPend, setOnlyPend] = useState(false);
  const needsInfo = (v: VendorRec) => vendorPending(v) || vendorMissing(v).length > 0;
  const pendN = list.filter(needsInfo).length;
  useEffect(() => { try { if (new URL(window.location.href).searchParams.get("missing") === "1") setOnlyPend(true); } catch { /* 読めなければ全部 */ } }, []);
  const cashN = usage ? list.filter((v) => isCash(v.name)).length : 0;
  const view = useMemo(() => {
    const qq = norm(q.trim());
    const qd = qq.replace(/[^0-9]/g, "");
    return list.filter((v) => !onlyPend || needsInfo(v)).filter((v) => showCash || !isCash(v.name)).filter((v) => !qq || norm(`${v.name} ${v.contact} ${v.email} ${v.payMethod} ${bankLine(v)} ${v.invoiceNo} ${v.note}`).includes(qq) || (qd.length >= 2 && `${v.phone} ${v.contactPhone}`.replace(/[^0-9 ]/g, "").split(" ").some((x) => x.includes(qd))));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, q, onlyPend, showCash, usage]);

  const head = <div className="top"><h1>取引先一覧</h1><div className="topbtns"><a className="btnlink" href="/admin/accounting">← 経理管理へ</a><a className="btnlink" href="/">本部（全体管理）へ</a></div></div>;
  if (phase === "loading") return <main>{head}<Loading /></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>取引先一覧</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部（全体管理）へ</a></p></main>;

  return (
    <main className="wide vd">
      <AlertBar />
      {head}
      {msg && !adding && <p className={msg.bad ? "warn" : "okmsg"}>{msg.t}</p>}
            <section>
        <div className="vd-head"><h2>取引先（{list.length}件）</h2><button className="primary" onClick={() => openAdd()}>＋ 取引先を追加</button></div>
        {list.length === 0 ? <Empty icon="list" title="取引先がまだ登録されていません">「＋ 取引先を追加」から登録してください。</Empty> : <>
          <div className="acc-bar">
            <label className="inline">検索<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="取引先名・担当者・電話番号・銀行・備考" /></label>
            {usage && cashN > 0 && <label className="inline chk" title="日計表で現金経費（食材（現金）など）にだけ登録のある取引先（直近3か月）"><input type="checkbox" checked={showCash} onChange={(e) => toggleCash(e.target.checked)} />日計表の現金の取引先を表示（{cashN}件）</label>}
            {pendN > 0 && <label className="inline chk"><input type="checkbox" checked={onlyPend} onChange={(e) => setOnlyPend(e.target.checked)} />情報が足りない取引先だけ（{pendN}件）</label>}
            <span className="sub">{q || onlyPend || (!showCash && cashN) ? `${view.length}件（全 ${list.length}件）` : `${list.length}件`}</span>
          </div>
          <div className="wrap">
            <table className="dtable vd-table">
              <thead><tr><th>取引先名</th><th>連絡先</th><th>支払い</th><th>振込先</th><th>備考</th><th /></tr></thead>
              <tbody>
                {view.map((v) => edit?.id === v.id ? (
                  <tr key={v.id} className="vd-editing"><td colSpan={6}>
                    {vendorPending(v) && <p className="vd-autonote">日計表（{v.auto!.src}）に入力があったので、自動で追加した取引先です。担当者・電話番号・支払い方法・締め日・支払日・振込先などを入れて「保存」を押すと、入力待ちが消えます（わからない項目は空欄のままでも、内容を確かめて保存すれば済みになります）。{vendorMissing(edit.f).length > 0 && <b>　未入力：{vendorMissing(edit.f).join("・")}</b>}</p>}
                    <Fields idp={"vd-e-" + v.id} f={edit.f} set={(f) => setEdit({ ...edit, f })} errs={edit.errs} onEnter={saveEdit} />
                    <div className="vd-btns"><button onClick={() => setEdit(null)}>キャンセル</button><button className="primary" disabled={busy} onClick={saveEdit}>保存</button></div>
                  </td></tr>
                ) : (<Fragment key={v.id}>
                  <tr className={vendorPending(v) ? "vd-pend" : ""}>
                    <td className="vd-name">{v.name}{vendorPending(v) && <span className="vd-auto" title={`日計表（${v.auto!.src}）から自動で追加。経理担当者の情報の入力待ちです${vendorMissing(v).length ? `（未入力：${vendorMissing(v).join("・")}）` : ""}`}>自動追加・入力待ち</span>}{isCash(v.name) && <span className="vd-cash" title="日計表で現金経費にだけ登録のある取引先（直近3か月）">現金</span>}{!vendorPending(v) && vendorMissing(v).length > 0 && <span className="vd-miss" title="取引先の情報で、まだ入っていない項目です">未入力：{vendorMissing(v).join("・")}</span>}
                      {usage && (usesOf(v.name).length ? <button type="button" className="vd-usebtn" aria-expanded={!!useOpen[v.id]} onClick={() => setUseOpen((o) => ({ ...o, [v.id]: !o[v.id] }))}>日計表 {usesOf(v.name).length}件 {useOpen[v.id] ? "▾" : "▸"}</button>
                        : <span className="vd-nouse">日計表での登録なし（直近3か月）</span>)}</td>
                    <td className="vd-cell">
                      {v.phone ? <div className="vd-tel"><a href={telHref(v.phone)}>{v.phone}</a><small> 代表</small></div> : null}
                      {v.contact || v.contactPhone ? <div>{v.contact || "担当者"}{v.contactPhone && <> <a className="vd-tel" href={telHref(v.contactPhone)}>{v.contactPhone}</a></>}</div> : null}
                      {v.email && <div className="vd-mail"><a href={"mailto:" + v.email}>{v.email}</a></div>}
                      {!v.phone && !v.contact && !v.contactPhone && !v.email && <span className="mute">–</span>}
                    </td>
                    <td className="vd-cell">
                      {v.payMethod || v.closeDay || v.payDay ? <>
                        {v.payMethod && <div><b>{v.payMethod}</b>{v.feeBy && <small>（手数料 {v.feeBy}）</small>}</div>}
                        {(v.closeDay || v.payDay) && <div>{v.closeDay ? `${v.closeDay}締め` : "締め日 –"}・{v.payDay ? `${v.payDay}払い` : "支払日 –"}</div>}
                      </> : <span className="mute">–</span>}
                    </td>
                    <td className="vd-cell">{bankLine(v) ? <>{bankLine(v)}{v.invoiceNo && <div><small>登録番号 {v.invoiceNo}</small></div>}</> : v.invoiceNo ? <small>登録番号 {v.invoiceNo}</small> : <span className="mute">–</span>}</td>
                    <td className="vd-note">{v.note || <span className="mute">–</span>}</td>
                    <td className="vd-ops">
                      <button className={needsInfo(v) ? "primary" : ""} onClick={() => { setEdit({ id: v.id, f: toForm(v), errs: {} }); setDelArmed(null); }}>{needsInfo(v) ? "情報を入力" : "編集"}</button>
                      <button className={delArmed === v.id ? "danger" : ""} onClick={() => remove(v)} onBlur={() => setDelArmed(null)}>{delArmed === v.id ? "本当に削除" : "削除"}</button>
                    </td>
                  </tr>
                  {useOpen[v.id] && usage && usesOf(v.name).length > 0 && <tr className="vd-userow"><td colSpan={6}>
                    <table className="vd-use">
                      <thead><tr><th>店舗</th><th>日計表の項目</th><th>支払い方法</th><th>取引先の分類</th>{usage.months.map((m) => <th key={m} className="n">{Number(m.slice(5))}月</th>)}</tr></thead>
                      <tbody>{usesOf(v.name).map((u) => <tr key={u.store + u.cat}>
                        <td>{u.storeName}</td><td>{u.catName}</td><td>{u.pm || <span className="mute">–</span>}</td><td>{u.cls || <span className="mute">–</span>}</td>
                        {u.amounts.map((a, i) => <td key={i} className="n">{a === null ? <span className="mute" title="この月の日計表には登録がありません">–</span> : `${a.toLocaleString("ja-JP")}円`}</td>)}
                      </tr>)}</tbody>
                    </table>
                    <p className="sub vd-usenote">各店舗の日計表（今月から3か月分）に、この取引先名で登録されている項目です。支払い方法・分類は一番新しい月のもの、金額はその月の合計（月次の経費は入力した金額、掛け払い・現金経費は日計表の金額の合計）です。</p>
                  </td></tr>}
                </Fragment>
                ))}
                {!view.length && <tr><td colSpan={6} className="sub">{q ? `「${q}」に当てはまる取引先はありません。` : "当てはまる取引先はありません。"}</td></tr>}
              </tbody>
            </table>
          </div>
        </>}
        <Note>各店舗の日計表に入力（月次の経費の金額、掛け払い・現金経費の金額）がある取引先は、今月・前月の分をこの一覧に自動で追加し、「自動追加・入力待ち」にします。「情報を入力」から担当者・電話番号などを入れて保存すると入力待ちが消え、本部ダッシュボードの要対応からも消えます（自動で追加した取引先を削除すると、同じ名前はもう自動では追加しません）。ここに登録した取引先は、食材管理の業者名の候補になります（食材の業者名は、この一覧から選びます）。食材管理で使っている業者名がこの一覧にないと、本部ダッシュボードの要対応に出ます。各店舗の「取引先・パスワード」画面でも見られます（見るだけ）。電話番号を押すと、スマートフォンでは電話をかけられます。</Note>
      </section>

      {adding && (
        <div className="emp-back" onClick={closeAdd}>
          <div className="emp-modal vd-modal" role="dialog" aria-label="取引先を追加" onClick={(e) => e.stopPropagation()}>
            <h2>取引先を追加</h2>
            <Fields idp="vd-add" f={form} set={(f) => { setForm(f); setErrs({}); }} errs={errs} onEnter={add} />
            {msg?.bad && <div className="warn">{msg.t}</div>}
            <div className="tools"><button onClick={closeAdd} disabled={busy}>キャンセル</button><button className="primary" disabled={busy} onClick={add}>追加</button></div>
            <Note>取引先名は、全角・半角や「株式会社」の有無の違いを同じとみなし、同じ取引先は2つ登録できません。電話番号は全角で入れても半角にそろえます。</Note>
          </div>
        </div>
      )}
    </main>
  );
}
