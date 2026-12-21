"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TAX_CATS, TaxRate, TaxSheet, TaxVendor, defaultTaxVendor, taxFileName } from "@/lib/tax";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

type Store = { id: string; name: string; hasData: boolean; sheet: TaxSheet };
type Phase = "loading" | "login" | "ready" | "error";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
/** 先月（税理士に出すのは締めた月のため） */
const lastMonth = () => { const n = new Date(); const d = new Date(n.getFullYear(), n.getMonth() - 1, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const DOW = ["日", "月", "火", "水", "木", "金", "土"];

/** 税理士提出シート（本部のみ）：各店舗の日計表の現金売上・現金の経費から、提出用の Excel ファイルを出す */
export default function TaxExportPage() {
  const [month, setMonth] = useState(lastMonth);
  const [phase, setPhase] = useState<Phase>("loading");
  const [stores, setStores] = useState<Store[]>([]);
  const [settings, setSettings] = useState<Record<string, TaxVendor>>({});
  const [sid, setSid] = useState("");
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/tax?month=${month}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { stores: Store[]; settings: Record<string, TaxVendor> };
      setStores(j.stores); setSettings(j.settings); setPhase("ready");
      setSid((s) => (j.stores.some((x) => x.id === s) ? s : j.stores[0]?.id ?? ""));
    } catch { setPhase("error"); }
  }, [month]);
  useEffect(() => { void load(); }, [load]);

  const cur = stores.find((s) => s.id === sid);
  // この月に出てくる取引先（全店舗）。税率・インボイスは会社共通で、分類と取引先名ごとに決める
  const vendors = useMemo(() => {
    const m = new Map<string, { key: string; cat: string; cls: string; name: string; stores: string[] }>();
    stores.forEach((s) => s.sheet.vendors.forEach((v) => { const x = m.get(v.key) ?? { ...v, stores: [] }; x.stores.push(s.name); m.set(v.key, x); }));
    const ord = (c: string) => TAX_CATS.findIndex((t) => t.key === c);
    return [...m.values()].sort((a, b) => ord(a.cat) - ord(b.cat) || a.name.localeCompare(b.name, "ja"));
  }, [stores]);

  async function setVendor(key: string, v: TaxVendor) {
    setSettings((S) => ({ ...S, [key]: v })); setMsg(null);
    const r = await fetch("/api/admin/tax/vendor", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, ...v }) });
    if (r.status === 401) { setPhase("login"); return; }
    if (!r.ok) { setMsg({ t: "保存できませんでした。", bad: true }); return; }
    await load();
  }

  const head = <div className="top"><h1>税理士提出シート</h1><a className="btnlink" href="/">← 本部（全体管理）へ</a></div>;
  if (phase === "login") return <main><h1>税理士提出シート</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;

  const [y, mo] = month.split("-").map(Number);
  const dl = (store: string) => `/api/admin/tax/xlsx?month=${month}&store=${encodeURIComponent(store)}`;
  return (
    <main className="wide full tax">
      {head}
      <section>
        <div className="acc-bar">
          <label className="inline">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <label className="inline">店舗<select value={sid} onChange={(e) => setSid(e.target.value)}>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        {phase === "loading" ? <Loading /> : stores.length === 0 ? <Empty icon="store" title="店舗がまだありません" /> : (
          <>
            <div className="tax-dl">
              {cur && <a className="btnlink primary" href={dl(cur.id)} download={taxFileName(cur.name, month)}>{cur.name}の提出シートをダウンロード（Excel）</a>}
              <a className="btnlink" href={dl("all")} download>全店舗をまとめてダウンロード（店舗ごとのシート）</a>
            </div>
            <div className="tax-dl">
              {cur && <a className="btnlink" href={`/admin/tax/stocktake?month=${month}&store=${encodeURIComponent(cur.id)}`} target="_blank" rel="noopener">{cur.name}の棚卸表（PDF）</a>}
              <a className="btnlink" href={`/admin/tax/stocktake?month=${month}&store=all`} target="_blank" rel="noopener">全店舗の棚卸表（PDF・店舗ごとに改ページ）</a>
            </div>
            <div className="sum tax-sum">
              {stores.map((s) => (
                <button key={s.id} className={"sc" + (s.id === sid ? " on" : "")} onClick={() => setSid(s.id)}>
                  <div className="sl">{s.name}{!s.hasData && "（日計表なし）"}</div>
                  <div className="sv">{yen(s.sheet.remit)}円</div>
                  <div className="ss">現金売上 {yen(s.sheet.cash)}円 − 出金 {yen(s.sheet.out)}円</div>
                </button>
              ))}
            </div>
            <Note>日計表の「現金売上」（現金売上1・2と外売りの合計）と、「食材・飲料・消耗品・店舗衛生・その他（現金）」の取引先ごとの金額を、日付順に並べます。送金金額 ＝ 現金売上 − その日の出金金額。換算は 0 で出します。</Note>
          </>
        )}
      </section>

      {phase === "ready" && vendors.length > 0 && (
        <section>
          <h2>取引先の税率・インボイス</h2>
          <div className="stgrid tax-vg">{vendors.map((v) => { const st = settings[v.key] ?? defaultTaxVendor(v.cat); return (
            <div key={v.key} className="stc set">
              <div className="row1"><span className="nm">{v.name}</span><span className="ingtag">{v.cls}</span></div>
              <div className="row2">
                <select aria-label="税率" value={st.rate === null ? "" : String(st.rate)} onChange={(e) => setVendor(v.key, { ...st, rate: (e.target.value === "" ? null : +e.target.value) as TaxRate })}>
                  <option value="8">8%</option><option value="10">10%</option><option value="">税率なし</option>
                </select>
                <label className="chk"><input type="checkbox" checked={st.inv} onChange={(e) => setVendor(v.key, { ...st, inv: e.target.checked })} />インボイス</label>
              </div>
              {v.stores.length > 1 && <div className="stm">{v.stores.join("・")}</div>}
            </div>
          ); })}</div>
          {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
          <Note>税率とインボイスは会社共通で、同じ分類・同じ取引先名なら全店舗・全部の月に使います。初期値は、食材 8%、飲料・備品・店舗衛生 10%、諸経費は税率なし、インボイスはあり（○）です。業者の欄は「取引先名（分類）」で出します（名前に括弧があるときはそのまま）。</Note>
        </section>
      )}

      {phase === "ready" && cur && (
        <section>
          <h2>{cur.name}　{y}年{mo}月の提出シート（プレビュー）</h2>
          <div className="wrap">
            <table className="atable tax-table">
              <thead><tr><th>日付</th><th className="acc-vn">業者</th><th>分類</th><th>税率</th><th>インボイス</th><th>出金金額</th><th>現金売上</th><th>送金金額</th><th>換算</th></tr></thead>
              <tbody>{cur.sheet.lines.map((l, i) => (
                <tr key={i} className={l.first ? "first" : ""}>
                  <td>{l.first ? `${mo}/${l.day}（${DOW[new Date(y, mo - 1, l.day).getDay()]}）` : ""}</td>
                  <td className="acc-vn">{l.label ?? ""}</td><td>{l.cls ?? ""}</td>
                  <td>{l.label ? (l.rate ? l.rate + "%" : "–") : ""}</td><td>{l.label ? (l.inv ? "○" : "") : ""}</td>
                  <td className="num">{l.out !== undefined ? yen(l.out) : ""}</td>
                  <td className="num">{l.first ? yen(l.cash ?? 0) : ""}</td>
                  <td className="num">{l.first ? yen(l.remit ?? 0) : ""}</td>
                  <td className="num">{l.first ? "0" : ""}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><th></th><th className="acc-vn">合計</th><th></th><th></th><th></th><th className="num">{yen(cur.sheet.out)}</th><th className="num">{yen(cur.sheet.cash)}</th><th className="num">{yen(cur.sheet.remit)}</th><th></th></tr></tfoot>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
