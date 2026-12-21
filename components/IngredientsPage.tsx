"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_ING_CATS, Ingredient, MISSING_KEYS, MISSING_LABEL, MissingKey, STORAGES, UNIT_SUGGEST, calcUnitPrice, ingMissing } from "@/lib/ingredients";
import { findSimilar } from "@/lib/dupcheck";
import { vendorKey } from "@/lib/vendors";
import SimilarWarn from "./SimilarWarn";
import IngBulkEdit from "./IngBulkEdit";
import { PriceQuick } from "./IngMissingPanel";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

type Phase = "loading" | "login" | "ready" | "error";
type Form = { active: boolean; vendor: string; name: string; cat: string; storage: string; detail: string; orderUnit: string; price: string; perPack: string; gramsPerPack: string; gramsPerPiece: string; useUnit: string; note: string };
const EMPTY: Form = { active: true, vendor: "", name: "", cat: "", storage: "", detail: "", orderUnit: "pc", price: "", perPack: "", gramsPerPack: "", gramsPerPiece: "", useUnit: "g", note: "" };
const s = (v: number | null) => (v === null || v === undefined ? "" : String(v));
const toForm = (g: Ingredient): Form => ({ active: g.active, vendor: g.vendor, name: g.name, cat: g.cat ?? "", storage: g.storage ?? "", detail: g.detail, orderUnit: g.orderUnit, price: s(g.price), perPack: s(g.perPack), gramsPerPack: s(g.gramsPerPack), gramsPerPiece: s(g.gramsPerPiece), useUnit: g.useUnit, note: g.note });
const n = (v: string) => (v.trim() === "" ? null : Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "")));
const yen = (v: number | null, d = 0) => (v === null || !Number.isFinite(v) ? "–" : v.toLocaleString("ja-JP", { maximumFractionDigits: d }));
const unitYen = (v: number | null) => (v === null || !Number.isFinite(v) ? "–" : v.toLocaleString("ja-JP", { maximumFractionDigits: v < 10 ? 2 : 1 }));
const PAGE = 100;

/** 食材の入力欄（追加と編集で共通）。使用単位あたりの価格は、入力に合わせてその場で計算して見せる */
/** 業者名の入力の下の案内：経理管理の取引先一覧にない名前／表記が違うだけの名前 */
function VendorHint({ v, reg, onPick }: { v: string; reg: string[] | null; onPick: (name: string) => void }) {
  const t = v.trim();
  if (!t || !reg) return null;
  if (reg.includes(t)) return <span className="ing-vh ok">✓ 取引先一覧にあります</span>;
  const same = reg.find((x) => vendorKey(x) === vendorKey(t));
  if (same) return <span className="ing-vh">取引先一覧では「{same}」です。<button type="button" className="linkbtn" onClick={() => onPick(same)}>「{same}」にそろえる</button></span>;
  return <span className="ing-vh warnc">取引先一覧にない業者です。このまま登録できます（本部ダッシュボードの要対応に出るので、経理担当者が経理管理の取引先一覧に登録してください）。</span>;
}

/** vendors：業者名の候補（経理管理の取引先一覧に登録している取引先）。reg：同じ一覧（読めなかったときは null） */
function Fields({ f, set, errs, vendors, reg, cats }: { f: Form; set: (f: Form) => void; errs: Record<string, string>; vendors: string[]; reg: string[] | null; cats: string[] }) {
  const up = calcUnitPrice({ price: n(f.price), perPack: n(f.perPack), gramsPerPack: n(f.gramsPerPack), gramsPerPiece: n(f.gramsPerPiece), orderUnit: f.orderUnit.trim(), useUnit: f.useUnit.trim() });
  const E = ({ k }: { k: string }) => (errs[k] ? <span className="ferr">{errs[k]}</span> : null);
  const T = (k: keyof Form, label: string, o: { mode?: "numeric" | "decimal"; list?: string; ph?: string; wide?: boolean } = {}) => (
    <label className={o.wide ? "wide" : ""}>{label}
      <input type="text" inputMode={o.mode} list={o.list} placeholder={o.ph} value={f[k] as string} onChange={(e) => set({ ...f, [k]: e.target.value })} /><E k={k} />
    </label>
  );
  return (
    <>
      <datalist id="ing-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="ing-units">{UNIT_SUGGEST.map((v) => <option key={v} value={v} />)}</datalist>
      <div className="emp-form ing-form">
        {T("name", "商品名")}
        <label>業者名（取引先一覧から選ぶ・入力も可）
          <input type="text" list="ing-vendors" placeholder="取引先一覧から選ぶか入力" value={f.vendor} onChange={(e) => set({ ...f, vendor: e.target.value })} /><E k="vendor" />
          <VendorHint v={f.vendor} reg={reg} onPick={(name) => set({ ...f, vendor: name })} />
        </label>
        <label>分類
          <select value={f.cat} onChange={(e) => set({ ...f, cat: e.target.value })}>
            <option value="">未分類</option>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            {f.cat && !cats.includes(f.cat) && <option value={f.cat}>{f.cat}（削除された分類）</option>}
          </select><E k="cat" />
        </label>
        <label>保存方法
          <select value={f.storage} onChange={(e) => set({ ...f, storage: e.target.value })}>
            <option value="">未設定</option>{STORAGES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select><E k="storage" />
        </label>
        {T("detail", "詳細商品名（任意）")}
        {T("orderUnit", "発注単位", { list: "ing-units", ph: "本・pc・kg など" })}
        {T("price", "納品価格（円・発注単位あたり）", { mode: "decimal" })}
        {T("perPack", "規格あたり入数（任意）", { mode: "decimal" })}
        {T("gramsPerPack", "規格あたりの g数・ml数（任意）", { mode: "decimal" })}
        {T("gramsPerPiece", "単体あたりの g数（任意）", { mode: "decimal" })}
        {T("useUnit", "使用単位", { list: "ing-units", ph: "g・ml・個 など" })}
        <label>使用単位あたりの価格（自動計算）<span className="calc">{up === null ? "–" : `${unitYen(up)}円 ／ ${f.useUnit || "–"}`}</span></label>
        <label className="chk"><input type="checkbox" checked={f.active} onChange={(e) => set({ ...f, active: e.target.checked })} />使用中（使用フラグ）</label>
        {T("note", "備考（任意）", { wide: true })}
      </div>
    </>
  );
}

/** 食材管理（本部のみ）：会社共通の食材と単価。棚卸の品目はここから追加でき、在庫金額はここの単価で計算する */
export default function IngredientsPage() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [list, setList] = useState<Ingredient[]>([]);
  const [cats, setCats] = useState<string[]>(DEFAULT_ING_CATS);
  const [fc, setFc] = useState("*"), [fs, setFs] = useState("*");
  const [newCat, setNewCat] = useState(""), [catErr, setCatErr] = useState(""), [catDel, setCatDel] = useState<string | null>(null);
  const [sim, setSim] = useState<string[] | null>(null), [catSim, setCatSim] = useState<string[] | null>(null); // 似た名前の注意（食材・分類）
  const [adding, setAdding] = useState(false); // 食材の追加ダイアログ
  const [q, setQ] = useState(""), [fv, setFv] = useState(""), [flag, setFlag] = useState<"" | "on" | "off">("on");
  // 未入力の絞り込み（""：すべて、any：どれか未入力、price・orderUnit・useUnit：その項目が未入力）。全体管理から ?missing=… で開ける
  const [fm, setFm] = useState<"" | "any" | MissingKey>("");
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("missing");
    if (v === "any" || (MISSING_KEYS as string[]).includes(v ?? "")) { setFm(v as "any" | MissingKey); setFlag(""); }
  }, []);
  const [limit, setLimit] = useState(PAGE);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<{ id: string; f: Form; errs: Record<string, string> } | null>(null);
  const [delArmed, setDelArmed] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // 一括変更：チェックした食材の分類・保存方法をまとめて変える（"-" は変更しない）
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bCat, setBCat] = useState("-"), [bSt, setBSt] = useState("-");
  const [bulkEd, setBulkEd] = useState<Ingredient[] | null>(null); // 一括編集のダイアログ（対象の食材）
  const BULK_MAX = 300;

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/ingredients", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { ingredients: Ingredient[]; cats?: string[] };
      setList(j.ingredients); if (j.cats) setCats(j.cats); setPhase("ready");
    } catch { setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  /** 経理管理の取引先一覧の名前。業者名の候補と、一覧にない業者の印に使う */
  const [reg, setReg] = useState<string[] | null>(null);
  useEffect(() => {
    fetch("/api/admin/vendors", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.ok) setReg(((await r.json()) as { vendors: { name: string }[] }).vendors.map((v) => v.name).sort((a, b) => a.localeCompare(b, "ja"))); })
      .catch(() => {});
  }, []);
  const regKeys = useMemo(() => new Set((reg ?? []).map(vendorKey)), [reg]);
  const unreg = (v: string) => !!reg && !!v.trim() && !regKeys.has(vendorKey(v));

  const send = (url: string, method: string, body?: unknown) =>
    fetch(url, { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const body = (f: Form) => ({ ...f, price: n(f.price), perPack: n(f.perPack), gramsPerPack: n(f.gramsPerPack), gramsPerPiece: n(f.gramsPerPiece) });

  /** 追加。似た名前の食材があれば、まず注意を出す（force：「このまま追加」を押したとき） */
  async function add(force = false) {
    if (busy) return;
    if (!force) {
      const s = findSimilar(form.name, list, (g) => g.name, (g) => `${g.name}${g.detail ? "・" + g.detail : ""}（${g.vendor || "業者なし"}${g.active ? "" : "・使用していない"}）`);
      if (s.length) { setSim(s); return; }
    }
    setSim(null);
    setBusy(true); setErrs({}); setMsg(null);
    try {
      const r = await send("/api/admin/ingredients", "POST", body(form));
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string>; ingredient?: Ingredient };
      if (!r.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg({ t: "追加できませんでした。", bad: true }); return; }
      setMsg({ t: `「${j.ingredient?.name}」を追加しました。` }); setForm({ ...EMPTY, vendor: form.vendor, orderUnit: form.orderUnit, useUnit: form.useUnit }); setAdding(false); await load();
    } finally { setBusy(false); }
  }
  async function saveEdit() {
    if (!edit || busy) return;
    setBusy(true);
    try {
      const r = await send(`/api/admin/ingredients/${edit.id}`, "PUT", body(edit.f));
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string> };
      if (!r.ok) { setEdit({ ...edit, errs: j.errors ?? { name: "保存できませんでした。" } }); return; }
      setEdit(null); await load();
    } finally { setBusy(false); }
  }
  async function toggleActive(g: Ingredient) {
    const r = await send(`/api/admin/ingredients/${g.id}`, "PUT", body({ ...toForm(g), active: !g.active }));
    if (r.status === 401) { setPhase("login"); return; }
    if (r.ok) setList((L) => L.map((x) => (x.id === g.id ? { ...x, active: !g.active } : x)));
  }
  async function remove(g: Ingredient) {
    if (delArmed !== g.id) { setDelArmed(g.id); return; }
    setDelArmed(null);
    const r = await send(`/api/admin/ingredients/${g.id}`, "DELETE");
    if (r.status === 401) { setPhase("login"); return; }
    setMsg(r.ok ? { t: `「${g.name}」を削除しました。棚卸でこの食材を使っている品目は、最後の単価のまま残ります。` } : { t: "削除できませんでした。", bad: true });
    await load();
  }

  /* ----- 分類の追加・削除・並べ替え（会社共通） ----- */
  async function saveCats(next: string[]) {
    const prev = cats; setCats(next); setCatErr("");
    const r = await send("/api/admin/ingredients/cats", "PUT", { cats: next });
    if (r.status === 401) { setPhase("login"); return; }
    if (!r.ok) { setCats(prev); setCatErr("保存できませんでした。"); }
  }
  function addCat(force = false) {
    const c = newCat.trim();
    if (!c) return;
    if (c.length > 20) { setCatErr("分類の名前は20文字までにしてください。"); return; }
    if (cats.includes(c)) { setCatErr(`「${c}」はもうあります。`); return; }
    if (!force) { const s = findSimilar(c, cats, (x) => x, (x) => `${x}（${catCount[x] ?? 0}品目）`); if (s.length) { setCatSim(s); return; } } // 似た名前の分類があれば、まず注意を出す
    setCatSim(null); setNewCat(""); void saveCats([...cats, c]);
  }
  function delCat(c: string) {
    if (catDel !== c) { setCatDel(c); return; }
    setCatDel(null); void saveCats(cats.filter((x) => x !== c));
  }
  const moveCat = (i: number, d: number) => { const L = [...cats]; const j = i + d; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; void saveCats(L); };
  const catCount = useMemo(() => { const m: Record<string, number> = {}; list.forEach((g) => { const k = g.cat ?? ""; m[k] = (m[k] ?? 0) + 1; }); return m; }, [list]);

  const vendors = useMemo(() => [...new Set(list.map((g) => g.vendor).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ja")), [list]);
  /** 業者名の候補：取引先一覧（読めなければ、食材管理にある業者名） */
  const vendorOpts = reg ?? vendors;
  const view = useMemo(() => {
    const qq = q.trim().normalize("NFKC").toLowerCase();
    return list.filter((g) => (!fv || g.vendor === fv) && (!flag || (flag === "on" ? g.active : !g.active))
      && (fc === "*" || (g.cat ?? "") === fc) && (fs === "*" || (g.storage ?? "") === fs)
      && (!fm || (fm === "any" ? ingMissing(g).length > 0 : ingMissing(g).includes(fm)))
      && (!qq || `${g.name} ${g.detail} ${g.vendor} ${g.note}`.normalize("NFKC").toLowerCase().includes(qq)));
  }, [list, q, fv, flag, fc, fs, fm]);
  useEffect(() => setLimit(PAGE), [q, fv, flag, fc, fs, fm]);
  const missN = useMemo(() => list.filter((g) => ingMissing(g).length).length, [list]);
  const toggleSel = (id: string) => setSel((S) => { const n = new Set(S); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allViewSel = view.length > 0 && view.every((g) => sel.has(g.id));
  async function bulk() {
    const ids = list.filter((g) => sel.has(g.id)).map((g) => g.id);
    if (!ids.length || (bCat === "-" && bSt === "-") || busy) return;
    setBusy(true); setMsg(null);
    try {
      const r = await send("/api/admin/ingredients", "PATCH", { ids, ...(bCat !== "-" ? { cat: bCat } : {}), ...(bSt !== "-" ? { storage: bSt } : {}) });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { n?: number };
      if (!r.ok) { setMsg({ t: "一括変更できませんでした。", bad: true }); return; }
      const parts = [bCat !== "-" ? `分類を「${bCat || "未分類"}」` : "", bSt !== "-" ? `保存方法を「${bSt || "未設定"}」` : ""].filter(Boolean).join("、");
      setMsg({ t: `${j.n ?? ids.length}品目の${parts}に変更しました。` });
      setSel(new Set()); setBCat("-"); setBSt("-");
      await load();
    } finally { setBusy(false); }
  }

  const head = <div className="top"><h1>食材管理</h1><div className="topbtns"><button className="primary" onClick={() => { setAdding(true); setMsg(null); setErrs({}); setSim(null); }}>＋ 食材を追加</button><a className="btnlink" href="/">← 本部（全体管理）へ</a></div></div>;
  const closeAdd = () => {
    if (busy) return;
    if ((form.name || form.detail || form.price) && !window.confirm("入力した内容は破棄されます。閉じてよいですか？")) return;
    setAdding(false); setErrs({}); setSim(null); setMsg(null);
  };
  if (phase === "loading") return <main>{head}<Loading /></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>食材管理</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  return (
    <main className="wide full emp ing">
      {head}
      {list.length === 0 && <section><Empty icon="list" title="食材がまだ登録されていません">右上の「＋ 食材を追加」から登録してください。</Empty></section>}
      {list.length > 0 && (
        <section>
          <div className="acc-bar">
            <label className="inline">検索<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="商品名・業者名・備考" /></label>
            <label className="inline">業者<select value={fv} onChange={(e) => setFv(e.target.value)}><option value="">すべての業者</option>{vendors.map((v) => <option key={v}>{v}</option>)}</select></label>
            <label className="inline">分類<select value={fc} onChange={(e) => setFc(e.target.value)}><option value="*">すべての分類</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}<option value="">未分類</option></select></label>
            <label className="inline">保存方法<select value={fs} onChange={(e) => setFs(e.target.value)}><option value="*">すべて</option>{STORAGES.map((c) => <option key={c} value={c}>{c}</option>)}<option value="">未設定</option></select></label>
            <label className="inline">未入力<select value={fm} onChange={(e) => setFm(e.target.value as "" | "any" | MissingKey)}>
              <option value="">絞り込まない</option><option value="any">どれかが未入力（{missN}）</option>
              {MISSING_KEYS.map((k) => <option key={k} value={k}>{MISSING_LABEL[k]}が未入力（{list.filter((g) => ingMissing(g).includes(k)).length}）</option>)}
            </select></label>
            <label className="inline">使用フラグ<select value={flag} onChange={(e) => setFlag(e.target.value as "" | "on" | "off")}><option value="on">使用中だけ</option><option value="off">使用していないもの</option><option value="">すべて</option></select></label>
            <span className="sub">{view.length}品目（全 {list.length}品目・使用中 {list.filter((g) => g.active).length}品目）</span>
          </div>
          <div className="ing-bulk">
            <label className="inline chk"><input type="checkbox" checked={allViewSel} onChange={() => setSel((S) => { const n = new Set(S); view.forEach((g) => (allViewSel ? n.delete(g.id) : n.add(g.id))); return n; })} />表示中の{view.length}品目をすべて選択</label>
            <b>選択中：{sel.size}品目</b>
            {sel.size > 0 && <button onClick={() => setSel(new Set())}>選択を解除</button>}
            <span className="sep" />
            <label className="inline">分類<select value={bCat} onChange={(e) => setBCat(e.target.value)}><option value="-">変更しない</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}<option value="">未分類にする</option></select></label>
            <label className="inline">保存方法<select value={bSt} onChange={(e) => setBSt(e.target.value)}><option value="-">変更しない</option>{STORAGES.map((c) => <option key={c} value={c}>{c}</option>)}<option value="">未設定にする</option></select></label>
            <button className="primary" disabled={busy || !sel.size || (bCat === "-" && bSt === "-")} onClick={bulk}>{busy ? "変更中…" : `選択中の${sel.size}品目に一括で反映`}</button>
            <span className="sep" />
            <button className="ing-bulkedit" disabled={busy || (!sel.size && !view.length)} title="食材の全項目を表の形でまとめて編集します（選択中の食材。選択していなければ表示中の食材）"
              onClick={() => {
                const t = sel.size ? list.filter((g) => sel.has(g.id)) : view;
                if (t.length > BULK_MAX) { setMsg({ t: `一括編集は一度に${BULK_MAX}品目までです（今は${t.length}品目）。検索・業者・分類などで絞り込むか、食材を選んでから押してください。`, bad: true }); return; }
                setMsg(null); setBulkEd(t);
              }}>一括編集（{sel.size ? `選択中の${sel.size}品目` : `表示中の${view.length}品目`}）</button>
          </div>
          {msg && !adding && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
          <div className="igrid">{view.slice(0, limit).map((g) => (
            <div key={g.id} className={"igc" + (g.active ? "" : " off") + (sel.has(g.id) ? " sel" : "")}>
              <div className="r1">
                {/* 食材名を押しても選べる（label でチェックボックスとまとめる） */}
                <label className="pickl" title="一括変更の対象に選ぶ">
                  <input type="checkbox" className="pick" checked={sel.has(g.id)} onChange={() => toggleSel(g.id)} aria-label={`${g.name}を一括変更の対象に選ぶ`} />
                  <span className="nm">{g.name}</span>
                </label>
                <button onClick={() => setEdit({ id: g.id, f: toForm(g), errs: {} })}>編集</button>
                <button className={delArmed === g.id ? "danger" : ""} onClick={() => remove(g)} onBlur={() => setDelArmed(null)}>{delArmed === g.id ? "本当に削除" : "削除"}</button>
              </div>
              <div className="tags">
                <label className="act" title="使用中（使用フラグ）"><input type="checkbox" checked={g.active} onChange={() => toggleActive(g)} aria-label={`${g.name}を使用中にする`} />使用中</label>
                {g.cat && <span className="ingtag">{g.cat}</span>}{g.storage && <span className={"ingtag st-" + g.storage}>{g.storage}</span>}
                {ingMissing(g).map((k) => <span key={k} className="ingtag miss">{MISSING_LABEL[k]}未入力</span>)}
                {g.src && <span className="ingtag src" title={`${new Date(g.src.at).toLocaleString("ja-JP")} に ${g.src.storeName} の棚卸画面から登録`}>店舗登録：{g.src.storeName}</span>}
              </div>
              <div className="r2">{g.vendor || "業者なし"}{unreg(g.vendor) && <span className="ing-unreg" title="経理管理の取引先一覧に登録されていない業者です">未登録の取引先</span>}{g.no !== null && g.no !== undefined ? `　No.${g.no}` : ""}{g.detail ? `　${g.detail}` : ""}</div>
              <div className="r3">
                {g.price === null ? <PriceQuick g={g} onSaved={(x) => setList((L) => L.map((y) => (y.id === x.id ? x : y)))} onUnauthorized={() => setPhase("login")} /> : <span>納品 <b>{yen(g.price)}円</b>／{g.orderUnit || "–"}</span>}
                {g.perPack !== null && g.perPack !== undefined && <span>入数 {g.perPack}</span>}
                {g.gramsPerPack !== null && g.gramsPerPack !== undefined && <span>{g.gramsPerPack}g</span>}
                {g.gramsPerPiece !== null && g.gramsPerPiece !== undefined && <span>単体 {g.gramsPerPiece}g</span>}
              </div>
              <div className="r4">使用単位あたり <b>{unitYen(g.unitPrice ?? calcUnitPrice(g))}円</b>／{g.useUnit || "–"}{g.note && <span className="nt">{g.note}</span>}</div>
            </div>
          ))}</div>
          {view.length > limit && <div className="tools"><button onClick={() => setLimit(limit + PAGE)}>さらに{Math.min(PAGE, view.length - limit)}品目を表示（残り {view.length - limit}品目）</button></div>}
          <Note>使用単位あたりの価格は、食材価格一覧表と同じ計算で自動で出します。棚卸の品目は、各店舗の棚卸ページの「食材管理から追加」で、ここの食材から追加できます。在庫金額は、ここの納品価格（発注単位で数える場合）または使用単位あたりの価格（使用単位で数える場合）で計算します。</Note>
        </section>
      )}


      <section>
        <h2>食材の分類</h2>
        <div className="catlist">{cats.map((c, i) => (
          <div key={c} className="catchip">
            <span className="cn">{c}</span><span className="cc">{catCount[c] ?? 0}品目</span>
            <button aria-label={`${c}を前へ`} disabled={i === 0} onClick={() => moveCat(i, -1)}>←</button>
            <button aria-label={`${c}を後ろへ`} disabled={i === cats.length - 1} onClick={() => moveCat(i, 1)}>→</button>
            <button className={catDel === c ? "danger" : ""} onClick={() => delCat(c)} onBlur={() => setCatDel(null)}>{catDel === c ? "本当に削除" : "削除"}</button>
          </div>
        ))}</div>
        <div className="tools catadd">
          <input type="text" value={newCat} maxLength={20} placeholder="新しい分類の名前" aria-label="新しい分類の名前" onChange={(e) => { setNewCat(e.target.value); setCatErr(""); setCatSim(null); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) addCat(); }} />
          <button className="primary" disabled={!!catSim} onClick={() => addCat()}>分類を追加</button>
        </div>
        {catErr && <div className="warn">{catErr}</div>}
        <SimilarWarn what="分類" names={catSim} onGo={() => addCat(true)} onCancel={() => setCatSim(null)} />
        <Note>分類は会社共通で、食材の追加・編集のときに選べます。分類を削除しても、その分類の食材の分類はそのまま残ります（編集画面では「削除された分類」と表示されます）。</Note>
      </section>


      {adding && (
        <div className="emp-back" onClick={closeAdd}>
          <div className="emp-modal" role="dialog" aria-label="食材を追加" onClick={(e) => e.stopPropagation()}>
            <h2>食材を追加</h2>
            <Fields f={form} set={(f) => { if (f.name !== form.name) setSim(null); setForm(f); setMsg(null); }} errs={errs} vendors={vendorOpts} reg={reg} cats={cats} />
            <SimilarWarn what="食材" names={sim} onGo={() => void add(true)} onCancel={() => setSim(null)} />
            {msg?.bad && <div className="warn">{msg.t}</div>}
            <div className="tools"><button onClick={closeAdd} disabled={busy}>キャンセル</button><button className="primary" disabled={busy || !!sim} onClick={() => void add()}>追加</button></div>
          </div>
        </div>
      )}

      {bulkEd && <IngBulkEdit items={bulkEd} cats={cats} vendors={vendorOpts} reg={reg} onClose={() => setBulkEd(null)} onUnauthorized={() => { setBulkEd(null); setPhase("login"); }}
        onSaved={(k) => { setBulkEd(null); setMsg({ t: `${k}品目の食材を登録しました。` }); void load(); }} />}

      {edit && (
        <div className="emp-back" onClick={() => setEdit(null)}>
          <div className="emp-modal" onClick={(e) => e.stopPropagation()}>
            <h2>食材を編集</h2>
            <Fields f={edit.f} set={(f) => setEdit({ ...edit, f })} errs={edit.errs} vendors={vendorOpts} reg={reg} cats={cats} />
            <div className="tools"><button onClick={() => setEdit(null)}>キャンセル</button><button className="primary" disabled={busy} onClick={saveEdit}>保存</button></div>
          </div>
        </div>
      )}
    </main>
  );
}
