"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { COMPANY_FIELDS, Company } from "@/lib/company";
import { ALLOWANCE_SUGGEST, allowanceTotal, grossPay, Employee, GENDERS, POSITIONS, ageOf, ageOn, tenure, tenureLabel, todayJst } from "@/lib/employees";

type Phase = "loading" | "login" | "ready" | "error";
type Form = { name: string; base: string; hired: string; address: string; birth: string; gender: string; position: string };
const EMPTY: Form = { name: "", base: "", hired: "", address: "", birth: "", gender: "", position: "なし" };
const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
const toForm = (e: Employee): Form => ({ name: e.name, base: String(e.base), hired: e.hired, address: e.address, birth: e.birth ?? "", gender: e.gender, position: e.position });
const toBody = (f: Form) => ({ ...f, base: f.base === "" ? NaN : Number(f.base.normalize("NFKC").replace(/[,\s]/g, "")) });
const POS_ORDER: Record<string, number> = { 店長: 0, 副店長: 1, なし: 2 };
type Sort = "created" | "position" | "tenure" | "base" | "gross";

/** 社員の入力欄（追加と編集で共通） */
function Fields({ f, set, errs }: { f: Form; set: (f: Form) => void; errs: Record<string, string> }) {
  const t = f.hired ? tenureLabel(f.hired) : "";
  const E = ({ k }: { k: string }) => (errs[k] ? <span className="ferr">{errs[k]}</span> : null);
  return (
    <div className="emp-form">
      <label>氏名<input type="text" maxLength={30} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /><E k="name" /></label>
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
function CompanySettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState<Company | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fill = (c: Company) => { setSaved(c); setF(Object.fromEntries(COMPANY_FIELDS.map(([k]) => [k, String(c[k])]))); };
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
      setMsg("会社設定を保存しました。全店舗の日計表・シフト表は、次に開いたときから新しい設定で計算します。");
    } finally { setBusy(false); }
  }
  const dirty = !!f && !!saved && COMPANY_FIELDS.some(([k]) => f[k] !== String(saved[k]));
  return (
    <section>
      <h2>会社設定（社員の勤務形態）</h2>
      {!f ? <p className="sub">{msg || "読み込み中…"}</p> : <>
        <div className="emp-form company">
          {COMPANY_FIELDS.map(([k, label, unit]) => (
            <label key={k}>{label}（{unit}）
              <input type="text" inputMode="decimal" value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setMsg(""); }} />
              {errs[k] && <span className="ferr">{errs[k]}</span>}
            </label>
          ))}
        </div>
        <div className="tools"><button className="primary" disabled={busy || !dirty} onClick={save}>会社設定を保存</button></div>
        {msg && <div className="okmsg">{msg}</div>}
        <p className="note">全店舗の日計表（社員の人件費の計算）とシフト表で使います。日計表の「勤務形態の設定」は、この会社設定に置き換わりました。
          社員の1日の人件費は、基本給の合計 ÷（社員数 ×（その月の日数 − 公休日数））が基本です。最低勤務時間以上の日は、超えた時間に残業時時給を掛けて足します（1日・月間の上限まで）。最低勤務時間の半分以上なら半日分です。（その月の日数 − 公休日数）を超えて出勤した日は、休日出勤手当（最低勤務時間以上で全額、半分以上で半額）になります。</p>
      </>}
    </section>
  );
}

/** 社員給与ページ（本部のみ）：会社設定と、社員の一覧・追加・編集・削除。勤続年数は入社日から自動で計算する */
export default function EmployeesPage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [list, setList] = useState<Employee[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState<{ id: string; f: Form; errs: Record<string, string> } | null>(null);
  const [delArmed, setDelArmed] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("created");
  // 手当の詳細（その社員の手当の一覧を編集中の写し）
  const [det, setDet] = useState<{ id: string; rows: { id?: string; name: string; amount: string }[]; errs: Record<number, string>; saved: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const toLogin = useCallback(() => setPhase("login"), []);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/employees", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      setList(((await r.json()) as { employees: Employee[] }).employees);
      setPhase("ready");
    } catch { setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function send(url: string, method: string, body?: unknown) {
    return fetch(url, { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  async function add() {
    if (busy) return;
    setBusy(true); setMsg(""); setErrs({});
    try {
      const r = await send("/api/admin/employees", "POST", toBody(form));
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string>; employee?: Employee };
      if (!r.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg("追加できませんでした。"); return; }
      setForm(EMPTY); setMsg(`${j.employee?.name ?? ""}さんを追加しました。`); await load();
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
  const openDetail = (e: Employee) => setDet({ id: e.id, rows: (e.allowances ?? []).map((a) => ({ id: a.id, name: a.name, amount: String(a.amount) })), errs: {}, saved: false });
  async function saveAllowances() {
    if (!det || busy) return;
    setBusy(true);
    try {
      const r = await send(`/api/admin/employees/${det.id}/allowances`, "PUT", { allowances: det.rows });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<number, string>; employee?: Employee };
      if (!r.ok) { setDet({ ...det, errs: j.errors ?? { [-1]: "保存できませんでした。" }, saved: false }); return; }
      if (j.employee) { const emp = j.employee; setList((L) => L.map((x) => (x.id === emp.id ? emp : x))); setDet({ id: emp.id, rows: (emp.allowances ?? []).map((a) => ({ id: a.id, name: a.name, amount: String(a.amount) })), errs: {}, saved: true }); }
    } finally { setBusy(false); }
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
    if (sort === "position") L.sort((a, b) => POS_ORDER[a.position] - POS_ORDER[b.position] || a.createdAt - b.createdAt);
    if (sort === "tenure") L.sort((a, b) => a.hired.localeCompare(b.hired));
    if (sort === "base") L.sort((a, b) => b.base - a.base);
    if (sort === "gross") L.sort((a, b) => grossPay(b) - grossPay(a));
    return L;
  }, [list, sort]);
  const total = list.reduce((q, e) => q + grossPay(e), 0), totalBase = list.reduce((q, e) => q + e.base, 0);
  const avgMonths = list.length ? list.reduce((q, e) => q + tenure(e.hired).months, 0) / list.length : 0;
  const count = (p: string) => list.filter((e) => e.position === p).length;

  const head = <div className="top"><h1>社員給与</h1><a className="btnlink" href="/">← 本部（全体管理）へ</a></div>;
  if (phase === "loading") return <main>{head}<p className="sub">読み込み中…</p></main>;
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

      <CompanySettings onUnauthorized={toLogin} />

      <section>
        <div className="emp-head">
          <h2>社員一覧（{list.length}）</h2>
          <label className="inline">並び順
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="created">登録順</option><option value="position">役職順</option><option value="tenure">勤続年数が長い順</option><option value="gross">総支給が高い順</option><option value="base">基本給が高い順</option>
            </select>
          </label>
        </div>
        {msg && <div className="okmsg">{msg}</div>}
        {list.length === 0 ? <p className="sub">社員がまだ登録されていません。下のフォームから追加してください。</p> : (
          <div className="wrap">
            <table className="etable">
              <thead><tr><th>氏名</th><th>役職</th><th>総支給（月額）</th><th>入社日</th><th>勤続年数</th><th>生年月日</th><th>年齢</th><th>性別</th><th>住所</th><th></th></tr></thead>
              <tbody>{sorted.map((e) => (
                <tr key={e.id}>
                  <td className="nm">{e.name}</td>
                  <td>{e.position === "なし" ? <span className="mute">–</span> : <span className={"tag pos-" + (e.position === "店長" ? "m" : "s")}>{e.position}</span>}</td>
                  <td className="num gross">{yen(grossPay(e))}円<div className="pk">基本給 {yen(e.base)}円{allowanceTotal(e) ? ` ＋ 手当 ${yen(allowanceTotal(e))}円` : ""}</div></td>
                  <td>{e.hired.replace(/-/g, "/")}</td>
                  <td>{tenureLabel(e.hired)}</td>
                  <td>{e.birth ? e.birth.replace(/-/g, "/") : <span className="mute" title="編集から生年月日を入れてください">未登録</span>}</td>
                  <td>{ageOf(e)}歳</td>
                  <td>{e.gender}</td>
                  <td className="addr">{e.address}</td>
                  <td className="ops">
                    <button onClick={() => openDetail(e)}>詳細</button>
                    <button onClick={() => setEdit({ id: e.id, f: toForm(e), errs: {} })}>編集</button>
                    <button className={delArmed === e.id ? "danger" : ""} onClick={() => remove(e)} onBlur={() => setDelArmed(null)}>{delArmed === e.id ? "本当に削除" : "削除"}</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2>社員を追加</h2>
        <Fields f={form} set={(f) => { setForm(f); setMsg(""); }} errs={errs} />
        <div className="tools"><button className="primary" disabled={busy} onClick={add}>追加</button></div>
        <p className="note">勤続年数は入社日から、年齢は生年月日から、今日の時点で自動で計算します。ここで登録した社員は、各店舗の日計表の「社員勤怠」の＋から選んで追加でき、給与はこの基本給を使います（手当は日計表の人件費には入りません）。手当は各社員の「詳細」で登録します。住所・年齢・性別などの個人情報は、本部としてログインした人だけが見られます。</p>
      </section>

      {edit && (
        <div className="emp-back" onClick={() => setEdit(null)}>
          <div className="emp-modal" onClick={(e) => e.stopPropagation()}>
            <h2>社員情報を編集</h2>
            <Fields f={edit.f} set={(f) => setEdit({ ...edit, f })} errs={edit.errs} />
            <div className="tools"><button onClick={() => setEdit(null)}>キャンセル</button><button className="primary" disabled={busy} onClick={saveEdit}>保存</button></div>
          </div>
        </div>
      )}

      {det && (() => {
        const emp = list.find((x) => x.id === det.id);
        if (!emp) return null;
        const num = (v: string) => { const n = Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "")); return v.trim() !== "" && Number.isFinite(n) ? n : 0; };
        const sum = det.rows.reduce((q, r) => q + num(r.amount), 0);
        const setRow = (i: number, p: Partial<{ name: string; amount: string }>) => setDet({ ...det, rows: det.rows.map((r, j) => (j === i ? { ...r, ...p } : r)), saved: false });
        const dirty = JSON.stringify(det.rows.map((r) => [r.name.trim(), num(r.amount)])) !== JSON.stringify((emp.allowances ?? []).map((a) => [a.name, a.amount]));
        return (
          <div className="emp-back" onClick={() => setDet(null)}>
            <div className="emp-modal allow" onClick={(e) => e.stopPropagation()}>
              <h2>{emp.name}さんの給与の詳細</h2>
              <p className="sub">{emp.position === "なし" ? "" : emp.position + "　"}入社 {emp.hired.replace(/-/g, "/")}（勤続 {tenureLabel(emp.hired)}）</p>
              <datalist id="allow-names">{ALLOWANCE_SUGGEST.map((n) => <option key={n} value={n} />)}</datalist>
              <table className="allow-table">
                <thead><tr><th>項目</th><th>月額</th><th></th></tr></thead>
                <tbody>
                  <tr className="basep"><td>基本給</td><td className="num">{yen(emp.base)}円</td><td></td></tr>
                  {det.rows.map((r, i) => (
                    <tr key={i}>
                      <td><input type="text" list="allow-names" maxLength={20} placeholder="手当の名前" aria-label="手当の名前" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} />{det.errs[i] && <span className="ferr">{det.errs[i]}</span>}</td>
                      <td><input type="text" inputMode="numeric" className="amt" placeholder="0" aria-label={`${r.name || "手当"}の金額`} value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />円</td>
                      <td><button onClick={() => setDet({ ...det, rows: det.rows.filter((_, j) => j !== i), saved: false })}>削除</button></td>
                    </tr>
                  ))}
                  {det.rows.length === 0 && <tr><td colSpan={3} className="mute">支給している手当はありません。</td></tr>}
                </tbody>
                <tfoot>
                  <tr><th>諸手当の合計</th><th className="num">{yen(sum)}円</th><th></th></tr>
                  <tr className="grossrow"><th>総支給（月額）</th><th className="num">{yen(emp.base + sum)}円</th><th></th></tr>
                </tfoot>
              </table>
              <div className="tools"><button onClick={() => setDet({ ...det, rows: [...det.rows, { name: "", amount: "" }], saved: false })}>＋ 手当を追加</button></div>
              {det.errs[-1] && <div className="warn">{det.errs[-1]}</div>}
              {det.saved && !dirty && <div className="okmsg">保存しました。</div>}
              <div className="tools"><button onClick={() => setDet(null)}>{dirty ? "保存せずに閉じる" : "閉じる"}</button><button className="primary" disabled={busy || !dirty} onClick={saveAllowances}>手当を保存</button></div>
              <p className="note">手当は月額で登録します。総支給 ＝ 基本給 ＋ 諸手当の合計です。基本給は「編集」で変えられます。</p>
            </div>
          </div>
        );
      })()}
    </main>
  );
}
