"use client";
import { useEffect, useMemo, useState } from "react";

export type StoreType = "direct" | "fc";
export type SettingsStore = { id: string; name: string; type: StoreType | "" };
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
  const storeIds = stores.map((s) => s.id).join();
  useEffect(() => {
    if (!stores.length) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch("/api/admin/salesinput", { credentials: "same-origin" });
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) throw new Error();
        const j = (await r.json()) as { stores: Record<string, SalesInput> };
        if (live) { setSales(j.stores ?? {}); setSalesErr(false); }
      } catch { if (live) setSalesErr(true); }
    })();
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

  // サーバーから届いた区分を、画面の値に入れる（保存中の店舗はそのまま）
  useEffect(() => { setTypes((cur) => Object.fromEntries(stores.map((s) => [s.id, saving[s.id] === "saving" ? cur[s.id] ?? s.type : s.type]))); }, [stores]); // eslint-disable-line react-hooks/exhaustive-deps

  const typeOf = (s: SettingsStore) => types[s.id] ?? s.type;
  const count = useMemo(() => {
    const c = { all: stores.length, direct: 0, fc: 0, none: 0 };
    stores.forEach((s) => { const t = typeOf(s); if (t) c[t]++; else c.none++; });
    return c;
  }, [stores, types]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = stores.filter((s) => { const t = typeOf(s); return filter === "all" || (filter === "none" ? !t : t === filter); });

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
  const copyAll = () => copy("all", list.map((s) => `${s.name}（${typeOf(s) ? TYPE_LABEL[typeOf(s) as StoreType] : "区分未設定"}）\n　店舗管理画面：${storeUrl(s.id)}\n　希望シフト提出：${submitUrl(s.id)}`).join("\n"));

  return (
    <section>
      <h2>全店舗設定</h2>
      <p className="sub">各店舗の管理画面（店舗のログイン画面）と希望シフト提出ページのURL、直営店・フランチャイズの区分、日計表の売上の入力タイプです。管理画面のURLは店長・スタッフに、店長用・スタッフ用のパスワードとあわせて伝えてください。希望シフト提出のURLはスタッフに伝えます（開くと店舗のログインのあと提出画面になります）。</p>
      {stores.length === 0 ? <p className="sub">まだ店舗がありません。「店舗管理」から追加してください。</p> : <>
        <div className="ss-head">
          <div className="ss-filter" role="radiogroup" aria-label="区分で絞り込む">
            {FILTERS.map(([k, l]) => (
              <button key={k} role="radio" aria-checked={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
                {l}<span className="n">{count[k]}</span>
              </button>
            ))}
          </div>
          <button className={"ss-copyall" + (copied === "all" ? " done" : "")} disabled={!list.length} onClick={copyAll}>
            {copied === "all" ? "コピーしました ✓" : `表示中の${list.length}店舗のURLをまとめてコピー`}
          </button>
        </div>
        {copyErr && <p className="warn">{copyErr}</p>}
        {salesErr && <p className="warn">売上の入力タイプを読み込めませんでした。画面を開き直してください。</p>}
        <div className="wrap">
          <table className="dtable ss-table">
            <thead><tr><th>店舗名</th><th>店舗ID</th><th>URL（店舗管理画面・希望シフト提出）</th><th>区分</th><th>売上の入力</th><th /></tr></thead>
            <tbody>
              {list.map((s) => {
                const t = typeOf(s), st = saving[s.id];
                return (
                  <tr key={s.id}>
                    <td className="ss-name">{s.name}{!t && <div className="ss-unset">区分が未設定です</div>}</td>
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
                    </td>
                    <td><a className="btnlink" href={`/stores/${s.id}`} target="_blank" rel="noopener noreferrer">開く</a></td>
                  </tr>
                );
              })}
              {!list.length && <tr><td colSpan={6} className="sub">この区分の店舗はありません。</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="note">区分・売上の入力は押すとすぐに保存されます。売上の入力は、日計表の現計・信計を「前半・後半」に分けて入力するか「1日合計」で入力するかで、その店舗の全部の月に効きます（店舗で開いている日計表にも、次の読み込みで反映されます）。「開く」は新しいタブで店舗の画面を開きます（本部としてログイン中なら、パスワードなしで入れます）。</p>
      </>}
    </section>
  );
}
