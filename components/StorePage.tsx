"use client";
import { useEffect, useState } from "react";

type Phase = "loading" | "notfound" | "error" | "login" | "home";

/** 店舗ページ：店舗IDとパスワードでログインしてから、日計表へ進む */
export default function StorePage({ id }: { id: string }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [name, setName] = useState("");
  const [loginId, setLoginId] = useState(id);
  const [pw, setPw] = useState("");
  const [warn, setWarn] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/api/stores/${id}`, { cache: "no-store", credentials: "same-origin" });
        if (r.status === 404) { setPhase("notfound"); return; }
        if (!r.ok) { setPhase("error"); return; }
        setName(((await r.json()) as { name: string }).name);
        const s = await fetch(`/api/stores/${id}/session`, { cache: "no-store", credentials: "same-origin" });
        setPhase(s.ok && ((await s.json()) as { ok: boolean }).ok ? "home" : "login");
      } catch { setPhase("error"); }
    })();
  }, [id]);

  async function login() {
    setWarn("");
    const r = await fetch(`/api/stores/${id}/login`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: loginId, password: pw }) });
    if (r.ok) { setPw(""); setPhase("home"); } else setWarn("店舗IDまたはパスワードが違います。");
  }
  async function logout() {
    await fetch(`/api/stores/${id}/logout`, { method: "POST", credentials: "same-origin" });
    setPhase("login");
  }

  if (phase === "loading") return <main><h1>店舗ページ</h1><p className="sub">読み込み中…</p></main>;
  if (phase === "notfound") return <main><h1>店舗ページ</h1><p className="warn big">この店舗は見つかりません。</p><p><a className="btnlink" href="/">全体管理へ</a></p></main>;
  if (phase === "error") return <main><h1>店舗ページ</h1><p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") {
    return (
      <main>
        <h1>{name}</h1>
        <section className="auth">
          <h2>店舗ログイン</h2>
          <label>店舗ID<input type="text" autoComplete="username" value={loginId} onChange={(e) => { setLoginId(e.target.value); setWarn(""); }} /></label>
          <label>パスワード<input type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => { setPw(e.target.value); setWarn(""); }} onKeyDown={(e) => e.key === "Enter" && login()} /></label>
          {warn && <div className="warn">{warn}</div>}
          <button className="primary" onClick={login}>ログイン</button>
        </section>
        <p className="sub"><a href="/">← 全体管理へ</a></p>
      </main>
    );
  }
  return (
    <main>
      <div className="top"><h1>{name}</h1><button onClick={logout}>ログアウト</button></div>
      <section className="store-home">
        <p className="sub">店舗ID：{id}</p>
        <a className="btnlink primary huge" href={`/stores/${id}/daily`}>日計表を開く</a>
      </section>
      <p className="sub"><a href="/">← 全体管理へ</a></p>
    </main>
  );
}
