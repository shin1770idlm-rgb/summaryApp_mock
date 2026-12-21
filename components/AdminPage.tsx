"use client";
import { useCallback, useEffect, useState } from "react";
import Dashboard from "./Dashboard";
import ExportPanel from "./ExportPanel";
import AnnualPanel from "./AnnualPanel";
import ImportPanel from "./ImportPanel";
import TargetPanel from "./TargetPanel";
import StoreSettingsPanel, { CompanyInput, FiscalSelect, TYPE_LABEL, companyNames, type StoreType } from "./StoreSettingsPanel";
import { DEFAULT_FISCAL_END, fiscalLabel, normCompany } from "@/lib/fiscal";
import Icon, { type IconName } from "./Icon";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";
import { readCache, writeCache } from "@/lib/cachedJson";

type Tab = "dash" | "annual" | "target" | "stores" | "settings" | "export" | "import";
/** 全体管理画面のタブ（この画面の中で切り替える） */
const HQ_TABS: [Tab, IconName, string][] = [
  ["dash", "dash", "ダッシュボード"], ["annual", "annual", "年間一覧"], ["target", "target", "目標設定"], ["stores", "stores", "店舗管理"],
  ["settings", "settings", "全店舗設定"], ["export", "export", "データ出力（CSV）"], ["import", "import", "CSV取り込み"],
];
/** 管理メニュー（別のページへ移る）。c：アイコンの色 */
const HQ_MENU: { href: string; icon: IconName; label: string; sub: string; c: string }[] = [
  { href: "/admin/accounting", icon: "accounting", label: "経理管理", sub: "経費・請求・送金", c: "c1" },
  { href: "/admin/tax", icon: "tax", label: "税理士提出", sub: "提出シート・棚卸表", c: "c2" },
  { href: "/admin/employees", icon: "employees", label: "社員給与", sub: "台帳・会社設定・手当", c: "c3" },
  { href: "/admin/ingredients", icon: "ingredients", label: "食材管理", sub: "食材・単価・分類", c: "c4" },
  { href: "/admin/vendors", icon: "vendors", label: "業者・パスワード", sub: "連絡先・ログイン情報", c: "c5" },
  { href: "/admin/audit", icon: "audit", label: "操作ログ", sub: "だれが・いつ・何を", c: "c6" },
];

type Store = { id: string; name: string; createdAt: number; hasStaff: boolean; type: StoreType | ""; hidden?: boolean; company: string; fiscalEnd: number | null };
type Phase = "loading" | "login" | "ready" | "error";

const SETUP: Record<string, string> = {
  not_configured: "データベース（Redis）が接続されていません。README の「共有データベース」の手順で接続してください。",
  no_access_code: "環境変数 ACCESS_CODE（管理者コード）が設定されていません。設定して、再デプロイしてください。",
  no_secret: "環境変数 SESSION_SECRET が設定されていないか、短すぎます（24文字以上が必要です）。設定して、再デプロイしてください。",
  weak_access_code: "環境変数 ACCESS_CODE（管理者コード）が短すぎます。12文字以上にして、再デプロイしてください。",
  no_data_key: "環境変数 DATA_KEY（個人情報の暗号化の鍵・32文字以上）が設定されていません。設定して、再デプロイしてください。",
};
const ADD_ERR: Record<string, string> = {
  bad_name: "店舗名を入力してください（40文字まで）。",
  bad_id: "店舗IDは、英小文字・数字・ハイフンで、3〜32文字にしてください（先頭と末尾はハイフン以外）。",
  bad_password: "パスワードは6文字以上にしてください。",
  same_password: "店長用とスタッフ用は、別のパスワードにしてください。",
  exists: "その店舗IDは、すでに使われています。",
  too_many: "店舗は100店舗まで登録できます。",
  bad_type: "区分は「直営店」か「フランチャイズ」を選んでください。",
  bad_company: "運営会社を入力してください（40文字まで）。",
  bad_fiscal: "決算月を選んでください。",
};

async function post(url: string, body?: unknown) {
  return fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
}

/** 本部画面：全店舗のダッシュボードと、店舗の一覧・追加・非表示・パスワード変更 */
export default function AdminPage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [msg, setMsg] = useState("");
  const [stores, setStores] = useState<Store[]>([]);
  const [code, setCode] = useState("");
  const [who, setWho] = useState(() => { try { return localStorage.getItem("nikkei:admin-name") || ""; } catch { return ""; } }); // 担当者名（操作ログ用）
  const [warn, setWarn] = useState("");
  const [form, setForm] = useState({ name: "", id: "", password: "", staffPassword: "", type: "", company: "", fiscalEnd: DEFAULT_FISCAL_END });
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false); // 店舗追加のダイアログを開いているか
  const [added, setAdded] = useState(""); // 追加できたときの知らせ
  const [busy, setBusy] = useState(false);
  const [showHidden, setShowHidden] = useState(false); // 非表示にした店舗も一覧に出す
  const [tab, setTab] = useState<Tab>(() => { try { const v = new URLSearchParams(location.search).get("tab"); return v === "export" || v === "annual" || v === "import" || v === "target" || v === "settings" || v === "stores" ? v : "dash"; } catch { return "dash"; } });
  const [edit, setEdit] = useState<{ id: string; name: string; password: string; staffPassword: string } | null>(null);
  const [editWarn, setEditWarn] = useState("");
  const toLogin = useCallback(() => setPhase("login"), []);

  const load = useCallback(async () => {
    // 前回の店舗の一覧があれば先に出す（ログイン中かどうかは、このあとの読み込みで確かめる）
    const c = readCache<Store[]>("hq:stores");
    if (c) { setStores(c); setPhase((p) => (p === "loading" ? "ready" : p)); }
    try {
      const r = await fetch("/api/admin/stores", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setMsg(SETUP[j.error ?? ""] ?? "サーバーに接続できません。"); setPhase("error"); return; }
      const L = ((await r.json()) as { stores: Store[] }).stores;
      setStores(L); writeCache("hq:stores", L);
      setPhase("ready");
    } catch { setMsg("サーバーに接続できません。"); setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function login() {
    setWarn("");
    if (!who.trim()) { setWarn("担当者名を入力してください（操作ログに記録します）。"); return; }
    try { localStorage.setItem("nikkei:admin-name", who.trim()); } catch { /* 覚えられなくてもログインはできる */ }
    const r = await post("/api/admin/login", { code, name: who.trim() });
    if (r.ok) { setCode(""); await load(); }
    else if (r.status === 429) setWarn(((await r.json().catch(() => ({}))) as { message?: string }).message ?? "失敗が続いたため、しばらくログインできません。");
    else setWarn("管理者コードが違います。");
  }
  async function logout() {
    await post("/api/admin/logout");
    // この端末に残した店舗の控えを消す（共用の端末対策）
    try { const pre = process.env.NEXT_PUBLIC_STORE_KEY || "nikkei-hyo-next-v1"; [localStorage, sessionStorage].forEach((st) => Object.keys(st).filter((k) => k.startsWith(pre + ":")).forEach((k) => st.removeItem(k))); } catch { /* 無視 */ }
    setPhase("login");
  }
  const EMPTY_FORM = { name: "", id: "", password: "", staffPassword: "", type: "", company: "", fiscalEnd: DEFAULT_FISCAL_END };
  async function add() {
    if (busy) return;
    setWarn("");
    if (!normCompany(form.company)) { setWarn(ADD_ERR.bad_company); return; }
    setBusy(true);
    try {
      const r = await post("/api/admin/stores", form);
      if (r.ok) { setAdded(`「${form.name.trim()}」を追加しました。`); setForm(EMPTY_FORM); setAdding(false); await load(); return; }
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setWarn(ADD_ERR[j.error ?? ""] ?? "追加できませんでした。");
    } finally { setBusy(false); }
  }
  const closeAdd = () => {
    if (busy) return;
    if ([form.name, form.id, form.password, form.staffPassword, form.type, form.company].some((v) => v) && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return;
    setAdding(false); setForm(EMPTY_FORM); setWarn("");
  };
  /** 店舗を非表示にする／表示に戻す（削除はしない。日計表などのデータはそのまま残る） */
  async function setHidden(id: string, hidden: boolean) {
    if (hidden && confirmId !== id) { setConfirmId(id); return; } // 非表示は、1回目は確認だけ、2回目で実行
    setConfirmId(null);
    const r = await fetch(`/api/admin/stores/${id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hidden }) });
    if (r.status === 401) { setPhase("login"); return; }
    await load();
  }
  const hiddenN = stores.filter((s) => s.hidden).length;
  const shownStores = stores.filter((s) => showHidden || !s.hidden);

  async function saveEdit() {
    if (!edit) return;
    setEditWarn("");
    const cur = stores.find((s) => s.id === edit.id);
    const body: Record<string, string> = {};
    if (cur && edit.name.trim() !== cur.name) body.name = edit.name;
    if (edit.password) body.password = edit.password;
    if (edit.staffPassword) body.staffPassword = edit.staffPassword;
    if (!Object.keys(body).length) { setEdit(null); return; }
    const r = await fetch(`/api/admin/stores/${edit.id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 401) { setPhase("login"); return; }
    if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setEditWarn(ADD_ERR[j.error ?? ""] ?? "変更できませんでした。"); return; }
    setEdit(null); await load();
  }
  async function stopStaff(id: string) {
    const r = await fetch(`/api/admin/stores/${id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ staffPassword: "" }) });
    if (r.status === 401) { setPhase("login"); return; }
    await load();
  }

  if (phase === "loading") return <main><h1>本部（全体管理）</h1><Loading /></main>;
  if (phase === "error") return <main><h1>本部（全体管理）</h1><p className="warn big">{msg}</p></main>;
  if (phase === "login") {
    return (
      <main>
        <h1>本部（全体管理）</h1>
        <section className="auth">
          <h2>管理者ログイン</h2>
          <label>担当者名（操作ログに記録します）<input type="text" maxLength={20} autoComplete="name" value={who} onChange={(e) => { setWho(e.target.value); setWarn(""); }} /></label>
          <label>管理者コード<input type="password" autoComplete="off" autoFocus value={code} onChange={(e) => { setCode(e.target.value); setWarn(""); }} onKeyDown={(e) => e.key === "Enter" && login()} /></label>
          {warn && <div className="warn">{warn}</div>}
          <button className="primary" onClick={login}>ログイン</button>
        </section>
      </main>
    );
  }
  return (
    <main className="wide">
      {/* 見出し：タイトル・担当者・ログアウト */}
      <header className="hq-head">
        <div className="hq-title"><span className="hq-logo"><Icon name="logo" size={26} /></span><div><h1>本部（全体管理）</h1><span className="hq-sub">店舗管理システム</span></div></div>
        <div className="hq-user">
          {who.trim() && <span className="hq-who"><Icon name="user" size={16} />{who.trim()}</span>}
          <button className="hq-logout" onClick={logout}><Icon name="logout" size={16} />ログアウト</button>
        </div>
      </header>
      {/* 別のページ（管理メニュー） */}
      <nav className="hq-menu" aria-label="管理メニュー">
        {HQ_MENU.map((m) => (
          <a key={m.href} className={"hq-tile " + m.c} href={m.href}>
            <span className="hq-ic"><Icon name={m.icon} size={22} /></span>
            <span className="hq-tx"><b>{m.label}</b><small>{m.sub}</small></span>
          </a>
        ))}
      </nav>
      {/* この画面の中の切り替え（タブ） */}
      <div className="hq-tabs" role="tablist" aria-label="表示の切り替え">
        {HQ_TABS.map(([k, icon, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            <Icon name={icon} size={17} /><span>{label}</span>{k === "stores" && <em className="hq-n">{stores.length - hiddenN}</em>}
          </button>
        ))}
      </div>
      {tab === "dash" ? <Dashboard onUnauthorized={toLogin} /> : tab === "annual" ? <AnnualPanel onUnauthorized={toLogin} /> : tab === "target" ? <TargetPanel onUnauthorized={toLogin} /> : tab === "import" ? <ImportPanel stores={stores} onUnauthorized={toLogin} /> : tab === "export" ? <ExportPanel stores={stores} onUnauthorized={toLogin} /> : tab === "settings" ? <StoreSettingsPanel stores={stores} onUnauthorized={toLogin} onChanged={() => void load()} /> : <>
      <section>
        <div className="hide-head">
          <h2>店舗（{stores.length - hiddenN}）{hiddenN > 0 && <small className="hide-n">ほかに非表示 {hiddenN}</small>}</h2>
          <button className={"hide-toggle" + (showHidden ? " on" : "")} onClick={() => { setShowHidden(!showHidden); setConfirmId(null); }} disabled={!hiddenN && !showHidden}>
            {showHidden ? "非表示店舗を隠す" : `非表示店舗を表示（${hiddenN}）`}
          </button>
          <button className="primary st-addbtn" onClick={() => { setAdding(true); setAdded(""); setWarn(""); }}>＋ 店舗を追加</button>
        </div>
        {added && <div className="okmsg">{added}</div>}
        {stores.length === 0 && <Empty icon="store" title="まだ店舗がありません">「＋ 店舗を追加」から追加してください。</Empty>}
        {stores.length > 0 && !shownStores.length && <p className="sub">表示中の店舗はありません。「非表示店舗を表示」で、非表示にした店舗を見られます。</p>}
        <div className="stores">
          {shownStores.map((s) => (
            <div className={"sc-card" + (s.hidden ? " is-hidden" : "") + (edit?.id === s.id ? " editing" : "")} key={s.id}>
              <div className="sc-top">
                <span className="sc-ic"><Icon name="stores" size={24} /></span>
                <div className="sc-tx"><b>{s.name}</b><small>店舗ID：{s.id}</small></div>
              </div>
              <div className="sc-tags">
                <span className={"sc-tag sc-co" + (s.company ? "" : " none")} title={s.fiscalEnd ? fiscalLabel(s.fiscalEnd) : "決算月が未設定"}>{s.company || "運営会社未設定"}{s.fiscalEnd ? `・${s.fiscalEnd}月決算` : ""}</span>
                <span className={"ss-badge " + (s.type || "none")}>{s.type ? TYPE_LABEL[s.type] : "区分未設定"}</span>
                <span className={"sc-tag" + (s.hasStaff ? " ok" : "")}>{s.hasStaff ? "スタッフログイン可" : "スタッフログイン停止中"}</span>
                {s.hidden && <span className="hid-badge">非表示中</span>}
              </div>
              {edit?.id === s.id ? (
                <div className="edit-box">
                  <label>店舗名<input type="text" maxLength={40} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
                  <label>新しい店長用パスワード（変えないときは空）<input type="password" autoComplete="new-password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></label>
                  <label>新しいスタッフ用パスワード（変えないときは空）<input type="password" autoComplete="new-password" value={edit.staffPassword} onChange={(e) => setEdit({ ...edit, staffPassword: e.target.value })} /></label>
                  {editWarn && <div className="warn">{editWarn}</div>}
                  <div className="sc-sub"><button onClick={() => { setEdit(null); setEditWarn(""); }}>キャンセル</button><button className="primary" onClick={saveEdit}>保存</button></div>
                </div>
              ) : (
                <>
                  <a className="sc-open" href={`/stores/${s.id}`}><Icon name="home" size={20} /><span>店舗管理画面を開く</span><Icon name="arrow" size={18} className="sc-go" /></a>
                  <div className="sc-sub">
                    <button onClick={() => { setEdit({ id: s.id, name: s.name, password: "", staffPassword: "" }); setEditWarn(""); setConfirmId(null); }}><Icon name="key" size={16} /><span>名前・パスワード</span></button>
                    {s.hasStaff && <button onClick={() => stopStaff(s.id)} title="スタッフ用パスワードでのログインを止めます"><Icon name="userOff" size={16} /><span>スタッフ停止</span></button>}
                    {s.hidden
                      ? <button className="sc-show" onClick={() => setHidden(s.id, false)}><Icon name="eye" size={16} /><span>表示に戻す</span></button>
                      : <button className={confirmId === s.id ? "danger" : ""} onClick={() => setHidden(s.id, true)} onBlur={() => setConfirmId(null)} title="一覧から隠します（データは残ります）">
                          <Icon name="eyeOff" size={16} /><span>{confirmId === s.id ? "もう一度押すと非表示" : "非表示"}</span>
                        </button>}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </section>
      {adding && (
        <div className="emp-back" onClick={closeAdd}>
          <div className="emp-modal st-addmodal" role="dialog" aria-label="店舗を追加" onClick={(e) => e.stopPropagation()}>
            <h2>店舗を追加</h2>
            <div className="add-form">
              <label>店舗名<input type="text" maxLength={40} autoFocus value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setWarn(""); }} /></label>
              <label>店舗ID（英小文字・数字・ハイフン）<input type="text" value={form.id} onChange={(e) => { setForm({ ...form, id: e.target.value.toLowerCase() }); setWarn(""); }} /></label>
              <label>店長用パスワード（6文字以上）<input type="password" autoComplete="new-password" value={form.password} onChange={(e) => { setForm({ ...form, password: e.target.value }); setWarn(""); }} /></label>
              <label>運営会社<CompanyInput id="add-co-list" value={form.company} companies={companyNames(stores)} onChange={(v) => { setForm({ ...form, company: v }); setWarn(""); }} /></label>
              <label>決算月<FiscalSelect value={form.fiscalEnd} onChange={(v) => { setForm({ ...form, fiscalEnd: v }); setWarn(""); }} /></label>
              <label>区分<select value={form.type} onChange={(e) => { setForm({ ...form, type: e.target.value }); setWarn(""); }}>
                <option value="">未設定（あとで全店舗設定から選べます）</option><option value="direct">直営店</option><option value="fc">フランチャイズ</option>
              </select></label>
              <label>スタッフ用パスワード（任意）<input type="password" autoComplete="new-password" value={form.staffPassword} onChange={(e) => { setForm({ ...form, staffPassword: e.target.value }); setWarn(""); }} onKeyDown={(e) => e.key === "Enter" && void add()} /></label>
            </div>
            {warn && <div className="warn">{warn}</div>}
            <div className="tools"><button onClick={closeAdd} disabled={busy}>キャンセル</button><button className="primary" disabled={busy} onClick={() => void add()}>追加</button></div>
            <Note>店舗IDは店舗のURL（/stores/店舗ID）にも使い、あとから変えられません。運営会社は登録済みの会社名が候補に出ます（同じ会社は同じ名前で）。運営会社・決算月は、あとから「全店舗設定」で変えられます。決算月はこの店舗の年間一覧の始まり（決算月の翌月から12か月）になります。追加すると、店舗管理画面のログイン情報が本部の「業者・パスワード」のパスワード管理に自動で登録されます。</Note>
          </div>
        </div>
      )}
      </>}
    </main>
  );
}
