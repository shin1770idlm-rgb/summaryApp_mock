"use client";
import { useEffect, useState } from "react";
import { NEXT_PAGES, ROLE_LABEL, Role, STORE_PAGES, canManage } from "./StoreShell";
import Icon, { type IconName } from "./Icon";
import type { TodoItem, TodoPage } from "@/lib/todo";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import { readCache, writeCache } from "@/lib/cachedJson";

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
  const [biz, setBiz] = useState(""); // 今日の営業日（店舗の「営業日の切り替え時刻」で決まる。今日やることと一緒に届く）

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

  if (phase === "loading") return <main><h1>店舗ページ</h1><Loading /></main>;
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
          <label>パスワード（店長用・スタッフ用、または本部の管理者コード）<input type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => { setPw(e.target.value); setWarn(""); }} onKeyDown={(e) => e.key === "Enter" && login()} /></label>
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
    ["vendors", "取引先・パスワード", canManage(role) ? "取引先の連絡先・パスワード管理" : "取引先の担当者・電話番号"],
    ["fl", "FL確認", "コストと請求金額でFL比率を確認"],
    ["annual", "年間一覧", "1年分の数字とグラフ・昨年比"],
  ];
  const desc = Object.fromEntries(menu.map(([k, , d]) => [k, d]));
  return (
    <main className="wide st-main">
      <header className="hq-head">
        <div className="hq-title"><span className="hq-logo"><Icon name="logo" size={26} /></span><div><h1>{name || "店舗ページ"}</h1><span className="hq-sub">店舗ID：{id}</span></div></div>
        <div className="hq-user">
          {role === "admin" && <a className="btnlink hq-back" href="/" title="本部（全体管理）へ戻る">← <span className="hb-l">本部（全体管理）へ戻る</span><span className="hb-s">本部へ</span></a>}{/* 本部でログイン中は、画面上部から本部に戻れる */}
          <span className={"role role-" + role}>{ROLE_LABEL[role]}としてログイン中</span>
          <button className="hq-logout" onClick={logout}><Icon name="logout" size={16} />ログアウト</button>
        </div>
      </header>
      <ReportButton id={id} biz={biz} />
      <ProgressPanel id={id} manager={canManage(role)} />
      <TodoPanel id={id} onBiz={setBiz} />
      <nav className="st-menu" aria-label="店舗のページ">
        {STORE_PAGES.filter((p) => !p.mgr || canManage(role)).map((p) => (
          <a key={p.k} className={"st-tile " + p.c} href={`/stores/${id}/${p.k}`}>
            <span className="hq-ic"><Icon name={p.icon} size={26} /></span>
            <span className="st-tx"><b>{p.k === "vendors" && !canManage(role) ? "取引先一覧" : p.label}</b><small>{desc[p.k]}</small></span>
          </a>
        ))}
      </nav>
      <InstallTip />
      {canManage(role) && <PasswordPanel id={id} hasStaff={hasStaff} onChanged={() => void session()} />}
    </main>
  );
}

/** 営業実績入力：店舗ページで一番大きいボタン。今日の営業日（店舗の切り替え時刻より前は前の日）の入力画面へ */
function ReportButton({ id, biz }: { id: string; biz: string }) {
  const d = biz ? new Date(+biz.slice(0, 4), +biz.slice(5, 7) - 1, +biz.slice(8, 10)) : null;
  const label = d ? `${d.getMonth() + 1}月${d.getDate()}日（${"日月火水木金土"[d.getDay()]}）` : "";
  return (
    <a className="st-report" href={`/stores/${id}/report`}>
      <span className="st-report-ic"><Icon name="daily" size={34} /></span>
      <span className="st-report-tx"><b>営業実績入力</b><small>{label ? `${label}の` : "今日の"}売上・来客・経費・勤務時間を入力</small></span>
      <span className="st-report-go" aria-hidden="true">›</span>
    </a>
  );
}

/** 今月の目標の進み具合（/api/stores/<id>/progress。原価率・人件費率・FL率は店長・本部だけに届く） */
type Progress = {
  month: string; today: number; last: number; days: number;
  sales: number; target: number; doneTarget: number; ly: number;
  cust: number; custT: number; unit: number | null; unitT: number;
  foodRate?: number | null; foodT?: number; laborRate?: number | null; laborT?: number; flRate?: number | null; flT?: number;
};
const yen0 = (v: number) => Math.round(v).toLocaleString("ja-JP");
const pc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "–" : (v * 100).toFixed(1) + "%");

/**
 * 店舗ページの「今月の目標の進み具合」：売上（税抜）の目標に対する実績・達成率と、入力済みの日までの日割り目標との差、
 * このペースでの月末の見込み、来客・客単価。店長・本部には飲食原価率・人件費率・FL率も（目標以内なら緑、超えたら赤）
 */
function ProgressPanel({ id, manager }: { id: string; manager: boolean }) {
  const [p, setP] = useState<Progress | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    const ck = `${id}:progress`; // 店舗のログアウトで消える控え
    const c = readCache<Progress>(ck);
    if (c) setP(c);
    const load = () => fetch(`/api/stores/${id}/progress`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Progress) => { if (alive) { setP(j); setErr(false); writeCache(ck, j); } })
      .catch(() => { if (alive) setErr(true); });
    void load();
    const on = () => { if (!document.hidden) void load(); }; // ほかの画面で入力して戻ったときに最新にする
    document.addEventListener("visibilitychange", on); window.addEventListener("focus", on);
    return () => { alive = false; document.removeEventListener("visibilitychange", on); window.removeEventListener("focus", on); };
  }, [id]);
  if (!p) return err ? null : <section className="prog" aria-label="今月の目標の進み具合"><Loading rows={2} label="今月の進み具合を読み込んでいます…" /></section>;
  const mo = +p.month.slice(5);
  const rate = p.target > 0 ? p.sales / p.target : NaN;            // 月の目標に対する達成率
  const pace = p.doneTarget > 0 ? p.sales / p.doneTarget : NaN;     // 入力済みの日までの日割り目標に対する達成率
  const expect = p.target > 0 ? Math.min(1, p.doneTarget / p.target) : 0; // 今の時点で届いているはずの割合（バーの目印）
  const land = p.last > 0 ? (p.sales / p.last) * p.days : NaN;      // このペースでの月末の見込み
  const diff = p.sales - p.doneTarget;
  const good = Number.isFinite(pace) && pace >= 1;
  const cr = p.custT > 0 ? p.cust / p.custT : NaN;
  const kpi = (label: string, v: number | null | undefined, t: number | undefined) => {
    const ok = v != null && Number.isFinite(v) && t != null && t > 0 ? v * 100 <= t : null;
    return <div className={"prog-k" + (ok === true ? " ok" : ok === false ? " ng" : "")}><span>{label}</span><b>{pc(v)}</b><small>目標 {t ? t + "%" : "–"}</small></div>;
  };
  return (
    <section className="prog" aria-label="今月の目標の進み具合">
      <h2>{mo}月の目標の進み具合<small>{p.last > 0 ? `${mo}月${p.last}日まで入力済み（${p.days}日中）` : "まだ入力がありません"}</small></h2>
      <div className="prog-main">
        <div className="prog-head">
          <span className="prog-l">売上（税抜）</span>
          <b className="prog-v">{yen0(p.sales)}<small>円</small></b>
          <span className="prog-t">{p.target > 0 ? <>目標 {yen0(p.target)}円　達成率 <b>{pc(rate)}</b></> : "月の売上目標が未設定です"}</span>
        </div>
        {p.target > 0 && <div className="prog-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, rate || 0) * 100)} aria-label="売上目標の達成率">
          <span className={"prog-fill" + (good ? " ok" : p.last > 0 ? " ng" : "")} style={{ width: `${Math.min(100, (rate || 0) * 100)}%` }} />
          {p.last > 0 && <span className="prog-mark" style={{ left: `${expect * 100}%` }} title={`${p.last}日までの日割り目標`} />}
        </div>}
        {p.target > 0 && p.last > 0 && <ul className="prog-lines">
          <li className={good ? "ok" : "ng"}>{p.last}日までの日割り目標（バーの縦線） {yen0(p.doneTarget)}円に対して <b>{diff >= 0 ? "+" : "−"}{yen0(Math.abs(diff))}円</b>（{pc(pace)}）</li>
          <li>このペースだと月末の見込み <b>約{yen0(land)}円</b>（目標の{pc(land / p.target)}）</li>
          {p.ly > 0 && <li>昨年同日までの売上 {yen0(p.ly)}円（昨年比 {pc(p.sales / p.ly)}）</li>}
        </ul>}
      </div>
      <div className="prog-kpis">
        <div className={"prog-k" + (Number.isFinite(cr) && p.last > 0 ? (p.cust >= p.custT * (p.doneTarget / (p.target || 1)) ? " ok" : " ng") : "")}>
          <span>来客</span><b>{yen0(p.cust)}人</b><small>目標 {p.custT > 0 ? `${yen0(p.custT)}人（${pc(cr)}）` : "–"}</small>
        </div>
        <div className={"prog-k" + (p.unit != null && p.unitT > 0 ? (p.unit >= p.unitT ? " ok" : " ng") : "")}>
          <span>客単価（税抜）</span><b>{p.unit != null ? yen0(p.unit) + "円" : "–"}</b><small>目標 {p.unitT > 0 ? yen0(p.unitT) + "円" : "–"}</small>
        </div>
        {manager && <>{kpi("飲食原価率", p.foodRate, p.foodT)}{kpi("人件費率", p.laborRate, p.laborT)}{kpi("FL率", p.flRate, p.flT)}</>}
      </div>
      <a className="prog-go" href={`/stores/${id}/daily`}>日計表で詳しく見る ›</a>
    </section>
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
      <Note>スタッフ用パスワードでログインした人は、日計表の入力・シフト希望の提出・棚卸ができます。給与・時給・人件費・目標などの設定は見られません。</Note>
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

const TODO_ICON: Record<TodoPage, IconName> = { daily: "daily", shift: "shift", inventory: "inventory", haccp: "haccp", submit: "shift" };
const LEVEL_LABEL = { late: "遅れ", today: "今日", info: "お知らせ" } as const;

/** 今日やること：日計表・HACCP・棚卸・シフトの、やり残しの作業。押すとその画面へ移る */
function TodoPanel({ id, onBiz }: { id: string; onBiz?: (biz: string) => void }) {
  const [items, setItems] = useState<TodoItem[] | null>(null);
  const [today, setToday] = useState("");
  const [err, setErr] = useState(false);
  /** 中身を出すか（本部の要対応と同じく、最初は隠して件数とボタンだけを出す） */
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let alive = true;
    const ck = `${id}:todo`; // 店舗のログアウトで消える控え
    const c = readCache<{ today: string; bizToday?: string; items: TodoItem[] }>(ck);
    if (c) { setItems(c.items); setToday(c.today); if (c.bizToday) onBiz?.(c.bizToday); }
    const load = () => fetch(`/api/stores/${id}/todo`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { today: string; bizToday?: string; items: TodoItem[] }) => { if (alive) { setItems(j.items); setToday(j.today); if (j.bizToday) onBiz?.(j.bizToday); setErr(false); writeCache(ck, j); } })
      .catch(() => { if (alive) setErr(true); });
    void load();
    const on = () => { if (!document.hidden) void load(); }; // 画面に戻ったとき（ほかの画面で入力したあと）に最新にする
    document.addEventListener("visibilitychange", on); window.addEventListener("focus", on);
    return () => { alive = false; document.removeEventListener("visibilitychange", on); window.removeEventListener("focus", on); };
  }, [id]);
  if (err && !items) return null; // 読み込めないときは出さない（メニューはそのまま使える）
  const [, mo, d] = today.split("-");
  const lv = (l: TodoItem["level"]) => (items ?? []).filter((t) => t.level === l).length;
  const toggle = <button type="button" className="hqt-toggle" aria-expanded={shown} onClick={() => setShown((x) => !x)}>{shown ? "やることを隠す ▴" : "やることを表示 ▾"}</button>;
  if (!shown) return (
    <section className="todo todo-closed" aria-label="今日やること">
      <h2>今日やること{today && <small>{+mo}月{+d}日</small>}
        {items === null ? <span className="hqt-cnt sub">確認しています…</span>
          : items.length === 0 ? <span className="hqt-cnt ok">✓ なし</span>
          : <span className="hqt-cnt">{(Object.keys(LEVEL_LABEL) as TodoItem["level"][]).map((l) => lv(l) > 0 && <span key={l} className={"todo-lv lv-" + l}>{LEVEL_LABEL[l]} {lv(l)}件</span>)}</span>}
        {toggle}</h2>
    </section>
  );
  return (
    <section className="todo" aria-label="今日やること">
      <h2>今日やること{today && <small>{+mo}月{+d}日</small>}{items && items.length > 0 && <span className="todo-n">あと {items.length}件</span>}{toggle}</h2>
      {items === null ? <Loading rows={3} label="確認しています…" />
        : items.length === 0 ? <p className="todo-done">✓ いまやることはありません。おつかれさまです。</p>
        : <ul className="todo-list">{items.map((t) => (
          <li key={t.key}>
            <a className={"todo-it lv-" + t.level} href={t.key === "daily-today" ? `/stores/${id}/report` : `/stores/${id}/${t.page}`}>
              <span className="todo-ic"><Icon name={TODO_ICON[t.page]} size={20} /></span>
              <span className="todo-tx"><b>{t.title}</b>{t.detail && <small>{t.detail}</small>}</span>
              <span className={"todo-lv lv-" + t.level}>{LEVEL_LABEL[t.level]}</span>
              <span className="todo-go" aria-hidden="true">›</span>
            </a>
          </li>
        ))}</ul>}
    </section>
  );
}

/** スマートフォンで開いたとき：ホーム画面に置く方法を1度だけ案内する（閉じたら出さない。ホーム画面から開いたときも出さない） */
function InstallTip() {
  const KEY = "nikkei:install-tip";
  const [show, setShow] = useState(false);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    try {
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const phone = window.matchMedia("(max-width: 900px)").matches && /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
      setIos(/iPhone|iPad|iPod/.test(navigator.userAgent));
      setShow(phone && !standalone && localStorage.getItem(KEY) !== "1");
    } catch { setShow(false); }
  }, []);
  if (!show) return null;
  const close = () => { setShow(false); try { localStorage.setItem(KEY, "1"); } catch { /* 保存できなくても閉じる */ } };
  return (
    <div className="install-tip" role="note">
      <b>ホーム画面に追加すると、アプリのように開けます</b>
      <span>{ios ? "Safari の下の共有ボタン（□↑）→「ホーム画面に追加」" : "ブラウザの右上のメニュー（︙）→「ホーム画面に追加」または「アプリをインストール」"}</span>
      <button type="button" onClick={close} aria-label="案内を閉じる">閉じる</button>
    </div>
  );
}
