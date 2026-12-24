"use client";
import { useState } from "react";
import { hhmmText, parseHHMM } from "@/lib/shift";
import HHMMInput from "./HHMMInput";

/**
 * シフトの時間の入力欄（4桁の数字。1600＝16:00、1615＝16:15、深夜1時は2500）。
 * value は入力中の数字の文字（"1730"）。下に、読み取った時刻（翌1:30 など）か、読めない理由を出す。
 * 4桁を打つと、同じ組（group）の次の欄へ自動で移る。step（分）があれば、区切りでない時刻を繰り上げて、そのことを下に出す
 */
export default function TimeField({ label, value, onChange, onEnter, autoFocus, group, step }: { label: string; value: string; onChange: (text: string) => void; onEnter?: () => void; autoFocus?: boolean; group?: string; step?: number }) {
  const [up, setUp] = useState(""); // 繰り上げたときの知らせ
  const p = value ? parseHHMM(value) : null;
  return (
    <label className="tf">
      <span>{label}</span>
      <HHMMInput text value={value} onChange={(v) => { if (v.length < 4) setUp(""); onChange(v); }} onEnter={onEnter} autoFocus={autoFocus} group={group} label={label} step={step}
        onRound={(a, b) => setUp(`${hhmmText(a)} → ${hhmmText(b)}（${step}分単位に繰り上げ）`)} />
      {p?.err ? <span className="tf-alert" role="alert">{p.err}</span>
        : up ? <span className="tf-hint">{up}</span>
        : <span className="tf-clock">{p && p.v !== undefined ? (p.v >= 24 ? `翌${hhmmText(p.v - 24)}` : "\u00a0") : "4桁の数字（例：1600）"}</span>}
    </label>
  );
}
