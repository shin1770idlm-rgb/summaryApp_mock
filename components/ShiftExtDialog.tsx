"use client";
import { useEffect, useMemo, useState } from "react";
import { WD, type Period, type ShiftWin, baseWin, dayDiff, dayEnd, extMax, extState, extTotal, jstNow, periodLabel, pkey, range, shiftPeriod, win } from "@/lib/shift";
import Icon from "./Icon";

const ERR: Record<string, string> = {
  conflict: "ほかの人が先に提出期限を変えました。いまの内容を読み込み直したので、もう一度確かめてください。",
  too_long: "延ばせる日数を超えています（延長後の期限は、シフト期間の最終日までです）。",
  ended: "このシフト期間はもう終わっているため、延長できません。",
  bad_period: "表示中の期間が、いまの提出期間の設定と合いません。ページを読み込み直してください。",
  forbidden: "提出期限の延長は、店長と本部だけができます。",
  already_closed: "この延長はすでに締め切られています。",
  not_extended: "この期間は延長されていません。",
  before_base: "元の提出期限より前は、延長分だけを締め切ることはできません（延長を取り消すと、元の期限に戻ります）。",
  not_open: "延長した期限を過ぎているため、締め切る必要はありません。",
  unauthorized: "ログインの有効期限が切れました。ページを読み込み直して、ログインし直してください。",
};
const QUICK = [1, 2, 3, 5, 7];

/** 確認で表示する注意（重要度の高いもの） */
type Warn = { t: string; d: string };

/**
 * シフト希望の提出期間の延長（店長・本部）。
 * 1. 何日延ばすかを決める → 2. 重要な確認（すでに延長している・期限が過ぎている・シフト期間に入る・次の期間の受付と重なる、などを知らせる）→ 延長
 */
export default function ShiftExtDialog({ storeId, p, cfg, unsub, initial = "set", onClose, onDone }: {
  storeId: string; p: Period; cfg: ShiftWin; unsub?: number; initial?: "set" | "close"; onClose: () => void; onDone: (w: ShiftWin, msg: string) => void;
}) {
  const [add, setAdd] = useState<number | "">(1);
  const [step, setStep] = useState<"set" | "confirm" | "undo" | "close">(initial);
  const [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) { if (step === "set" || step === initial) onClose(); else setStep("set"); } }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [busy, step, onClose]);

  const now = jstNow();
  const label = periodLabel(p, cfg), ds = range(p.y, p.m, p.h, cfg), first = ds[0], last = ds[ds.length - 1];
  const wa = baseWin(p.y, p.m, p.h, cfg)[0], { b0, cur, closed, end, inExt } = extState(p, cfg, now), curB = win(p.y, p.m, p.h, cfg)[1];
  const used = closed ? Math.max(0, dayDiff(b0, closed)) : cur; // 延ばし直すときに数え始める日数（締め切った後は、締め切った日から）
  const max = extMax(p, cfg), room = Math.max(0, max - used), ended = now > dayEnd(last);
  const n = typeof add === "number" ? add : 0, total = extTotal(p, cfg, n), newB = dayEnd(b0, total);
  const hm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const np = shiftPeriod(p, 1, cfg), [na] = win(np.y, np.m, np.h, cfg), nLabel = periodLabel(np, cfg);
  const f = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`;
  const inErr = ended ? ERR.ended : !room ? `これ以上は延ばせません（延長後の期限は、シフト期間の最終日 ${f(last)} までです）。` : !n ? "延ばす日数を入れてください。" : n > room ? `延ばせるのは、あと${room}日までです（延長後の期限は、シフト期間の最終日 ${f(last)} までです）。` : "";

  /** 延長するときの注意 */
  const warns = useMemo<Warn[]>(() => {
    const w: Warn[] = [];
    if (closed) w.push({ t: "途中で締め切った延長を、もう一度開きます", d: `この期間の延長は ${f(closed)} ${hm(closed)} に締め切っています。延ばすと受付を再開し、元の期限 ${f(b0)} から合計${total}日の延長になります。締め切った後に作ったシフト表と、新しく出される希望が食い違うことがあります。` });
    else if (cur) w.push({ t: "延長した期間を、さらに延長します", d: `この期間はすでに${cur}日延長されています（いまの期限 ${f(curB)}）。さらに${n}日延ばすと、元の期限 ${f(b0)} から合計${total}日の延長になります。` });
    if (!closed && now > curB) w.push({ t: "提出期限はもう過ぎています", d: `期限（${f(curB)}）を過ぎて締め切った受付を、もう一度開きます。締め切った後に作ったシフト表と、新しく出される希望が食い違うことがあります。` });
    if (newB >= first) w.push({ t: "延長期間がシフト期間に入ります", d: `延長後の期限 ${f(newB)} は、シフト期間の開始日 ${f(first)} を過ぎています。シフトが始まった後も希望を出せるようになり、すでに過ぎた日の希望も出せてしまいます。` });
    if (na <= newB) w.push({ t: "次の期間の受付と重なります", d: `次の期間（${nLabel}）の受付は ${f(na)} から始まります。重なる間、スタッフの提出画面では2つの期間から選んで提出することになります。` });
    return w;
  }, [cur, n, total, +curB, +b0, +newB, +first, +na, closed && +closed]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 延長を取り消すときの注意 */
  const undoWarns: Warn[] = [];
  if (now > b0 && !closed) undoWarns.push({ t: "取り消すと、すぐに受付が終わります", d: `元の期限 ${f(b0)} はもう過ぎているため、取り消した時点でスタッフはシフト希望を出せなくなります。` });
  /** 延長の途中で締め切るときの注意（いつも確認する） */
  const closeWarns: Warn[] = [
    { t: "押した時点で受付が終わります", d: `延長後の期限 ${f(end)} 23:59 を待たずに、いま（${f(now)} ${hm(now)}）締め切ります。スタッフはこの後シフト希望を出せず、提出画面で入力中の内容も送れなくなります。` },
    ...(unsub ? [{ t: `未提出のスタッフが${unsub}人います`, d: "締め切ると、まだ出していないスタッフは提出できなくなります。必要なら、先に声をかけてください。" }] : []),
    { t: "締め切った後に再開すると、また確認が必要です", d: "締め切った後に受付を再開するときは、「延長する」でもう一度延ばしてください（締め切った日から数えます）。" },
  ];

  const send = async (body: object) => {
    setBusy(true); setErr("");
    try {
      const k = pkey(p.y, p.m, p.h, cfg);
      const r = await fetch(`/api/stores/${encodeURIComponent(storeId)}/shiftext`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ key: k, base: cur, baseC: cfg.xc?.[k] ?? "", ...body }) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; win?: ShiftWin; error?: string; cur?: number; curC?: string };
      if (r.ok && j.win) return j.win;
      if (j.error === "conflict" && typeof j.cur === "number") {
        const x = { ...(cfg.x || {}) }, xc = { ...(cfg.xc || {}) };
        if (j.cur) x[k] = j.cur; else delete x[k];
        if (j.curC) xc[k] = j.curC; else delete xc[k];
        onDone({ ...cfg, x, xc }, "");
      }
      setErr(ERR[j.error ?? ""] ?? "保存できませんでした。通信を確かめて、もう一度お試しください。");
      setStep("set"); setOk(false);
      return null;
    } catch { setErr("保存できませんでした。通信を確かめて、もう一度お試しください。"); return null; }
    finally { setBusy(false); }
  };
  const doExtend = async () => {
    if (inErr || busy || (warns.length && !ok)) return;
    const w = await send({ add: n });
    if (w) { onDone(w, `${label}のシフト提出期限を ${f(newB)} まで延長しました（延長 合計${total}日）`); onClose(); }
  };
  const doUndo = async () => {
    if (busy || (undoWarns.length && !ok)) return;
    const w = await send({ reset: true });
    if (w) { onDone(w, `${label}のシフト提出期限の延長を取り消しました（期限 ${f(b0)}）`); onClose(); }
  };
  const doClose = async () => {
    if (busy || !ok || !inExt) return;
    const w = await send({ close: true });
    if (w) { onDone(w, `${label}のシフト提出を締め切りました（延長を ${f(now)} ${hm(now)} で終了）`); onClose(); }
  };
  const back = () => { if (busy) return; if (step === initial) { onClose(); return; } setStep("set"); setOk(false); };

  return (
    <div className="emp-back" onClick={() => !busy && (step === "set" ? onClose() : back())}>
      <div className={"emp-modal sxd" + (step !== "set" ? " sxd-c" : "")} role={step === "set" ? "dialog" : "alertdialog"} aria-modal="true" aria-labelledby="sxd-h" aria-describedby={step !== "set" ? "sxd-d" : undefined} onClick={(e) => e.stopPropagation()}>
        {step === "set" ? <>
          <h2 id="sxd-h"><Icon name="extend" size={22} />シフト提出期間の延長</h2>
          <p className="sub">{label}のシフト希望の提出期限を延ばします。延ばした日の23:59まで、スタッフが提出画面から希望を出せます。</p>
          <dl className="sxd-now">
            <dt>受付の始まり</dt><dd>{f(wa)}</dd>
            <dt>元の提出期限</dt><dd>{f(b0)} 23:59</dd>
            <dt>いまの提出期限</dt><dd>{closed ? <><b>{f(closed)} {hm(closed)}</b><span className="sxd-tag ng">延長を途中で締め切り済み</span></>
              : cur ? <><b>{f(curB)} 23:59</b><span className="sxd-tag">{inExt ? "延長中" : "延長"} +{cur}日</span></> : <>{f(curB)} 23:59</>}{!closed && now > curB && <span className="sxd-tag ng">締め切り済み</span>}</dd>
          </dl>
          <div className="sxd-row">
            <label className="sxd-f">延ばす日数
              <span className="sxd-in"><input type="number" inputMode="numeric" min="1" max={room || 1} value={add} disabled={busy || !room || ended} aria-label="延ばす日数"
                onChange={(e) => setAdd(e.target.value === "" ? "" : Math.max(1, Math.floor(+e.target.value) || 1))} />日</span>
            </label>
            <div className="sxd-q" role="group" aria-label="よく使う日数">
              {QUICK.map((q) => <button key={q} type="button" className={add === q ? "on" : ""} disabled={busy || q > room || ended} onClick={() => setAdd(q)}>+{q}日</button>)}
            </div>
          </div>
          {cur > 0 && !closed && !ended && <div className={"sxd-close" + (inExt ? "" : " off")}>
            <div><b>延長を途中で終わらせる</b><span>{inExt ? `いま延長した分の受付中です（${f(end)} 23:59 まで）。押した時点で締め切り、スタッフは提出できなくなります。` : now <= b0 ? `元の期限 ${f(b0)} までは、延長分だけを締め切ることはできません（元の期限に戻すときは「延長を取り消す」）。` : "延長した期限を過ぎているため、すでに締め切られています。"}</span></div>
            <button type="button" className="xa-go" disabled={busy || !inExt} onClick={() => { setErr(""); setOk(false); setStep("close"); }}>締め切る</button>
          </div>}
          {err && <p className="warn" role="alert">{err}</p>}
          {inErr ? <p className="warn">{inErr}</p>
            : <p className="sxd-sum">{closed ? "受付を再開し、" : ""}提出期限を <s>{f(curB)}</s> → <b>{f(newB)} 23:59</b> に延ばします{cur ? `（元の期限から合計${total}日）` : ""}。{warns.length > 0 && <span className="sxd-hint"><Icon name="alert" size={15} />確認が必要な点が{warns.length}つあります</span>}</p>}
          <div className="tools">
            {cur > 0 && !ended && !closed && <button type="button" className="sxd-undo" disabled={busy} onClick={() => { setErr(""); setOk(false); setStep("undo"); }}>延長を取り消す</button>}
            <span className="sxd-sp" />
            <button type="button" disabled={busy} onClick={onClose}>キャンセル</button>
            <button type="button" className="primary" disabled={!!inErr || busy} onClick={() => { setErr(""); setOk(false); setStep("confirm"); }}><Icon name="extend" size={17} />延長する</button>
          </div>
        </> : (() => {
          const ws = step === "confirm" ? warns : step === "close" ? closeWarns : undoWarns;
          const title = step === "confirm" ? "本当に提出期限を延長しますか？" : step === "close" ? "本当にシフト提出を締め切りますか？" : "本当に延長を取り消しますか？";
          return <>
            <div className="xa-head">
              <span className="xa-icon"><Icon name="alert" size={28} /></span>
              <div><span className="xa-badge">重要</span><h2 id="sxd-h">{title}</h2></div>
            </div>
            <div id="sxd-d" className="xa-main">
              <div className="xa-period">{label}</div>
              {step === "confirm"
                ? <div className="xa-dates"><span><small>いまの期限</small>{closed ? `${f(closed)} ${hm(closed)}（締め切り済み）` : f(curB)}</span><Icon name="arrow" size={20} /><span className="to"><small>延長後の期限</small>{f(newB)} 23:59</span></div>
                : step === "close"
                ? <div className="xa-dates"><span><small>延長後の期限</small><s>{f(end)} 23:59</s></span><Icon name="arrow" size={20} /><span className="to"><small>締め切り</small>いますぐ（{f(now)} {hm(now)}）</span></div>
                : <div className="xa-dates"><span><small>いまの期限</small>{f(curB)}</span><Icon name="arrow" size={20} /><span className="to"><small>取り消し後の期限</small>{f(b0)} 23:59</span></div>}
              <p className="xa-lead">{step === "confirm" ? `スタッフ全員の提出期限が${closed ? "延び、受付を再開します" : `${n}日延びます`}。` : step === "close" ? "延長した分の受付を、延長後の期限を待たずに終わらせます（延長中のときだけできます）。" : "スタッフ全員の提出期限が、元の期限に戻ります。"}この操作はスタッフの提出画面にすぐ反映され、操作の記録に残ります。</p>
            </div>
            {ws.length > 0 && <ul className="xa-list" aria-label="注意">
              {ws.map((w, i) => <li key={i}><Icon name="alert" size={18} /><div><b>{w.t}</b><span>{w.d}</span></div></li>)}
            </ul>}
            {ws.length > 0 && <label className="xa-ack"><input type="checkbox" checked={ok} disabled={busy} onChange={(e) => setOk(e.target.checked)} />上の{ws.length}つの注意を確認しました</label>}
            {err && <p className="warn" role="alert">{err}</p>}
            <div className="tools">
              <button type="button" disabled={busy} onClick={back} autoFocus>{step === initial ? "やめる" : "戻る"}</button>
              <button type="button" className="xa-go" disabled={busy || (ws.length > 0 && !ok) || (step === "close" && !inExt)} onClick={step === "confirm" ? doExtend : step === "close" ? doClose : doUndo}>
                {busy ? "保存しています…" : step === "confirm" ? (closed ? `受付を再開して${n}日延長する` : `${n}日延長する`) : step === "close" ? "いますぐ締め切る" : "延長を取り消す"}
              </button>
            </div>
          </>;
        })()}
      </div>
    </div>
  );
}
