"use client";
import { useCallback, useEffect, useState } from "react";
import { AccRow, CashRow, CreditRow, parseAmount } from "@/lib/accounting";
import { readCache, writeCache } from "@/lib/cachedJson";

/** 経理管理画面と未入力一覧ページで共通の部品・データの読み書き */
export type Phase = "loading" | "login" | "ready" | "error";
export type Store = { id: string; name: string };
export type Save = "saving" | "saved" | "error";
export const thisMonth = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; };
export const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
export const rk = (r: Pick<AccRow, "store" | "cat" | "vid">) => `${r.store}|${r.cat}|${r.vid}`;
export const ERR: Record<string, string> = {
  bad_amount: "金額は0以上の整数（円）で入力してください。", no_vendor: "この取引先は、日計表で削除されています。一覧を更新してください。",
  busy: "日計表の保存と重なりました。もう一度入力してください。", not_found: "店舗が見つかりません。",
};

/**
 * Enter で、画面の中の次の金額の入力欄（次の行）へ移る。Shift+Enter で前の行へ。最後の行では入力欄から離れる。
 * 移る前の欄は、離れたときに保存される（日本語入力の変換を確定する Enter では動かない）
 */
function moveAmt(el: HTMLInputElement, dir: 1 | -1) {
  const scope = el.closest("main") ?? document;
  const list = Array.from(scope.querySelectorAll<HTMLInputElement>("input[data-amt]")).filter((x) => !x.disabled && x.offsetParent !== null);
  const next = list[list.indexOf(el) + dir];
  if (next) { next.focus(); next.scrollIntoView({ block: "nearest" }); } else el.blur();
}

/**
 * 請求金額の入力欄と「請求なし」ボタン。入力中は文字のまま持ち、欄を離れたとき（Enter で次の行へ移ったときも）に保存する。
 * 「請求なし」にすると金額は消え、欄には「請求なし」と出る。金額を入れると「請求なし」は外れる
 */
export function AmountInput({ value, none, onSave, onNone, state, label = "請求金額（円）", noNone }: {
  value: number | null; none: boolean; onSave: (v: string) => void; onNone: (on: boolean) => void; state?: Save; label?: string; noNone?: boolean; // noNone：「請求なし」ボタンを出さない（現金経費）
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (none ? "" : value === null ? "" : yen(value));
  const commit = () => {
    if (draft === null) return;
    const cur = value === null ? "" : String(value), next = draft.normalize("NFKC").replace(/[,\s円¥]/g, "");
    setDraft(null);
    if (none ? next !== "" : next !== cur) onSave(draft);
  };
  return (
    <span className={"amt" + (none ? " is-none" : "")}>
      <input type="text" inputMode="numeric" value={shown} placeholder={none ? "請求なし" : "未入力"} aria-label={label} data-amt="" enterKeyHint="next"
        onFocus={(e) => { setDraft(none || value === null ? "" : String(value)); const el = e.currentTarget; setTimeout(() => el.select(), 0); }} onChange={(e) => setDraft(e.target.value)}
        onBlur={commit} onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); moveAmt(e.currentTarget, e.shiftKey ? -1 : 1); }
          if (e.key === "Escape") { setDraft(null); (e.target as HTMLInputElement).blur(); }
        }} />
      {!noNone && <button type="button" className={"nobill" + (none ? " on" : "")} aria-pressed={none} title={none ? "「請求なし」を取り消して、未入力に戻します" : "この月は請求がない（0円）として入力済みにします"}
        onClick={() => onNone(!none)}>{none ? "請求なし ✓" : "請求なし"}</button>}
      {noNone && <span className="nobill nobill-sp" aria-hidden="true">請求なし</span>}{/* 「請求なし」がない行も、金額の欄の位置をほかの行とそろえる */}
      <span className={"st st-" + (state ?? "")}>{state === "saving" ? "保存中…" : state === "saved" ? "保存済み" : state === "error" ? "失敗" : ""}</span>
    </span>
  );
}

/** 差異の表示（請求書 − 日計表）。0 は一致、プラスは請求書のほうが多い */
export function Diff({ v }: { v: number | null }) {
  if (v === null) return <span className="mute">–</span>;
  if (v === 0) return <span className="ok">0円</span>;
  return <span className="ng b">{v > 0 ? "+" : "−"}{yen(Math.abs(v))}円</span>;
}

/** 指定した月の、全店舗の月次経費と掛け払いの一覧を読み、金額・「請求なし」を保存する */
export function useAccounting(month: string) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [stores, setStores] = useState<Store[]>([]);
  const [rows, setRows] = useState<AccRow[]>([]);
  const [credit, setCredit] = useState<CreditRow[]>([]);
  const [cash, setCash] = useState<CashRow[]>([]);
  const [saves, setSaves] = useState<Record<string, Save>>({});
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    // 前回の内容があれば先に出す（入力欄は、最新の内容が届くと置きかわる）
    const ck = `hq:acc:${month}`;
    const c = readCache<{ stores: Store[]; rows: AccRow[]; credit?: CreditRow[]; cash?: CashRow[] }>(ck);
    if (c) { setStores(c.stores); setRows(c.rows); setCredit(c.credit ?? []); setCash(c.cash ?? []); setPhase((p) => (p === "loading" ? "ready" : p)); }
    try {
      const r = await fetch(`/api/admin/accounting?month=${month}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { stores: Store[]; rows: AccRow[]; credit?: CreditRow[]; cash?: CashRow[] };
      setStores(j.stores); setRows(j.rows); setCredit(j.credit ?? []); setCash(j.cash ?? []); setSaves({}); setPhase("ready"); writeCache(ck, j);
    } catch { setPhase("error"); }
  }, [month]);
  useEffect(() => { void load(); }, [load]);

  /** kind: "amount"（月次経費の請求金額）／"invoice"（掛け払いの請求書の金額）／"cash"（現金経費の、経理が算出した金額）。raw=null & none=true で「請求なし」 */
  async function save(kind: "amount" | "invoice" | "cash", r: AccRow | CreditRow | CashRow, raw: string | null, none = false) {
    const amount = none ? null : parseAmount(raw ?? "");
    if (Number.isNaN(amount)) { setMsg({ t: ERR.bad_amount, bad: true }); return; }
    const k = kind[0] + "|" + rk(r);
    setSaves((s) => ({ ...s, [k]: "saving" })); setMsg(null);
    const res = await fetch(`/api/admin/accounting/${kind}`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ store: r.store, month, cat: r.cat, vid: r.vid, amount, none }) }).catch(() => null);
    if (res?.status === 401) { setPhase("login"); return; }
    if (!res?.ok) {
      const j = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      setSaves((s) => ({ ...s, [k]: "error" }));
      setMsg({ t: `${r.storeName}・${r.name}：${ERR[j?.error ?? ""] ?? "保存できませんでした。"}`, bad: true });
      return;
    }
    if (kind === "amount") setRows((L) => L.map((x) => (rk(x) === rk(r) ? { ...x, amount, none } : x)));
    else if (kind === "cash") setCash((L) => L.map((x) => (rk(x) === rk(r) ? { ...x, acc: amount } : x)));
    else setCredit((L) => L.map((x) => (rk(x) === rk(r) ? { ...x, invoice: amount, none } : x)));
    setSaves((s) => ({ ...s, [k]: "saved" }));
  }
  const saveState = (kind: "amount" | "invoice" | "cash", r: AccRow | CreditRow | CashRow) => saves[kind[0] + "|" + rk(r)];
  return { phase, setPhase, stores, rows, credit, cash, msg, setMsg, load, save, saveState };
}
