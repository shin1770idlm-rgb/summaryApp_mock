"use client";
import { useMemo, useState } from "react";
import { Ingredient, STORAGES, UNIT_SUGGEST, calcUnitPrice } from "@/lib/ingredients";
import { vendorKey } from "@/lib/vendors";

/** 一括編集の1行（食材の編集ダイアログと同じ項目。数値も入力中は文字のまま持つ） */
export type BulkForm = { active: boolean; vendor: string; name: string; cat: string; storage: string; detail: string; orderUnit: string; price: string; perPack: string; gramsPerPack: string; gramsPerPiece: string; useUnit: string; note: string };
const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const toForm = (g: Ingredient): BulkForm => ({ active: g.active, vendor: g.vendor, name: g.name, cat: g.cat ?? "", storage: g.storage ?? "", detail: g.detail, orderUnit: g.orderUnit, price: s(g.price), perPack: s(g.perPack), gramsPerPack: s(g.gramsPerPack), gramsPerPiece: s(g.gramsPerPiece), useUnit: g.useUnit, note: g.note });
const n = (v: string) => (v.trim() === "" ? null : Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "")));
const same = (a: BulkForm, b: BulkForm) => (Object.keys(a) as (keyof BulkForm)[]).every((k) => a[k] === b[k]);
const unitYen = (v: number | null) => (v === null || !Number.isFinite(v) ? "–" : v.toLocaleString("ja-JP", { maximumFractionDigits: v < 10 ? 2 : 1 }));

/** 列（左から。商品名は横にスクロールしても左に残す） */
type Col = { k: keyof BulkForm; label: string; w: number; kind?: "num" | "unit" | "vendor" | "cat" | "st" | "chk" };
const COLS: Col[] = [
  { k: "name", label: "商品名", w: 170 },
  { k: "active", label: "使用中", w: 52, kind: "chk" },
  { k: "vendor", label: "業者名", w: 120, kind: "vendor" },
  { k: "cat", label: "分類", w: 100, kind: "cat" },
  { k: "storage", label: "保存方法", w: 80, kind: "st" },
  { k: "detail", label: "詳細商品名", w: 130 },
  { k: "orderUnit", label: "発注単位", w: 72, kind: "unit" },
  { k: "price", label: "納品価格（円）", w: 96, kind: "num" },
  { k: "perPack", label: "規格あたり入数", w: 76, kind: "num" },
  { k: "gramsPerPack", label: "規格あたり g・ml", w: 88, kind: "num" },
  { k: "gramsPerPiece", label: "単体あたり g", w: 80, kind: "num" },
  { k: "useUnit", label: "使用単位", w: 72, kind: "unit" },
];

/**
 * 食材の一括編集：選んだ（または表示中の）食材を、編集ダイアログの項目を横に並べた表で直し、「登録」でまとめて保存する。
 * 変えた行だけを送る。1件でも入力に問題があれば保存せず、その欄を赤くする
 */
export default function IngBulkEdit({ items, cats, vendors, reg = null, onClose, onSaved, onUnauthorized }: {
  items: Ingredient[]; cats: string[]; vendors: string[]; reg?: string[] | null; onClose: () => void; onSaved: (n: number) => void; onUnauthorized: () => void;
}) {
  const orig = useMemo(() => Object.fromEntries(items.map((g) => [g.id, toForm(g)])) as Record<string, BulkForm>, [items]);
  const [rows, setRows] = useState<Record<string, BulkForm>>(orig);
  const [errs, setErrs] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const changed = items.filter((g) => !same(rows[g.id], orig[g.id]));
  const regKeys = useMemo(() => (reg ? new Set(reg.map(vendorKey)) : null), [reg]);
  /** 取引先一覧（業者一覧）にない業者名（入力は許す。ダッシュボードの要対応に出る） */
  const unreg = (v: string) => !!regKeys && !!v.trim() && !regKeys.has(vendorKey(v));
  const set = (id: string, k: keyof BulkForm, v: string | boolean) => {
    setRows((R) => ({ ...R, [id]: { ...R[id], [k]: v } }));
    if (errs[id]?.[k]) setErrs((E) => { const x = { ...E[id] }; delete x[k]; const o = { ...E, [id]: x }; if (!Object.keys(x).length) delete o[id]; return o; });
    setMsg("");
  };
  const close = () => { if (busy) return; if (changed.length && !window.confirm(`${changed.length}品目の変更は登録されていません。閉じてよいですか？`)) return; onClose(); };
  async function save() {
    if (busy || !changed.length) return;
    setBusy(true); setMsg("");
    try {
      const body = { items: changed.map((g) => { const f = rows[g.id]; return { id: g.id, ...f, price: n(f.price), perPack: n(f.perPack), gramsPerPack: n(f.gramsPerPack), gramsPerPiece: n(f.gramsPerPiece) }; }) };
      const r = await fetch("/api/admin/ingredients", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { n?: number; errors?: Record<string, Record<string, string>> };
      if (!r.ok) {
        if (j.errors) { setErrs(j.errors); setMsg(`${Object.keys(j.errors).length}品目の入力に問題があります（赤い欄）。直してからもう一度「登録」を押してください。まだ何も登録していません。`); }
        else setMsg("登録できませんでした。もう一度お試しください。");
        return;
      }
      onSaved(j.n ?? changed.length);
    } catch { setMsg("サーバーに接続できません。"); } finally { setBusy(false); }
  }
  const errN = Object.keys(errs).length;

  return (
    <div className="emp-back" onClick={close}>
      <div className="emp-modal ibe" role="dialog" aria-modal="true" aria-label="食材の一括編集" onClick={(e) => e.stopPropagation()}>
        <div className="ibe-head">
          <h2>食材の一括編集<small>{items.length}品目</small></h2>
          <span className="ibe-st">{changed.length ? <b>変更 {changed.length}品目</b> : "変更なし"}{errN > 0 && <span className="ng">・入力に問題 {errN}品目</span>}</span>
        </div>
        <p className="sub">編集ダイアログと同じ項目を横に並べています。直したい欄を書きかえて、最後に「登録」を押すと、変えた食材だけをまとめて登録します（変えた行は色が付きます）。使用単位あたりの価格は自動で計算します。</p>
        <datalist id="ibe-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="ibe-units">{UNIT_SUGGEST.map((v) => <option key={v} value={v} />)}</datalist>
        <div className="ibe-wrap">
          <table className="ibe-table">
            <colgroup>{COLS.map((c) => <col key={c.k} style={{ width: c.w }} />)}<col style={{ width: 110 }} /><col style={{ width: 160 }} /></colgroup>
            <thead><tr>{COLS.map((c) => <th key={c.k} className={c.k === "name" ? "fx" : ""}>{c.label}</th>)}<th>使用単位あたりの価格</th><th>備考</th></tr></thead>
            <tbody>{items.map((g) => {
              const f = rows[g.id], e = errs[g.id] ?? {}, ch = !same(f, orig[g.id]);
              const up = calcUnitPrice({ price: n(f.price), perPack: n(f.perPack), gramsPerPack: n(f.gramsPerPack), gramsPerPiece: n(f.gramsPerPiece), orderUnit: f.orderUnit.trim(), useUnit: f.useUnit.trim() });
              const cls = (k: keyof BulkForm) => (e[k] ? "bad " : "") + (f[k] !== orig[g.id][k] ? "chg" : "");
              const lab = (c: Col) => `${g.name}の${c.label}`;
              return <tr key={g.id} className={(ch ? "chg " : "") + (Object.keys(e).length ? "bad" : "")}>
                {COLS.map((c) => {
                  const t = e[c.k];
                  const inner = c.kind === "chk" ? <input type="checkbox" checked={f.active} onChange={(ev) => set(g.id, "active", ev.target.checked)} aria-label={lab(c)} />
                    : c.kind === "cat" ? <select value={f.cat} onChange={(ev) => set(g.id, "cat", ev.target.value)} aria-label={lab(c)}><option value="">未分類</option>{cats.map((x) => <option key={x} value={x}>{x}</option>)}{f.cat && !cats.includes(f.cat) && <option value={f.cat}>{f.cat}（削除された分類）</option>}</select>
                    : c.kind === "st" ? <select value={f.storage} onChange={(ev) => set(g.id, "storage", ev.target.value)} aria-label={lab(c)}><option value="">未設定</option>{STORAGES.map((x) => <option key={x} value={x}>{x}</option>)}</select>
                    : <input type="text" inputMode={c.kind === "num" ? "decimal" : undefined} list={c.kind === "vendor" ? "ibe-vendors" : c.kind === "unit" ? "ibe-units" : undefined}
                        value={f[c.k] as string} onChange={(ev) => set(g.id, c.k, ev.target.value)} aria-label={lab(c)} className={c.kind === "num" ? "r" : ""} />;
                  const uv = c.k === "vendor" && unreg(f.vendor);
                  return <td key={c.k} className={(c.k === "name" ? "fx " : "") + (c.kind === "chk" ? "c " : "") + cls(c.k)} title={t ?? (uv ? "取引先一覧（業者一覧）にない業者です。このまま登録できます" : undefined)}>{inner}{t && <span className="ibe-err">{t}</span>}{!t && uv && <span className="ibe-unreg">取引先一覧にない業者</span>}</td>;
                })}
                <td className="r calc">{up === null ? "–" : `${unitYen(up)}円／${f.useUnit || "–"}`}</td>
                <td className={cls("note")} title={e.note}><input type="text" value={f.note} onChange={(ev) => set(g.id, "note", ev.target.value)} aria-label={`${g.name}の備考`} />{e.note && <span className="ibe-err">{e.note}</span>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {msg && <p className="warn">{msg}</p>}
        <div className="tools">
          <button onClick={close} disabled={busy}>キャンセル</button>
          <button disabled={busy || !changed.length} onClick={() => { setRows(orig); setErrs({}); setMsg(""); }}>変更を元に戻す</button>
          <button className="primary" disabled={busy || !changed.length} onClick={() => void save()}>{busy ? "登録中…" : changed.length ? `登録（${changed.length}品目）` : "登録"}</button>
        </div>
      </div>
    </div>
  );
}
