"use client";
import { useMemo, useState } from "react";
import { DOW, State, calc, ensureMonth, pct, yen } from "@/lib/logic";
import { notify } from "@/lib/notify";
import { applyShifts, daysIn, fmtH, members, parseShift, parseShiftInput, punchNow, shiftPlan, showShift } from "@/lib/ops";
import { useStore } from "@/lib/useStore";
import { AlertBar } from "./NumInput";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";

const BADGE: Record<string, string> = {
  loading: "読み込み中…", saving: "保存中…", saved: "共有データに保存済み", error: "保存できませんでした（再試行します）",
  locked: "ログインが必要です", local: "この端末だけに保存",
};
const wk = (w: number) => (w === 0 ? "sun" : w === 6 ? "sat" : "");

export default function ShiftPage({ id }: { id: string }) {
  return <StoreShell id={id} title="シフト・勤怠">{({ name, role }) => <Shift id={id} name={name} role={role} />}</StoreShell>;
}

/** シフトの1マス。入力中は文字のまま持ち、離れたときに読み取って保存する */
function ShiftCell({ value, onSave, readOnly }: { value?: string; onSave: (v: string) => void; readOnly: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = parseShiftInput(draft);
    if (v === null) notify("シフトは「15-24」「17:30-1:00」のように、開始と終了を - でつないで入力してください。");
    else onSave(v);
    setDraft(null);
  };
  return (
    <input type="text" className="shift-in" readOnly={readOnly} placeholder={readOnly ? "" : "-"}
      value={draft ?? showShift(value)} onChange={(e) => setDraft(e.target.value)}
      onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setDraft(null); }} />
  );
}

function Shift({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S, update, status } = useStore(id, role);
  const c = useMemo(() => calc(S), [S]);
  const plan = useMemo(() => shiftPlan(S, c), [S, c]);
  const full = canManage(role);
  const M = members(S);
  const [y, mo] = S.month.split("-").map(Number);
  const n = daysIn(S.month);
  const days = Array.from({ length: n }, (_, i) => i + 1);
  const m = S.data[S.month];
  const [who, setWho] = useState("");

  /* ----- 打刻 ----- */
  const today = punchNow();
  const tm = S.data[today.month];
  const todayRow = (key: string) => {
    const a = tm?.days[today.day] ?? {};
    return { st: +a[key + "st"] || 0, en: +a[key + "en"] || 0, plan: tm?.shifts?.[today.day]?.[key] };
  };
  function punch(kind: "in" | "out") {
    if (!who) { notify("名前を選んでください。"); return; }
    const p = punchNow();
    const cur = todayRow(who);
    if (kind === "in" && cur.st) { notify(`すでに ${fmtH(cur.st)} に出勤しています。直すときは日計表で修正してください。`); return; }
    if (kind === "out" && !cur.st) { notify("先に出勤を打刻してください。"); return; }
    if (kind === "out" && p.h <= cur.st) { notify("退勤の時刻が、出勤より前になっています。"); return; }
    update((d: State) => {
      ensureMonth(d, p.month);
      const a = (d.data[p.month].days[p.day] ??= {});
      a[who + (kind === "in" ? "st" : "en")] = p.h;
    });
    const nm = M.find((x) => x.key === who)?.n ?? "";
    notify(`${nm}さん　${kind === "in" ? "出勤" : "退勤"} ${fmtH(p.h)} を記録しました。`);
  }

  /* ----- シフト表 ----- */
  const setShift = (d: number, key: string, v: string) =>
    update((s) => {
      const row = (s.data[s.month].shifts![d] ??= {});
      if (v) row[key] = v; else delete row[key];
      if (!Object.keys(row).length) delete s.data[s.month].shifts![d];
    });
  function reflect(all: boolean) {
    const now = new Date();
    const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const upto = all ? n : S.month < cur ? n : S.month > cur ? 0 : now.getDate();
    let k = 0;
    update((s) => { k = applyShifts(s.data[s.month], days.filter((d) => d <= upto && !s.data[s.month].closed[d])); });
    notify(k ? `${k}件のシフトを、日計表の勤務時間に反映しました（入力済みの人はそのままです）。` : "反映するシフトはありませんでした（すでに入力済みか、シフトがありません）。");
  }
  /** 前の週（7日前）のシフトを、選んだ週にコピーする */
  function copyWeek(start: number) {
    let k = 0;
    update((s) => {
      const sh = s.data[s.month].shifts!;
      for (let d = start; d < start + 7 && d <= n; d++) {
        const src = d - 7 >= 1 ? sh[d - 7] : undefined;
        if (!src || sh[d] && Object.keys(sh[d]).length) continue; // 入力済みの日は上書きしない
        sh[d] = { ...src }; k++;
      }
    });
    notify(k ? `${k}日分を、前の週からコピーしました（入力済みの日はそのままです）。` : "コピーできる日はありませんでした（前の週が空か、入力済みです）。");
  }
  const weekStarts = days.filter((d) => d > 7 && (d - 8) % 7 === 0);

  if (status === "loading" || status === "locked") {
    return (
      <main>
        <h1>{name} シフト・勤怠</h1>
        <p className="sub">{status === "locked" ? "ログインの有効期限が切れたか、ログインしていません。" : "読み込み中…"}</p>
        {status === "locked" && <p><a className="btnlink" href={`/stores/${id}`}>店舗ページでログインする</a></p>}
      </main>
    );
  }

  return (
    <main className="wide">
      <AlertBar />
      <StoreNav id={id} role={role} current="shift" />
      <div className="top">
        <h1>{name} シフト・勤怠　{y}年{mo}月</h1>
        <div className="topbtns">
          <span className={"sync sync-" + status}>{BADGE[status]}</span>
          <label className="topmonth">対象月
            <input type="month" value={S.month} onChange={(e) => e.target.value && update((d) => { d.month = e.target.value; })} />
          </label>
        </div>
      </div>

      <section>
        <h2>打刻（{+today.month.split("-")[1]}月{today.day}日の営業）</h2>
        {M.length === 0 ? <p className="sub">社員・アルバイトが登録されていません。日計表の「社員勤怠」「アルバイト勤怠」の＋から追加してください。</p> : <>
          <div className="punch">
            <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="名前">
              <option value="">名前を選ぶ</option>
              {M.map((p) => <option key={p.key} value={p.key}>{p.n}（{p.kind === "st" ? "社員" : "アルバイト"}）</option>)}
            </select>
            <button className="primary" onClick={() => punch("in")}>出勤</button>
            <button onClick={() => punch("out")}>退勤</button>
          </div>
          <div className="wrap">
            <table className="ptable">
              <thead><tr><th>名前</th><th>シフト</th><th>出勤</th><th>退勤</th></tr></thead>
              <tbody>{M.map((p) => { const r = todayRow(p.key); return (
                <tr key={p.key}><td>{p.n}</td><td>{showShift(r.plan) || "–"}</td><td>{r.st ? fmtH(r.st) : "–"}</td><td>{r.en ? fmtH(r.en) : "–"}</td></tr>
              ); })}</tbody>
            </table>
          </div>
          <p className="note">朝6時までの打刻は、前の日の営業として記録します。時刻は15分単位に丸めます。記録は日計表の勤務時間（開始・終了）に入ります。</p>
        </>}
      </section>

      {full && (
        <section>
          <h2>予定人件費</h2>
          <div className="sum">
            <div className="sc"><div className="sl">予定人件費</div><div className="sv">{yen(plan.laborPlan)}円</div>
              <div className="ss">社員の月給合計 {yen(c.totSal)}円 ＋ アルバイトの予定 {yen(plan.partPlan)}円</div></div>
            <div className="sc"><div className="sl">予定人件費率（月間売上目標に対して）</div>
              <div className={"sv " + (Number.isFinite(plan.laborPlanRate) ? (plan.laborPlanRate * 100 <= S.laborT ? "ok" : "ng") : "")}>{pct(plan.laborPlanRate)}</div>
              <div className="ss">目標 {S.laborT}%（売上目標 {yen(S.salesT)}円）</div></div>
            <div className="sc"><div className="sl">実績の人件費（日計表）</div><div className="sv">{yen(c.t.staff + c.t.ab)}円</div>
              <div className="ss">人件費率 {pct(c.t.as ? (c.t.staff + c.t.ab) / c.t.as : NaN)}</div></div>
          </div>
        </section>
      )}

      <section>
        <h2>シフト表</h2>
        {full && <div className="tools">
          <button onClick={() => reflect(false)}>今日までのシフトを日計表に反映</button>
          <button onClick={() => reflect(true)}>月末までのシフトを日計表に反映</button>
          {weekStarts.map((d) => <button key={d} onClick={() => copyWeek(d)}>{d}日〜を前の週からコピー</button>)}
        </div>}
        <p className="note">{full ? "「15-24」「17:30-1:00」のように入力します（空にすると消えます）。反映は、まだ勤務時間が入っていない人だけに行います。" : "シフトの作成は店長が行います。"}</p>
        <div className="wrap">
          <table className="stable">
            <thead>
              <tr><th>名前</th>{days.map((d) => { const w = new Date(y, mo - 1, d).getDay(); return <th key={d} className={wk(w) + (m?.closed[d] ? " closed" : "")}>{d}<br />{DOW[w]}</th>; })}<th>予定</th><th>実績</th></tr>
            </thead>
            <tbody>
              {M.map((p) => { const q = plan.per[p.key]; return (
                <tr key={p.key}>
                  <td>{p.n}<div className="pk">{p.kind === "st" ? "社員" : "アルバイト"}</div></td>
                  {days.map((d) => <td key={d} className={m?.closed[d] ? "closed" : ""}><ShiftCell readOnly={!full} value={m?.shifts?.[d]?.[p.key]} onSave={(v) => setShift(d, p.key, v)} /></td>)}
                  <td className="tot">{q.days}日<br />{q.h.toFixed(1)}h{full && p.kind === "pt" && <div className="pk">{yen(q.pay)}円</div>}</td>
                  <td className="tot">{q.actDays}日<br />{q.actH.toFixed(1)}h<div className={"pk " + (q.actH > q.h ? "ng" : "")}>{q.h || q.actH ? `差 ${(q.actH - q.h).toFixed(1)}h` : ""}</div></td>
                </tr>
              ); })}
              <tr className="foot"><td>出勤人数</td>{plan.byDay.map((x) => <td key={x.d}>{x.heads || ""}</td>)}<td colSpan={2}></td></tr>
              <tr className="foot"><td>予定時間</td>{plan.byDay.map((x) => <td key={x.d}>{x.h ? x.h.toFixed(1) : ""}</td>)}<td colSpan={2} className="tot">{plan.byDay.reduce((q, x) => q + x.h, 0).toFixed(1)}h</td></tr>
              {full && <tr className="foot"><td>アルバイト予定給与</td>{plan.byDay.map((x) => <td key={x.d}>{x.pay ? yen(x.pay) : ""}</td>)}<td colSpan={2} className="tot">{yen(plan.partPlan)}円</td></tr>}
              {full && <tr className="foot"><td>売上目標（日割り）</td>{plan.byDay.map((x) => <td key={x.d}>{x.tS ? yen(x.tS / 1000) + "千" : ""}</td>)}<td colSpan={2}></td></tr>}
            </tbody>
          </table>
        </div>
        {M.some((p) => days.some((d) => parseShift(m?.shifts?.[d]?.[p.key]))) ? null : <p className="sub">まだシフトがありません。</p>}
      </section>
    </main>
  );
}
