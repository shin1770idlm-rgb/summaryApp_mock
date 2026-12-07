"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Ingredient, UNIT_SUGGEST, calcUnitPrice } from "@/lib/ingredients";

type Phase = "loading" | "login" | "ready" | "error";
type Form = { active: boolean; no: string; vendor: string; name: string; detail: string; orderUnit: string; price: string; perPack: string; gramsPerPack: string; gramsPerPiece: string; useUnit: string; note: string };
const EMPTY: Form = { active: true, no: "", vendor: "", name: "", detail: "", orderUnit: "pc", price: "", perPack: "", gramsPerPack: "", gramsPerPiece: "", useUnit: "g", note: "" };
const s = (v: number | null) => (v === null || v === undefined ? "" : String(v));
const toForm = (g: Ingredient): Form => ({ active: g.active, no: s(g.no), vendor: g.vendor, name: g.name, detail: g.detail, orderUnit: g.orderUnit, price: s(g.price), perPack: s(g.perPack), gramsPerPack: s(g.gramsPerPack), gramsPerPiece: s(g.gramsPerPiece), useUnit: g.useUnit, note: g.note });
const n = (v: string) => (v.trim() === "" ? null : Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "")));
const yen = (v: number | null, d = 0) => (v === null || !Number.isFinite(v) ? "–" : v.toLocaleString("ja-JP", { maximumFractionDigits: d }));
const unitYen = (v: number | null) => (v === null || !Number.isFinite(v) ? "–" : v.toLocaleString("ja-JP", { maximumFractionDigits: v < 10 ? 2 : 1 }));
const PAGE = 100;

/** 食材の入力欄（追加と編集で共通）。使用単位あたりの価格は、入力に合わせてその場で計算して見せる */
function Fields({ f, set, errs, vendors }: { f: Form; set: (f: Form) => void; errs: Record<string, string>; vendors: string[] }) {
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
        {T("name", "商品名（レシピ使用商品名）")}
        {T("vendor", "業者名", { list: "ing-vendors" })}
        {T("detail", "詳細商品名（任意）")}
        {T("orderUnit", "発注単位", { list: "ing-units", ph: "本・pc・kg など" })}
        {T("price", "納品価格（円・発注単位あたり）", { mode: "decimal" })}
        {T("perPack", "規格あたり入数（任意）", { mode: "decimal" })}
        {T("gramsPerPack", "規格あたりの g数・ml数（任意）", { mode: "decimal" })}
        {T("gramsPerPiece", "単体あたりの g数（任意）", { mode: "decimal" })}
        {T("useUnit", "使用単位", { list: "ing-units", ph: "g・ml・個 など" })}
        <label>使用単位あたりの価格（自動計算）<span className="calc">{up === null ? "–" : `${unitYen(up)}円 ／ ${f.useUnit || "–"}`}</span></label>
        {T("no", "No（任意）", { mode: "numeric" })}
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
  const [q, setQ] = useState(""), [fv, setFv] = useState(""), [flag, setFlag] = useState<"" | "on" | "off">("on");
  const [limit, setLimit] = useState(PAGE);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<{ id: string; f: Form; errs: Record<string, string> } | null>(null);
  const [delArmed, setDelArmed] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/ingredients", { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      setList(((await r.json()) as { ingredients: Ingredient[] }).ingredients); setPhase("ready");
    } catch { setPhase("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send = (url: string, method: string, body?: unknown) =>
    fetch(url, { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const body = (f: Form) => ({ ...f, no: n(f.no), price: n(f.price), perPack: n(f.perPack), gramsPerPack: n(f.gramsPerPack), gramsPerPiece: n(f.gramsPerPiece) });

  async function importSeed(mode: "missing" | "replace") {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const r = await send("/api/admin/ingredients/import", "POST", { mode });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { added?: number; updated?: number };
      setMsg(r.ok ? { t: `食材価格一覧表から取り込みました（追加 ${j.added ?? 0}品目・上書き ${j.updated ?? 0}品目）。` } : { t: "取り込めませんでした。", bad: true });
      await load();
    } finally { setBusy(false); }
  }
  async function add() {
    if (busy) return;
    setBusy(true); setErrs({}); setMsg(null);
    try {
      const r = await send("/api/admin/ingredients", "POST", body(form));
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { errors?: Record<string, string>; ingredient?: Ingredient };
      if (!r.ok) { setErrs(j.errors ?? {}); if (!j.errors) setMsg({ t: "追加できませんでした。", bad: true }); return; }
      setMsg({ t: `「${j.ingredient?.name}」を追加しました。` }); setForm({ ...EMPTY, vendor: form.vendor, orderUnit: form.orderUnit, useUnit: form.useUnit }); await load();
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

  const vendors = useMemo(() => [...new Set(list.map((g) => g.vendor).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ja")), [list]);
  const view = useMemo(() => {
    const qq = q.trim().normalize("NFKC").toLowerCase();
    return list.filter((g) => (!fv || g.vendor === fv) && (!flag || (flag === "on" ? g.active : !g.active))
      && (!qq || `${g.name} ${g.detail} ${g.vendor} ${g.note}`.normalize("NFKC").toLowerCase().includes(qq)));
  }, [list, q, fv, flag]);
  useEffect(() => setLimit(PAGE), [q, fv, flag]);

  const head = <div className="top"><h1>食材管理</h1><a className="btnlink" href="/">← 本部（全体管理）へ</a></div>;
  if (phase === "loading") return <main>{head}<p className="sub">読み込み中…</p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>食材管理</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  return (
    <main className="wide emp ing">
      {head}
      {list.length === 0 && (
        <section className="ing-empty">
          <h2>食材がまだ登録されていません</h2>
          <p className="note">「最新版_食材価格一覧表.xlsx」の「食材一覧表」シート（502品目）を取り込めます。</p>
          <div className="tools"><button className="primary" disabled={busy} onClick={() => importSeed("missing")}>食材価格一覧表を取り込む</button></div>
        </section>
      )}
      {list.length > 0 && (
        <section>
          <div className="acc-bar">
            <label className="inline">検索<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="商品名・業者名・備考" /></label>
            <label className="inline">業者<select value={fv} onChange={(e) => setFv(e.target.value)}><option value="">すべての業者</option>{vendors.map((v) => <option key={v}>{v}</option>)}</select></label>
            <label className="inline">使用フラグ<select value={flag} onChange={(e) => setFlag(e.target.value as "" | "on" | "off")}><option value="on">使用中だけ</option><option value="off">使用していないもの</option><option value="">すべて</option></select></label>
            <span className="sub">{view.length}品目（全 {list.length}品目・使用中 {list.filter((g) => g.active).length}品目）</span>
          </div>
          {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
          <div className="wrap">
            <table className="atable itbl">
              <thead><tr><th>使用</th><th>No</th><th>業者名</th><th className="acc-vn">商品名</th><th>発注単位</th><th>納品価格</th><th>入数</th><th>規格 g数</th><th>単体 g数</th><th>使用単位あたり</th><th className="acc-vn">備考</th><th></th></tr></thead>
              <tbody>{view.slice(0, limit).map((g) => (
                <tr key={g.id} className={g.active ? "" : "off"}>
                  <td><input type="checkbox" checked={g.active} onChange={() => toggleActive(g)} aria-label={`${g.name}を使用中にする`} /></td>
                  <td className="num">{g.no ?? "–"}</td>
                  <td>{g.vendor || "–"}</td>
                  <td className="acc-vn">{g.name}{g.detail && <div className="pk">{g.detail}</div>}</td>
                  <td>{g.orderUnit || "–"}</td>
                  <td className="num">{yen(g.price)}円</td>
                  <td className="num">{g.perPack ?? "–"}</td>
                  <td className="num">{g.gramsPerPack ?? "–"}</td>
                  <td className="num">{g.gramsPerPiece ?? "–"}</td>
                  <td className="num">{unitYen(g.unitPrice ?? calcUnitPrice(g))}円<div className="pk">／{g.useUnit || "–"}</div></td>
                  <td className="acc-vn note-cell">{g.note}</td>
                  <td className="ops">
                    <button onClick={() => setEdit({ id: g.id, f: toForm(g), errs: {} })}>編集</button>
                    <button className={delArmed === g.id ? "danger" : ""} onClick={() => remove(g)} onBlur={() => setDelArmed(null)}>{delArmed === g.id ? "本当に削除" : "削除"}</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {view.length > limit && <div className="tools"><button onClick={() => setLimit(limit + PAGE)}>さらに{Math.min(PAGE, view.length - limit)}品目を表示（残り {view.length - limit}品目）</button></div>}
          <p className="note">使用単位あたりの価格は、食材価格一覧表と同じ計算で自動で出します。棚卸の品目は、各店舗の棚卸ページの「食材管理から追加」で、ここの食材から追加できます。在庫金額は、ここの納品価格（発注単位で数える場合）または使用単位あたりの価格（使用単位で数える場合）で計算します。</p>
        </section>
      )}

      <section>
        <h2>食材を追加</h2>
        <Fields f={form} set={(f) => { setForm(f); setMsg(null); }} errs={errs} vendors={vendors} />
        <div className="tools"><button className="primary" disabled={busy} onClick={add}>追加</button></div>
      </section>

      {list.length > 0 && (
        <section>
          <h2>食材価格一覧表の取り込み</h2>
          <p className="note">最初に取り込んだ「最新版_食材価格一覧表.xlsx」（502品目）を、もう一度取り込めます。「まだ無い食材だけ追加」は、削除した食材を戻すときに使えます。「一覧表の内容で上書き」は、一覧表にある食材の価格などを一覧表の値に戻します（ここで追加した食材はそのまま残ります）。</p>
          <div className="tools"><button disabled={busy} onClick={() => importSeed("missing")}>まだ無い食材だけ追加</button><button disabled={busy} onClick={() => importSeed("replace")}>一覧表の内容で上書き</button></div>
        </section>
      )}

      {edit && (
        <div className="emp-back" onClick={() => setEdit(null)}>
          <div className="emp-modal" onClick={(e) => e.stopPropagation()}>
            <h2>食材を編集</h2>
            <Fields f={edit.f} set={(f) => setEdit({ ...edit, f })} errs={edit.errs} vendors={vendors} />
            <div className="tools"><button onClick={() => setEdit(null)}>キャンセル</button><button className="primary" disabled={busy} onClick={saveEdit}>保存</button></div>
          </div>
        </div>
      )}
    </main>
  );
}
