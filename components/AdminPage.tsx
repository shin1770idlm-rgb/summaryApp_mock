"use client";
import { useCallback, useEffect, useState } from "react";

type Store = { id: string; name: string; createdAt: number };
type Phase = "loading" | "login" | "ready" | "error";

const SETUP: Record<string, string> = {
  not_configured: "データベース（Redis）が接続されていません。README の「共有データベース」の手順で接続してください。",
  no_access_code: "環境変数 ACCESS_CODE（管理者コード）が設定されていません。設定して、再デプロイしてください。",
  no_secret: "環境変数 SESSION_SECRET（または ACCESS_CODE）が設定されていません。",
};
const ADD_ERR: Record<string, string> = {
  bad_name: "店舗名を入力してください（40文字まで）。",
  bad_id: "店舗IDは、英小文字・数字・ハイフンで、3〜32文字にしてください（先頭と末尾はハイフン以外）。",
  bad_password: "パスワードは6文字以上にしてください。",
  exists: "その店舗IDは、すでに使われています。",
};

async function post(url: string, body?: unknown) {
  return fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
}

/** 全体管理画面：店舗の一覧・追加・削除。各店舗のページへ入る */
export default function AdminPage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [msg, setMsg] = useState("");
  const [stores, setStores] = useState<Store[]>([]);
  const [code, setCode] = useState("");
  const [warn, setWarn] = useState("");
  const [form, setForm] = useState({ name: "", id: "", password: "" });
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/stores", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setMsg(SETUP[j.error ?? ""] ?? "サーバーに接続できません。"); setPhase("error"); return; }
      setStores(((await r.json()) as { stores: Store[] }).stores);
      setPhase("ready");
    } catch { setMsg("サーバーに接続できません。"); setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function login() {
    setWarn("");
    const r = await post("/api/admin/login", { code });
    if (r.ok) { setCode(""); await load(); } else setWarn("管理者コードが違います。");
  }
  async function logout() { await post("/api/admin/logout"); setPhase("login"); }
  async function add() {
    setWarn("");
    const r = await post("/api/admin/stores", { name: form.name, id: form.id, password: form.password });
    if (r.ok) { setForm({ name: "", id: "", password: "" }); await load(); return; }
    if (r.status === 401) { setPhase("login"); return; }
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    setWarn(ADD_ERR[j.error ?? ""] ?? "追加できませんでした。");
  }
  async function remove(id: string) {
    if (confirmId !== id) { setConfirmId(id); return; } // 1回目は確認だけ、2回目で削除
    setConfirmId(null);
    const r = await fetch(`/api/admin/stores/${id}`, { method: "DELETE", credentials: "same-origin" });
    if (r.status === 401) { setPhase("login"); return; }
    await load();
  }

  if (phase === "loading") return <main><h1>全体管理</h1><p className="sub">読み込み中…</p></main>;
  if (phase === "error") return <main><h1>全体管理</h1><p className="warn big">{msg}</p></main>;
  if (phase === "login") {
    return (
      <main>
        <h1>全体管理</h1>
        <section className="auth">
          <h2>管理者ログイン</h2>
          <label>管理者コード<input type="password" autoComplete="off" autoFocus value={code} onChange={(e) => { setCode(e.target.value); setWarn(""); }} onKeyDown={(e) => e.key === "Enter" && login()} /></label>
          {warn && <div className="warn">{warn}</div>}
          <button className="primary" onClick={login}>ログイン</button>
        </section>
      </main>
    );
  }
  return (
    <main>
      <div className="top"><h1>全体管理</h1><button onClick={logout}>ログアウト</button></div>
      <section>
        <h2>店舗（{stores.length}）</h2>
        {stores.length === 0 && <p className="sub">まだ店舗がありません。下のフォームから追加してください。</p>}
        <div className="stores">
          {stores.map((s) => (
            <div className="store-card" key={s.id}>
              <div className="store-name">{s.name}</div>
              <div className="store-id">店舗ID：{s.id}</div>
              <div className="store-date">登録：{new Date(s.createdAt).toLocaleDateString("ja-JP")}</div>
              <div className="store-btns">
                <a className="btnlink primary" href={`/stores/${s.id}`}>店舗ページを開く</a>
                <button className={confirmId === s.id ? "danger" : ""} onClick={() => remove(s.id)} onBlur={() => setConfirmId(null)}>
                  {confirmId === s.id ? "本当に削除（日計表のデータも消えます）" : "削除"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>店舗を追加</h2>
        <div className="add-form">
          <label>店舗名<input type="text" maxLength={40} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setWarn(""); }} /></label>
          <label>店舗ID（英小文字・数字・ハイフン）<input type="text" value={form.id} onChange={(e) => { setForm({ ...form, id: e.target.value.toLowerCase() }); setWarn(""); }} /></label>
          <label>パスワード（6文字以上）<input type="password" autoComplete="new-password" value={form.password} onChange={(e) => { setForm({ ...form, password: e.target.value }); setWarn(""); }} onKeyDown={(e) => e.key === "Enter" && add()} /></label>
          <button className="primary" onClick={add}>追加</button>
        </div>
        {warn && <div className="warn">{warn}</div>}
      </section>
    </main>
  );
}
