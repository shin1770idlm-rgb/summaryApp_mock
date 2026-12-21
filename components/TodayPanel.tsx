"use client";
import { useEffect, useState } from "react";
import { Calc, State, targetsOf, yen } from "@/lib/logic";

/** 達成率のリング（100%で一周。超えたら緑） */
function Ring({ v, label, sub }: { v: number; label: string; sub: string }) {
  const ok = Number.isFinite(v), p = ok ? Math.max(0, v) : 0, done = p >= 1;
  const R = 26, L = 2 * Math.PI * R, off = L * (1 - Math.min(p, 1));
  return (
    <div className={"tp-ring" + (done ? " done" : "")}>
      <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <circle cx="32" cy="32" r={R} className="tp-rbg" />
        <circle cx="32" cy="32" r={R} className="tp-rfg" strokeDasharray={L} strokeDashoffset={off} transform="rotate(-90 32 32)" />
      </svg>
      <div className="tp-rv">{ok ? `${Math.round(p * 100)}%` : "–"}</div>
      <div className="tp-rl"><b>{label}</b><small>{sub}</small></div>
    </div>
  );
}

/**
 * 日計表の上の「今日」のまとめ：今日の入力の進み具合（全部入ると ✓）、今日と今月の売上目標の達成率（リング）、今月の入力済み日数。
 * 今日の売上目標を達成したら、リングが緑になり「目標達成」を一度だけ出す。表示中の月が今月でないときは、その月の入力済み日数と達成率だけ
 */
export default function TodayPanel({ S, c, onJump }: { S: State; c: Calc; onJump?: (day: number) => void }) {
  const n = new Date(), ym = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`;
  const isNow = ym === S.month, d = isNow ? n.getDate() : 0;
  const r = d ? c.rows.find((x) => x.d === d) : undefined;
  const dayMode = S.salesInput === "day";
  const KEYS = dayMode ? [["c1", "来客"], ["g1", "現計"], ["x1", "信計"], ["ct", "消費税額"]] : [["c1", "来客（前半）"], ["c2", "来客（後半）"], ["g1", "現計（前半）"], ["g2", "現計（後半）"], ["x1", "信計（前半）"], ["x2", "信計（後半）"], ["ct", "消費税額"]];
  const filled = (k: string) => !!r && r.a[k] !== undefined && r.a[k] !== "";
  const done = r ? KEYS.filter(([k]) => filled(k)).length : 0;
  const left = r ? KEYS.filter(([k]) => !filled(k)).map(([, l]) => l) : [];
  const closed = !!r?.cl;
  // 今月の入力済み日数（売上か来客が入っている日）。今月は今日まで、過去の月は月末まで
  const upto = isNow ? d : c.rows.length;
  const inDays = c.rows.filter((x) => x.d <= upto && !x.cl && ((+x.a.g1 || 0) + (+x.a.x1 || 0) + (+x.a.c1 || 0) + (+x.a.ex || 0) > 0)).length;
  const open = c.rows.filter((x) => x.d <= upto && !x.cl).length;
  const tg = targetsOf(S);
  const dayAch = r && r.tS > 0 ? r.as / r.tS : NaN;
  const monAch = tg.salesT > 0 ? c.t.as / tg.salesT : NaN;
  // 今日の目標達成の知らせ（この端末で、その日に一度だけ）
  const [cheer, setCheer] = useState(false);
  useEffect(() => {
    if (!(dayAch >= 1) || !d) return;
    const k = `nikkei:cheer:${S.store}:${S.month}-${d}`;
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); } catch { /* 出すだけ */ }
    setCheer(true);
    const t = setTimeout(() => setCheer(false), 4000);
    return () => clearTimeout(t);
  }, [dayAch >= 1, d, S.month, S.store]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="tdy-panel">
      {isNow && (
        <div className={"tp-today" + (closed ? " closed" : done === KEYS.length ? " full" : "")}>
          <div className="tp-h">
            <b>今日（{+S.month.slice(5)}/{d}）の入力</b>
            {closed ? <span className="tp-badge">店休日</span> : done === KEYS.length ? <span className="tp-badge ok">✓ 入力完了</span> : <span className="tp-cnt">{done} / {KEYS.length}</span>}
          </div>
          {!closed && <div className="tp-bar" role="progressbar" aria-valuemin={0} aria-valuemax={KEYS.length} aria-valuenow={done} aria-label="今日の入力の進み具合"><i style={{ width: `${(done / KEYS.length) * 100}%` }} /></div>}
          {!closed && left.length > 0 && <div className="tp-left">あと：{left.join("・")}</div>}
          {onJump && <button type="button" className="ghost tp-jump" onClick={() => onJump(d)}>今日の列へ ↓</button>}
        </div>
      )}
      <div className="tp-rings">
        {isNow && <Ring v={dayAch} label="今日の売上目標" sub={r && r.tS > 0 ? `${yen(r.as)} / ${yen(r.tS)}円` : closed ? "店休日" : "目標なし"} />}
        <Ring v={monAch} label={`${+S.month.slice(5)}月の売上目標`} sub={tg.salesT > 0 ? `${yen(c.t.as)} / ${yen(tg.salesT)}円` : "目標なし"} />
        <div className="tp-days"><b>{inDays}<small> / {open}日</small></b><span>{isNow ? "今月の入力済み日数" : "入力済み日数"}</span><div className="tp-dots" aria-hidden="true">{c.rows.filter((x) => x.d <= upto).map((x) => <i key={x.d} className={x.cl ? "cl" : (+x.a.g1 || 0) + (+x.a.x1 || 0) + (+x.a.c1 || 0) + (+x.a.ex || 0) > 0 ? "on" : ""} />)}</div></div>
      </div>
      {cheer && <div className="tp-cheer" role="status">🎉 今日の売上目標を達成しました！</div>}
    </section>
  );
}
