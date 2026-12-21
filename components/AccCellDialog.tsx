"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CATS } from "@/lib/logic";
import { parseAmount } from "@/lib/accounting";
import { ERR, yen } from "./AccParts";
import Note from "./ui/Note";

/** ダイアログで開く、取引先・月 */
export type CellTarget = { store: string; storeName: string; cat: string; vid: number; name: string; month: string };
type Kind = "monthly" | "credit" | "cash";
type Detail = { exists: boolean; kind: Kind; storeName: string; month: string; name?: string; pm?: string; amount: number | null; none: boolean; daily: number; days: { d: number; amount: number }[] };
/** 保存したときに、呼び出し元の表を直すための値 */
export type CellSaved = { target: CellTarget; kind: Kind; amount: number | null; none: boolean; daily: number };

const W = ["日", "月", "火", "水", "木", "金", "土"];
const addM = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const LABEL = { monthly: "請求金額", credit: "請求書の金額", cash: "経理が算出した金額" } as const;
const KIND = { monthly: "月次の経費", credit: "掛け払い", cash: "現金経費" } as const;

/** 照合の状態（掛け払い・現金経費は、日計表の合計と同じなら自動で ✓） */
function stateOf(kind: Kind, amount: number | null, none: boolean, daily: number): { t: string; cls: string } {
  if (kind === "monthly") return none ? { t: "請求なし", cls: "ok" } : amount === null ? { t: "未入力", cls: "" } : { t: "✓ 入力済み", cls: "done" };
  if (kind === "cash" && amount === null) return daily ? { t: "未入力", cls: "" } : { t: "支払いなし", cls: "ok" };
  if (none) return daily ? { t: "差異あり", cls: "ng" } : { t: "請求なし", cls: "ok" };
  if (amount === null) return { t: "未入力", cls: "" };
  return amount === daily ? { t: "✓ 一致", cls: "done" } : { t: "差異あり", cls: "ng" };
}

/**
 * 経理管理・入力確認（年間）の表から開くダイアログ：1つの取引先・1か月分の、日計表の日ごとの金額と合計を見ながら、
 * 経理の金額（請求金額・請求書の金額・経理が算出した金額）を入力・保存し、照合の結果（✓ 一致）を確かめる。◀ ▶ で前後の月に移れる
 */
export default function AccCellDialog({ target, onClose, onSaved, onUnauthorized, months }: {
  target: CellTarget; onClose: () => void; onSaved: (s: CellSaved) => void; onUnauthorized: () => void; months?: string[]; // months：◀ ▶ で移れる月（省略時は前後に何か月でも）
}) {
  const [t, setT] = useState(target);
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState(""), [none, setNone] = useState(false);
  const [busy, setBusy] = useState(false), [saved, setSaved] = useState(false);
  const unauth = useRef(onUnauthorized); unauth.current = onUnauthorized; // 呼び出し元が描き直しても読み直さないように

  const load = useCallback(async (x: CellTarget) => {
    setD(null); setErr(""); setSaved(false);
    try {
      const r = await fetch(`/api/admin/accounting/cell?store=${encodeURIComponent(x.store)}&month=${x.month}&cat=${x.cat}&vid=${x.vid}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { unauth.current(); return; }
      if (!r.ok) { setErr("読み込めませんでした。"); return; }
      const j = (await r.json()) as Detail;
      setD({ ...j, days: j.days ?? [], daily: j.daily ?? 0, amount: j.amount ?? null, none: !!j.none });
      setDraft(j.amount === null || j.amount === undefined ? "" : String(j.amount)); setNone(!!j.none);
    } catch { setErr("サーバーに接続できません。"); }
  }, []);
  useEffect(() => { void load(t); }, [load, t]);

  const kind = d?.kind ?? "monthly";
  const parsed = none ? null : parseAmount(draft);
  const bad = Number.isNaN(parsed);
  const dirty = !!d && d.exists && (none !== d.none || (!none && (bad || (parsed ?? null) !== d.amount)));
  const go = (k: number) => {
    if (dirty && !window.confirm("保存していない入力があります。ほかの月に移ってよいですか？")) return;
    setT({ ...t, month: addM(t.month, k) });
  };
  const canGo = (k: number) => !months || months.includes(addM(t.month, k));
  const close = () => { if (dirty && !window.confirm("保存していない入力があります。閉じてよいですか？")) return; onClose(); };

  async function save(nextNone = none) {
    if (!d || busy) return;
    const amount = nextNone ? null : parseAmount(draft);
    if (Number.isNaN(amount)) { setErr(ERR.bad_amount); return; }
    setBusy(true); setErr("");
    try {
      const path = kind === "monthly" ? "amount" : kind === "credit" ? "invoice" : "cash";
      const r = await fetch(`/api/admin/accounting/${path}`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store: t.store, month: t.month, cat: t.cat, vid: t.vid, amount, none: nextNone }) });
      if (r.status === 401) { onUnauthorized(); return; }
      if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setErr(ERR[j.error ?? ""] ?? "保存できませんでした。"); return; }
      const nd = { ...d, amount, none: nextNone };
      setD(nd); setNone(nextNone); setDraft(amount === null ? "" : String(amount)); setSaved(true);
      onSaved({ target: t, kind, amount, none: nextNone, daily: d.daily });
    } finally { setBusy(false); }
  }

  const [y, mo] = t.month.split("-").map(Number);
  const view = d ? stateOf(kind, none ? null : bad ? null : parsed ?? null, none, d.daily) : null;
  const diff = d && kind !== "monthly" && !bad && (none || parsed !== null) ? (none ? 0 : parsed!) - d.daily : null;

  return (
    <div className="emp-back" onClick={close}>
      <div className="emp-modal acd" role="dialog" aria-label="経理の入力と確認" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
        <div className="acd-head">
          <div className="acd-tt"><b>{d?.name ?? t.name}</b><small>{t.storeName}・{CATS[t.cat] ?? t.cat}{kind === "monthly" ? `（${KIND[kind]}）` : ""}{d?.pm ? `・${d.pm}` : ""}</small></div>
          <div className="acd-month">
            <button onClick={() => go(-1)} disabled={!canGo(-1) || busy} aria-label="前の月">◀</button>
            <b>{y}年{mo}月</b>
            <button onClick={() => go(1)} disabled={!canGo(1) || busy} aria-label="次の月">▶</button>
          </div>
        </div>
        {err && <div className="warn">{err}</div>}
        {!d ? <p className="sub">{err ? "" : "読み込み中…"}</p> : !d.exists ? (
          <p className="sub">{y}年{mo}月の{t.storeName}の日計表には、この取引先はありません（取引先の登録は、各店舗の日計表または経理管理の「＋ 取引先を登録」で行います）。</p>
        ) : (
          <div className="acd-body">
            {kind !== "monthly" ? (
              <div className="acd-days">
                <div className="acd-h">日計表に入力された金額</div>
                {d.days.length === 0 ? <p className="sub">この月の日計表には、金額の入力がありません。</p> : (
                  <table className="acd-tbl"><tbody>
                    {d.days.map((x) => { const w = new Date(y, mo - 1, x.d).getDay(); return <tr key={x.d}><td className={w === 0 ? "sun" : w === 6 ? "sat" : ""}>{mo}/{x.d}（{W[w]}）</td><td className="num">{yen(x.amount)}円</td></tr>; })}
                  </tbody></table>
                )}
                <div className="acd-sum"><span>日計表の合計（{d.days.length}日分）</span><b>{yen(d.daily)}円</b></div>
              </div>
            ) : (
              <div className="acd-days"><div className="acd-h">月次の経費</div><p className="sub">固定費・光熱費・広告費・店舗衛生管理費は、ここで入力した請求金額が、日計表の「月次の経費（月額）」になります（日計表に日ごとの入力はありません）。</p></div>
            )}
            <div className="acd-in">
              <label className="acd-h" htmlFor="acd-amt">{LABEL[kind]}（円）</label>
              <div className="acd-row">
                <input id="acd-amt" type="text" inputMode="numeric" autoFocus value={none ? "" : draft} disabled={none} placeholder={none ? "請求なし" : "未入力"}
                  onChange={(e) => { setDraft(e.target.value); setSaved(false); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void save(); }} />
                <span>円</span>
              </div>
              <div className="acd-quick">
                {kind !== "monthly" && <button type="button" disabled={none || busy} onClick={() => { setDraft(String(d.daily)); setSaved(false); }} title="日計表の合計と同じ金額を入れます（内容を確かめてから保存してください）">日計表の合計を入れる</button>}
                {kind !== "cash" && <button type="button" className={"nobill" + (none ? " on" : "")} aria-pressed={none} disabled={busy} onClick={() => void save(!none)}>{none ? "請求なし ✓（取り消す）" : "請求なしにする"}</button>}
              </div>
              {bad && <div className="warn">{ERR.bad_amount}</div>}
              {kind !== "monthly" && (
                <div className="acd-sum"><span>差異（{kind === "credit" ? "請求書" : "経理の金額"} − 日計表）</span><b className={diff === null ? "" : diff === 0 ? "ok" : "ng"}>{diff === null ? "–" : diff === 0 ? "0円" : `${diff > 0 ? "+" : "−"}${yen(Math.abs(diff))}円`}</b></div>
              )}
              {view && <div className={"acd-state " + view.cls}>{view.t}{dirty && <small>（まだ保存していません）</small>}</div>}
              <div className="tools">
                <button onClick={close}>閉じる</button>
                <button className="primary" disabled={busy || !dirty || bad} onClick={() => void save()}>{busy ? "保存中…" : "保存"}</button>
              </div>
              {saved && !dirty && <div className="okmsg">保存しました。{kind !== "monthly" && "日計表の合計と同じなら、自動で ✓ が付きます。"}</div>}
            </div>
          </div>
        )}
        <Note>金額を入れて「保存」（または Enter）を押すと保存されます。空にして保存すると未入力に戻ります。経理の金額を入れても、日計表の金額は変わりません（月次の経費は、日計表の月額経費として使われます）。◀ ▶ で同じ取引先の前後の月に移れます。</Note>
      </div>
    </div>
  );
}
