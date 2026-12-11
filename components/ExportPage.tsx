"use client";
import { useEffect, useState } from "react";
import { EXPORT_KINDS, ExportKind, monthsBetween } from "@/lib/exportCsv";

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** データ出力（本部のみ）：日計表の実績を、分析しやすい CSV でダウンロードする */
export default function ExportPage() {
  const [phase, setPhase] = useState<"loading" | "login" | "error" | "ready">("loading");
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const now = new Date();
  const [kind, setKind] = useState<ExportKind>("daily");
  const [from, setFrom] = useState(ym(new Date(now.getFullYear(), now.getMonth() - 2, 1)));
  const [to, setTo] = useState(ym(now));
  const [store, setStore] = useState("all");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/admin/stores", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.status === 401) { setPhase("login"); return; } if (!r.ok) { setPhase("error"); return; } setStores(((await r.json()) as { stores: { id: string; name: string }[] }).stores); setPhase("ready"); })
      .catch(() => setPhase("error"));
  }, []);

  const n = from && to && from <= to ? monthsBetween(from, to).length : 0;
  const preset = (k: "this" | "last" | "3" | "12" | "fy") => {
    const y = now.getFullYear(), m = now.getMonth();
    if (k === "this") { setFrom(ym(now)); setTo(ym(now)); }
    if (k === "last") { const d = new Date(y, m - 1, 1); setFrom(ym(d)); setTo(ym(d)); }
    if (k === "3") { setFrom(ym(new Date(y, m - 2, 1))); setTo(ym(now)); }
    if (k === "12") { setFrom(ym(new Date(y, m - 11, 1))); setTo(ym(now)); }
    if (k === "fy") { const sy = m + 1 >= 4 ? y : y - 1; setFrom(`${sy}-04`); setTo(`${sy + 1}-03`); }
  };
  /** ダウンロード（ファイル名はサーバーが付ける） */
  async function download() {
    if (!n) { setMsg("期間の「から」と「まで」を正しく選んでください。"); return; }
    if (n > 36) { setMsg("一度に出力できるのは36か月までです。"); return; }
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`/api/admin/export?kind=${kind}&from=${from}&to=${to}&store=${encodeURIComponent(store)}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setMsg("出力できませんでした。"); return; }
      const cd = r.headers.get("Content-Disposition") ?? "", m = /filename\*=UTF-8''([^;]+)/.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : "export.csv";
      const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setMsg(`「${name}」をダウンロードしました。`);
    } catch { setMsg("出力できませんでした。"); } finally { setBusy(false); }
  }

  const head = <div className="top"><h1>データ出力</h1><a className="btnlink" href="/">← 本部（全体管理）へ</a></div>;
  if (phase === "login") return <main><h1>データ出力</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）でログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">サーバーに接続できません。</p></main>;
  return (
    <main className="wide exp">
      {head}
      <section>
        <h2>出力するデータ</h2>
        <div className="exp-kinds">{EXPORT_KINDS.map((k) => (
          <label key={k.key} className={"exp-k" + (kind === k.key ? " on" : "")}>
            <input type="radio" name="kind" checked={kind === k.key} onChange={() => setKind(k.key)} />
            <span><b>{k.label}</b><small>{k.desc}</small></span>
          </label>
        ))}</div>

        <h2>期間と店舗</h2>
        <div className="acc-bar">
          <label className="inline">から<input type="month" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="inline">まで<input type="month" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <span className="sub">{n ? `${n}か月` : "期間を選んでください"}</span>
          <label className="inline">店舗<select value={store} onChange={(e) => setStore(e.target.value)}><option value="all">すべての店舗</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        <div className="tools exp-preset">
          <button onClick={() => preset("this")}>今月</button><button onClick={() => preset("last")}>先月</button>
          <button onClick={() => preset("3")}>直近3か月</button><button onClick={() => preset("12")}>直近12か月</button><button onClick={() => preset("fy")}>今年度（4月〜3月）</button>
        </div>
        <div className="tools"><button className="primary" disabled={busy || phase !== "ready"} onClick={download}>{busy ? "作成中…" : "CSVをダウンロード"}</button></div>
        {msg && <div className={/できません|選んで|まで/.test(msg) ? "warn" : "okmsg"}>{msg}</div>}
        <p className="note">
          CSV は「1行1件」の形（日別なら1日1行、勤怠なら1人1日1行）で、店舗ID・日付・年・月・曜日などの列が付いているので、Excel のピボットテーブルや BI ツールでそのまま集計できます。
          文字コードは UTF-8（BOM付き）で、Excel でダブルクリックして開けます。金額は桁区切りなしの数値、率は % の数値（例：32.5）、時間は時間単位の小数（例：7.5）です。
          売上・原価・人件費の計算は日計表と同じです（会社設定・社員給与ページの給与・食材管理の単価を使います）。月額の経費（固定費・光熱費・広告費・店舗衛生管理費）は「月別の集計」と「取引先別の経費」に入ります。出力は操作ログに記録します。
        </p>
      </section>
    </main>
  );
}
