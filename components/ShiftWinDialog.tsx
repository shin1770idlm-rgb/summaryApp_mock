"use client";
import { useEffect, useState } from "react";
import { DEFAULT_WIN, type ShiftWin, type WinEdge, WD, edgeLabel, range, win } from "@/lib/shift";
import { toast } from "@/lib/toast";
import Note from "./ui/Note";

/**
 * シフト希望の提出期間の設定（全店舗共通。本部の「全店舗設定」から開く）。
 * 前半（1〜15日）・後半（16日〜末日）ごとに、受付の始まりと提出期限を「前月／当月」と日で決める。
 * 提出期限を過ぎると、スタッフの提出画面から出せなくなる
 */
export default function ShiftWinDialog({ onClose, onUnauthorized }: { onClose: () => void; onUnauthorized: () => void }) {
  const [w, setW] = useState<ShiftWin | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [loadErr, setLoadErr] = useState("");
  useEffect(() => {
    fetch("/api/admin/shiftwin", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.status === 401) { onUnauthorized(); return; } if (!r.ok) throw new Error(); setW(((await r.json()) as { win: ShiftWin }).win); })
      .catch(() => setLoadErr("設定を読み込めませんでした。"));
  }, [onUnauthorized]);
  const setEdge = (h: "h0" | "h1", k: "a" | "b", e: Partial<WinEdge>) => { if (!w) return; setW({ ...w, [h]: { ...w[h], [k]: { ...w[h][k], ...e } } }); setErrs({}); };
  async function save(reset = false) {
    if (!w || busy) return;
    setBusy(true); setErrs({});
    try {
      const r = await fetch("/api/admin/shiftwin", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(reset ? { reset: true } : w) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { win?: ShiftWin; errors?: Record<string, string> };
      if (!r.ok) { setErrs(j.errors ?? { save: "保存できませんでした。" }); return; }
      toast(reset ? "シフト提出期間を初めの設定に戻しました" : "シフト提出期間を保存しました");
      onClose();
    } catch { setErrs({ save: "サーバーに接続できません。" }); } finally { setBusy(false); }
  }
  const md = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`;
  /** 次の3つの期間で、実際の受付期間を見せる */
  const preview = () => {
    if (!w) return null;
    const now = new Date(), out: { label: string; a: Date; b: Date }[] = [];
    for (let k = 0; k <= 1; k++) for (const h of [0, 1]) {
      const d = new Date(now.getFullYear(), now.getMonth() + k + 1, 1), y = d.getFullYear(), m = d.getMonth();
      const [a, b] = win(y, m, h, w), ds = range(y, m, h);
      out.push({ label: `${y}年${m + 1}月${h ? "後半" : "前半"}（${ds[0].getDate()}〜${ds[ds.length - 1].getDate()}日）`, a, b });
    }
    return out;
  };
  /** 「前月／当月」と日の入力（関数で呼ぶ。部品にすると、入力のたびに作り直されて入力欄から外れるため） */
  const edge = (h: "h0" | "h1", k: "a" | "b", label: string) => {
    const e = w![h][k];
    return (
      <label className="swd-edge">{label}
        <span className="swd-in">
          <select value={e.m} onChange={(ev) => setEdge(h, k, { m: Number(ev.target.value) as -1 | 0 })} aria-label={`${label}の月`}><option value={-1}>前月</option><option value={0}>当月</option></select>
          <input type="number" min={1} max={31} value={e.d} onChange={(ev) => setEdge(h, k, { d: Number(ev.target.value) })} aria-label={`${label}の日`} />日
        </span>
        {errs[h + k] && <span className="ferr">{errs[h + k]}</span>}
      </label>
    );
  };
  return (
    <div className="emp-back" onClick={() => !busy && onClose()}>
      <div className="emp-modal swd" role="dialog" aria-modal="true" aria-label="シフト提出期間の設定" onClick={(e) => e.stopPropagation()}>
        <h2>シフト提出期間の設定</h2>
        <p className="sub">全店舗共通です。シフト希望の受付の始まりと提出期限を、前半（1〜15日）・後半（16日〜末日）ごとに決めます。「前月」「当月」はシフトの月から見た月です（例：1月前半のシフトで「前月23日」は12月23日）。提出期限の日の23時59分まで受け付け、過ぎるとスタッフの提出画面から出せなくなります。</p>
        {loadErr ? <p className="warn">{loadErr}</p> : !w ? <p className="sub">読み込んでいます…</p> : <>
          {(["h0", "h1"] as const).map((h) => (
            <fieldset key={h} className="swd-set">
              <legend>{h === "h0" ? "前半（1日〜15日）のシフト" : "後半（16日〜末日）のシフト"}</legend>
              <div className="swd-row">{edge(h, "a", "受付の始まり")}<span className="swd-to">〜</span>{edge(h, "b", "提出期限")}</div>
              {errs[h] && <p className="warn">{errs[h]}</p>}
            </fieldset>
          ))}
          {errs.order && <p className="warn">{errs.order}</p>}
          {errs.save && <p className="warn">{errs.save}</p>}
          <div className="swd-prev"><b>この設定での受付期間</b>
            <ul>{preview()!.map((p) => <li key={p.label}><span>{p.label}</span>{md(p.a)} 〜 <b>{md(p.b)}</b> まで</li>)}</ul>
          </div>
          <Note>初めの設定は、前半＝{edgeLabel(DEFAULT_WIN.h0.a)}〜{edgeLabel(DEFAULT_WIN.h0.b)}、後半＝{edgeLabel(DEFAULT_WIN.h1.a)}〜{edgeLabel(DEFAULT_WIN.h1.b)} です。日がその月にないとき（2月30日など）は月末になります。変更は操作ログに残ります。</Note>
        </>}
        <div className="tools">
          <button onClick={onClose} disabled={busy}>キャンセル</button>
          <button onClick={() => void save(true)} disabled={busy || !w}>初めの設定に戻す</button>
          <button className="primary" onClick={() => void save()} disabled={busy || !w}>{busy ? "保存中…" : "保存"}</button>
        </div>
      </div>
    </div>
  );
}
