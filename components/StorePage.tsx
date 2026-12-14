"use client";
import { useEffect, useState } from "react";
import { NEXT_PAGES, ROLE_LABEL, Role, STORE_PAGES, canManage } from "./StoreShell";
import Icon from "./Icon";

type Phase = "loading" | "notfound" | "error" | "login" | "home";

const PW_ERR: Record<string, string> = {
  bad_password: "パスワードは6文字以上にしてください。",
  same_password: "店長用とスタッフ用は、別のパスワードにしてください。",
  forbidden: "パスワードを変更できるのは、店長と本部だけです。",
};

/** この端末に残っている、この店舗の控え（オフライン用）を消す */
export function clearCache(id: string) {
  try {
    const pre = (process.env.NEXT_PUBLIC_STORE_KEY || "nikkei-hyo-next-v1") + ":" + id;
    [localStorage, sessionStorage].forEach((st) => Object.keys(st).filter((k) => k === pre || k.startsWith(pre + ":")).forEach((k) => st.removeItem(k)));
  } catch { /* 使えない環境では何もしない */ }
}

/** ?next= で指定された、ログインのあとに移るページ（決まったページだけ。ほかのサイトへは移らない） */
const nextPage = () => { try { const n = new URLSearchParams(location.search).get("next") ?? ""; return (NEXT_PAGES as readonly string[]).includes(n) ? n : ""; } catch { return ""; } };

/** 店舗ページ：店舗IDとパスワードでログインし、日計表・シフト・棚卸へ進む */
export default function StorePage({ id }: { id: string }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("staff");
  const [hasStaff, setHasStaff] = useState(false);
  const [loginId, setLoginId] = useState(id);
  const [pw, setPw] = useState("");
  const [warn, setWarn] = useState("");

  /** ログイン済みなら店舗名と役割を受け取る（店舗名は、ログインしてから表示する。店舗IDがあるかどうかを外から分からないように） */
  async function session() {
    const s = await fetch(`/api/stores/${id}/session`, { cache: "no-store", credentials: "same-origin" });
    if (s.status >= 500) { setPhase("error"); return; }
    const j = s.ok ? ((await s.json()) as { ok: boolean; name: string | null; role: Role | null; hasStaff: boolean }) : null;
    if (j?.ok && j.role) {
      const nx = nextPage();
      if (nx) { window.location.replace(`/stores/${id}/${nx}`); return; } // 希望シフト提出などのURLから来たときは、そのページへ
      setName(j.name ?? ""); setRole(j.role); setHasStaff(j.hasStaff); setPhase("home");
    } else { setName(""); setPhase("login"); }
  }

  useEffect(() => {
    (async () => {
      try {
        await session();
      } catch { setPhase("error"); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function login() {
    setWarn("");
    const r = await fetch(`/api/stores/${id}/login`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: loginId, password: pw }) });
    if (r.ok) { setPw(""); await session(); }
    else if (r.status === 429) setWarn(((await r.json().catch(() => ({}))) as { message?: string }).message ?? "失敗が続いたため、しばらくログインできません。");
    else setWarn("店舗IDまたはパスワードが違います。");
  }
  async function logout() {
    await fetch(`/api/stores/${id}/logout`, { method: "POST", credentials: "same-origin" });
    clearCache(id);
    if (role === "admin") { window.location.href = "/"; return; }
    setPhase("login");
  }

  if (phase === "loading") return <main><h1>店舗ページ</h1><p className="sub">読み込み中…</p></main>;
  if (phase === "notfound") return <main><h1>店舗ページ</h1><p className="warn big">この店舗は見つかりません。</p><p><a className="btnlink" href="/">本部（全体管理）へ</a></p></main>;
  if (phase === "error") return <main><h1>店舗ページ</h1><p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") {
    return (
      <main>
        <h1>{name || "店舗ページ"}</h1>
        <section className="auth">
          <h2>店舗ログイン</h2>
          {nextPage() === "submit" && <p className="sub">ログインすると、シフト希望の提出画面に進みます。</p>}
          <label>店舗ID<input type="text" autoComplete="username" value={loginId} onChange={(e) => { setLoginId(e.target.value); setWarn(""); }} /></label>
          <label>パスワード（店長用またはスタッフ用）<input type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => { setPw(e.target.value); setWarn(""); }} onKeyDown={(e) => e.key === "Enter" && login()} /></label>
          {warn && <div className="warn">{warn}</div>}
          <button className="primary" onClick={login}>ログイン</button>
        </section>
        {nextPage() !== "submit" && <p className="sub"><a href="/">← 本部（全体管理）へ</a></p>}
      </main>
    );
  }
  /** メニューの説明（短く） */
  const menu: [string, string, string][] = [
    ["daily", "日計表", "売上・来客・経費・勤務時間の入力と集計"],
    ["shift", "シフト表", "シフトの作成・希望の反映・人件費率"],
    ["inventory", "棚卸", "棚卸の数量・棚卸金額・原価率"],
    ["haccp", "HACCP", "衛生管理の記録・温度・PDF出力"],
    ["vendors", "業者・パスワード", canManage(role) ? "業者の連絡先・パスワード管理" : "業者の担当者・電話番号"],
    ["fl", "FL確認", "コストと請求金額でFL比率を確認"],
    ["annual", "年間一覧", "1年分の数字とグラフ・昨年比"],
  ];
  const desc = Object.fromEntries(menu.map(([k, , d]) => [k, d]));
  return (
    <main className="wide st-main">
      <header className="hq-head">
        <div className="hq-title"><span className="hq-logo"><Icon name="logo" size={26} /></span><div><h1>{name || "店舗ページ"}</h1><span className="hq-sub">店舗ID：{id}</span></div></div>
        <div className="hq-user">
          <span className={"role role-" + role}>{ROLE_LABEL[role]}としてログイン中</span>
          <button className="hq-logout" onClick={logout}><Icon name="logout" size={16} />ログアウト</button>
        </div>
      </header>
      <nav className="st-menu" aria-label="店舗のページ">
        {STORE_PAGES.filter((p) => !p.mgr || canManage(role)).map((p) => (
          <a key={p.k} className={"st-tile " + p.c} href={`/stores/${id}/${p.k}`}>
            <span className="hq-ic"><Icon name={p.icon} size={26} /></span>
            <span className="st-tx"><b>{p.k === "vendors" && !canManage(role) ? "業者一覧" : p.label}</b><small>{desc[p.k]}</small></span>
          </a>
        ))}
      </nav>
      {canManage(role) && <PasswordPanel id={id} hasStaff={hasStaff} onChanged={() => void session()} />}
      {role === "admin" && <p className="sub"><a className="btnlink" href="/">← 本部（全体管理）へ</a></p>}
    </main>
  );
}

/** 店長用・スタッフ用パスワードの変更（店長・本部のみ） */
function PasswordPanel({ id, hasStaff, onChanged }: { id: string; hasStaff: boolean; onChanged: () => void }) {
  const [mgr, setMgr] = useState("");
  const [stf, setStf] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(kind: "manager" | "staff", password: string) {
    setMsg(null);
    const r = await fetch(`/api/stores/${id}/access`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, password }) });
    if (r.ok) {
      setMgr(""); setStf("");
      setMsg({ ok: true, text: kind === "manager" ? "店長用パスワードを変更しました。" : password ? "スタッフ用パスワードを設定しました。" : "スタッフのログインを停止しました。" });
      onChanged();
      return;
    }
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    setMsg({ ok: false, text: PW_ERR[j.error ?? ""] ?? "変更できませんでした。" });
  }
  return (
    <section>
      <h2>ログインの設定</h2>
      <p className="note">スタッフ用パスワードでログインした人は、日計表の入力・シフト希望の提出・棚卸ができます。給与・時給・人件費・目標などの設定は見られません。</p>
      <div className="add-form pw-row">
        <label>店長用パスワード（6文字以上）<input type="password" autoComplete="new-password" value={mgr} onChange={(e) => setMgr(e.target.value)} /></label>
        <button onClick={() => save("manager", mgr)} disabled={!mgr}>変更</button>
      </div>
      <div className="add-form pw-row">
        <label>スタッフ用パスワード（{hasStaff ? "設定済み" : "未設定"}）<input type="password" autoComplete="new-password" value={stf} onChange={(e) => setStf(e.target.value)} /></label>
        <button onClick={() => save("staff", stf)} disabled={!stf}>{hasStaff ? "変更" : "設定"}</button>
        {hasStaff && <button onClick={() => save("staff", "")}>スタッフのログインを停止</button>}
      </div>
      {msg && <div className={msg.ok ? "okmsg" : "warn"}>{msg.text}</div>}
    </section>
  );
}
