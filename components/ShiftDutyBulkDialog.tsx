"use client";
import { useState } from "react";
import { WD, hrs, isHoliday } from "@/lib/shift";

/** 「ポジションなし（未選択に戻す）」を選んだときの値 */
export const DUTY_NONE = "__none";

/** スタッフ（シフト表の行）。key はシフトのデータのキー */
type Mem = { key: string; n: string };
type Shifts = Record<number, Record<string, string>> | undefined;
type Duty = Record<number, Record<string, string>> | undefined;

/**
 * ポジションの一括設定で、変わるシフトの数を数える（画面の「○件に設定します」と、設定後の知らせに使う）。
 * 勤務時間が入っているシフト（休み・空は除く）だけが対象。over=false なら、ポジションが未選択のシフトだけ
 */
export function dutyChanges(shifts: Shifts, duty: Duty, plan: Record<string, string>, days: number[], over: boolean) {
  const out: { day: number; key: string; to: string }[] = [];
  Object.entries(plan).forEach(([key, pos]) => {
    if (!pos) return;
    days.forEach((day) => {
      const v = shifts?.[day]?.[key];
      if (!v || hrs(v) <= 0) return;
      const cur = duty?.[day]?.[key] || "";
      if (cur && !over) return;
      const to = pos === DUTY_NONE ? "" : pos;
      if (cur === to) return;
      out.push({ day, key, to });
    });
  });
  return out;
}

/**
 * ポジションの一括設定：表示中の期間で、入力されたシフトのポジションを、スタッフごとにまとめて設定する。
 * 対象の日を選び、スタッフごとにポジションを選ぶ（「変えない」の人はそのまま）。上の欄で全員（または選択中の人）に同じポジションを入れられる
 */
export default function ShiftDutyBulkDialog({ ds, members, picked, shifts, duty, duties, period, onApply, onClose }: {
  ds: Date[]; members: Mem[]; picked: string[]; shifts: Shifts; duty: Duty;
  duties: { name: string }[]; period: string;
  onApply: (plan: Record<string, string>, days: number[], over: boolean) => void; onClose: () => void;
}) {
  const [days, setDays] = useState<number[]>(ds.map((d) => d.getDate()));
  const [plan, setPlan] = useState<Record<string, string>>({});
  const [over, setOver] = useState(false);
  const [all, setAll] = useState(duties[0]?.name ?? "");
  const has = (d: number) => days.includes(d);
  const toggle = (d: number) => setDays(has(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b));
  const pick = (f: (d: Date) => boolean) => setDays(ds.filter(f).map((d) => d.getDate()));
  /** その人の、選んだ日のシフトの数と、ポジション未選択の数 */
  const cnt = (k: string) => {
    let n = 0, un = 0;
    days.forEach((day) => { const v = shifts?.[day]?.[k]; if (v && hrs(v) > 0) { n++; if (!duty?.[day]?.[k]) un++; } });
    return { n, un };
  };
  const targets = picked.length ? members.filter((m) => picked.includes(m.key)) : members;
  const fillAll = () => setPlan((p) => { const q = { ...p }; targets.forEach((m) => { if (cnt(m.key).n) q[m.key] = all; }); return q; });
  const ch = dutyChanges(shifts, duty, plan, days, over);
  const people = new Set(ch.map((c) => c.key)).size;
  const chosen = Object.values(plan).filter(Boolean).length;

  return (
    <div className="back" onClick={onClose}>
      <div className="modal bulk dbk" role="dialog" aria-modal="true" aria-labelledby="dbk-h" onClick={(e) => e.stopPropagation()}>
        <b id="dbk-h">ポジションの一括設定</b>
        <div className="sub">{period}　入力されたシフト（勤務時間があるマス）のポジションを、スタッフごとにまとめて設定します。</div>

        {!duties.length ? <p className="warn">ポジションがまだありません。先に下の「ポジションの設定」でポジションを追加してください。</p> : <>
          <h3 className="dbk-h3">1. 対象の日</h3>
          <div className="bk-quick">
            <button onClick={() => pick(() => true)}>全日</button>
            <button onClick={() => pick((d) => d.getDay() >= 1 && d.getDay() <= 5 && !isHoliday(d))}>平日</button>
            <button onClick={() => pick((d) => d.getDay() === 0 || d.getDay() === 6 || isHoliday(d))}>土日祝</button>
            <button onClick={() => setDays([])}>選択を解除</button>
          </div>
          <div className="bk-days dbk-days">{ds.map((d) => { const n = d.getDate(), w = d.getDay(); return (
            <label key={n} className={"bk-d" + (has(n) ? " on" : "") + (w === 0 || isHoliday(d) ? " sun" : w === 6 ? " sat" : "")}>
              <input type="checkbox" checked={has(n)} onChange={() => toggle(n)} />
              <span className="dn">{n}日（{WD[w]}）</span>
            </label>
          ); })}</div>

          <h3 className="dbk-h3">2. スタッフごとのポジション</h3>
          <div className="dbk-all">
            <select value={all} onChange={(e) => setAll(e.target.value)} aria-label="まとめて入れるポジション">
              {duties.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
              <option value={DUTY_NONE}>ポジションなし（未選択に戻す）</option>
            </select>
            <button type="button" onClick={fillAll}>{picked.length ? `選択中の${targets.length}人に入れる` : "全員に入れる"}</button>
            <button type="button" className="dbk-clr" onClick={() => setPlan({})}>すべて「変えない」に戻す</button>
          </div>
          <div className="dbk-list">
            {members.map((m) => { const c = cnt(m.key), v = plan[m.key] ?? ""; return (
              <label key={m.key} className={"dbk-row" + (v ? " set" : "") + (!c.n ? " off" : "")}>
                <span className="dbk-n">{m.n}</span>
                <span className="dbk-c">{c.n ? `シフト ${c.n}日${c.un ? `（未選択 ${c.un}）` : ""}` : "シフトなし"}</span>
                <select value={v} disabled={!c.n} onChange={(e) => setPlan({ ...plan, [m.key]: e.target.value })} aria-label={`${m.n}のポジション`}>
                  <option value="">変えない</option>
                  {duties.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                  <option value={DUTY_NONE}>ポジションなし</option>
                </select>
              </label>
            ); })}
          </div>

          <h3 className="dbk-h3">3. すでにポジションがあるシフト</h3>
          <div className="dbk-over" role="radiogroup" aria-label="すでにポジションがあるシフト">
            <label><input type="radio" checked={!over} onChange={() => setOver(false)} />そのままにする（未選択のシフトだけに入れる）</label>
            <label><input type="radio" checked={over} onChange={() => setOver(true)} />選んだポジションに置き換える</label>
          </div>
        </>}

        <div className={"sub dbk-sum" + (ch.length ? " on" : "")}>
          {!duties.length ? "" : !days.length ? "対象の日を選んでください。" : !chosen ? "ポジションを選んだスタッフがいません。" : ch.length ? `${people}人・${ch.length}件のシフトのポジションを変えます。` : "変わるシフトはありません（すでに同じポジションか、設定済みのシフトです）。"}
        </div>
        <div className="acts">
          <button className="primary" disabled={!ch.length} onClick={() => onApply(plan, days, over)}>設定する</button>
          <button onClick={onClose}>キャンセル</button>
        </div>
      </div>
    </div>
  );
}
