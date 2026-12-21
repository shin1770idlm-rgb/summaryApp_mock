"use client";
import { useEffect, useMemo, useState } from "react";
import { RegisterFile, dowMismatch, guessYear, readRegisterCsv, toImportDays } from "@/lib/registerCsv";
import { yen } from "@/lib/logic";
import Note from "./ui/Note";

/** ファイルを文字列に：UTF-8 として読めなければ Shift_JIS（レジの CSV は Shift_JIS が多い） */
async function readText(f: File) {
  const buf = await f.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("shift_jis").decode(buf); }
}

/** CSV取り込み（本部の全体管理画面のタブ）：レジの日別売上 CSV から、過去の売上・来客を日計表に入れる */
export default function ImportPanel({ stores, onUnauthorized, initial }: { stores: { id: string; name: string }[]; onUnauthorized: () => void; initial?: { name: string; f: RegisterFile; store: string; filled: number[] } }) {
  const [file, setFile] = useState<{ name: string; f: RegisterFile } | null>(initial ?? null); // initial：確認用の見本表示だけで使う
  const [err, setErr] = useState("");
  const [store, setStore] = useState(initial?.store ?? "");
  const [year, setYear] = useState(() => (initial ? guessYear(initial.f) : new Date().getFullYear()));
  const [mode, setMode] = useState<"empty" | "overwrite">("empty");
  const [filled, setFilled] = useState<number[] | null>(initial?.filled ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => { if (!store && stores.length === 1) setStore(stores[0].id); }, [stores, store]);
  const month = file ? `${year}-${String(file.f.month).padStart(2, "0")}` : "";
  // 取り込み先の月に、すでに入力がある日を調べる
  useEffect(() => {
    setFilled(null);
    if (!store || !month) return;
    let off = false;
    fetch(`/api/admin/import?store=${encodeURIComponent(store)}&month=${month}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (off) return; if (r.status === 401) { onUnauthorized(); return; } if (r.ok) setFilled(((await r.json()) as { filled: number[] }).filled); })
      .catch(() => {});
    return () => { off = true; };
  }, [store, month, onUnauthorized]);

  async function pick(f: File | undefined) {
    setErr(""); setMsg(""); setFile(null);
    if (!f) return;
    try {
      const rf = readRegisterCsv(await readText(f));
      setFile({ name: f.name, f: rf }); setYear(guessYear(rf));
    } catch (e) { setErr(e instanceof Error ? e.message : "CSV を読めませんでした。"); }
  }

  const days = useMemo(() => (file ? toImportDays(file.f) : {}), [file]);
  const dset = new Set(filled ?? []);
  const nDays = Object.keys(days).length;
  const nConflict = Object.keys(days).filter((d) => dset.has(Number(d))).length;
  const nWrite = mode === "overwrite" ? nDays : nDays - nConflict;
  const bad = file ? dowMismatch(file.f, year) : [];
  const tot = file ? file.f.rows.reduce((q, r) => ({ cust: q.cust + r.cust, inc: q.inc + r.inc, exc: q.exc + r.exc }), { cust: 0, inc: 0, exc: 0 }) : null;
  const sName = stores.find((s) => s.id === store)?.name ?? "";
  const label = file ? `${year}年${file.f.month}月` : "";

  async function run() {
    if (!file || !store || !nWrite) return;
    if (!window.confirm(`${sName} の ${label} の日計表に、${nWrite}日分の売上・来客を${mode === "overwrite" && nConflict ? `取り込みます（入力済みの ${nConflict}日も上書きします）` : "取り込みます"}。よろしいですか？`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/admin/import", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ store, month, mode, days }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; done?: number; skipped?: number };
      if (!r.ok || !j.ok) { setMsg(r.status === 409 ? "ほかの画面の保存と重なりました。もう一度押してください。" : "取り込めませんでした。"); return; }
      setMsg(`${sName} の ${label} に ${j.done}日分を取り込みました${j.skipped ? `（入力済みの ${j.skipped}日はそのままにしました）` : ""}。`);
      const g = await fetch(`/api/admin/import?store=${encodeURIComponent(store)}&month=${month}`, { cache: "no-store", credentials: "same-origin" });
      if (g.ok) setFilled(((await g.json()) as { filled: number[] }).filled);
    } catch { setMsg("取り込めませんでした。"); } finally { setBusy(false); }
  }

  const cy = new Date().getFullYear();
  return (
    <section className="imp">
      <h2>CSV取り込み（レジの日別売上）</h2>
      <p className="sub">レジから出力した「日別売上」の CSV（1か月分）を読み込み、過去の売上・来客を日計表に入れます。取り込んだ月は、日計表の「昨年」や年間一覧・ダッシュボードの比較に使われます。</p>
      <div className="acc-bar">
        <label className="inline">CSVファイル<input type="file" accept=".csv,text/csv" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>
      {err && <p className="warn">{err}</p>}
      {file && tot && <>
        <div className="acc-bar">
          <label className="inline">取り込む店舗<select value={store} onChange={(e) => setStore(e.target.value)}><option value="">選んでください</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="inline">年<select value={year} onChange={(e) => setYear(Number(e.target.value))}>{Array.from({ length: 16 }, (_, i) => cy - i).map((y) => <option key={y} value={y}>{y}年</option>)}</select></label>
          <span className="sub">{label}（{file.name}）</span>
        </div>
        {bad.length > 0 && <p className="warn">{year}年だと曜日が合いません（{bad.slice(0, 3).map((r) => `${r.m}/${r.d}(${r.dow})`).join("、")}{bad.length > 3 ? " ほか" : ""}）。年を確かめてください。</p>}
        {file.f.warn.length > 0 && <ul className="warn imp-warn">{file.f.warn.slice(0, 6).map((w) => <li key={w}>{w}</li>)}{file.f.warn.length > 6 && <li>ほか {file.f.warn.length - 6}件</li>}</ul>}
        <div className="acc-bar">
          <label className="inline"><input type="radio" checked={mode === "empty"} onChange={() => setMode("empty")} />売上・来客が未入力の日だけ取り込む</label>
          <label className="inline"><input type="radio" checked={mode === "overwrite"} onChange={() => setMode("overwrite")} />入力済みの日も上書きする</label>
        </div>
        <p className="sub">
          {nDays}日分（売上も客数もない日は除く）・来客 {yen(tot.cust)}人・売上 {yen(tot.inc)}円（税抜 {yen(tot.exc)}円）・客単価 {tot.cust ? yen(tot.inc / tot.cust) : "–"}円（税込）
          {store && filled && <>　／　{label}の日計表で入力済み：{nConflict}日</>}
        </p>
        <div className="tools"><button className="primary" disabled={busy || !store || !filled || !nWrite} onClick={run}>{busy ? "取り込み中…" : store ? `${nWrite}日分を取り込む` : "店舗を選んでください"}</button></div>
        {msg && <div className={/できません|重なり/.test(msg) ? "warn" : "okmsg"}>{msg}</div>}
        <div className="wrap">
          <table className="yrtable imp-table">
            <thead><tr><th className="l">日付</th><th>客数</th><th>売上(税込)</th><th>現計</th><th>信計＋その他</th><th>内訳10%</th><th>内訳8%</th><th>客単価(税込)</th><th>日計表</th></tr></thead>
            <tbody>{file.f.rows.map((r) => {
              const v = days[r.d], has = dset.has(r.d);
              const st = !v ? "取り込まない" : !store || !filled ? "" : has ? (mode === "overwrite" ? "上書き" : "入力済み（そのまま）") : "取り込む";
              return (
                <tr key={r.d} className={!v ? "skip" : has ? "has" : undefined}>
                  <td className="l">{r.m}/{r.d}（{r.dow}）</td>
                  <td className="c">{yen(r.cust)}</td><td className="c">{yen(r.inc)}</td><td className="c">{yen(r.cash)}</td><td className="c">{yen(r.card + r.other)}</td>
                  <td className="c">{yen(r.t10)}</td><td className="c">{yen(r.t8)}</td><td className="c">{r.cust ? yen(r.inc / r.cust) : "–"}</td>
                  <td className="c st">{st}</td>
                </tr>);
            })}</tbody>
          </table>
        </div>
        <Note>
          日計表へは、来客＝客数、現計(税込)＝現計、信計(税込)＝信計＋その他、内訳10%・8%(税込)＝税率別の売上高 として入れます。CSV に前半・後半の区別がないため、すべて前半の欄に入れます（後半・外売りの欄は空にします）。
          客単価は日計表で 売上 ÷ 来客 として計算されます。経費・勤怠など、ほかの入力は変えません。取り込みは操作ログに記録します。
        </Note>
      </>}
    </section>
  );
}
