"use client";
import { useEffect, useState } from "react";
import {
  DEFAULT_WIN, type ShiftUnit, type ShiftWin, type WinEdge, UNITS, UNIT_LABEL, UNIT_NOTE, WD,
  edgeLabel, nowPeriod, periodLabel, shiftPeriod, slotNames, win, winLine, withUnit,
} from "@/lib/shift";
import { toast } from "@/lib/toast";
import Note from "./ui/Note";

export { winLine };
export const sameWin = (a: ShiftWin, b: ShiftWin) => JSON.stringify(a) === JSON.stringify(b);

/**
 * シフトの期間の設定（店舗ごと。本部の「全店舗設定」の各店舗の「編集」から開く）。
 * 1回分の日数（1週間・10日ごと・半月・1か月）と、期間ごとの受付の始まり・提出期限を決める。
 * 半月・10日ごと・1か月は「前月／当月」と日で、1週間は「開始日の○日前」で決める。
 * 提出期限を過ぎると、スタッフの提出画面から出せなくなる。シフト表の表示日数も、この日数になる
 */
export default function ShiftWinDialog({ store, stores, init, onClose, onSaved, onUnauthorized }: {
  store: { id: string; name: string }; stores: { id: string; name: string }[]; init: ShiftWin;
  onClose: () => void; onSaved: (ids: string[], w: ShiftWin) => void; onUnauthorized: () => void;
}) {
  const [w, setW] = useState<ShiftWin>(init);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [also, setAlso] = useState<string[]>([]); // 同じ設定を使うほかの店舗
  const others = stores.filter((x) => x.id !== store.id);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [busy, onClose]);
  const upd = (x: ShiftWin) => { setW(x); setErrs({}); };
  const setEdge = (i: number, k: "a" | "b", e: Partial<WinEdge>) => upd({ ...w, e: w.e.map((p, j) => (j === i ? { ...p, [k]: { ...p[k], ...e } } : p)) });
  async function save(reset = false) {
    if (busy) return;
    setBusy(true); setErrs({});
    try {
      const r = await fetch("/api/admin/shiftwin", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stores: [store.id, ...also], ...(reset ? { reset: true } : w) }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { win?: ShiftWin; errors?: Record<string, string> };
      if (!r.ok) { setErrs(j.errors ?? { save: "保存できませんでした。" }); return; }
      const n = also.length ? `${store.name}ほか${also.length}店舗` : store.name;
      toast(reset ? `${n}のシフトの期間を初めの設定に戻しました` : `${n}のシフトの期間を保存しました`);
      onSaved([store.id, ...also], j.win ?? (reset ? DEFAULT_WIN : w));
    } catch { setErrs({ save: "サーバーに接続できません。" }); } finally { setBusy(false); }
  }
  const md = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`;
  /** 次の期間から4つ分の、実際の受付期間 */
  const preview = () => {
    let p = shiftPeriod(nowPeriod(w), 1, w);
    const out: { label: string; a: Date; b: Date }[] = [];
    for (let i = 0; i < 4; i++) { const [a, b] = win(p.y, p.m, p.h, w); out.push({ label: periodLabel(p, w), a, b }); p = shiftPeriod(p, 1, w); }
    return out;
  };
  /** 「前月／当月」と日の入力（関数で呼ぶ。部品にすると、入力のたびに作り直されて入力欄から外れるため） */
  const edge = (i: number, k: "a" | "b", label: string) => {
    const e = w.e[i][k];
    return (
      <label className="swd-edge">{label}
        <span className="swd-in">
          <select value={e.m} disabled={busy} onChange={(ev) => setEdge(i, k, { m: Number(ev.target.value) as -1 | 0 })} aria-label={`${label}の月`}><option value={-1}>前月</option><option value={0}>当月</option></select>
          <input type="number" min={1} max={31} value={e.d} disabled={busy} onChange={(ev) => setEdge(i, k, { d: Number(ev.target.value) })} aria-label={`${label}の日`} />日
        </span>
        {errs[`p${i}${k}`] && <span className="ferr">{errs[`p${i}${k}`]}</span>}
      </label>
    );
  };
  const days = (k: "a" | "b", label: string) => (
    <label className="swd-edge">{label}
      <span className="swd-in">開始日の
        <input type="number" min={1} max={60} value={w.wk[k]} disabled={busy} onChange={(ev) => upd({ ...w, wk: { ...w.wk, [k]: Number(ev.target.value) } })} aria-label={`${label}（開始日の何日前）`} />日前
      </span>
      {errs["wk" + k] && <span className="ferr">{errs["wk" + k]}</span>}
    </label>
  );
  return (
    <div className="emp-back" onClick={() => !busy && onClose()}>
      <div className="emp-modal swd" role="dialog" aria-modal="true" aria-label={`${store.name}のシフトの期間の設定`} onClick={(e) => e.stopPropagation()}>
        <h2>シフトの期間の設定<span className="swd-store">{store.name}</span></h2>
        <p className="sub">この店舗で、1回に何日分のシフトを提出するかと、シフト希望の受付の始まり・提出期限を決めます。店舗のシフト表も、この日数ずつ表示します。提出期限の日の23時59分まで受け付け、過ぎるとスタッフの提出画面から出せなくなります。</p>

        <fieldset className="swd-set">
          <legend>1回に提出する日数</legend>
          <div className="swd-units" role="radiogroup" aria-label="1回に提出する日数">
            {UNITS.map((u: ShiftUnit) => (
              <button key={u} type="button" role="radio" aria-checked={w.unit === u} className={w.unit === u ? "on" : ""} disabled={busy} onClick={() => upd(withUnit(w, u))}>
                <b>{UNIT_LABEL[u]}</b><small>{UNIT_NOTE[u]}</small>
              </button>
            ))}
          </div>
          {w.unit === "week" && (
            <label className="swd-wd">週の始まり
              <select value={w.wd} disabled={busy} onChange={(e) => upd({ ...w, wd: Number(e.target.value) })}>
                {WD.map((x, i) => <option key={i} value={i}>{x}曜日</option>)}
              </select>
              <span className="sub">（{WD[w.wd]}曜〜{WD[(w.wd + 6) % 7]}曜の7日間）</span>
            </label>
          )}
          {errs.unit && <p className="warn">{errs.unit}</p>}
          {errs.wd && <p className="warn">{errs.wd}</p>}
        </fieldset>

        {w.unit === "week" ? (
          <fieldset className="swd-set">
            <legend>各週のシフト希望の受付</legend>
            <div className="swd-row">{days("a", "受付の始まり")}<span className="swd-to">〜</span>{days("b", "提出期限")}</div>
            {errs.wk && <p className="warn">{errs.wk}</p>}
            <p className="sub swd-hint">1週間は毎月の回数も曜日も変わるため、週の開始日から数えて決めます。月をまたぐ週は月末で区切るので、その前後の2つの期間の受付が重なることがあります（スタッフの提出画面で、出す期間を選べます）。</p>
          </fieldset>
        ) : w.e.map((_, i) => (
          <fieldset key={w.unit + i} className="swd-set">
            <legend>{slotNames(w.unit)[i]}のシフト</legend>
            <div className="swd-row">{edge(i, "a", "受付の始まり")}<span className="swd-to">〜</span>{edge(i, "b", "提出期限")}</div>
            {errs["p" + i] && <p className="warn">{errs["p" + i]}</p>}
          </fieldset>
        ))}
        {errs.order && <p className="warn">{errs.order}</p>}
        {errs.save && <p className="warn">{errs.save}</p>}
        <div className="swd-prev"><b>この設定での受付期間（次の期間から）</b>
          <ul>{preview().map((p) => <li key={p.label}><span>{p.label}</span>{md(p.a)} 〜 <b>{md(p.b)}</b> まで</li>)}</ul>
        </div>
        {others.length > 0 && (
          <details className="swd-also" open={also.length > 0}>
            <summary>同じ設定をほかの店舗にも使う{also.length ? `（${also.length}店舗を選択中）` : ""}</summary>
            <div className="swd-also-tools">
              <button type="button" onClick={() => setAlso(others.map((x) => x.id))} disabled={busy || also.length === others.length}>すべて選ぶ</button>
              <button type="button" onClick={() => setAlso([])} disabled={busy || !also.length}>選択を外す</button>
            </div>
            <div className="swd-also-list">
              {others.map((x) => (
                <label key={x.id} className="swd-also-it"><input type="checkbox" checked={also.includes(x.id)} disabled={busy}
                  onChange={(e) => setAlso((a) => (e.target.checked ? [...a, x.id] : a.filter((y) => y !== x.id)))} />{x.name}</label>
              ))}
            </div>
          </details>
        )}
        <Note>「前月」「当月」はシフトの月から見た月です（例：1月前半のシフトで「前月23日」は12月23日）。日がその月にないとき（2月30日など）は月末になります。初めの設定は、半月で前半＝{edgeLabel(DEFAULT_WIN.e[0].a)}〜{edgeLabel(DEFAULT_WIN.e[0].b)}、後半＝{edgeLabel(DEFAULT_WIN.e[1].a)}〜{edgeLabel(DEFAULT_WIN.e[1].b)} です。日数を変えると、受付期間はその日数の初めの設定になります。すでに出されたシフト希望は、日数を変える前の期間のまま残ります。変更は操作ログに残ります。</Note>
        <div className="tools">
          <button onClick={onClose} disabled={busy}>キャンセル</button>
          <button onClick={() => void save(true)} disabled={busy}>初めの設定に戻す</button>
          <button className="primary" onClick={() => void save()} disabled={busy}>{busy ? "保存中…" : also.length ? `${also.length + 1}店舗に保存` : "保存"}</button>
        </div>
      </div>
    </div>
  );
}
