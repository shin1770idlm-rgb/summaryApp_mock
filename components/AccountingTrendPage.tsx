"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TrendCell, TrendRow, monthsBetween } from "@/lib/accounting";
import Note from "./ui/Note";

type Phase = "loading" | "login" | "error" | "ready";
type Data = { from: string; to: string; months: string[]; stores: { id: string; name: string }[]; rows: TrendRow[] };
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const addM = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number); return ym(new Date(y, mo - 1 + k, 1)); };
const label = (m: string) => `${m.slice(0, 4)}/${+m.slice(5)}`;
const KIND = { monthly: "月次の経費", credit: "掛け払い", cash: "現金" } as const;
const SRC_NOTE: Record<string, string> = { daily: "請求書が未入力のため日計表の合計", empty: "請求金額が未入力（0円で計算）", nobill: "請求なし" };
const MAX = 36;

/** 縦の目盛り（0から、きりのよい間隔で） */
function ticks(max: number) {
  if (max <= 0) return [0];
  const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw) ?? raw;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}
const short = (v: number) => (v >= 1e8 ? `${(v / 1e8).toFixed(1)}億` : v >= 1e4 ? `${Math.round(v / 1e3) / 10}万` : yen(v));

/** 月ごとの支払い金額の棒グラフ（1系列。請求書が未入力で日計表の合計を使った月は斜線） */
function TrendChart({ months, vals, est }: { months: string[]; vals: (number | null)[]; est: boolean[] }) {
  const [hov, setHov] = useState<number | null>(null);
  // 画面の幅に合わせて描く（狭い画面でも文字が小さくなりすぎないように）
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(860);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(Math.max(300, Math.min(1200, Math.round(el.clientWidth)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W < 520 ? 220 : 260, L = W < 520 ? 44 : 64, R = 8, T = 22, B = 34;
  const max = Math.max(0, ...vals.map((v) => v ?? 0));
  const tk = ticks(max), top = tk[tk.length - 1] || 1;
  const cw = (W - L - R) / months.length, bw = Math.max(4, Math.min(44, cw * 0.62));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const iMax = vals.reduce<number>((a, v, i) => ((v ?? -1) > (vals[a] ?? -1) ? i : a), 0);
  const iLast = vals.reduce<number>((a, v, i) => (v !== null ? i : a), -1);
  const every = Math.ceil(months.length / Math.max(3, Math.floor((W - L) / 56))); // 月の文字が重ならないように間引く
  return (
    <div className="tr-chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="月ごとの支払い金額の棒グラフ" onMouseLeave={() => setHov(null)}>
        <defs>
          <pattern id="tr-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" className="tr-hbg" /><line x1="0" y1="0" x2="0" y2="6" className="tr-hl" />
          </pattern>
        </defs>
        {tk.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="tr-grid" /><text x={L - 8} y={y(t) + 4} className="tr-ax" textAnchor="end">{short(t)}</text></g>)}
        {months.map((m, i) => {
          const v = vals[i], cx = L + cw * i + cw / 2, h = v ? y(0) - y(v) : 0;
          return (
            <g key={m}>
              {v !== null && v > 0 && <path className={"tr-bar" + (est[i] ? " est" : "") + (hov === i ? " on" : "")}
                d={`M${cx - bw / 2},${y(0)} V${y(0) - h + Math.min(4, h)} Q${cx - bw / 2},${y(0) - h} ${cx - bw / 2 + Math.min(4, bw / 2)},${y(0) - h} H${cx + bw / 2 - Math.min(4, bw / 2)} Q${cx + bw / 2},${y(0) - h} ${cx + bw / 2},${y(0) - h + Math.min(4, h)} V${y(0)} Z`} />}
              {(i === iMax || i === iLast) && v !== null && v > 0 && <text x={cx} y={y(v) - 6} textAnchor="middle" className="tr-val">{short(v)}</text>}
              {(i % every === 0 || i === months.length - 1) && <text x={cx} y={H - B + 18} textAnchor="middle" className="tr-ax">{m.endsWith("-01") || i === 0 ? label(m) : `${+m.slice(5)}月`}</text>}
              <rect x={L + cw * i} y={T} width={cw} height={H - T - B} className="tr-hit" onMouseEnter={() => setHov(i)} onFocus={() => setHov(i)} tabIndex={0} aria-label={`${label(m)} ${v === null ? "取引なし" : yen(v) + "円"}`} />
            </g>
          );
        })}
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="tr-base" />
      </svg>
      {hov !== null && (
        <div className="tr-tip" style={{ left: `${((L + cw * hov + cw / 2) / W) * 100}%` }}>
          <b>{label(months[hov])}</b>
          <span>{vals[hov] === null ? "取引なし" : `${yen(vals[hov]!)}円`}</span>
          {est[hov] && <small>日計表の合計を含む</small>}
        </div>
      )}
    </div>
  );
}

/** 経理管理の取引先別推移（本部のみ）：選んだ取引先の、指定した期間の月ごとの支払い金額 */
export default function AccountingTrendPage() {
  const cur = ym(new Date());
  const [from, setFrom] = useState(() => addM(cur, -11)), [to, setTo] = useState(cur);
  const [phase, setPhase] = useState<Phase>("loading");
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [fStore, setFStore] = useState(""), [q, setQ] = useState(""), [sel, setSel] = useState("");

  const n = from <= to ? monthsBetween(from, to).length : 0;
  const load = useCallback(async () => {
    if (from > to) { setErr("開始月は終了月より前にしてください。"); return; }
    if (n > MAX) { setErr(`期間は${MAX}か月までにしてください。`); return; }
    setErr(""); setPhase((p) => (p === "ready" ? p : "loading"));
    try {
      const r = await fetch(`/api/admin/accounting/trend?from=${from}&to=${to}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      setData((await r.json()) as Data); setPhase("ready");
    } catch { setPhase("error"); }
  }, [from, to, n]);
  useEffect(() => { void load(); }, [load]);
  const quick = (k: number) => { setTo(cur); setFrom(addM(cur, -(k - 1))); };

  // 取引先の一覧（名前でまとめる）。期間の支払いが多い順
  const vendors = useMemo(() => {
    const m = new Map<string, { key: string; name: string; total: number; stores: Set<string>; kinds: Set<string> }>();
    (data?.rows ?? []).filter((r) => !fStore || r.store === fStore).forEach((r) => {
      const v = m.get(r.key) ?? { key: r.key, name: r.name, total: 0, stores: new Set(), kinds: new Set() };
      v.total += r.cells.reduce((a, c) => a + (c?.pay ?? 0), 0); v.stores.add(r.storeName); v.kinds.add(KIND[r.kind]);
      m.set(r.key, v);
    });
    return [...m.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "ja"));
  }, [data, fStore]);
  const qq = q.trim().normalize("NFKC").toLowerCase();
  const list = vendors.filter((v) => !qq || v.name.normalize("NFKC").toLowerCase().includes(qq));
  useEffect(() => { if (vendors.length && !vendors.some((v) => v.key === sel)) setSel(vendors[0].key); }, [vendors, sel]);

  const months = data?.months ?? [];
  const rows = (data?.rows ?? []).filter((r) => r.key === sel && (!fStore || r.store === fStore));
  const vals = months.map((_, i) => (rows.some((r) => r.cells[i]) ? rows.reduce((a, r) => a + (r.cells[i]?.pay ?? 0), 0) : null));
  const est = months.map((_, i) => rows.some((r) => r.cells[i]?.src === "daily"));
  const got = vals.filter((v): v is number => v !== null);
  const total = got.reduce((a, v) => a + v, 0), avg = got.length ? total / got.length : 0;
  const iMax = vals.reduce<number>((a, v, i) => ((v ?? -1) > (vals[a] ?? -1) ? i : a), 0);
  const iMin = vals.reduce<number>((a, v, i) => (v !== null && (vals[a] === null || v < vals[a]!) ? i : a), 0);
  const iLast = vals.reduce<number>((a, v, i) => (v !== null ? i : a), -1);
  const prev = iLast > 0 ? vals[iLast - 1] : null;
  const vName = vendors.find((v) => v.key === sel)?.name ?? "";
  const note = (c: TrendCell) => (c && SRC_NOTE[c.src] ? SRC_NOTE[c.src] : "");
  const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
  const dtxt = (d: number | null) => (d === null ? "–" : d === 0 ? "±0円" : `${d > 0 ? "＋" : "−"}${yen(Math.abs(d))}円`);

  /** PDF 出力：表示中の取引先の推移（集計・グラフ・月ごとの内訳）を A4横の PDF ファイルにして保存する（印刷の画面は出さない） */
  const storeLabel = fStore ? data?.stores.find((x) => x.id === fStore)?.name ?? "" : "すべての店舗";
  const mainRef = useRef<HTMLElement>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState("");
  const savePdf = async () => {
    if (!mainRef.current || pdfBusy) return;
    setPdfBusy(true); setPdfErr("");
    try {
      const { saveTrendPdf } = await import("@/lib/trendPdf");
      await saveTrendPdf(mainRef.current, `取引先別推移　出力日：${new Date().toLocaleDateString("ja-JP")}`,
        `取引先別推移_${vName}_${months[0] ?? from}〜${months[months.length - 1] ?? to}`);
    } catch {
      setPdfErr("PDF を作れませんでした。もう一度お試しください。");
    } finally { setPdfBusy(false); }
  };
  const canPrint = phase === "ready" && !!sel && rows.length > 0;
  const head = <div className="top"><h1>取引先別推移</h1><div className="topbtns">
    {canPrint && <button type="button" className="primary" onClick={savePdf} disabled={pdfBusy} title="表示中の取引先の推移を A4横の PDF ファイルで保存します">{pdfBusy ? "PDFを作成中…" : "PDFで保存"}</button>}
    <a className="btnlink" href="/admin/accounting">← 経理管理へ</a>
    <a className="btnlink" href="/">← 本部（全体管理）へ</a></div></div>;
  if (phase === "loading" && !data) return <main>{head}<p className="sub">{err || "読み込み中…"}</p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  if (phase === "login") return <main><h1>取引先別推移</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  return (
    <main className="wide tr" ref={mainRef}>
      {head}
      <section className="tr-filter">
        {canPrint && <Note className="tr-pnote">「PDFで保存」を押すと、表示中の取引先の推移（集計・グラフ・月ごとの内訳）を A4横の PDF ファイルで保存します。</Note>}
        {pdfErr && <p className="warn">{pdfErr}</p>}
        <div className="acc-bar">
          <label className="inline">期間<input type="month" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <span>〜</span>
          <label className="inline"><input type="month" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="終了月" /></label>
          <span className="tr-quick">{[6, 12, 24].map((k) => <button key={k} className={from === addM(cur, -(k - 1)) && to === cur ? "on" : ""} onClick={() => quick(k)}>直近{k}か月</button>)}</span>
          <label className="inline">店舗<select value={fStore} onChange={(e) => setFStore(e.target.value)}><option value="">すべての店舗</option>{(data?.stores ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        {err && <p className="warn">{err}</p>}
        <div className="acc-bar">
          <label className="inline">取引先を探す<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で絞り込み" /></label>
          <label className="inline tr-sel">取引先<select value={sel} onChange={(e) => setSel(e.target.value)}>
            {list.length === 0 && <option value="">（当てはまる取引先がありません）</option>}
            {list.map((v) => <option key={v.key} value={v.key}>{v.name}（{[...v.kinds].join("・")}／期間 {yen(v.total)}円）</option>)}
          </select></label>
          <span className="sub">{list.length}件（期間の支払いが多い順）</span>
        </div>
      </section>

      {!sel || !rows.length ? <section><p className="sub">{vendors.length ? "取引先を選んでください。" : "この期間・店舗には、取引先の記録がありません。"}</p></section> : <>
        <section>
          <h2 className="tr-h">{vName}<small>{label(months[0])}〜{label(months[months.length - 1])}・{storeLabel}</small></h2>
          <div className="kpis tr-kpis">
            <div className="kpi"><div className="sl">期間の支払い合計</div><div className="sv">{yen(total)}円</div><div className="ss">{got.length}か月分</div></div>
            <div className="kpi"><div className="sl">月平均</div><div className="sv">{yen(avg)}円</div><div className="ss">取引のあった月で平均</div></div>
            <div className="kpi"><div className="sl">最も多い月</div><div className="sv">{got.length ? `${yen(vals[iMax]!)}円` : "–"}</div><div className="ss">{got.length ? label(months[iMax]) : ""}{got.length > 1 ? `　最も少ない月 ${label(months[iMin])}：${yen(vals[iMin]!)}円` : ""}</div></div>
            <div className="kpi"><div className="sl">直近の月（{iLast >= 0 ? label(months[iLast]) : "–"}）</div><div className="sv">{iLast >= 0 ? `${yen(vals[iLast]!)}円` : "–"}</div><div className="ss">前月比 {dtxt(diff(iLast >= 0 ? vals[iLast] : null, prev))}</div></div>
          </div>
          <TrendChart months={months} vals={vals} est={est} />
          <p className="tr-legend"><span className="sw" />支払い金額{est.some(Boolean) && <><span className="sw est" />請求書が未入力の月（日計表の合計を使用）</>}<span className="mute">　<span className="tr-nop">棒に触れると金額が出ます。</span>取引のない月は棒を出しません。</span></p>
        </section>

        <section>
          <h2>月ごとの内訳</h2>
          <div className="wrap">
            <table className="atable tr-table">
              <thead><tr><th>月</th><th className="num">支払い金額</th><th className="num">前月比</th>{rows.map((r) => <th key={r.store + r.cat + r.vid} className="num">{r.storeName}<div className="pk">{r.catName}</div></th>)}</tr></thead>
              <tbody>{months.map((m, i) => (
                <tr key={m} className={vals[i] === null ? "none" : ""}>
                  <td>{label(m)}</td>
                  <td className="num b">{vals[i] === null ? <span className="mute">取引なし</span> : `${yen(vals[i]!)}円`}</td>
                  <td className="num">{i === 0 ? "–" : dtxt(diff(vals[i], vals[i - 1]))}</td>
                  {rows.map((r) => { const c = r.cells[i]; return <td key={r.store + r.cat + r.vid} className="num">{c ? <>{yen(c.pay)}円{note(c) && <div className={"pk" + (c.src === "empty" ? " ng" : "")}>{note(c)}</div>}</> : <span className="mute">–</span>}</td>; })}
                </tr>
              ))}</tbody>
              <tfoot><tr><td>合計</td><td className="num">{yen(total)}円</td><td />{rows.map((r) => <td key={r.store + r.cat + r.vid} className="num">{yen(r.cells.reduce((a, c) => a + (c?.pay ?? 0), 0))}円</td>)}</tr></tfoot>
            </table>
          </div>
          <Note>支払い金額は、月次の経費（固定費・光熱費・広告費・店舗衛生管理費）は経理管理で入力した請求金額、掛け払いは請求書の金額（未入力の月は日計表の合計）、現金の経費は日計表に入力した金額の月合計です。「請求なし」の月は0円です。取引先は名前でまとめます（全角・半角、空白、「株式会社」などの違いは同じとみなします）。期間は最大{MAX}か月です。</Note>
        </section>
      </>}
    </main>
  );
}
