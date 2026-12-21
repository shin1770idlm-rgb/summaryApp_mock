"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { findSimilar } from "@/lib/dupcheck";
import SimilarWarn from "./SimilarWarn";
import PayrollPanel from "./PayrollPanel";
import { COMPANY_FIELDS, Company, RATE_FIELDS } from "@/lib/company";
import { ALLOWANCE_SUGGEST, AllowanceType, EmpAllowance, allowanceTotal, empAllowances, grossPay, Employee, GENDERS, POSITIONS, ageOf, ageOn, tenure, tenureLabel, todayJst } from "@/lib/employees";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

type Phase = "loading" | "login" | "ready" | "error";
type Form = { name: string; base: string; hired: string; address: string; birth: string; gender: string; position: string; store: string };
const EMPTY: Form = { name: "", base: "", hired: "", address: "", birth: "", gender: "", position: "なし", store: "" };
type StoreOpt = { id: string; name: string; hidden?: boolean };
const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
const toForm = (e: Employee): Form => ({ name: e.name, base: String(e.base), hired: e.hired, address: e.address, birth: e.birth ?? "", gender: e.gender, position: e.position, store: e.store ?? "" });
const toBody = (f: Form) => ({ ...f, base: f.base === "" ? NaN : Number(f.base.normalize("NFKC").replace(/[,\s]/g, "")) });
const POS_ORDER: Record<string, number> = { 店長: 0, 副店長: 1, なし: 2 };
type Sort = "created" | "store" | "position" | "tenure" | "base" | "gross";

/** 社員の入力欄（追加と編集で共通） */
function Fields({ f, set, errs, stores }: { f: Form; set: (f: Form) => void; errs: Record<string, string>; stores: StoreOpt[] }) {
  const t = f.hired ? tenureLabel(f.hired) : "";
  const E = ({ k }: { k: string }) => (errs[k] ? <span className="ferr">{errs[k]}</span> : null);
  return (
    <div className="emp-form">
      <label>氏名<input type="text" maxLength={30} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /><E k="name" /></label>
      <label>在籍店舗<select value={f.store} onChange={(e) => set({ ...f, store: e.target.value })}>
        <option value="">選んでください</option>
        {stores.filter((s) => !s.hidden || s.id === f.store).map((s) => <option key={s.id} value={s.id}>{s.name}{s.hidden ? "（非表示中）" : ""}</option>)}
        {f.store && !stores.some((s) => s.id === f.store) && <option value={f.store}>{f.store}（見つからない店舗）</option>}
      </select><E k="store" /></label>
      <label>役職<select value={f.position} onChange={(e) => set({ ...f, position: e.target.value })}>{POSITIONS.map((p) => <option key={p} value={p}>{p === "なし" ? "なし（一般社員）" : p}</option>)}</select><E k="position" /></label>
      <label>基本給（月額・円）<input type="text" inputMode="numeric" value={f.base} onChange={(e) => set({ ...f, base: e.target.value })} placeholder="250000" /><E k="base" /></label>
      <label>入社日<input type="date" max={todayJst()} value={f.hired} onChange={(e) => set({ ...f, hired: e.target.value })} />
        {t && !errs.hired && <span className="hint">勤続 {t}</span>}<E k="hired" /></label>
      <label>生年月日<input type="date" max={todayJst()} value={f.birth} onChange={(e) => set({ ...f, birth: e.target.value })} />
        {f.birth && !errs.birth && Number.isFinite(ageOn(f.birth)) && <span className="hint">{ageOn(f.birth)}歳</span>}<E k="birth" /></label>
      <label>性別<select value={f.gender} onChange={(e) => set({ ...f, gender: e.target.value })}><option value="">選んでください</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</select><E k="gender" /></label>
      <label className="wide">住所<input type="text" maxLength={120} value={f.address} onChange={(e) => set({ ...f, address: e.target.value })} placeholder="千葉県柏市…" /><E k="address" /></label>
    </div>
  );
}

/** 会社設定：全店舗の日計表・シフト表で使う、社員の勤務形態 */
function CompanySettings({ onUnauthorized, onSaved }: { onUnauthorized: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState<Company | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // 会社設定の欄の表示・非表示（この端末で覚える。最初は隠す）
  const OPEN_KEY = "nikkei:emp-company-open";
  const [open, setOpenState] = useState(false);
  useEffect(() => { try { setOpenState(localStorage.getItem(OPEN_KEY) === "1"); } catch { /* 覚えられなくても動く */ } }, []);
  const setOpen = (v: boolean) => { setOpenState(v); try { localStorage.setItem(OPEN_KEY, v ? "1" : "0"); } catch { /* 無視 */ } };
  const fill = (c: Company) => { setSaved(c); setF(Object.fromEntries([...COMPANY_FIELDS, ...RATE_FIELDS].map(([k]) => [k, String(c[k])]))); };
  useEffect(() => {
    fetch("/api/admin/company", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.status === 401) { onUnauthorized(); return; } if (r.ok) fill(((await r.json()) as { company: Company }).company); })
      .catch(() => setMsg("会社設定を読み込めませんでした。"));
  }, [onUnauthorized]);
  async function save() {
    if (!f || busy) return;
    setBusy(true); setMsg(""); setErrs({});
    try {
      const r = await fetch("/api/admin/company", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string>; company?: Company };
      if (!r.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg("保存できませんでした。"); return; }
      if (j.company) fill(j.company);
      onSaved();
      setMsg("会社設定を保存しました。全店舗の日計表・シフト表は、次に開いたときから新しい設定で計算します。給与計算の色分けは、すぐに新しい基準になります。");
    } finally { setBusy(false); }
  }
  const dirty = !!f && !!saved && [...COMPANY_FIELDS, ...RATE_FIELDS].some(([k]) => f[k] !== String(saved[k]));
  const toggle = () => { if (open && dirty && !window.confirm("保存していない会社設定の変更があります。隠してよいですか？（入力した内容は残ります）")) return; setOpen(!open); };
  return (
    <section className={"co-sec" + (open ? " open" : "")}>
      <div className="co-top">
        <h2>会社設定</h2>
        <button className="co-toggle" aria-expanded={open} aria-controls="company-settings" onClick={toggle}>{open ? "▲ 会社設定を隠す" : "▼ 会社設定を表示"}</button>
      </div>
      {!open ? (
        <p className="co-sum">{saved
          ? <>最低勤務 {saved.minH}時間・残業時給 {saved.otRate.toLocaleString("ja-JP")}円・最大残業 1日 {saved.maxOT}時間／月 {saved.maxMOT}時間・休日出勤手当 {saved.holPay.toLocaleString("ja-JP")}円・公休 {saved.holiday}日　｜　判定の基準 総飲食原価率 {saved.payFoodT}%・人件費率 {saved.payLaborT}%{dirty && <b className="warnc">（保存していない変更があります）</b>}</>
          : msg || "読み込み中…"}</p>
      ) : <div id="company-settings">
      <h3 className="co-h">社員の勤務形態</h3>
      {!f ? <p className="sub">{msg || "読み込み中…"}</p> : <>
        <div className="emp-form company">
          {COMPANY_FIELDS.map(([k, label, unit]) => (
            <label key={k}>{label}（{unit}）
              <input type="text" inputMode="decimal" value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setMsg(""); }} />
              {errs[k] && <span className="ferr">{errs[k]}</span>}
            </label>
          ))}
        </div>
        <h3 className="co-h">給与計算の判定の基準（店舗の実績の色分け）</h3>
        <div className="emp-form company">
          {RATE_FIELDS.map(([k, label, unit]) => (
            <label key={k}>{label}（{unit}）
              <input type="text" inputMode="decimal" value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setMsg(""); }} />
              {errs[k] && <span className="ferr">{errs[k]}</span>}
            </label>
          ))}
        </div>
        <Note className="co-note">下の「給与計算」で、各社員の在籍店舗のその月の総飲食原価率・人件費率が、この基準より<b className="ng">高ければ赤</b>、基準以下なら<b className="ok">緑</b>の文字で表示します。各店舗の日計表の「月の設定」の目標（総飲食原価率・人件費率）とは別の値で、日計表の計算・色分けには使いません。</Note>
        <div className="tools"><button className="primary" disabled={busy || !dirty} onClick={save}>会社設定を保存</button></div>
        {msg && <div className="okmsg">{msg}</div>}
        <Note>「社員の勤務形態」は、全店舗の日計表（社員の人件費の計算）とシフト表で使います。日計表の「勤務形態の設定」は、この会社設定に置き換わりました。
          社員の1日の人件費は、基本給の合計 ÷（社員数 ×（その月の日数 − 公休日数））が基本です。最低勤務時間以上の日は、超えた時間に残業時時給を掛けて足します（1日・月間の上限まで）。最低勤務時間の半分以上なら半日分です。（その月の日数 − 公休日数）を超えて出勤した日は、休日出勤手当（最低勤務時間以上で全額、半分以上で半額）になります。</Note>
      </>}
      </div>}
    </section>
  );
}

/** 社員給与ページ（本部のみ）：会社設定と、社員の一覧・追加・編集・削除。勤続年数は入社日から自動で計算する */
export default function EmployeesPage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [list, setList] = useState<Employee[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [adding, setAdding] = useState(false); // 社員登録のダイアログを開いているか
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState<{ id: string; f: Form; errs: Record<string, string> } | null>(null);
  const [delArmed, setDelArmed] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("created");
  // 社員の詳細（給与の内訳と、手当の選択）
  const [det, setDet] = useState<string | null>(null); // 詳細を開いている社員のID
  const [dSel, setDSel] = useState<Record<string, string>>({}); // 詳細で選んでいる手当（手当ID → 金額の入力値）。保存を押すまで反映しない
  const [dMsg, setDMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  // 用意している手当（会社共通）
  const [types, setTypes] = useState<AllowanceType[]>([]);
  const [tForm, setTForm] = useState({ name: "", amount: "" });
  const [tEdit, setTEdit] = useState<{ id: string; name: string; amount: string } | null>(null);
  const [tMsg, setTMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [sim, setSim] = useState<string[] | null>(null), [tSim, setTSim] = useState<string[] | null>(null); // 似た名前の注意（社員・手当）
  const [tDel, setTDel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stores, setStores] = useState<StoreOpt[]>([]); // 在籍店舗の選択肢
  // 手当の欄の表示・非表示（この端末で覚える。最初は隠す）
  const [allowOpen, setAllowOpenState] = useState(false);
  useEffect(() => { try { setAllowOpenState(localStorage.getItem("nikkei:emp-allow-open") === "1"); } catch { /* 覚えられなくても動く */ } }, []);
  const setAllowOpen = (v: boolean) => { setAllowOpenState(v); try { localStorage.setItem("nikkei:emp-allow-open", v ? "1" : "0"); } catch { /* 無視 */ } };
  const [payKey, setPayKey] = useState(0); // 会社設定を保存したら、給与計算を読み直す
  const storeName = useCallback((id?: string) => stores.find((s) => s.id === id)?.name ?? (id || "–"), [stores]);
  const toLogin = useCallback(() => setPhase("login"), []);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/employees", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { employees: Employee[]; allowTypes?: AllowanceType[] };
      setList(j.employees); setTypes(j.allowTypes ?? []);
      fetch("/api/admin/stores", { cache: "no-store", credentials: "same-origin" }).then(async (s) => { if (s.ok) setStores(((await s.json()) as { stores: StoreOpt[] }).stores); }).catch(() => {});
      setPhase("ready");
    } catch { setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function send(url: string, method: string, body?: unknown) {
    return fetch(url, { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  /** 追加。似た名前の社員がいれば、まず注意を出す（force：「このまま追加」を押したとき） */
  async function add(force = false) {
    if (busy) return;
    if (!force) {
      const s = findSimilar(form.name, list, (e) => e.name, (e) => `${e.name}（入社 ${e.hired || "–"}${e.position && e.position !== "なし" ? "・" + e.position : ""}）`);
      if (s.length) { setSim(s); return; }
    }
    setSim(null);
    setBusy(true); setMsg(""); setErrs({});
    try {
      const r = await send("/api/admin/employees", "POST", toBody(form));
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string>; employee?: Employee };
      if (!r.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg("追加できませんでした。"); return; }
      setForm(EMPTY); setAdding(false); setMsg(`${j.employee?.name ?? ""}さんを登録しました。`); await load();
    } finally { setBusy(false); }
  }
  async function saveEdit() {
    if (!edit || busy) return;
    setBusy(true);
    try {
      const r = await send(`/api/admin/employees/${edit.id}`, "PUT", toBody(edit.f));
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string> };
      if (!r.ok) { setEdit({ ...edit, errs: j.errors ?? { name: "保存できませんでした。" } }); return; }
      setEdit(null); await load();
    } finally { setBusy(false); }
  }
  /* ----- 用意している手当の追加・変更・削除・並べ替え ----- */
  const amt = (v: string) => (v.trim() === "" ? NaN : Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "")));
  async function saveTypes(next: { id?: string; name: string; amount: number }[], done?: string) {
    setTMsg(null);
    const r = await send("/api/admin/allowtypes", "PUT", { types: next });
    if (r.status === 401) { setPhase("login"); return false; }
    const j = (await r.json().catch(() => ({}))) as { types?: AllowanceType[]; message?: string };
    if (!r.ok || !j.types) { setTMsg({ t: j.message ?? "保存できませんでした。", bad: true }); return false; }
    setTypes(j.types); if (done) setTMsg({ t: done }); return true;
  }
  async function addType(force = false) {
    const name = tForm.name.trim(), amount = amt(tForm.amount);
    if (!name) { setTMsg({ t: "手当の名前を入力してください。", bad: true }); return; }
    if (!Number.isInteger(amount) || amount < 0) { setTMsg({ t: "標準の月額を0以上の整数で入力してください。", bad: true }); return; }
    if (!force) { const s = findSimilar(name, types, (t) => t.name, (t) => `${t.name}（月 ${yen(t.amount)}円）`); if (s.length) { setTSim(s); return; } } // 似た名前の手当があれば、まず注意を出す
    setTSim(null);
    if (await saveTypes([...types, { name, amount }], `「${name}」を追加しました。社員一覧の「詳細・手当」で、社員ごとに選んでください。`)) setTForm({ name: "", amount: "" });
  }
  async function saveTypeEdit() {
    if (!tEdit) return;
    const amount = amt(tEdit.amount);
    if (!Number.isInteger(amount) || amount < 0) { setTMsg({ t: "標準の月額を0以上の整数で入力してください。", bad: true }); return; }
    if (await saveTypes(types.map((t) => (t.id === tEdit.id ? { ...t, name: tEdit.name.trim(), amount } : t)))) setTEdit(null);
  }
  async function delType(t: AllowanceType) {
    if (tDel !== t.id) { setTDel(t.id); return; }
    setTDel(null);
    await saveTypes(types.filter((x) => x.id !== t.id), `「${t.name}」を削除しました。この手当は総支給から外れます。`);
  }
  const moveType = (i: number, d: number) => { const L = [...types], j = i + d; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; void saveTypes(L); };
  /* ----- 社員に手当を付ける・外す・金額を変える（すぐに保存） ----- */
  async function saveEmpAllow(e: Employee, allow: EmpAllowance[]): Promise<boolean> {
    const prev = list;
    setList((L) => L.map((x) => (x.id === e.id ? { ...x, allow } : x)));
    const r = await send(`/api/admin/employees/${e.id}/allowances`, "PUT", { allow });
    if (r.status === 401) { setPhase("login"); return false; }
    if (!r.ok) { setList(prev); setDMsg({ t: "保存できませんでした。もう一度お試しください。", bad: true }); return false; }
    return true;
  }
  /** 詳細を開く：今付いている手当にチェックを入れた状態で始める */
  function openDet(e: Employee) {
    setDet(e.id); setDMsg(null);
    setDSel(Object.fromEntries((e.allow ?? []).filter((a) => types.some((t) => t.id === a.aid)).map((a) => [a.aid, String(a.amount)])));
  }
  /** チェックを入れると標準の月額で入り、外すと消える（保存を押すまで反映しない） */
  const pickAllow = (t: AllowanceType, on: boolean) =>
    setDSel((D) => { const n = { ...D }; if (on) n[t.id] = n[t.id] ?? String(t.amount); else delete n[t.id]; return n; });
  /** 詳細で選んだ手当を保存する（金額を確かめてから、まとめて保存） */
  async function saveDet(e: Employee) {
    const allow: EmpAllowance[] = [];
    for (const t of types) {
      if (dSel[t.id] === undefined) continue;
      const a = amt(dSel[t.id]);
      if (!Number.isInteger(a) || a < 0 || a > 10_000_000) { setDMsg({ t: `「${t.name}」の金額は、0以上の整数（円）で入力してください。`, bad: true }); return; }
      allow.push({ aid: t.id, amount: a });
    }
    if (await saveEmpAllow(e, allow)) setDMsg({ t: `${e.name}さんの手当を保存しました。` });
  }
  async function remove(e: Employee) {
    if (delArmed !== e.id) { setDelArmed(e.id); return; } // 1回目は確認だけ、2回目で削除
    setDelArmed(null);
    const r = await send(`/api/admin/employees/${e.id}`, "DELETE");
    if (r.status === 401) { setPhase("login"); return; }
    setMsg(r.ok ? `${e.name}さんを削除しました。` : "削除できませんでした。");
    await load();
  }

  const sorted = useMemo(() => {
    const L = [...list];
    if (sort === "store") L.sort((a, b) => storeName(a.store).localeCompare(storeName(b.store), "ja") || POS_ORDER[a.position] - POS_ORDER[b.position] || a.createdAt - b.createdAt);
    if (sort === "position") L.sort((a, b) => POS_ORDER[a.position] - POS_ORDER[b.position] || a.createdAt - b.createdAt);
    if (sort === "tenure") L.sort((a, b) => a.hired.localeCompare(b.hired));
    if (sort === "base") L.sort((a, b) => b.base - a.base);
    if (sort === "gross") L.sort((a, b) => grossPay(b, types) - grossPay(a, types));
    return L;
  }, [list, sort, types, storeName]);
  const total = list.reduce((q, e) => q + grossPay(e, types), 0), totalBase = list.reduce((q, e) => q + e.base, 0);
  const avgMonths = list.length ? list.reduce((q, e) => q + tenure(e.hired).months, 0) / list.length : 0;
  const count = (p: string) => list.filter((e) => e.position === p).length;

  const head = <div className="top"><h1>社員給与</h1><div className="topbtns"><a className="btnlink primary" href="/admin/employees/parttime" title="各店舗のアルバイトスタッフの、各月の給与と年間合計">アルバイト給与（店舗別・年間）</a><a className="btnlink" href="/">← 本部（全体管理）へ</a></div></div>;
  if (phase === "loading") return <main>{head}<Loading /></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>社員給与</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  return (
    <main className="wide emp">
      {head}
      <div className="kpis">
        <div className="kpi"><div className="sl">社員数</div><div className="sv">{list.length}人</div><div className="ss">店長 {count("店長")}人　副店長 {count("副店長")}人　一般 {count("なし")}人</div></div>
        <div className="kpi"><div className="sl">総支給の合計（月額）</div><div className="sv">{yen(total)}円</div><div className="ss">基本給 {yen(totalBase)}円 ＋ 諸手当 {yen(total - totalBase)}円</div><div className="ss">年額換算 {yen(total * 12)}円（賞与を除く）</div></div>
        <div className="kpi"><div className="sl">平均勤続年数</div><div className="sv">{list.length ? `${Math.floor(avgMonths / 12)}年${Math.floor(avgMonths % 12)}か月` : "–"}</div><div className="ss">{todayJst().replace(/-/g, "/")} 時点</div></div>
      </div>

      <CompanySettings onUnauthorized={toLogin} onSaved={() => setPayKey((k) => k + 1)} />

      <section>
        <div className="emp-head">
          <h2>社員一覧（{list.length}）</h2>
          <label className="inline">並び順
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="created">登録順</option><option value="store">在籍店舗順</option><option value="position">役職順</option><option value="tenure">勤続年数が長い順</option><option value="gross">総支給が高い順</option><option value="base">基本給が高い順</option>
            </select>
          </label>
          <button className="primary emp-addbtn" onClick={() => { setAdding(true); setMsg(""); }}>＋ 社員を登録</button>
        </div>
        {msg && !adding && <div className="okmsg">{msg}</div>}
        {list.length === 0 ? <Empty icon="list" title="社員がまだ登録されていません">「＋ 社員を登録」から登録してください。</Empty> : (
          <table className="etable emp-list">
            <colgroup><col className="c-nm" /><col className="c-st" /><col className="c-pos" /><col className="c-gr" /><col className="c-hd" /><col className="c-bd" /><col className="c-op" /></colgroup>
            <thead><tr><th>氏名</th><th>在籍店舗</th><th>役職</th><th className="num">総支給（月額）</th><th>入社日・勤続年数</th><th>生年月日・年齢</th><th></th></tr></thead>
            <tbody>{sorted.map((e) => (
              <tr key={e.id}>
                <td className="nm" data-label="氏名">{e.name}</td>
                <td data-label="在籍店舗">{e.store ? storeName(e.store) : <span className="mute" title="編集から在籍店舗を選んでください">未設定</span>}</td>
                <td data-label="役職">{e.position === "なし" ? <span className="mute">–</span> : <span className={"tag pos-" + (e.position === "店長" ? "m" : "s")}>{e.position}</span>}</td>
                <td className="num gross" data-label="総支給（月額）">{yen(grossPay(e, types))}円<div className="pk">基本給 {yen(e.base)}円{allowanceTotal(e, types) ? ` ＋ 手当 ${yen(allowanceTotal(e, types))}円` : ""}</div></td>
                <td data-label="入社日・勤続">{e.hired.replace(/-/g, "/")}<div className="pk">勤続 {tenureLabel(e.hired)}</div></td>
                <td data-label="生年月日・年齢">{e.birth ? e.birth.replace(/-/g, "/") : <span className="mute" title="編集から生年月日を入れてください">未登録</span>}<div className="pk">{ageOf(e)}歳</div></td>
                <td className="ops">
                  <button onClick={() => openDet(e)} title="給与の内訳と、手当の選択">詳細・手当</button>
                  <button onClick={() => setEdit({ id: e.id, f: toForm(e), errs: {} })}>編集</button>
                  <button className={delArmed === e.id ? "danger" : ""} onClick={() => remove(e)} onBlur={() => setDelArmed(null)}>{delArmed === e.id ? "本当に削除" : "削除"}</button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>

      <section className={"allowsec co-sec" + (allowOpen ? " open" : "")}>
        <div className="co-top">
          <h2>手当</h2>
          <button className="co-toggle" aria-expanded={allowOpen} aria-controls="allow-settings" onClick={() => { if (allowOpen && (tEdit || tForm.name || tForm.amount) && !window.confirm("入力中の手当があります。隠してよいですか？（入力した内容は残ります）")) return; setAllowOpen(!allowOpen); }}>{allowOpen ? "▲ 手当の登録を隠す" : "▼ 手当の登録を表示"}</button>
        </div>
        {!allowOpen ? (
          <p className="co-sum">{types.length ? <>用意している手当 {types.length}件：{types.map((t) => `${t.name} ${yen(t.amount)}円`).join("・")}</> : "用意している手当はまだありません。「▼ 手当の登録を表示」から追加できます。"}</p>
        ) : <div id="allow-settings">
        <h3>用意している手当（{types.length}）</h3>
        <datalist id="allow-names">{ALLOWANCE_SUGGEST.filter((n) => !types.some((t) => t.name === n)).map((n) => <option key={n} value={n} />)}</datalist>
        {types.length === 0 ? <Empty icon="list" title="手当がまだありません">下の欄から追加してください。</Empty> : (
          <div className="atypes">{types.map((t, i) => { const users = list.filter((e) => (e.allow ?? []).some((a) => a.aid === t.id)); const sum = users.reduce((q, e) => q + ((e.allow ?? []).find((a) => a.aid === t.id)?.amount ?? 0), 0); return (
            <div key={t.id} className="atype">
              {tEdit?.id === t.id ? (
                <div className="r1 edit">
                  <input type="text" maxLength={20} aria-label="手当の名前" value={tEdit.name} onChange={(e) => setTEdit({ ...tEdit, name: e.target.value })} />
                  <input type="text" inputMode="numeric" className="amt" aria-label="標準の月額" value={tEdit.amount} onChange={(e) => setTEdit({ ...tEdit, amount: e.target.value })} />円
                  <button className="primary" onClick={saveTypeEdit}>保存</button><button onClick={() => setTEdit(null)}>やめる</button>
                </div>
              ) : (
                <div className="r1">
                  <span className="nm">{t.name}</span><span className="am">標準 {yen(t.amount)}円</span>
                  <button aria-label={`${t.name}を前へ`} disabled={i === 0} onClick={() => moveType(i, -1)}>←</button>
                  <button aria-label={`${t.name}を後ろへ`} disabled={i === types.length - 1} onClick={() => moveType(i, 1)}>→</button>
                  <button onClick={() => setTEdit({ id: t.id, name: t.name, amount: String(t.amount) })}>変更</button>
                  <button className={tDel === t.id ? "danger" : ""} onClick={() => delType(t)} onBlur={() => setTDel(null)}>{tDel === t.id ? "本当に削除" : "削除"}</button>
                </div>
              )}
              <div className="r2">{users.length ? `${users.length}人に支給（月 ${yen(sum)}円）：${users.map((e) => e.name).join("・")}` : "支給している社員はいません"}</div>
            </div>
          ); })}</div>
        )}
        <div className="tools atadd">
          <input type="text" list="allow-names" maxLength={20} placeholder="手当の名前（例：役職手当）" aria-label="新しい手当の名前" value={tForm.name} onChange={(e) => { setTForm({ ...tForm, name: e.target.value }); setTMsg(null); setTSim(null); }} />
          <input type="text" inputMode="numeric" className="amt" placeholder="標準の月額" aria-label="標準の月額" value={tForm.amount} onChange={(e) => { setTForm({ ...tForm, amount: e.target.value }); setTMsg(null); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !tSim) void addType(); }} />円
          <button className="primary" disabled={!!tSim} onClick={() => void addType()}>手当を追加</button>
        </div>
        <SimilarWarn what="手当" names={tSim} onGo={() => void addType(true)} onCancel={() => setTSim(null)} />
        {tMsg && <div className={tMsg.bad ? "warn" : "okmsg"}>{tMsg.t}</div>}

        <Note>社員への手当の支給は、社員一覧の <b>「詳細・手当」</b> を押して開く詳細画面で、チェックボックスで選びます（金額は標準の月額で入り、社員ごとに変えられます）。手当を削除すると、付けていた社員の総支給からも外れます。</Note>
        </div>}
      </section>


      <PayrollPanel reloadKey={payKey} list={sorted} types={types} storeName={storeName} onUnauthorized={toLogin} onEmployeeChanged={load} />

      {adding && (() => {
        const dirty = Object.keys(EMPTY).some((k) => form[k as keyof Form] !== EMPTY[k as keyof Form]);
        const close = () => { if (busy) return; if (dirty && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return; setAdding(false); setForm(EMPTY); setErrs({}); setSim(null); };
        return (
          <div className="emp-back" onClick={close}>
            <div className="emp-modal" role="dialog" aria-label="社員を登録" onClick={(e) => e.stopPropagation()}>
              <h2>社員を登録</h2>
              <Fields stores={stores} f={form} set={(f) => { if (f.name !== form.name) setSim(null); setForm(f); setMsg(""); }} errs={errs} />
              <SimilarWarn what="社員" names={sim} onGo={() => void add(true)} onCancel={() => setSim(null)} />
              {msg && <div className="warn">{msg}</div>}
              <div className="tools"><button onClick={close} disabled={busy}>キャンセル</button><button className="primary" disabled={busy || !!sim} onClick={() => void add()}>登録</button></div>
              <Note>勤続年数は入社日から、年齢は生年月日から、今日の時点で自動で計算します。登録した社員は、各店舗の日計表の「社員勤怠」の＋から選んで追加でき、給与はこの基本給を使います（手当は日計表の人件費には入りません）。手当は「手当」で用意し、社員一覧の「詳細・手当」で社員ごとに選びます。住所・年齢・性別などの個人情報は、本部としてログインした人だけが見られます。</Note>
            </div>
          </div>
        );
      })()}

      {edit && (
        <div className="emp-back" onClick={() => setEdit(null)}>
          <div className="emp-modal" onClick={(e) => e.stopPropagation()}>
            <h2>社員情報を編集</h2>
            <Fields stores={stores} f={edit.f} set={(f) => setEdit({ ...edit, f })} errs={edit.errs} />
            <div className="tools"><button onClick={() => setEdit(null)}>キャンセル</button><button className="primary" disabled={busy} onClick={saveEdit}>保存</button></div>
          </div>
        </div>
      )}

      {det && (() => {
        const emp = list.find((x) => x.id === det);
        if (!emp) return null;
        // 詳細で選んでいる手当（金額は入力中の値。数字でなければ 0 として合計する）
        const picked = types.filter((t) => dSel[t.id] !== undefined);
        const val = (t: AllowanceType) => { const a = amt(dSel[t.id] ?? ""); return Number.isFinite(a) && a > 0 ? Math.floor(a) : 0; };
        const sum = picked.reduce((q, t) => q + val(t), 0);
        const saved = empAllowances(emp, types);
        const dirty = picked.length !== saved.length || picked.some((t) => { const s0 = saved.find((a) => a.id === t.id); return !s0 || String(s0.amount) !== String(amt(dSel[t.id]) ); });
        const close = () => { if (dirty && !window.confirm("保存していない手当の変更があります。閉じてよいですか？")) return; setDet(null); };
        return (
          <div className="emp-back" onClick={close}>
            <div className="emp-modal allow" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${emp.name}さんの詳細`}>
              <h2>{emp.name}さんの詳細</h2>
              <p className="sub">{emp.position === "なし" ? "" : emp.position + "　"}入社 {emp.hired.replace(/-/g, "/")}（勤続 {tenureLabel(emp.hired)}）</p>
              <h3 className="al-h">手当の選択</h3>
              {types.length === 0 ? <p className="sub">用意している手当がありません。社員給与ページの「手当」で、先に手当を追加してください。</p> : (
                <ul className="al-pick">
                  {types.map((t) => { const on = dSel[t.id] !== undefined; return (
                    <li key={t.id} className={on ? "on" : ""}>
                      <label className="al-ck"><input type="checkbox" checked={on} onChange={(ev) => { pickAllow(t, ev.target.checked); setDMsg(null); }} /><span className="al-nm">{t.name}</span><small>標準 {yen(t.amount)}円</small></label>
                      {on && <span className="al-amt"><input type="text" inputMode="numeric" className="amt" aria-label={`${t.name}の金額`} value={dSel[t.id]}
                        onChange={(ev) => { setDSel({ ...dSel, [t.id]: ev.target.value }); setDMsg(null); }} />円</span>}
                    </li>
                  ); })}
                </ul>
              )}
              <table className="allow-table">
                <thead><tr><th>項目</th><th className="num">月額</th></tr></thead>
                <tbody>
                  <tr className="basep"><td>基本給</td><td className="num">{yen(emp.base)}円</td></tr>
                  {picked.map((t) => <tr key={t.id}><td>{t.name}</td><td className="num">{yen(val(t))}円</td></tr>)}
                  {picked.length === 0 && <tr><td colSpan={2} className="mute">支給する手当はありません。</td></tr>}
                </tbody>
                <tfoot>
                  <tr><th>諸手当の合計</th><th className="num">{yen(sum)}円</th></tr>
                  <tr className="grossrow"><th>総支給（月額）</th><th className="num">{yen(emp.base + sum)}円</th></tr>
                </tfoot>
              </table>
              {dMsg && <div className={dMsg.bad ? "warn" : "okmsg"}>{dMsg.t}</div>}
              <div className="tools"><button onClick={close}>閉じる</button>{types.length > 0 && <button className="primary" disabled={!dirty} onClick={() => void saveDet(emp)}>手当を保存</button>}</div>
              <Note>チェックを入れた手当を支給します。金額は標準の月額で入り、この社員だけ変えることもできます。「手当を保存」を押すと反映します。基本給は「編集」か、下の給与計算のカードの「✎ 編集」で変えられます。</Note>
            </div>
          </div>
        );
      })()}
    </main>
  );
}
