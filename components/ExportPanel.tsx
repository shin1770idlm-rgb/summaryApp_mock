"use client";
import { useState } from "react";
import { monthsBetween } from "@/lib/exportCsv";
import Note from "./ui/Note";

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** データ出力パネル（本部の全体管理画面のタブ）：日計表の実績を、分析しやすい CSV でダウンロードする */
export default function ExportPanel({ stores, onUnauthorized }: { stores: { id: string; name: string }[]; onUnauthorized: () => void }) {
  const now = new Date();
  const [from, setFrom] = useState(ym(new Date(now.getFullYear(), now.getMonth() - 2, 1)));
  const [to, setTo] = useState(ym(now));
  const [store, setStore] = useState("all");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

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
      const r = await fetch(`/api/admin/export?from=${from}&to=${to}&store=${encodeURIComponent(store)}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { onUnauthorized(); return; }
      if (r.status === 404) { setMsg("選んだ期間・店舗に、入力された日計表がありません。"); return; }
      if (!r.ok) { setMsg("出力できませんでした。"); return; }
      const cd = r.headers.get("Content-Disposition") ?? "", m = /filename\*=UTF-8''([^;]+)/.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : "nikkei.csv";
      const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setMsg(`「${name}」をダウンロードしました。`);
    } catch { setMsg("出力できませんでした。"); } finally { setBusy(false); }
  }

  return (
      <section className="exp">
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
        <div className="tools"><button className="primary" disabled={busy} onClick={download}>{busy ? "作成中…" : "CSVをダウンロード"}</button></div>
        {msg && <div className={/できません|選んで|まで|ありません/.test(msg) ? "warn" : "okmsg"}>{msg}</div>}
        <Note>
          日計表を、画面と同じ項目・同じ並び・同じ名前のまま CSV にします。1日が1行で、最後の行が月合計です（前半・後半のある項目は「_前半」「_後半」の2列、取引先・社員・アルバイトは1人・1社ごとの列になります）。
          1ファイルは1店舗の1か月分で、複数の店舗・月を選ぶと zip にまとめてダウンロードします。入力のない月は出力しません。
          文字コードは UTF-8（BOM付き）で、Excel でダブルクリックして開けます。金額は桁区切りなしの数値、率は % の数値（例：32.5）、時間は時間単位の小数（例：7.5）です。給与・人件費も含みます。出力は操作ログに記録します。
        </Note>
      </section>
  );
}
