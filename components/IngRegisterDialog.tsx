"use client";
import { useEffect, useState } from "react";
import { BASIS_LABEL, Basis, IngRef, STORAGES, UNIT_SUGGEST, calcUnitPrice } from "@/lib/ingredients";
import { findSimilar } from "@/lib/dupcheck";
import { ITEM_CATS } from "@/lib/ops";
import SimilarWarn from "./SimilarWarn";
import Note from "./ui/Note";

type Form = { name: string; vendor: string; cat: string; storage: string; orderUnit: string; price: string; perPack: string; gramsPerPack: string; useUnit: string };
const EMPTY: Form = { name: "", vendor: "", cat: "", storage: "", orderUnit: "", price: "", perPack: "", gramsPerPack: "", useUnit: "" };
const num = (v: string) => (v.trim() === "" ? null : Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "")));
/** 棚卸の品目にも追加するときの設定 */
export type AddOpt = { basis: Basis; cat: string } | null;

/**
 * 店舗の棚卸画面からの食材の登録（店長・本部）。会社共通の食材管理に登録する。
 * 商品名・棚卸単位（発注単位）が必須。業者・分類・保存方法を入れ、金額・使用単位などは分かるときだけ入れる（未入力は本部があとで入力する）。
 * 登録した食材は、そのまま棚卸の品目にも追加できる
 */
export default function IngRegisterDialog({ id, ings, cats, vendors, onClose, onDone }: {
  id: string; ings: IngRef[]; cats: string[]; vendors: string[];
  onClose: () => void; onDone: (g: IngRef, add: AddOpt) => void;
}) {
  const [f, setF] = useState<Form>(EMPTY);
  const [more, setMore] = useState(false); // 金額・単位などの欄を開く
  const [addItem, setAddItem] = useState(true), [basis, setBasis] = useState<Basis>("order"), [icat, setIcat] = useState("食材");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [sim, setSim] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const dirty = Object.values(f).some((v) => v.trim());
  const close = () => { if (busy) return; if (dirty && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return; onClose(); };
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof Form, v: string) => { setF((x) => ({ ...x, [k]: v })); setErrs((x) => ({ ...x, [k]: "" })); if (k === "name") setSim(null); setMsg(""); };
  const up = calcUnitPrice({ price: num(f.price), perPack: num(f.perPack), gramsPerPack: num(f.gramsPerPack), gramsPerPiece: null, orderUnit: f.orderUnit.trim(), useUnit: f.useUnit.trim() });
  const missing = [num(f.price) === null && "金額", !f.useUnit.trim() && "使用単位"].filter(Boolean) as string[];

  async function save(force = false) {
    if (busy) return;
    const req: Record<string, string> = {};
    if (!f.name.trim()) req.name = "商品名を入力してください。";
    if (!f.orderUnit.trim()) req.orderUnit = "棚卸単位（発注単位）を入力してください。";
    if (Object.keys(req).length) { setErrs(req); return; }
    if (!force) {
      const s = findSimilar(f.name, ings, (g) => g.name, (g) => `${g.name}${g.detail ? "・" + g.detail : ""}（${g.vendor || "業者なし"}）`);
      if (s.length) { setSim(s); return; }
    }
    setSim(null); setBusy(true); setMsg("");
    try {
      const r = await fetch(`/api/stores/${id}/ingredients`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, detail: "", note: "", price: num(f.price), perPack: num(f.perPack), gramsPerPack: num(f.gramsPerPack), gramsPerPiece: null }),
      });
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string>; ingredient?: IngRef };
      if (!r.ok || !j.ingredient) {
        if (j.errors) { setErrs(j.errors); if (Object.keys(j.errors).some((k) => !["name", "vendor", "cat", "storage", "orderUnit"].includes(k))) setMore(true); }
        else setMsg(r.status === 403 ? "登録できるのは店長・本部だけです。" : "登録できませんでした。通信の状態を確かめて、もう一度お試しください。");
        return;
      }
      onDone(j.ingredient, addItem ? { basis, cat: icat } : null);
    } catch { setMsg("サーバーに接続できません。"); } finally { setBusy(false); }
  }

  const E = ({ k }: { k: string }) => (errs[k] ? <span className="ferr">{errs[k]}</span> : null);
  const T = (k: keyof Form, label: string, o: { mode?: "decimal"; list?: string; ph?: string } = {}) => (
    <label>{label}<input type="text" inputMode={o.mode} list={o.list} placeholder={o.ph} value={f[k]} onChange={(e) => set(k, e.target.value)} /><E k={k} /></label>
  );
  return (
    <div className="emp-back" onClick={close}>
      <div className="emp-modal ingreg" role="dialog" aria-modal="true" aria-label="食材を登録" onClick={(e) => e.stopPropagation()}>
        <h2>食材を登録</h2>
        <p className="sub">会社共通の食材管理に登録します。商品名と棚卸単位（発注単位）は必ず入力してください。金額・使用単位が分からないときは空のままで登録でき、本部があとで入力します。</p>
        <datalist id="ingreg-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="ingreg-units">{UNIT_SUGGEST.map((v) => <option key={v} value={v} />)}</datalist>
        <div className="emp-form ing-form">
          <label><span>商品名<span className="req">必須</span></span><input type="text" maxLength={60} autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} /><E k="name" /></label>
          <label><span>棚卸単位（発注単位）<span className="req">必須</span></span><input type="text" maxLength={10} list="ingreg-units" placeholder="本・pc・kg など" value={f.orderUnit} onChange={(e) => set("orderUnit", e.target.value)} /><E k="orderUnit" /></label>
          {T("vendor", "業者", { list: "ingreg-vendors" })}
          <label>分類
            <select value={f.cat} onChange={(e) => set("cat", e.target.value)}><option value="">未分類</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select><E k="cat" />
          </label>
          <label>保存方法
            <select value={f.storage} onChange={(e) => set("storage", e.target.value)}><option value="">未設定</option>{STORAGES.map((c) => <option key={c} value={c}>{c}</option>)}</select><E k="storage" />
          </label>
        </div>
        <button type="button" className="linkbtn ingreg-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "▾" : "▸"} 金額・入数・使用単位（分かれば入力。未入力でも登録できます）</button>
        {more && (
          <div className="emp-form ing-form">
            {T("price", "納品価格（円・発注単位あたり）", { mode: "decimal" })}
            {T("perPack", "規格あたり入数", { mode: "decimal" })}
            {T("gramsPerPack", "規格あたりの g数・ml数", { mode: "decimal" })}
            {T("useUnit", "使用単位", { list: "ingreg-units", ph: "g・ml・個 など" })}
            <label>使用単位あたりの価格（自動計算）<span className="calc">{up === null ? "–" : `${up.toLocaleString("ja-JP", { maximumFractionDigits: up < 10 ? 2 : 1 })}円 ／ ${f.useUnit || "–"}`}</span></label>
          </div>
        )}
        {missing.length > 0 && <Note className="ingreg-miss">未入力：{missing.join("・")}（本部の全体管理に「未入力のある食材」として表示され、本部が入力します。それまで棚卸の金額は0円で計算します）</Note>}
        <fieldset className="ingreg-add">
          <label className="chk"><input type="checkbox" checked={addItem} onChange={(e) => setAddItem(e.target.checked)} />この店舗の棚卸の品目にも追加する</label>
          {addItem && <div className="acc-bar">
            <label className="inline">数え方<select value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>{(["order", "use"] as Basis[]).map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}</select></label>
            <label className="inline">棚卸の分類<select value={icat} onChange={(e) => setIcat(e.target.value)}>{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select></label>
          </div>}
        </fieldset>
        <SimilarWarn what="食材" names={sim} act="登録" onGo={() => void save(true)} onCancel={() => setSim(null)} />
        {msg && <div className="warn">{msg}</div>}
        <div className="tools"><button onClick={close} disabled={busy}>キャンセル</button><button className="primary" disabled={busy || !!sim} onClick={() => void save()}>{busy ? "登録中…" : "登録"}</button></div>
      </div>
    </div>
  );
}
