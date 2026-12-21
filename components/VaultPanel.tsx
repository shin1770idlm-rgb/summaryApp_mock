"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { REVEAL_MS, UNLOCK_TTL, VAULT_LIMITS, VaultPublic, genPassword, safeUrl } from "@/lib/vault";
import { telHref } from "@/lib/vendors";
import { notify } from "@/lib/notify";
import { copyText, storeUrl } from "./StoreSettingsPanel";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

/**
 * パスワード管理の画面（店舗と本部で共通）。
 * - 店舗（base = /api/stores/<id>/vault）：その店舗のパスワードを登録・表示
 * - 本部（hq）（base = /api/admin/vault）：本部のパスワード（店舗には出さない）を登録・表示し、各店舗のパスワードを一覧で見る（見るだけ）
 * どちらも、見るにはロック解除（店長用パスワード／管理者コードをもう一度入れる）が必要
 */
type StoreGroup = { id: string; name: string; entries: VaultPublic[] };
/** 店舗のログイン情報（本部だけ）：pass＝店長用パスワードの控えがあるか、staff＝known（控えあり）／off（停止中）／unknown（控えなし） */
type Login = { id: string; name: string; pass: boolean; staff: "known" | "off" | "unknown"; at: number };
type Form = { service: string; loginId: string; password: string; url: string; email: string; phone: string; note: string };
const EMPTY: Form = { service: "", loginId: "", password: "", url: "", email: "", phone: "", note: "" };
const norm = (s: string) => s.normalize("NFKC").toLowerCase();
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const send = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const hit = (e: VaultPublic, qq: string, extra = "") => !qq || norm(`${e.service} ${e.loginId} ${e.url} ${e.email} ${e.note} ${extra}`).includes(qq);

function Fields({ f, set, errs, editing }: { f: Form; set: (f: Form) => void; errs: Record<string, string>; editing: boolean }) {
  const [show, setShow] = useState(false);
  const E = ({ k }: { k: string }) => (errs[k] ? <span className="ferr">{errs[k]}</span> : null);
  const T = (k: keyof Form, label: string, o: { type?: string; ph?: string; req?: boolean; mode?: "email" | "tel" | "url" } = {}) => (
    <label><span>{label}{o.req && <span className="vd-req">必須</span>}</span>
      <input type={o.type ?? "text"} inputMode={o.mode} maxLength={VAULT_LIMITS[k]} autoComplete="off" spellCheck={false} placeholder={o.ph} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} /><E k={k} />
    </label>
  );
  return (
    <div className="vd-form">
      {T("service", "サービス名", { req: true, ph: "例：食べログ店舗管理、Airレジ" })}
      {T("loginId", "ID（ログインID）")}
      <label><span>パスワード</span>
        <div className="pv-pw">
          {/* 自動入力・ブラウザへの保存をさせない */}
          <input type={show ? "text" : "password"} maxLength={VAULT_LIMITS.password} autoComplete="new-password" spellCheck={false} data-lpignore="true" data-1p-ignore="true"
            placeholder={editing ? "変更しないときは空のまま" : ""} value={f.password} onChange={(e) => set({ ...f, password: e.target.value })} />
          <button type="button" onClick={() => setShow((x) => !x)}>{show ? "隠す" : "表示"}</button>
          <button type="button" title="英大文字・小文字・数字・記号を混ぜた20文字を作ります" onClick={() => { set({ ...f, password: genPassword(20) }); setShow(true); }}>生成</button>
        </div><E k="password" />
      </label>
      {T("url", "URL", { mode: "url", ph: "https://" })}
      {T("email", "登録メールアドレス", { mode: "email" })}
      {T("phone", "登録電話番号", { mode: "tel" })}
      <label className="wide"><span>備考</span>
        <textarea rows={2} maxLength={VAULT_LIMITS.note} autoComplete="off" value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} placeholder="契約者・更新日・2段階認証の方法など（パスワードはここに書かないでください）" /><E k="note" />
      </label>
    </div>
  );
}

export default function VaultPanel({ base, hq = false }: { base: string; hq?: boolean }) {
  const [st, setSt] = useState<{ unlocked: boolean; by: "admin" | "manager" } | null>(null);
  // 自動ロックの時刻（ミリ秒。0＝ロック中）と、表示用の残り秒数。
  // 残り秒数を1ずつ減らす方法だと、ロック解除の直後（一覧の読み込み中で残り秒数がまだ0）に「時間切れ」と判定してしまうため、時刻で判定する
  const [until, setUntil] = useState(0), [left, setLeft] = useState(0);
  const setTtl = useCallback((ttl: number) => { const u = ttl > 0 ? Date.now() + ttl * 1000 : 0; setUntil(u); setLeft(Math.max(0, ttl)); }, []);
  const [pw, setPw] = useState(""), [uErr, setUErr] = useState(""), [busy, setBusy] = useState(false);
  const [list, setList] = useState<VaultPublic[]>([]);
  const [groups, setGroups] = useState<StoreGroup[]>([]); // 本部：各店舗のパスワード（見るだけ）
  const [logins, setLogins] = useState<Login[]>([]); // 本部：各店舗の店舗管理画面のログイン情報
  const [dataKey, setDataKey] = useState(true);
  const [q, setQ] = useState("");
  const [scopeF, setScopeF] = useState("*"); // 本部：表示する範囲（* すべて／hq 本部／店舗ID）
  const [shown, setShown] = useState<Record<string, string>>({}); // 表示中のパスワード（キー：範囲:ID。30秒で消す）
  const [copied, setCopied] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY), [errs, setErrs] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<{ eid: string; f: Form; errs: Record<string, string> } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const timers = useRef<number[]>([]);
  const own = hq ? "hq" : "self"; // 自分で登録・変更できる範囲

  /** ロックした状態にする（画面に残っている内容も消す） */
  const lockLocal = useCallback((msg?: string) => {
    setSt((s) => (s ? { ...s, unlocked: false } : s)); setList([]); setGroups([]); setLogins([]); setShown({}); setEdit(null); setForm(EMPTY); setUntil(0); setLeft(0);
    if (msg) notify(msg);
  }, []);
  const handle = useCallback((r: Response) => { if (r.status === 423) { lockLocal("一定時間が過ぎたため、パスワード管理をロックしました。"); return true; } return false; }, [lockLocal]);

  const loadList = useCallback(async () => {
    const r = await send(base, "GET");
    if (handle(r)) return;
    if (!r.ok) { notify("パスワード管理を読み込めませんでした。"); return; }
    const j = (await r.json()) as { entries: VaultPublic[]; stores?: StoreGroup[]; logins?: Login[]; ttl: number; dataKey: boolean };
    setList(j.entries); setGroups(j.stores ?? []); setLogins(j.logins ?? []); setTtl(j.ttl); setDataKey(j.dataKey);
  }, [base, handle]);

  useEffect(() => {
    send(`${base}/unlock`, "GET").then(async (r) => {
      if (!r.ok) { setSt(null); return; }
      const j = (await r.json()) as { unlocked: boolean; ttl: number; by: "admin" | "manager" };
      setSt({ unlocked: j.unlocked, by: j.by }); setTtl(j.unlocked ? j.ttl : 0);
      if (j.unlocked) await loadList();
    }).catch(() => setSt(null));
  }, [base, loadList, setTtl]);

  // 残り時間を数え、0になったらロックする
  useEffect(() => {
    if (!st?.unlocked || !until) return;
    const tick = () => {
      const sec = Math.ceil((until - Date.now()) / 1000);
      if (sec <= 0) lockLocal("一定時間が過ぎたため、パスワード管理をロックしました。");
      else setLeft(sec);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [st?.unlocked, until, lockLocal]);
  // 画面を離れたら（タブの切り替え・最小化）、表示中のパスワードを隠す
  useEffect(() => {
    const h = () => { if (document.visibilityState === "hidden") setShown({}); };
    document.addEventListener("visibilitychange", h);
    return () => { document.removeEventListener("visibilitychange", h); timers.current.forEach((x) => window.clearTimeout(x)); };
  }, []);

  async function unlock() {
    if (busy || !pw) return;
    setBusy(true); setUErr("");
    try {
      const r = await send(`${base}/unlock`, "POST", { password: pw });
      setPw("");
      if (r.status === 429) { setUErr(((await r.json().catch(() => ({}))) as { message?: string }).message ?? "失敗が続いたため、しばらく受け付けません。"); return; }
      if (!r.ok) { setUErr(st?.by === "admin" ? "管理者コードが違います。" : "店長用パスワードが違います。"); return; }
      const j = (await r.json().catch(() => ({}))) as { ttl?: number };
      setTtl(j.ttl ?? UNLOCK_TTL); // 自動ロックの時刻を先に決めてから、ロック解除の表示にする
      setSt((s) => (s ? { ...s, unlocked: true } : s));
      await loadList();
    } finally { setBusy(false); }
  }
  async function lock() { await send(`${base}/unlock`, "DELETE").catch(() => {}); lockLocal(); }

  const keyOf = (scope: string, e: VaultPublic) => `${scope}:${e.id}`;
  async function reveal(scope: string, e: VaultPublic, purpose: "show" | "copy"): Promise<string | null> {
    const r = hq ? await send(`${base}/reveal`, "POST", { scope, eid: e.id, purpose }) : await send(`${base}/${e.id}/reveal`, "POST", { purpose });
    if (handle(r)) return null;
    if (r.status === 429) { notify("パスワードの表示が続いたため、しばらく受け付けません。"); return null; }
    if (!r.ok) { notify("パスワードを取り出せませんでした。"); return null; }
    return ((await r.json()) as { password: string }).password;
  }
  const hide = (k: string) => setShown(({ [k]: _, ...rest }) => rest);
  async function toggleShow(scope: string, e: VaultPublic) {
    const k = keyOf(scope, e);
    if (shown[k] !== undefined) { hide(k); return; }
    const p = await reveal(scope, e, "show");
    if (p === null) return;
    setShown((s) => ({ ...s, [k]: p }));
    timers.current.push(window.setTimeout(() => hide(k), REVEAL_MS));
  }
  async function copy(key: string, text: string) {
    if (!(await copyText(text))) { notify("コピーできませんでした。"); return false; }
    setCopied(key); window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    return true;
  }
  async function copyPw(scope: string, e: VaultPublic) {
    const k = keyOf(scope, e);
    const p = shown[k] ?? (await reveal(scope, e, "copy"));
    if (p === null || !(await copy(k + ":pw", p))) return;
    // 30秒後にクリップボードを空にする（ブラウザが許すときだけ）
    timers.current.push(window.setTimeout(() => { navigator.clipboard?.writeText("").catch(() => {}); }, REVEAL_MS));
    notify(`「${e.service}」のパスワードをコピーしました。30秒後にクリップボードを空にします。`);
  }

  /** 店舗のログイン情報のパスワードを取り出す（表示・コピー） */
  async function revealLogin(id: string, field: "pass" | "staffPass", purpose: "show" | "copy"): Promise<string | null> {
    const r = await send(`${base}/reveal`, "POST", { scope: "login", store: id, field, purpose });
    if (handle(r)) return null;
    if (r.status === 429) { notify("パスワードの表示が続いたため、しばらく受け付けません。"); return null; }
    if (!r.ok) { notify("パスワードを取り出せませんでした。"); return null; }
    return ((await r.json()) as { password: string }).password;
  }
  async function toggleLogin(id: string, field: "pass" | "staffPass") {
    const k = `login:${id}:${field}`;
    if (shown[k] !== undefined) { hide(k); return; }
    const p = await revealLogin(id, field, "show");
    if (p === null) return;
    setShown((s) => ({ ...s, [k]: p }));
    timers.current.push(window.setTimeout(() => hide(k), REVEAL_MS));
  }
  async function copyLogin(l: Login, field: "pass" | "staffPass") {
    const k = `login:${l.id}:${field}`;
    const p = shown[k] ?? (await revealLogin(l.id, field, "copy"));
    if (p === null || !(await copy(k + ":pw", p))) return;
    timers.current.push(window.setTimeout(() => { navigator.clipboard?.writeText("").catch(() => {}); }, REVEAL_MS));
    notify(`「${l.name}」の${field === "pass" ? "店長用" : "スタッフ用"}パスワードをコピーしました。30秒後にクリップボードを空にします。`);
  }

  async function add() {
    if (busy) return;
    setBusy(true); setErrs({});
    try {
      const r = await send(base, "POST", form);
      if (handle(r)) return;
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string> };
      if (!r.ok) { setErrs(j.errors ?? { service: "追加できませんでした。" }); return; }
      notify(`「${form.service.trim()}」を追加しました。`); setForm(EMPTY); setAdding(false); await loadList();
    } finally { setBusy(false); }
  }
  async function saveEdit() {
    if (!edit || busy) return;
    setBusy(true);
    try {
      const { password, ...rest } = edit.f;
      const r = await send(`${base}/${edit.eid}`, "PUT", password ? edit.f : rest); // 空なら今のパスワードのまま
      if (handle(r)) return;
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string> };
      if (!r.ok) { setEdit({ ...edit, errs: j.errors ?? { service: "保存できませんでした。" } }); return; }
      hide(`${own}:${edit.eid}`); setEdit(null); notify("保存しました。"); await loadList();
    } finally { setBusy(false); }
  }
  async function remove(e: VaultPublic) {
    if (del !== e.id) { setDel(e.id); return; }
    setDel(null);
    const r = await send(`${base}/${e.id}`, "DELETE");
    if (handle(r)) return;
    notify(r.ok ? `「${e.service}」を削除しました。` : "削除できませんでした。");
    await loadList();
  }

  const qq = norm(q.trim());
  const view = useMemo(() => list.filter((e) => hit(e, qq)), [list, qq]);
  const gview = useMemo(() => groups.filter((g) => scopeF === "*" || scopeF === g.id).map((g) => ({ ...g, entries: g.entries.filter((e) => hit(e, qq, g.name)) })), [groups, scopeF, qq]);
  const showOwn = !hq || scopeF === "*" || scopeF === "hq";
  const storeTotal = groups.reduce((a, g) => a + g.entries.length, 0);
  const lview = logins.filter((l) => (scopeF === "*" || scopeF === l.id) && (!qq || norm(`${l.name} ${l.id} 店舗管理画面 ログイン`).includes(qq)));
  /** 店舗のログイン情報の1行（パスワード） */
  const loginPw = (l: Login, field: "pass" | "staffPass") => {
    const k = `login:${l.id}:${field}`, has = field === "pass" ? l.pass : l.staff === "known";
    if (!has) return field === "staffPass" && l.staff === "off" ? <span className="mute">スタッフのログインは停止中</span> : <span className="pv-unk" title="この機能より前に設定したパスワードは、元に戻せない形で保存されているため表示できません。店舗管理でパスワードを設定し直すと、ここに登録されます。">未登録（店舗管理で設定し直すと登録されます）</span>;
    return <>
      <code className="pv-secret">{shown[k] ?? "••••••••••"}</code>
      <button className="pv-mini" onClick={() => toggleLogin(l.id, field)}>{shown[k] !== undefined ? "隠す" : "表示"}</button>
      <button className="pv-mini" onClick={() => copyLogin(l, field)}>{copied === k + ":pw" ? "✓" : "コピー"}</button>
    </>;
  };

  /** 1件分のカード。editable なら編集・削除ボタンを出す */
  const card = (scope: string, e: VaultPublic, editable: boolean, storeName?: string) => {
    const k = keyOf(scope, e);
    return (
      <div className="pv-card" key={k}>
        <div className="pv-title">
          <b>{e.service}{storeName && <span className="pv-store">{storeName}</span>}</b>
          {editable && <span className="pv-ops">
            <button onClick={() => { setEdit({ eid: e.id, f: { service: e.service, loginId: e.loginId, password: "", url: e.url, email: e.email, phone: e.phone, note: e.note }, errs: {} }); setDel(null); }}>編集</button>
            <button className={del === e.id ? "danger" : ""} onClick={() => remove(e)} onBlur={() => setDel(null)}>{del === e.id ? "本当に削除" : "削除"}</button>
          </span>}
        </div>
        <dl className="pv-dl">
          <dt>ID</dt><dd>{e.loginId ? <><code>{e.loginId}</code><button className="pv-mini" onClick={() => copy(k + ":id", e.loginId)}>{copied === k + ":id" ? "✓" : "コピー"}</button></> : <span className="mute">–</span>}</dd>
          <dt>パスワード</dt><dd>{e.hasPw ? <>
            <code className="pv-secret">{shown[k] ?? "••••••••••"}</code>
            <button className="pv-mini" onClick={() => toggleShow(scope, e)}>{shown[k] !== undefined ? "隠す" : "表示"}</button>
            <button className="pv-mini" onClick={() => copyPw(scope, e)}>{copied === k + ":pw" ? "✓" : "コピー"}</button>
          </> : <span className="mute">未登録</span>}</dd>
          <dt>URL</dt><dd>{e.url ? (safeUrl(e.url) ? <a href={safeUrl(e.url)!} target="_blank" rel="noopener noreferrer">{e.url}</a> : e.url) : <span className="mute">–</span>}</dd>
          <dt>メール</dt><dd>{e.email || <span className="mute">–</span>}</dd>
          <dt>電話番号</dt><dd>{e.phone ? <a href={telHref(e.phone)}>{e.phone}</a> : <span className="mute">–</span>}</dd>
          {e.note && <><dt>備考</dt><dd className="vd-note">{e.note}</dd></>}
        </dl>
      </div>
    );
  };

  if (!st) return null;
  const who = st.by === "admin" ? "管理者コード" : "店長用パスワード";
  return (
    <section className="pv">
      <div className="pv-head">
        <h2>パスワード管理</h2>
        {st.unlocked && <div className="pv-timer"><span>🔓 ロック解除中（あと {mmss(left)} で自動ロック）</span><button onClick={lock}>今すぐロック</button></div>}
      </div>
      {!st.unlocked ? (
        <div className="pv-lock">
          <div className="pv-ico" aria-hidden>🔒</div>
          <p>{hq ? "本部で使うサービスのID・パスワードと、各店舗で登録されたID・パスワードを、暗号化して保管しています。" : "店舗で使うサービスのID・パスワードを、暗号化して保管しています。"}見る・変えるには、{who}をもう一度入れてください（{UNLOCK_TTL / 60}分間だけ有効）。</p>
          <form className="pv-form" onSubmit={(e) => { e.preventDefault(); void unlock(); }}>
            <input type="password" autoComplete="off" value={pw} onChange={(e) => { setPw(e.target.value); setUErr(""); }} placeholder={who} aria-label={who} />
            <button className="primary" disabled={busy || !pw}>ロック解除</button>
          </form>
          {uErr && <p className="warn">{uErr}</p>}
          <Note>{hq ? "本部で登録したものは、店舗には表示されません。" : "スタッフには表示されません。"}表示・コピー・変更はすべて操作ログに記録されます。</Note>
        </div>
      ) : <>
        {!dataKey && <p className="warn">環境変数 DATA_KEY が設定されていないため、SESSION_SECRET から作った鍵で暗号化しています。DATA_KEY（32文字以上）の設定をおすすめします（README の「環境変数」）。</p>}
        <div className="acc-bar">
          <label className="inline">検索<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder={hq ? "サービス名・ID・URL・メール・備考・店舗名" : "サービス名・ID・URL・メール・備考"} /></label>
          {hq && <label className="inline">表示<select value={scopeF} onChange={(e) => setScopeF(e.target.value)}>
            <option value="*">本部とすべての店舗</option><option value="hq">本部だけ</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select></label>}
          <span className="sub">{hq ? `本部 ${list.length}件・店舗 ${storeTotal}件` : q ? `${view.length}件（全 ${list.length}件）` : `${list.length}件`}</span>
        </div>

        {showOwn && <>
          <div className="pv-sec">
            <h3>{hq ? "本部のパスワード" : "この店舗のパスワード"}<span className="pv-cnt">{view.length}件</span></h3>
            <button className="primary" onClick={() => { setAdding((x) => !x); setErrs({}); }}>{adding ? "追加をやめる" : "＋ 追加"}</button>
          </div>
          {hq && <p className="sub pv-hint">本部で登録したものは本部だけで使い、店舗の画面には表示されません。</p>}
          {adding && (
            <div className="pv-add">
              <Fields f={form} set={(f) => { setForm(f); setErrs({}); }} errs={errs} editing={false} />
              <div className="vd-btns"><button onClick={() => { setAdding(false); setForm(EMPTY); }}>キャンセル</button><button className="primary" disabled={busy} onClick={add}>追加</button></div>
            </div>
          )}
          {list.length === 0 && !adding && <Empty icon="list" title="まだ登録されていません">「＋ 追加」から登録してください。</Empty>}
          {list.length > 0 && !view.length && <p className="sub">「{q}」に当てはまるものはありません。</p>}
          <div className="pv-list">
            {view.map((e) => edit?.eid === e.id ? (
              <div className="pv-card editing" key={"edit:" + e.id}>
                <Fields f={edit.f} set={(f) => setEdit({ ...edit, f })} errs={edit.errs} editing />
                <div className="vd-btns"><button onClick={() => setEdit(null)}>キャンセル</button><button className="primary" disabled={busy} onClick={saveEdit}>保存</button></div>
              </div>
            ) : card(own, e, true))}
          </div>
        </>}

        {hq && scopeF !== "hq" && <>
          <div className="pv-sec"><h3>店舗管理画面のログイン情報<span className="pv-cnt">{lview.length}店舗</span></h3></div>
          <p className="sub pv-hint">各店舗の店舗管理画面に入るための店舗IDとパスワードです。店舗を追加したとき・パスワードを変えたとき（本部・店長のどちらが変えても）に自動で登録されます。店舗には表示されません。</p>
          <div className="pv-list">
            {lview.map((l) => (
              <div className="pv-card pv-login" key={"login:" + l.id}>
                <div className="pv-title"><b>{l.name}</b><a className="btnlink pv-open" href={`/stores/${l.id}`} target="_blank" rel="noopener noreferrer">開く</a></div>
                <dl className="pv-dl">
                  <dt>URL</dt><dd><code>{storeUrl(l.id)}</code><button className="pv-mini" onClick={() => copy(`login:${l.id}:url`, storeUrl(l.id))}>{copied === `login:${l.id}:url` ? "✓" : "コピー"}</button></dd>
                  <dt>店舗ID</dt><dd><code>{l.id}</code><button className="pv-mini" onClick={() => copy(`login:${l.id}:id`, l.id)}>{copied === `login:${l.id}:id` ? "✓" : "コピー"}</button></dd>
                  <dt>店長用</dt><dd>{loginPw(l, "pass")}</dd>
                  <dt>スタッフ用</dt><dd>{loginPw(l, "staffPass")}</dd>
                </dl>
              </div>
            ))}
            {!lview.length && <p className="sub">{q ? "当てはまる店舗はありません。" : "店舗がありません。"}</p>}
          </div>

          <div className="pv-sec"><h3>各店舗のパスワード<span className="pv-cnt">{gview.reduce((a, g) => a + g.entries.length, 0)}件</span></h3></div>
          <p className="sub pv-hint">各店舗の「取引先・パスワード」画面で登録されたものです。本部では見るだけで、追加・変更は各店舗の画面で行います。</p>
          {gview.map((g) => (
            <div className="pv-group" key={g.id}>
              <div className="pv-ghead"><b>{g.name}</b><span className="pv-cnt">{g.entries.length}件</span><a className="btnlink" href={`/stores/${g.id}/vendors`} target="_blank" rel="noopener noreferrer">店舗の画面で編集</a></div>
              {g.entries.length ? <div className="pv-list">{g.entries.map((e) => card(g.id, e, false))}</div>
                : <p className="sub">{q ? "当てはまるものはありません。" : "まだ登録されていません。"}</p>}
            </div>
          ))}
          {!gview.length && <p className="sub">店舗がありません。</p>}
        </>}
        <Note>パスワードは表示してから30秒で隠れます（ほかのタブに切り替えたときも隠れます）。コピーしたパスワードは30秒後にクリップボードから消します（ブラウザが許す場合）。共用の端末では、使い終わったら「今すぐロック」を押してください。</Note>
      </>}
    </section>
  );
}
