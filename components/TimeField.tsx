"use client";
import { hhmmText, parseHHMM } from "@/lib/shift";
import HHMMInput from "./HHMMInput";

/**
 * シフトの時間の入力欄（4桁の数字。1600＝16:00、1615＝16:15、深夜1時は2500）。
 * value は入力中の数字の文字（"1730"）。下に、読み取った時刻（16:00）か、読めない理由を出す。
 * 4桁を打つと、同じ組（group）の次の欄へ自動で移る
 */
export default function TimeField({ label, value, onChange, onEnter, autoFocus, group }: { label: string; value: string; onChange: (text: string) => void; onEnter?: () => void; autoFocus?: boolean; group?: string }) {
  const p = value ? parseHHMM(value) : null;
  return (
    <label className="tf">
      <span>{label}</span>
      <HHMMInput text value={value} onChange={onChange} onEnter={onEnter} autoFocus={autoFocus} group={group} label={label} />
      {p?.err ? <span className="tf-alert" role="alert">{p.err}</span>
        : <span className="tf-clock">{p && p.v !== undefined ? (p.v >= 24 ? `翌${hhmmText(p.v - 24)}` : "\u00a0") : "4桁の数字（例：1600）"}</span>}
    </label>
  );
}
