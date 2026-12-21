"use client";
import { useCallback, useEffect, useState } from "react";
import { Ingredient, MISSING_KEYS, MISSING_LABEL, ingMissing } from "@/lib/ingredients";
import Note from "./ui/Note";

/**
 * 金額（納品価格）だけをその場で入力して保存する欄（本部）。全体管理の「未入力のある食材」と食材管理で使う。
 * 保存すると使用単位あたりの価格も計算し直され、各店舗の棚卸金額に使われる
 */
export function PriceQuick({ g, onSaved, onUnauthorized }: { g: Ingredient; onSaved: (g: Ingredient) => void; onUnauthorized: () => void }) {
  const [v, setV] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function save() {
    if (busy || !v.trim()) return;
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/admin/ingredients/${g.id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ price: v }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { ingredient?: Ingredient; errors?: Record<string, string> };
      if (!r.ok || !j.ingredient) { setErr(j.errors?.price ?? "保存できませんでした。"); return; }
      setV(""); onSaved(j.ingredient);
    } catch { setErr("サーバーに接続できません。"); } finally { setBusy(false); }
  }
  return (
    <span className="pq">
      <input type="text" inputMode="decimal" placeholder="金額" aria-label={`${g.name}の金額（納品価格）`} value={v}
        onChange={(e) => { setV(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void save(); }} />
      <span className="pq-u">円{g.orderUnit ? `／${g.orderUnit}` : ""}</span>
      <button type="button" className="primary" disabled={busy || !v.trim()} onClick={() => void save()}>{busy ? "保存中…" : "保存"}</button>
      {err && <span className="ferr">{err}</span>}
    </span>
  );
}

const fmtAt = (at: string) => { const d = new Date(at); return Number.isNaN(+d) ? "" : `${d.getMonth() + 1}/${d.getDate()}`; };
const SHOW = 30;

/**
 * 全体管理の「未入力のある食材」：金額（納品価格）・発注単位・使用単位のどれかが未入力の食材（店舗の棚卸画面から登録した食材など）。
 * 金額はここで入力でき、ほかの項目は食材管理の編集で入力する
 */
export default function IngMissingPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [list, setList] = useState<Ingredient[] | null>(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<string[]>([]); // ここで金額を入れて、未入力がなくなった食材（一覧から消す前に知らせる）
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/ingredients", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { onUnauthorized(); return; }
      if (!r.ok) { setErr("食材を読み込めませんでした。"); return; }
      setList(((await r.json()) as { ingredients: Ingredient[] }).ingredients);
    } catch { setErr("サーバーに接続できません。"); }
  }, [onUnauthorized]);
  useEffect(() => { void load(); }, [load]);

  const head = <h2>未入力のある食材<small>使用中の食材のうち、金額・発注単位・使用単位のどれかが未入力のもの</small><a className="btnlink hqt-link" href="/admin/ingredients?missing=any">食材管理で見る ›</a></h2>;
  if (err) return <section className="ingmiss">{head}<p className="warn">{err}</p></section>;
  if (!list) return <section className="ingmiss">{head}<p className="sub">確認しています…</p></section>;
  // 使用中の食材だけ（使用していない食材は棚卸に使わないので出さない）。店舗が登録した新しいものから
  const miss = list.filter((g) => g.active && ingMissing(g).length).sort((a, b) => (b.src?.at ?? "").localeCompare(a.src?.at ?? "") || a.order - b.order);
  const cnt = (k: (typeof MISSING_KEYS)[number]) => miss.filter((g) => ingMissing(g).includes(k)).length;
  const saved = (g: Ingredient) => {
    setList((L) => (L ?? []).map((x) => (x.id === g.id ? g : x)));
    if (!ingMissing(g).length) setDone((d) => [...d, g.name]);
  };
  return (
    <section className="ingmiss" aria-label="未入力のある食材">
      {head}
      {done.length > 0 && <p className="okmsg">金額を入力しました：{done.join("、")}</p>}
      {miss.length === 0 ? <p className="todo-done">✓ 金額・発注単位・使用単位が未入力の食材はありません。</p> : <>
        <div className="hqt-sum">
          <span className="todo-lv lv-today">{miss.length}品目</span>
          {MISSING_KEYS.map((k) => cnt(k) > 0 && <a key={k} className="ingtag miss" href={`/admin/ingredients?missing=${k}`}>{MISSING_LABEL[k]}未入力 {cnt(k)}</a>)}
          <span className="sub">金額はここで入力できます。発注単位・使用単位は食材管理の「編集」で入力してください。</span>
        </div>
        <div className="wrap"><table className="atable ingmiss-t">
          <thead><tr><th>商品名</th><th>業者</th><th>分類・保存方法</th><th>登録</th><th>未入力</th><th>金額（納品価格）</th></tr></thead>
          <tbody>{miss.slice(0, SHOW).map((g) => (
            <tr key={g.id}>
              <td className="l"><b>{g.name}</b></td>
              <td className="l">{g.vendor || "–"}</td>
              <td className="l">{[g.cat || "未分類", g.storage || "保存方法未設定"].join("・")}</td>
              <td className="l">{g.src ? `${g.src.storeName}（${fmtAt(g.src.at)}）` : "本部"}</td>
              <td className="l">{ingMissing(g).map((k) => <span key={k} className="ingtag miss">{MISSING_LABEL[k]}</span>)}</td>
              <td className="l">{ingMissing(g).includes("price") ? <PriceQuick g={g} onSaved={saved} onUnauthorized={onUnauthorized} /> : `${(g.price ?? 0).toLocaleString("ja-JP")}円${g.orderUnit ? `／${g.orderUnit}` : ""}`}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {miss.length > SHOW && <Note>ほか {miss.length - SHOW}品目。<a href="/admin/ingredients?missing=any">食材管理ですべて見る</a></Note>}
      </>}
    </section>
  );
}
