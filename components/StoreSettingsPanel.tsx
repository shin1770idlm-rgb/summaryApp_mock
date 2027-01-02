"use client";
import { DAY_STARTS, EXEC_MAX, execAt, normExec, type ExecPay } from "@/lib/logic";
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

/** 店舗の設定の編集ダイアログの中身（保存するまで画面には反映しない） */
type Edit = { s: SettingsStore; company: string; fiscalEnd: number; type: StoreType | ""; sales: SalesInput | undefined; dayStart: number | null | undefined;
  exec: ExecPay[] | null | undefined; exFrom: string; exV: string };
const dsText = (h: number) => (h === 0 ? "0:00（日付どおり）" : `${h}:00（${h}時より前は前の日の営業）`);
const thisYm = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const ymText = (ym: string) => `${+ym.slice(0, 4)}年${+ym.slice(5)}月`;
const yenT = (v: number) => v.toLocaleString("ja-JP") + "円";
/** 役員報酬の入力欄の金額（全角・カンマ可）。正しくなければ null */
const exNum = (raw: string) => { const t = raw.normalize("NFKC").replace(/[,\s円]/g, ""); if (!/^\d+$/.test(t)) return null; const v = Number(t); return v <= EXEC_MAX ? v : null; };

/**
 * 本部の「全店舗設定」：各店舗の運営会社・決算月、URL（コピーボタン付き）、直営店・フランチャイズの区分、日計表の売上の入力タイプ、
 * 営業日の切り替え時刻、シフトの期間・提出期限。
 * 表は表示だけで、店舗名の下の「編集」でダイアログを開いて設定し、「保存」でまとめて保存する
 */
export default function StoreSettingsPanel({ stores, onUnauthorized, onChanged }: { stores: SettingsStore[]; onUnauthorized: () => void; onChanged: () => void }) {
  const [types, setTypes] = useState<Record<string, StoreType | "">>({});
  const [copied, setCopied] = useState<string | null>(null); // コピーしたもの（店舗ID または "all"）
  const [copyErr, setCopyErr] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sales, setSales] = useState<Record<string, SalesInput>>({});           // 売上の入力タイプ
  const [salesErr, setSalesErr] = useState(false);
  const [dayStart, setDayStart] = useState<Record<string, number | null>>({});    // 営業日の切り替え時刻（null＝設定がまだない）
  const [execs, setExecs] = useState<Record<string, ExecPay[] | null>>({});      // 役員報酬（月額）の履歴（null＝設定がまだない）
  const [coFilter, setCoFilter] = useState(""); // 運営会社で絞り込む（"" はすべて、NO_COMPANY は未設定）
  const [ed, setEd] = useState<Edit | null>(null); // 店舗の設定の編集ダイアログ
  const [busy, setBusy] = useState(false);
  const [warn, setWarn] = useState("");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [swEdit, setSwEdit] = useState<SettingsStore | null>(null); // シフト提出期間の設定ダイアログ（店舗ごと）
  const [wins, setWins] = useState<Record<string, ShiftWin> | null>(null), [winErr, setWinErr] = useState(false);
  const names = useMemo(() => companyNames(stores), [stores]);
  const storeIds = stores.map((s) => s.id).join();
  useEffect(() => {
    if (!stores.length) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch("/api/admin/salesinput", { credentials: "same-origin" });
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) throw new Error();
        const j = (await r.json()) as { stores: Record<string, SalesInput>; dayStart?: Record<string, number | null>; exec?: Record<string, ExecPay[] | null> };
        if (live) { setSales(j.stores ?? {}); setDayStart(j.dayStart ?? {}); setExecs(j.exec ?? {}); setSalesErr(false); }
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

  // サーバーから届いた区分を、画面の値に入れる
  useEffect(() => { setTypes(Object.fromEntries(stores.map((s) => [s.id, s.type]))); }, [stores]);

  const typeOf = (s: SettingsStore) => types[s.id] ?? s.type;
  const count = useMemo(() => {
    const c = { all: stores.length, direct: 0, fc: 0, none: 0 };
    stores.forEach((s) => { const t = typeOf(s); if (t) c[t]++; else c.none++; });
    return c;
  }, [stores, types]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = stores.filter((s) => { const t = typeOf(s); return (filter === "all" || (filter === "none" ? !t : t === filter)) && (!coFilter || (coFilter === NO_COMPANY ? !s.company : s.company === coFilter)); });
  const noCo = stores.filter((s) => !s.company).length;

  const openEdit = (s: SettingsStore) => { setWarn(""); setEd({ s, company: s.company ?? "", fiscalEnd: s.fiscalEnd ?? DEFAULT_FISCAL_END, type: typeOf(s), sales: sales[s.id], dayStart: dayStart[s.id], exec: execs[s.id] === undefined ? undefined : execs[s.id] === null ? null : [...execs[s.id]!], exFrom: thisYm(), exV: "" }); };
  /** 役員報酬の「追加」：その月からの金額を入れる（同じ月があれば置き換える） */
  const addExec = (e: Edit): Edit | string => {
    const v = exNum(e.exV);
    if (v === null) return `役員報酬の金額を、0〜${yenT(EXEC_MAX)}の数字で入力してください。`;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(e.exFrom)) return "役員報酬を変える月を選んでください。";
    return { ...e, exec: normExec([...(e.exec ?? []), { from: e.exFrom, v }]) ?? e.exec, exV: "" };
  };

  /** 編集ダイアログの「保存」：変えた項目だけを、それぞれの保存先に送る */
  async function save() {
    if (!ed || busy) return;
    const s = ed.s, company = normCompany(ed.company);
    const patch: Record<string, unknown> = {};
    if (company !== (s.company ?? "")) { if (!company) { setWarn(CO_ERR.bad_company); return; } patch.company = company; }
    if (ed.fiscalEnd !== (s.fiscalEnd ?? DEFAULT_FISCAL_END) || (patch.company && !s.fiscalEnd)) patch.fiscalEnd = ed.fiscalEnd;
    if (ed.type && ed.type !== typeOf(s)) patch.type = ed.type;
    const salesCh = (ed.sales === "half" || ed.sales === "day") && ed.sales !== sales[s.id];
    const dsCh = typeof ed.dayStart === "number" && ed.dayStart !== dayStart[s.id];
    // 役員報酬：金額を入れたまま「追加」を押していなければ、追加してから保存する
    let exList = ed.exec;
    if (ed.exV.trim() && Array.isArray(ed.exec)) { const a = addExec(ed); if (typeof a === "string") { setWarn(a); return; } exList = a.exec; }
    const exCh = Array.isArray(exList) && JSON.stringify(exList) !== JSON.stringify(execs[s.id] ?? []);
    if (!Object.keys(patch).length && !salesCh && !dsCh && !exCh) { setEd(null); return; }
    setBusy(true); setWarn("");
    const put = (b: object) => fetch("/api/admin/salesinput", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ store: s.id, ...b }) });
    try {
      if (Object.keys(patch).length) {
        const r = await fetch(`/api/admin/stores/${s.id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setWarn(CO_ERR[j.error ?? ""] ?? "保存できませんでした。"); return; }
        if (patch.type) setTypes((x) => ({ ...x, [s.id]: patch.type as StoreType }));
        onChanged();
      }
      for (const [ch, body, done] of [
        [salesCh, { mode: ed.sales }, () => setSales((x) => ({ ...x, [s.id]: ed.sales as SalesInput }))],
        [dsCh, { dayStart: ed.dayStart }, () => setDayStart((x) => ({ ...x, [s.id]: ed.dayStart as number }))],
        [exCh, { exec: exList }, () => setExecs((x) => ({ ...x, [s.id]: exList as ExecPay[] }))],
      ] as [boolean, object, () => void][]) {
        if (!ch) continue;
        const r = await put(body);
        if (r.status === 401) { onUnauthorized(); return; }
        if (r.status === 409) { setSales((x) => ({ ...x, [s.id]: "none" })); setWarn("この店舗はまだ日計表を開いていないため、売上の入力・営業日の切り替え・役員報酬は保存できませんでした（ほかの項目は保存しました）。"); return; }
        if (!r.ok) { setWarn("売上の入力・営業日の切り替え・役員報酬を保存できませんでした。もう一度お試しください。"); return; }
        done();
      }
      setSavedId(s.id); setTimeout(() => setSavedId((c) => (c === s.id ? null : c)), 2500);
      setEd(null);
    } catch { setWarn("サーバーに接続できません。"); } finally { setBusy(false); }
  }

  async function copy(key: string, text: string) {
    setCopyErr("");
    if (await copyText(text)) { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000); }
    else setCopyErr("コピーできませんでした。URLを選択して、手動でコピーしてください。");
  }
  const copyAll = () => copy("all", list.map((s) => `${s.name}（${s.company || "運営会社未設定"}・${typeOf(s) ? TYPE_LABEL[typeOf(s) as StoreType] : "区分未設定"}）\n　店舗管理画面：${storeUrl(s.id)}\n　希望シフト提出：${submitUrl(s.id)}`).join("\n"));
  /** 役員報酬の表示：今月の金額と、これから変わる予定 */
  const execView = (id: string) => {
    const L = execs[id];
    if (L === undefined) return <div className="ss-unset">{salesErr ? "読み込めませんでした" : "読み込み中…"}</div>;
    if (L === null) return <div className="ss-unset">日計表をまだ開いていないため未設定</div>;
    if (!L.length) return <div className="ss-none">なし</div>;
    const ym = thisYm(), cur = execAt({ exec: L }, ym), from = [...L].reverse().find((e) => e.from <= ym);
    return <>
      <div className="ss-exv">{yenT(cur)}</div>
      <div className="ss-exf">{from ? `${ymText(from.from)}から` : "今月はなし"}</div>
      {L.filter((e) => e.from > ym).map((e) => <div className="ss-exf" key={e.from}>{ymText(e.from)}から {yenT(e.v)}</div>)}
    </>;
  };
  /** シフトの期間・提出期限の表示 */
  const winView = (id: string) => {
    if (!wins) return <div className="ss-unset">{winErr ? "読み込めませんでした" : "読み込み中…"}</div>;
    const w = wins[id] ?? DEFAULT_WIN;
    return <>
      <div className="ss-sw-u">{UNIT_LABEL[w.unit]}{w.unit === "week" && `（${WD[w.wd]}曜から）`}</div>
      {w.unit === "week" ? <div className="ss-sw-l"><span>受付</span>{winLine(w, 0)}</div>
        : w.e.map((_, i) => <div className="ss-sw-l" key={i}><span>{slotNames(w.unit)[i].replace(/（.*$/, "")}</span>{winLine(w, i)}</div>)}
      {sameWin(w, DEFAULT_WIN) && <div className="ss-sw-def">初めの設定</div>}
    </>;
  };

  return (
    <section>
      <h2>全店舗設定</h2>
      <p className="sub">各店舗の運営会社・決算月、管理画面（店舗のログイン画面）と希望シフト提出ページのURL、直営店・フランチャイズの区分、日計表の売上の入力タイプと営業日の切り替え、シフトの期間（1回に提出する日数）と提出期限です。設定は店舗名の下の「編集」から行い、登録した内容はその店舗の行に表示します。管理画面のURLは店長・スタッフに、店長用・スタッフ用のパスワードとあわせて伝えてください。希望シフト提出のURLはスタッフに伝えます（開くと店舗のログインのあと提出画面になります）。</p>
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
            <thead><tr><th>店舗名</th><th>運営会社・決算月</th><th>区分</th><th>売上の入力・営業日の切り替え</th><th>役員報酬（月額）</th><th>シフトの期間・提出期限</th><th>URL（店舗管理画面・希望シフト提出）</th><th /></tr></thead>
            <tbody>
              {list.map((s) => {
                const t = typeOf(s), si = sales[s.id], dsv = dayStart[s.id];
                return (
                  <tr key={s.id} className={savedId === s.id ? "ss-saved" : ""}>
                    <td className="ss-name">
                      <div className="ss-nm">{s.name}</div>
                      <div className="ss-id">ID：{s.id}</div>
                      <button className="ss-edit" onClick={() => openEdit(s)} aria-label={`${s.name}の設定を編集`}>✎ 編集</button>
                      {savedId === s.id && <div className="ss-st saved">保存しました</div>}
                    </td>
                    <td className="ss-co-cell">
                      {s.company ? <div className="ss-coname">{s.company}</div> : <div className="ss-unset">運営会社が未設定です</div>}
                      <div className={s.fiscalEnd ? "ss-fy" : "ss-unset"}>{s.fiscalEnd ? fiscalLabel(s.fiscalEnd) : "決算月が未設定（3月決算として扱います）"}</div>
                    </td>
                    <td>{t ? <span className={"ss-badge " + t}>{TYPE_LABEL[t]}</span> : <div className="ss-unset">区分が未設定です</div>}</td>
                    <td className="ss-si">
                      {si === "none" ? <div className="ss-unset">日計表をまだ開いていないため未設定</div> : !si ? <div className="ss-unset">{salesErr ? "読み込めませんでした" : "読み込み中…"}</div> : <>
                        <div><span className="ss-k">売上の入力</span>{SALES_LABEL[si]}</div>
                        <div><span className="ss-k">営業日の切り替え</span>{typeof dsv === "number" ? dsText(dsv) : "–"}</div>
                      </>}
                    </td>
                    <td className="ss-ex">{execView(s.id)}</td>
                    <td className="ss-sw">{winView(s.id)}</td>
                    <td>
                      {([["", "店舗管理画面", storeUrl(s.id)], [":submit", "希望シフト提出", submitUrl(s.id)]] as const).map(([suf, lb, url]) => (
                        <div className="ss-url" key={lb}>
                          <span className="ss-lb">{lb}</span>
                          <input type="text" readOnly value={url} aria-label={`${s.name}の${lb}のURL`} onFocus={(e) => e.currentTarget.select()} />
                          <button className={"ss-copy" + (copied === s.id + suf ? " done" : "")} onClick={() => copy(s.id + suf, url)}>{copied === s.id + suf ? "コピー済み ✓" : "コピー"}</button>
                        </div>
                      ))}
                    </td>
                    <td><a className="btnlink" href={`/stores/${s.id}`} target="_blank" rel="noopener noreferrer">開く</a></td>
                  </tr>
                );
              })}
              {!list.length && <tr><td colSpan={8} className="sub">当てはまる店舗はありません。</td></tr>}
            </tbody>
          </table>
        </div>
        <Note>設定は店舗名の下の「編集」で開くダイアログで行い、「保存」でまとめて保存します（変えた項目だけを保存し、操作ログに残します）。運営会社は本部の年間一覧で会社ごとに店舗をまとめて見るのに使い、決算月はその店舗の年間一覧の始まり（決算月の翌月から12か月）になります。売上の入力は、日計表の現計・信計を「前半・後半」に分けて入力するか「1日合計」で入力するかで、その店舗の全部の月に効きます（店舗で開いている日計表にも、次の読み込みで反映されます）。営業日の切り替えは、営業実績入力で「今日」とする日が変わる時刻です（例：5:00 なら、朝5時より前は前の日の営業として入力。日をまたいで営業する店舗は閉店後の時刻にします）。店舗ページの「今日やること」の日計表の数え方にも使います。シフトの期間・提出期限は、同じ設定をほかの店舗にもまとめて使えます。「開く」は新しいタブで店舗の画面を開きます（本部としてログイン中なら、パスワードなしで入れます）。</Note>
      </>}
      {ed && (
        <div className="emp-back" onClick={() => !busy && setEd(null)}>
          <div className="emp-modal ss-dlg" role="dialog" aria-modal="true" aria-labelledby="ss-dlg-h" onClick={(e) => e.stopPropagation()}>
            <h2 id="ss-dlg-h">店舗の設定</h2>
            <p className="sub">{ed.s.name}（{ed.s.id}）</p>

            <h3>運営会社・決算月</h3>
            <div className="add-form">
              <label>運営会社<CompanyInput id="ss-co-list" autoFocus value={ed.company} companies={names} onChange={(v) => { setEd({ ...ed, company: v }); setWarn(""); }} /></label>
              <label>決算月<FiscalSelect value={ed.fiscalEnd} onChange={(v) => setEd({ ...ed, fiscalEnd: v })} /></label>
            </div>

            <h3>区分</h3>
            <div className="ss-type" role="radiogroup" aria-label="区分">
              {(["direct", "fc"] as StoreType[]).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={ed.type === k} className={(ed.type === k ? "on " : "") + k} onClick={() => setEd({ ...ed, type: k })}>{TYPE_LABEL[k]}</button>
              ))}
            </div>

            <h3>日計表の売上の入力・営業日の切り替え</h3>
            {ed.sales === "none" ? <p className="ss-unset">この店舗はまだ日計表を開いていないため、設定できません（店舗で日計表を一度開くと設定できます）。</p>
              : !ed.sales ? <p className="ss-unset">{salesErr ? "読み込めませんでした。画面を開き直してください。" : "読み込み中…"}</p> : <>
              <div className="ss-type ss-sales" role="radiogroup" aria-label="売上の入力">
                {(["half", "day"] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={ed.sales === k} className={ed.sales === k ? "on" : ""} onClick={() => setEd({ ...ed, sales: k })}>{SALES_LABEL[k]}</button>
                ))}
              </div>
              <label className="ss-ds">営業日の切り替え
                <select value={ed.dayStart ?? ""} disabled={ed.dayStart == null} onChange={(e) => setEd({ ...ed, dayStart: +e.target.value })} aria-label="営業日の切り替え時刻">
                  {ed.dayStart == null && <option value="">–</option>}
                  {DAY_STARTS.map((h) => <option key={h} value={h}>{`${h}:00`}</option>)}
                </select>
                {typeof ed.dayStart === "number" && <small className="ss-ds-h">{ed.dayStart === 0 ? "日付どおり（0時で次の日）" : `${ed.dayStart}時より前は前の日の営業`}</small>}
              </label>
            </>}

            <h3>役員報酬（月額）</h3>
            {ed.exec === null ? <p className="ss-unset">この店舗はまだ日計表を開いていないため、設定できません（店舗で日計表を一度開くと設定できます）。</p>
              : ed.exec === undefined ? <p className="ss-unset">{salesErr ? "読み込めませんでした。画面を開き直してください。" : "読み込み中…"}</p> : <>
              {ed.exec.length ? <ul className="ss-exlist">{ed.exec.map((e) => (
                <li key={e.from}><span>{ymText(e.from)}から</span><b>{yenT(e.v)}</b>
                  <button type="button" className="ss-exdel" onClick={() => setEd({ ...ed, exec: ed.exec!.filter((x) => x.from !== e.from) })} aria-label={`${ymText(e.from)}からの役員報酬を削除`}>削除</button></li>
              ))}</ul> : <p className="ss-none">まだ登録されていません。</p>}
              <div className="ss-exadd">
                <input type="month" value={ed.exFrom} onChange={(e) => setEd({ ...ed, exFrom: e.target.value })} aria-label="役員報酬を変える月" />
                <span>から</span>
                <input type="text" inputMode="numeric" value={ed.exV} placeholder="例：500000" onChange={(e) => { setEd({ ...ed, exV: e.target.value }); setWarn(""); }} aria-label="役員報酬の月額（円）" />
                <span>円</span>
                <button type="button" onClick={() => { const a = addExec(ed); if (typeof a === "string") setWarn(a); else { setEd(a); setWarn(""); } }}>追加</button>
              </div>
              <p className="ss-note">「○月から○円」で登録し、それより前の月は前の金額のままです（同じ月を入れると置き換え）。利益の計算（日計表の総経費・営業利益、ダッシュボード、年間一覧の利益率）だけに入れ、人件費・人件費率・FLには入れません。月の途中は、入力済みの日数の分だけ日割りで入れます。スタッフには表示しません。</p>
            </>}

            <h3>シフトの期間・提出期限</h3>
            <div className="ss-dlg-sw">{winView(ed.s.id)}</div>
            <button type="button" className="ss-edit" disabled={!wins || busy} onClick={() => setSwEdit(ed.s)}>シフトの期間・提出期限を設定する</button>
            <p className="ss-note">シフトの期間・提出期限は、開いた画面の「保存」ですぐ保存されます（ほかの店舗にもまとめて使えます）。</p>

            {warn && <div className="warn">{warn}</div>}
            <div className="tools"><button onClick={() => setEd(null)} disabled={busy}>キャンセル</button><button className="primary" disabled={busy} onClick={() => void save()}>{busy ? "保存中…" : "保存"}</button></div>
          </div>
        </div>
      )}
      {/* 店舗の設定ダイアログの上に重ねて開く */}
      {swEdit && <ShiftWinDialog store={swEdit} stores={stores} init={wins?.[swEdit.id] ?? DEFAULT_WIN} onClose={() => setSwEdit(null)} onUnauthorized={onUnauthorized}
        onSaved={(ids, w) => { setWins((x) => ({ ...(x ?? {}), ...Object.fromEntries(ids.map((i) => [i, w])) })); setSwEdit(null); }} />}
    </section>
  );
}
