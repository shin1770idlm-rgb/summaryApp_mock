"use client";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { VENDOR_LIMITS, VendorRec, telHref, vendorKey, vendorMissing, vendorPending } from "@/lib/vendors";
import { AlertBar } from "./NumInput";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

type Phase = "loading" | "login" | "ready" | "error";
type Form = { name: string; contact: string; phone: string; note: string };
const EMPTY: Form = { name: "", contact: "", phone: "", note: "" };
const toForm = (v: VendorRec): Form => ({ name: v.name, contact: v.contact, phone: v.phone, note: v.note });
const norm = (s: string) => s.normalize("NFKC").toLowerCase();

/** 取引先の入力欄（追加と編集で共通） */
function Fields({ f, set, errs, onEnter, idp }: { f: Form; set: (f: Form) => void; errs: Record<string, string>; onEnter: () => void; idp: string }) {
  const E = ({ k }: { k: string }) => (errs[k] ? <span className="ferr">{errs[k]}</span> : null);
  const key = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter(); };
  return (
    <div className="vd-form">
      <label><span>取引先名<span className="vd-req">必須</span></span>
        <input id={idp + "-name"} type="text" maxLength={VENDOR_LIMITS.name} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} onKeyDown={key} placeholder="例：肉の山本" /><E k="name" />
      </label>
      <label>担当者
        <input type="text" maxLength={VENDOR_LIMITS.contact} value={f.contact} onChange={(e) => set({ ...f, contact: e.target.value })} onKeyDown={key} placeholder="例：山本 様（営業）" /><E k="contact" />
      </label>
      <label>電話番号
        <input type="tel" inputMode="tel" maxLength={VENDOR_LIMITS.phone} value={f.phone} onChange={(e) => set({ ...f, phone: e.target.value })} onKeyDown={key} placeholder="例：04-7100-1234" /><E k="phone" />
      </label>
      <label className="wide">備考
        <textarea rows={2} maxLength={VENDOR_LIMITS.note} value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} placeholder="締め日・支払い条件・発注方法・定休日など" /><E k="note" />
      </label>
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
  const [suggest, setSuggest] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<{ id: string; f: Form; errs: Record<string, string> } | null>(null);
  const [delArmed, setDelArmed] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSug, setShowSug] = useState(false);
  const [adding, setAdding] = useState(false); // 取引先の追加ダイアログ

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/vendors", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { vendors: VendorRec[]; suggest?: string[] };
      setList(j.vendors); setSuggest(j.suggest ?? []); setPhase("ready");
    } catch { setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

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
  const pick = (name: string) => openAdd(name);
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
  const [onlyPend, setOnlyPend] = useState(false);
  const pendN = list.filter(vendorPending).length;
  const view = useMemo(() => {
    const qq = norm(q.trim());
    const qd = qq.replace(/[^0-9]/g, "");
    return list.filter((v) => !onlyPend || vendorPending(v)).filter((v) => !qq || norm(`${v.name} ${v.contact} ${v.note}`).includes(qq) || (qd.length >= 2 && v.phone.replace(/[^0-9]/g, "").includes(qd)));
  }, [list, q, onlyPend]);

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
            <label className="inline">検索<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="取引先名・担当者・電話番号・備考" /></label>
            {pendN > 0 && <label className="inline chk"><input type="checkbox" checked={onlyPend} onChange={(e) => setOnlyPend(e.target.checked)} />情報の入力待ちだけ（{pendN}件）</label>}
            <span className="sub">{q || onlyPend ? `${view.length}件（全 ${list.length}件）` : `${list.length}件`}</span>
          </div>
          <div className="wrap">
            <table className="dtable vd-table">
              <thead><tr><th>取引先名</th><th>担当者</th><th>電話番号</th><th>備考</th><th /></tr></thead>
              <tbody>
                {view.map((v) => edit?.id === v.id ? (
                  <tr key={v.id} className="vd-editing"><td colSpan={5}>
                    {vendorPending(v) && <p className="vd-autonote">日計表（{v.auto!.src}）に入力があったので、自動で追加した取引先です。担当者・電話番号などを入れて「保存」を押すと、入力待ちが消えます（ほかに入れる情報がなくても、内容を確かめて保存してください）。</p>}
                    <Fields idp={"vd-e-" + v.id} f={edit.f} set={(f) => setEdit({ ...edit, f })} errs={edit.errs} onEnter={saveEdit} />
                    <div className="vd-btns"><button onClick={() => setEdit(null)}>キャンセル</button><button className="primary" disabled={busy} onClick={saveEdit}>保存</button></div>
                  </td></tr>
                ) : (
                  <tr key={v.id} className={vendorPending(v) ? "vd-pend" : ""}>
                    <td className="vd-name">{v.name}{vendorPending(v) && <span className="vd-auto" title={`日計表（${v.auto!.src}）から自動で追加。経理担当者の情報の入力待ちです${vendorMissing(v).length ? `（未入力：${vendorMissing(v).join("・")}）` : ""}`}>自動追加・入力待ち</span>}</td>
                    <td>{v.contact || <span className="mute">–</span>}</td>
                    <td className="vd-tel">{v.phone ? <a href={telHref(v.phone)}>{v.phone}</a> : <span className="mute">–</span>}</td>
                    <td className="vd-note">{v.note || <span className="mute">–</span>}</td>
                    <td className="vd-ops">
                      <button className={vendorPending(v) ? "primary" : ""} onClick={() => { setEdit({ id: v.id, f: toForm(v), errs: {} }); setDelArmed(null); }}>{vendorPending(v) ? "情報を入力" : "編集"}</button>
                      <button className={delArmed === v.id ? "danger" : ""} onClick={() => remove(v)} onBlur={() => setDelArmed(null)}>{delArmed === v.id ? "本当に削除" : "削除"}</button>
                    </td>
                  </tr>
                ))}
                {!view.length && <tr><td colSpan={5} className="sub">{q ? `「${q}」に当てはまる取引先はありません。` : "当てはまる取引先はありません。"}</td></tr>}
              </tbody>
            </table>
          </div>
        </>}
        {suggest.length > 0 && (
          <div className="vd-sug">
            <button className="linkish" onClick={() => setShowSug((x) => !x)}>{showSug ? "▼" : "▶"} 食材管理の業者名にあって、まだ登録していない取引先（{suggest.length}件）</button>
            {showSug && <div className="vd-chips">{suggest.map((n) => <button key={n} onClick={() => pick(n)} title="この名前で追加のダイアログを開く">＋ {n}</button>)}</div>}
          </div>
        )}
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
