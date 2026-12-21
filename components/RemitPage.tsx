"use client";
import { useEffect, useState } from "react";
import { Dep, depDiff, depState } from "@/lib/remit";
import Loading from "./ui/Loading";
import Note from "./ui/Note";

type Store = { id: string; name: string; has: boolean; days: (number | null)[]; closed: boolean[]; dep: Record<number, Dep> };
type Phase = "loading" | "login" | "error" | "ready";
const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DOW = ["日", "月", "火", "水", "木", "金", "土"];
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const shift = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number); return ymOf(new Date(y, mo - 1 + k, 1)); };
const sum = (a: (number | null)[]) => a.reduce<number>((q, v) => q + (v ?? 0), 0);
/** 金額（マイナスは赤字で「−」。色だけに頼らない） */
const Amt = ({ v }: { v: number }) => <span className={v < 0 ? "ng" : undefined}>{v < 0 ? "−" + yen(-v) : yen(v)}</span>;

const toN = (v: string) => { const x = Number(String(v).replace(/[,，\s円¥]/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/^[−ー]/, "-")); return v.trim() !== "" && Number.isInteger(x) ? x : NaN; };
const signed = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "±") + yen(Math.abs(v));

/** 送金一覧（本部のみ・経理管理）：全店舗の日ごとの送金金額（現金売上(税込) − 現金経費計）を1か月分並べ、実際の入金と一致したかをチェックする */
export default function RemitPage({ initialMonth }: { initialMonth?: string }) {
  const [month, setMonth] = useState(initialMonth && MONTH.test(initialMonth) ? initialMonth : ymOf(new Date()));
  const [phase, setPhase] = useState<Phase>("loading");
  const [stores, setStores] = useState<Store[]>([]);
  const [n, setN] = useState(30);
  const [ed, setEd] = useState<{ store: string; day: number; a: string } | null>(null); // 入金チェックの画面
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false); // 未確認・差額ありの日だけ

  /** 入金チェックを保存（まとめて）。保存できたら画面にも反映 */
  async function putDep(items: { store: string; day: number; v: Dep | null }[]) {
    if (!items.length) return true;
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/admin/accounting/remit", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month, items }) });
      if (r.status === 401) { setPhase("login"); return false; }
      if (!r.ok) { setMsg("保存できませんでした。"); return false; }
      setStores((L) => L.map((s) => {
        const mine = items.filter((it) => it.store === s.id);
        if (!mine.length) return s;
        const dep = { ...s.dep };
        mine.forEach((it) => { if (it.v) dep[it.day] = it.v; else delete dep[it.day]; });
        return { ...s, dep };
      }));
      return true;
    } catch { setMsg("保存できませんでした。"); return false; } finally { setBusy(false); }
  }

  useEffect(() => {
    let off = false;
    setPhase("loading");
    try { history.replaceState(null, "", `?month=${month}`); } catch { /* 無視 */ }
    fetch(`/api/admin/accounting/remit?month=${month}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => {
        if (off) return;
        if (r.status === 401) { setPhase("login"); return; }
        if (!r.ok) { setPhase("error"); return; }
        const j = (await r.json()) as { n: number; stores: Store[] };
        setStores(j.stores.map((x) => ({ ...x, dep: x.dep ?? {} }))); setN(j.n); setPhase("ready"); setEd(null);
      })
      .catch(() => !off && setPhase("error"));
    return () => { off = true; };
  }, [month]);

  useEffect(() => {
    if (!ed) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) setEd(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [ed, busy]);

  const [y, m] = month.split("-").map(Number);
  const head = <div className="top"><h1>送金一覧</h1><div className="topbtns">
    <a className="btnlink" href={`/admin/accounting?month=${month}`}>← 経理管理へ</a>
    <a className="btnlink" href="/">本部（全体管理）へ</a></div></div>;
  if (phase === "login") return <main><h1>送金一覧</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）で管理者コードを入れてログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;

  const days = Array.from({ length: n }, (_, i) => i + 1);
  const dayTotal = (i: number) => stores.reduce<number>((q, s) => q + (s.days[i] ?? 0), 0);
  const dayHas = (i: number) => stores.some((s) => s.days[i] !== null);
  const grand = stores.reduce<number>((q, s) => q + sum(s.days), 0);
  const today = new Date(), isCur = today.getFullYear() === y && today.getMonth() + 1 === m;
  const st = (s: Store, i: number) => depState(s.days[i], s.dep[i + 1]);
  // 確認が必要な日（送金金額がある日のうち、一致・入金額＝送金額 以外）
  const open = (s: Store, i: number) => s.days[i] !== null && !["ok", "match"].includes(st(s, i));
  const storeOpen = (s: Store) => s.days.filter((_, i) => open(s, i)).length;
  const storeDiff = (s: Store) => s.days.reduce<number>((q, v, i) => q + depDiff(v, s.dep[i + 1]), 0);
  const nAll = stores.reduce((q, s) => q + s.days.filter((v) => v !== null).length, 0);
  const nOpen = stores.reduce((q, s) => q + storeOpen(s), 0);
  const diffAll = stores.reduce((q, s) => q + storeDiff(s), 0);
  const nDiff = stores.reduce((q, s) => q + s.days.filter((_, i) => st(s, i) === "diff").length, 0);
  const nStale = stores.reduce((q, s) => q + s.days.filter((_, i) => st(s, i) === "stale").length, 0);
  /** その日の、未確認の店舗をまとめて「一致」にする */
  const okDay = (i: number) => putDep(stores.filter((s) => s.days[i] !== null && st(s, i) === "none").map((s) => ({ store: s.id, day: i + 1, v: { ok: true as const, r: s.days[i] as number } })));
  const es = ed ? stores.find((s) => s.id === ed.store) ?? null : null;
  const eRemit = es && ed ? es.days[ed.day - 1] : null;
  const eA = ed ? toN(ed.a) : NaN;

  return (
    <main className="wide rmt">
      {head}
      <section>
        <div className="acc-bar">
          <button onClick={() => setMonth(shift(month, -1))}>◀ 前の月</button>
          <label className="inline">月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <button onClick={() => setMonth(shift(month, 1))}>次の月 ▶</button>
          {phase === "ready" && <span className="sub">{y}年{m}月の送金合計：<b><Amt v={grand} />円</b></span>}
          <label className="inline chk"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />未確認・差額ありの日だけ</label>
        </div>
        {phase === "ready" && stores.length > 0 && (
          <div className="yr-sum rmt-sum">
            <span className={nOpen ? "ng" : "ok"}>入金チェック：確認済み {nAll - nOpen}／{nAll}件{nOpen ? `（未確認・要確認 ${nOpen}件）` : ""}</span>
            <span className={nDiff ? "ng" : "ok"}>差額あり {nDiff}件{nDiff ? `（差額合計 ${signed(diffAll)}円）` : ""}</span>
            {nStale > 0 && <span className="ng">⚠ 要再確認 {nStale}件（確認後に日計表が変わった日）</span>}
          </div>
        )}
        {msg && <p className="warn">{msg}</p>}
        {phase === "error" && <p className="warn">読み込めませんでした。</p>}
        {phase === "loading" && <Loading />}
        {phase === "ready" && (stores.length === 0 ? <p className="sub">店舗がありません。</p> : <>
          <div className="wrap rmt-wrap">
            <table className="yrtable rmt-table">
              <thead><tr>
                <th className="l dcol">日付</th>
                {stores.map((s) => <th key={s.id}>{s.name}{!s.has && <div className="rt">日計表なし</div>}</th>)}
                <th className="tot">全店舗合計</th>
              </tr></thead>
              <tbody>{days.map((d, i) => {
                const w = new Date(y, m - 1, d).getDay();
                if (onlyOpen && !stores.some((s) => open(s, i))) return null;
                const canOkDay = stores.some((s) => s.days[i] !== null && st(s, i) === "none");
                return (
                  <tr key={d} className={(w === 0 ? "sun" : w === 6 ? "sat" : "") + (isCur && today.getDate() === d ? " cur" : "")}>
                    <td className="l dcol">{m}/{d}（{DOW[w]}）{canOkDay && <button className="rmt-day" disabled={busy} onClick={() => okDay(i)} title="この日の未確認の店舗を、まとめて「一致」にします">全店一致</button>}</td>
                    {stores.map((s) => {
                      const v = s.days[i], dp = s.dep[d], ss = st(s, i);
                      if (v === null) return <td key={s.id} className="c"><span className="mute">{s.closed[i] ? "休" : "–"}</span></td>;
                      return (
                        <td key={s.id} className={"c rmt-c st-" + ss}>
                          <button className="rmt-cell" onClick={() => { setMsg(""); setEd({ store: s.id, day: d, a: dp?.a !== undefined ? String(dp.a) : "" }); }} title="クリックで入金チェック">
                            <span className="mk" aria-hidden>{ss === "ok" || ss === "match" ? "✓" : ss === "stale" ? "⚠" : ss === "diff" ? "≠" : ""}</span><Amt v={v} />
                            {ss === "diff" && <small>入金 {yen(dp!.a as number)}・差 {signed(depDiff(v, dp))}</small>}
                            {ss === "stale" && <small>要再確認（確認時 {yen(dp!.r as number)}）</small>}
                            {ss === "match" && <small>入金 {yen(dp!.a as number)}</small>}
                          </button>
                        </td>
                      );
                    })}
                    <td className="c tot">{dayHas(i) ? <Amt v={dayTotal(i)} /> : <span className="mute">–</span>}</td>
                  </tr>
                );
              })}</tbody>
              <tfoot><tr>
                <th className="l dcol">月合計</th>
                {stores.map((s) => <th key={s.id} className="c"><Amt v={sum(s.days)} /></th>)}
                <th className="c tot"><Amt v={grand} /></th>
              </tr><tr className="rmt-chk">
                <th className="l dcol">未確認・差額</th>
                {stores.map((s) => { const o = storeOpen(s), df = storeDiff(s); return <th key={s.id} className={"c" + (o || df ? " ng" : " ok")}>{o ? `未確認 ${o}件` : "確認済み"}{df ? <small>差 {signed(df)}</small> : null}</th>; })}
                <th className={"c tot" + (nOpen || diffAll ? " ng" : " ok")}>{nOpen ? `未確認 ${nOpen}件` : "確認済み"}{diffAll ? <small>差 {signed(diffAll)}</small> : null}</th>
              </tr></tfoot>
            </table>
          </div>
          <Note>
            送金金額は日計表と同じく 現金売上(税込) − 現金経費計 です（現金売上＝現計＋外売り）。現金売上も現金経費も入っていない日は「–」、店休日は「休」と表示します。マイナスは現金経費が現金売上より多い日です（赤字・「−」付き）。
            金額を押すと入金チェックの画面が開き、実際の入金と一致していれば「一致」、ずれていれば実際の入金金額を入れて保存します（差額＝入金金額 − 送金金額）。✓ は確認済み、≠ は差額あり、⚠ は確認したあとで日計表が変わって送金金額が変わった日です。日付の「全店一致」で、その日の未確認の店舗をまとめて一致にできます。チェックは操作ログに記録します。
          </Note>
        </>)}
      </section>

      {ed && es && eRemit !== null && (
        <div className="emp-back" onClick={() => !busy && setEd(null)}>
          <div className="emp-modal rmt-modal" role="dialog" aria-modal="true" aria-label="入金チェック" onClick={(e) => e.stopPropagation()}>
            <h2>入金チェック：{es.name}　{m}/{ed.day}（{DOW[new Date(y, m - 1, ed.day).getDay()]}）</h2>
            <div className="rmt-amt"><span>送金金額（日計表）</span><b><Amt v={eRemit} />円</b></div>
            {depState(eRemit, es.dep[ed.day]) === "stale" && <p className="warn">確認したときの送金金額は {yen(es.dep[ed.day].r as number)}円でした。日計表が変わっています。もう一度確かめてください。</p>}
            <div className="tools"><button className="primary" disabled={busy} onClick={async () => { if (await putDep([{ store: es.id, day: ed.day, v: { ok: true, r: eRemit } }])) setEd(null); }}>入金と一致（確認済みにする）</button></div>
            <label className="rmt-in">ずれがあったときの実際の入金金額
              <span><input inputMode="numeric" value={ed.a} onChange={(e) => setEd({ ...ed, a: e.target.value })} placeholder="例：203000" autoFocus /><span className="u">円</span></span>
            </label>
            {Number.isFinite(eA) && <div className={"rmt-amt " + (eA === eRemit ? "ok" : "ng")}><span>差額（入金 − 送金）</span><b>{signed(eA - eRemit)}円</b></div>}
            {ed.a.trim() !== "" && !Number.isFinite(eA) && <p className="warn">金額を数字で入力してください。</p>}
            <div className="tools">
              <button disabled={busy || !Number.isFinite(eA)} onClick={async () => { if (await putDep([{ store: es.id, day: ed.day, v: { a: eA } }])) setEd(null); }}>入金金額を保存</button>
              {es.dep[ed.day] && <button disabled={busy} onClick={async () => { if (await putDep([{ store: es.id, day: ed.day, v: null }])) setEd(null); }}>チェックを取り消す</button>}
              <button disabled={busy} onClick={() => setEd(null)}>閉じる</button>
            </div>
            {msg && <p className="warn">{msg}</p>}
          </div>
        </div>
      )}
    </main>
  );
}
