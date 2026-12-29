"use client";
import { DAY_STARTS } from "@/lib/logic";
import { useEffect, useMemo, useState } from "react";
import { COMPANY_MAX, DEFAULT_FISCAL_END, NO_COMPANY, fiscalLabel, normCompany } from "@/lib/fiscal";
import Note from "./ui/Note";
import Empty from "./ui/Empty";
import ShiftWinDialog, { sameWin, winLine } from "./ShiftWinDialog";
import { DEFAULT_WIN, type ShiftWin, UNIT_LABEL, WD, slotNames } from "@/lib/shift";

export type StoreType = "direct" | "fc";
export type SettingsStore = { id: string; name: string; type: StoreType | ""; company?: string; fiscalEnd?: number | null };

/** 運営会社の入力欄（登録済みの会社名を候補に出す）。店舗の追加・全店舗設定で使う */
export function CompanyInput({ value, onChange, companies, id, autoFocus }: { value: string; onChange: (v: string) => void; companies: string[]; id: string; autoFocus?: boolean }) {
  return <>
    <input type="text" maxLength={COMPANY_MAX} list={id} value={value} autoFocus={autoFocus} placeholder="例：株式会社〇〇" onChange={(e) => onChange(e.target.value)} />
    <datalist id={id}>{companies.map((c) => <option key={c} value={c} />)}</datalist>
  </>;
}
/** 決算月の選択 */
export function FiscalSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
    {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{fiscalLabel(i + 1)}</option>)}
  </select>;
}
/** 登録済みの運営会社の名前（重ならないように、名前順） */
export const companyNames = (stores: { company?: string }[]) => [...new Set(stores.map((s) => s.company ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "ja"));
const CO_ERR: Record<string, string> = { bad_company: "運営会社を入力してください（40文字まで）。", bad_fiscal: "決算月を選んでください。" };
type Filter = "all" | StoreType | "none";
/** 日計表の売上の入力タイプ：half＝前半・後半、day＝1日合計、none＝店舗の設定がまだない（日計表を一度も開いていない） */
type SalesInput = "half" | "day" | "none";
const SALES_LABEL: Record<"half" | "day", string> = { half: "前半・後半", day: "1日合計" };

export const TYPE_LABEL: Record<StoreType, string> = { direct: "直営店", fc: "フランチャイズ" };
const FILTERS: [Filter, string][] = [["all", "すべて"], ["direct", "直営店"], ["fc", "フランチャイズ"], ["none", "未設定"]];

/** 各店舗の管理画面（ログイン画面）のURL */
export const storeUrl = (id: string) => (typeof location === "undefined" ? "" : location.origin) + `/stores/${id}`;
/** 各店舗のシフト希望の提出ページのURL（スタッフが店舗にログインして、希望シフトを出す） */
export const submitUrl = (id: string) => storeUrl(id) + "/submit";

/** クリップボードにコピーする（使えない環境では、選択してコピーする方法に切り替える）。成功したら true */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 下の方法で試す */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

/** 本部の「全店舗設定」：各店舗の管理画面のURL（コピーボタン付き）と、直営店・フランチャイズの区分、日計表の売上の入力タイプ */
export default function StoreSettingsPanel({ stores, onUnauthorized, onChanged }: { stores: SettingsStore[]; onUnauthorized: () => void; onChanged: () => void }) {
  const [types, setTypes] = useState<Record<string, StoreType | "">>({});
  const [saving, setSaving] = useState<Record<string, "saving" | "saved" | "error">>({});
  const [copied, setCopied] = useState<string | null>(null); // コピーしたもの（店舗ID または "all"）
  const [copyErr, setCopyErr] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sales, setSales] = useState<Record<string, SalesInput>>({});                         // 売上の入力タイプ
  const [sSaving, setSSaving] = useState<Record<string, "saving" | "saved" | "error" | "none">>({}); // 売上の入力タイプの保存状態
  const [salesErr, setSalesErr] = useState(false);
  const [dayStart, setDayStart] = useState<Record<string, number | null>>({});                   // 営業日の切り替え時刻（null＝設定がまだない）
  const [dsSaving, setDsSaving] = useState<Record<string, "saving" | "saved" | "error">>({});
  const [coFilter, setCoFilter] = useState(""); // 運営会社で絞り込む（"" はすべて、NO_COMPANY は未設定）
  const [coEdit, setCoEdit] = useState<{ s: SettingsStore; company: string; fiscalEnd: number } | null>(null); // 運営会社・決算月の編集ダイアログ
  const [coBusy, setCoBusy] = useState(false);
  const [coWarn, setCoWarn] = useState("");
  const [coSaved, setCoSaved] = useState<string | null>(null);
  const [swEdit, setSwEdit] = useState<SettingsStore | null>(null); // シフト提出期間の設定ダイアログ（店舗ごと）
  const [wins, setWins] = useState<Record<string, ShiftWin> | null>(null), [winErr, setWinErr] = useState(false);
  const names = useMemo(() => companyNames(stores), [stores]);
  async function saveCompany() {
    if (!coEdit || coBusy) return;
    const company = normCompany(coEdit.company);
    if (!company) { setCoWarn(CO_ERR.bad_company); return; }
    setCoBusy(true); setCoWarn("");
    try {
      const r = await fetch(`/api/admin/stores/${coEdit.s.id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ company, fiscalEnd: coEdit.fiscalEnd }) });
      if (r.status === 401) { onUnauthorized(); return; }
      if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setCoWarn(CO_ERR[j.error ?? ""] ?? "保存できませんでした。"); return; }
      setCoSaved(coEdit.s.id); setTimeout(() => setCoSaved((c) => (c === coEdit.s.id ? null : c)), 2500);
      setCoEdit(null);
      onChanged();
    } catch { setCoWarn("サーバーに接続できません。"); } finally { setCoBusy(false); }
  }
  const storeIds = stores.map((s) => s.id).join();
  useEffect(() => {
    if (!stores.length) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch("/api/admin/salesinput", { credentials: "same-origin" });
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) throw new Error();
        const j = (await r.json()) as { stores: Record<string, SalesInput>; dayStart?: Record<string, number | null> };
        if (live) { setSales(j.stores ?? {}); setDayStart(j.dayStart ?? {}); setSalesErr(false); }
      } catch { if (live) setSalesErr(true); }
    })();
    return () => { live = false; };
  }, [storeIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // 各店舗のシフト提出期間
  useEffect(() => {
    if (!stores.length) return;
    let live = true;
    fetch("/api/admin/shiftwin", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.status === 401) { onUnauthorized(); return; } if (!r.ok) throw new Error(); const j = (await r.json()) as { stores: Record<string, ShiftWin> }; if (live) { setWins(j.stores ?? {}); setWinErr(false); } })
      .catch(() => { if (live) setWinErr(true); });
    return () => { live = false; };
  }, [storeIds]); // eslint-disable-line react-hooks/exhaustive-deps

  async function setSalesInput(s: SettingsStore, mode: "half" | "day") {
    const prev = sales[s.id];
    if (prev === mode || prev === "none" || prev === undefined) return;
    setSales((x) => ({ ...x, [s.id]: mode }));
    setSSaving((x) => ({ ...x, [s.id]: "saving" }));
    try {
      const r = await fetch("/api/admin/salesinput", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ store: s.id, mode }) });
      if (r.status === 401) { onUnauthorized(); return; }
      if (r.status === 409 && ((await r.json().catch(() => ({}))) as { error?: string }).error === "no_settings") {
        setSales((x) => ({ ...x, [s.id]: "none" })); setSSaving((x) => ({ ...x, [s.id]: "none" })); return;
      }
      if (!r.ok) throw new Error();
      setSSaving((x) => ({ ...x, [s.id]: "saved" }));
    } catch {
      setSales((x) => ({ ...x, [s.id]: prev }));
      setSSaving((x) => ({ ...x, [s.id]: "error" }));
    }
  }

  /** 営業日の切り替え時刻（営業実績入力の「今日」が変わる時刻） */
  async function saveDayStart(s: SettingsStore, h: number) {
    const prev = dayStart[s.id];
    if (prev === h || prev === null || prev === undefined) return;
    setDayStart((x) => ({ ...x, [s.id]: h }));
    setDsSaving((x) => ({ ...x, [s.id]: "saving" }));
    try {
      const r = await fetch("/api/admin/salesinput", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ store: s.id, dayStart: h }) });
      if (r.status === 401) { onUnauthorized(); return; }
      if (!r.ok) throw new Error();
      setDsSaving((x) => ({ ...x, [s.id]: "saved" }));
    } catch {
      setDayStart((x) => ({ ...x, [s.id]: prev }));
      setDsSaving((x) => ({ ...x, [s.id]: "error" }));
    }
  }

  // サーバーから届いた区分を、画面の値に入れる（保存中の店舗はそのまま）
  useEffect(() => { setTypes((cur) => Object.fromEntries(stores.map((s) => [s.id, saving[s.id] === "saving" ? cur[s.id] ?? s.type : s.type]))); }, [stores]); // eslint-disable-line react-hooks/exhaustive-deps

  const typeOf = (s: SettingsStore) => types[s.id] ?? s.type;
  const count = useMemo(() => {
    const c = { all: stores.length, direct: 0, fc: 0, none: 0 };
    stores.forEach((s) => { const t = typeOf(s); if (t) c[t]++; else c.none++; });
    return c;
  }, [stores, types]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = stores.filter((s) => { const t = typeOf(s); return (filter === "all" || (filter === "none" ? !t : t === filter)) && (!coFilter || (coFilter === NO_COMPANY ? !s.company : s.company === coFilter)); });
  const noCo = stores.filter((s) => !s.company).length;

  async function setType(s: SettingsStore, t: StoreType) {
    const prev = typeOf(s);
    if (prev === t) return;
    setTypes((x) => ({ ...x, [s.id]: t }));
    setSaving((x) => ({ ...x, [s.id]: "saving" }));
    try {
      const r = await fetch(`/api/admin/stores/${s.id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: t }) });
      if (r.status === 401) { onUnauthorized(); return; }
      if (!r.ok) throw new Error();
      setSaving((x) => ({ ...x, [s.id]: "saved" }));
      onChanged();
    } catch {
      setTypes((x) => ({ ...x, [s.id]: prev }));
      setSaving((x) => ({ ...x, [s.id]: "error" }));
    }
  }

  async function copy(key: string, text: string) {
    setCopyErr("");
    if (await copyText(text)) { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000); }
    else setCopyErr("コピーできませんでした。URLを選択して、手動でコピーしてください。");
  }
  const copyAll = () => copy("all", list.map((s) => `${s.name}（${s.company || "運営会社未設定"}・${typeOf(s) ? TYPE_LABEL[typeOf(s) as StoreType] : "区分未設定"}）\n　店舗管理画面：${storeUrl(s.id)}\n　希望シフト提出：${submitUrl(s.id)}`).join("\n"));

  return (
    <section>
      <h2>全店舗設定</h2>
      {swEdit && <ShiftWinDialog store={swEdit} stores={stores} init={wins?.[swEdit.id] ?? DEFAULT_WIN} onClose={() => setSwEdit(null)} onUnauthorized={onUnauthorized}
        onSaved={(ids, w) => { setWins((x) => ({ ...(x ?? {}), ...Object.fromEntries(ids.map((i) => [i, w])) })); setSwEdit(null); }} />}
      <p className="sub">各店舗の運営会社・決算月、管理画面（店舗のログイン画面）と希望シフト提出ページのURL、直営店・フランチャイズの区分、日計表の売上の入力タイプ、シフトの期間（1回に提出する日数）と提出期限です。シフトの期間と提出期限は店舗ごとに「編集」で決めます（同じ設定をほかの店舗にもまとめて使えます）。店舗のシフト表も、その日数ずつ表示します。管理画面のURLは店長・スタッフに、店長用・スタッフ用のパスワードとあわせて伝えてください。希望シフト提出のURLはスタッフに伝えます（開くと店舗のログインのあと提出画面になります）。</p>
      {stores.length === 0 ? <Empty icon="store" title="まだ店舗がありません">「店舗管理」から追加してください。</Empty> : <>
        <div className="ss-head">
          <div className="ss-filter" role="radiogroup" aria-label="区分で絞り込む">
            {FILTERS.map(([k, l]) => (
              <button key={k} role="radio" aria-checked={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
                {l}<span className="n">{count[k]}</span>
              </button>
            ))}
          </div>
          <label className="inline ss-co">運営会社<select value={coFilter} onChange={(e) => setCoFilter(e.target.value)}>
            <option value="">すべて</option>
            {names.map((c) => <option key={c} value={c}>{c}（{stores.filter((s) => s.company === c).length}）</option>)}
            {noCo > 0 && <option value={NO_COMPANY}>未設定（{noCo}）</option>}
          </select></label>
          <button className={"ss-copyall" + (copied === "all" ? " done" : "")} disabled={!list.length} onClick={copyAll}>
            {copied === "all" ? "コピーしました ✓" : `表示中の${list.length}店舗のURLをまとめてコピー`}
          </button>
        </div>
        {copyErr && <p className="warn">{copyErr}</p>}
        {salesErr && <p className="warn">売上の入力タイプを読み込めませんでした。画面を開き直してください。</p>}
        <div className="wrap">
          <table className="dtable ss-table">
            <thead><tr><th>店舗名</th><th>運営会社・決算月</th><th>店舗ID</th><th>URL（店舗管理画面・希望シフト提出）</th><th>区分</th><th>売上の入力・営業日の切り替え</th><th>シフトの期間・提出期限</th><th /></tr></thead>
            <tbody>
              {list.map((s) => {
                const t = typeOf(s), st = saving[s.id];
                return (
                  <tr key={s.id}>
                    <td className="ss-name">{s.name}{!t && <div className="ss-unset">区分が未設定です</div>}</td>
                    <td className="ss-co-cell">
                      {s.company ? <div className="ss-coname">{s.company}</div> : <div className="ss-unset">運営会社が未設定です</div>}
                      <div className={s.fiscalEnd ? "ss-fy" : "ss-unset"}>{s.fiscalEnd ? fiscalLabel(s.fiscalEnd) : "決算月が未設定（3月決算として扱います）"}</div>
                      <button className="ss-coedit" onClick={() => { setCoEdit({ s, company: s.company ?? "", fiscalEnd: s.fiscalEnd ?? DEFAULT_FISCAL_END }); setCoWarn(""); }}>編集</button>
                      {coSaved === s.id && <div className="ss-st saved">保存しました</div>}
                    </td>
                    <td className="ss-id">{s.id}</td>
                    <td>
                      {([["", "店舗管理画面", storeUrl(s.id)], [":submit", "希望シフト提出", submitUrl(s.id)]] as const).map(([suf, lb, url]) => (
                        <div className="ss-url" key={lb}>
                          <span className="ss-lb">{lb}</span>
                          <input type="text" readOnly value={url} aria-label={`${s.name}の${lb}のURL`} onFocus={(e) => e.currentTarget.select()} />
                          <button className={"ss-copy" + (copied === s.id + suf ? " done" : "")} onClick={() => copy(s.id + suf, url)}>{copied === s.id + suf ? "コピー済み ✓" : "コピー"}</button>
                        </div>
                      ))}
                    </td>
                    <td>
                      <div className="ss-type" role="radiogroup" aria-label={`${s.name}の区分`}>
                        {(["direct", "fc"] as StoreType[]).map((k) => (
                          <button key={k} role="radio" aria-checked={t === k} className={(t === k ? "on " : "") + k} disabled={st === "saving"} onClick={() => setType(s, k)}>{TYPE_LABEL[k]}</button>
                        ))}
                      </div>
                      <div className={"ss-st " + (st ?? "")}>{st === "saving" ? "保存中…" : st === "saved" ? "保存しました" : st === "error" ? "保存できませんでした" : ""}</div>
                    </td>
                    <td>
                      {sales[s.id] === "none" ? <div className="ss-unset">日計表をまだ開いていないため選べません</div> : (
                        <div className="ss-type ss-sales" role="radiogroup" aria-label={`${s.name}の売上の入力`}>
                          {(["half", "day"] as const).map((k) => (
                            <button key={k} role="radio" aria-checked={sales[s.id] === k} className={sales[s.id] === k ? "on" : ""}
                              disabled={!sales[s.id] || sSaving[s.id] === "saving"} onClick={() => setSalesInput(s, k)}>{SALES_LABEL[k]}</button>
                          ))}
                        </div>
                      )}
                      <div className={"ss-st " + (sSaving[s.id] ?? "")}>{sSaving[s.id] === "saving" ? "保存中…" : sSaving[s.id] === "saved" ? "保存しました" : sSaving[s.id] === "error" ? "保存できませんでした" : ""}</div>
                      {sales[s.id] !== "none" && <label className="ss-ds">営業日の切り替え
                        <select value={dayStart[s.id] ?? ""} disabled={dayStart[s.id] == null || dsSaving[s.id] === "saving"} onChange={(e) => saveDayStart(s, +e.target.value)} aria-label={`${s.name}の営業日の切り替え時刻`}>
                          {dayStart[s.id] == null && <option value="">–</option>}
                          {DAY_STARTS.map((h) => <option key={h} value={h}>{`${h}:00`}</option>)}
                        </select>
                        {dayStart[s.id] != null && <small className="ss-ds-h">{dayStart[s.id] === 0 ? "日付どおり（0時で次の日）" : `${dayStart[s.id]}時より前は前の日の営業`}</small>}
                      </label>}
                      <div className={"ss-st " + (dsSaving[s.id] ?? "")}>{dsSaving[s.id] === "saving" ? "保存中…" : dsSaving[s.id] === "saved" ? "保存しました" : dsSaving[s.id] === "error" ? "保存できませんでした" : ""}</div>
                    </td>
                    <td className="ss-sw">
                      {!wins ? <div className="ss-unset">{winErr ? "読み込めませんでした" : "読み込み中…"}</div> : (() => {
                        const w = wins[s.id] ?? DEFAULT_WIN;
                        return <>
                          <div className="ss-sw-u">{UNIT_LABEL[w.unit]}{w.unit === "week" && `（${WD[w.wd]}曜から）`}</div>
                          {w.unit === "week" ? <div className="ss-sw-l"><span>受付</span>{winLine(w, 0)}</div>
                            : w.e.map((_, i) => <div className="ss-sw-l" key={i}><span>{slotNames(w.unit)[i].replace(/（.*$/, "")}</span>{winLine(w, i)}</div>)}
                          {sameWin(w, DEFAULT_WIN) && <div className="ss-sw-def">初めの設定</div>}
                        </>;
                      })()}
                      <button className="ss-coedit" disabled={!wins} onClick={() => setSwEdit(s)}>編集</button>
                    </td>
                    <td><a className="btnlink" href={`/stores/${s.id}`} target="_blank" rel="noopener noreferrer">開く</a></td>
                  </tr>
                );
              })}
              {!list.length && <tr><td colSpan={8} className="sub">当てはまる店舗はありません。</td></tr>}
            </tbody>
          </table>
        </div>
        <Note>運営会社・決算月は「編集」から登録します。運営会社は本部の年間一覧で会社ごとに店舗をまとめて見るのに使い、決算月はその店舗の年間一覧の始まり（決算月の翌月から12か月）になります。区分・売上の入力は押すとすぐに保存されます。売上の入力は、日計表の現計・信計を「前半・後半」に分けて入力するか「1日合計」で入力するかで、その店舗の全部の月に効きます（店舗で開いている日計表にも、次の読み込みで反映されます）。営業日の切り替えは、営業実績入力で「今日」とする日が変わる時刻です（例：5:00 なら、朝5時より前は前の日の営業として入力。日をまたいで営業する店舗は閉店後の時刻にします）。店舗ページの「今日やること」の日計表の数え方にも使います。「開く」は新しいタブで店舗の画面を開きます（本部としてログイン中なら、パスワードなしで入れます）。</Note>
      </>}
      {coEdit && (
        <div className="emp-back" onClick={() => !coBusy && setCoEdit(null)}>
          <div className="emp-modal ss-codlg" role="dialog" aria-label={`${coEdit.s.name}の運営会社・決算月`} onClick={(e) => e.stopPropagation()}>
            <h2>運営会社・決算月の編集</h2>
            <p className="sub">{coEdit.s.name}（{coEdit.s.id}）</p>
            <div className="add-form">
              <label>運営会社<CompanyInput id="ss-co-list" autoFocus value={coEdit.company} companies={names} onChange={(v) => { setCoEdit({ ...coEdit, company: v }); setCoWarn(""); }} /></label>
              <label>決算月<FiscalSelect value={coEdit.fiscalEnd} onChange={(v) => setCoEdit({ ...coEdit, fiscalEnd: v })} /></label>
            </div>
            {coWarn && <div className="warn">{coWarn}</div>}
            <div className="tools"><button onClick={() => setCoEdit(null)} disabled={coBusy}>キャンセル</button><button className="primary" disabled={coBusy} onClick={() => void saveCompany()}>{coBusy ? "保存中…" : "保存"}</button></div>
            <Note>運営会社は、登録済みの会社名が候補に出ます。同じ会社は同じ名前で登録してください（全角・半角や空白の違いはそろえて保存します）。決算月を変えると、この店舗の年間一覧の始まりの月が変わります（日計表などのデータは変わりません）。</Note>
          </div>
        </div>
      )}
    </section>
  );
}
