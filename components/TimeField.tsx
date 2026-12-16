"use client";
import { useRef, useState } from "react";
import { cleanTimeInput, clock, oddMinute, parseTime } from "@/lib/shift";

/**
 * シフトの時間の入力欄（半角数字・小数点）。
 * - 全角の数字・小数点は半角に直す（日本語入力の変換中は待ち、確定してから直す）
 * - 数字・小数点以外の文字（小数点の2つ目も）は受け付けず（前の値のまま）、アラートを出す。空白は黙って取り除く
 * - 入力した時間を時刻（17.5 → 17:30）で下に表示する
 */
export default function TimeField({ label, value, onChange, onEnter, autoFocus }: { label: string; value: string; onChange: (text: string) => void; onEnter?: () => void; autoFocus?: boolean }) {
  const [alert, setAlert] = useState("");
  const composing = useRef(false), before = useRef(value); // 日本語入力を始める前の値
  /** 入力を受け付ける。入力できない文字があれば、その入力は取り消して（前の値のまま）アラートを出す */
  const apply = (raw: string, prev: string) => {
    const { text, bad } = cleanTimeInput(raw);
    if (bad) {
      setAlert(`「${[...new Set(bad)].join("")}」は入力できません。半角数字と小数点（.）か、「17:30」のように入力してください。`);
      onChange(cleanTimeInput(prev).text);
      return;
    }
    setAlert("");
    onChange(text);
  };
  const p = parseTime(value);
  return (
    <label className="tf">
      <span>{label}</span>
      <input type="text" inputMode="decimal" autoComplete="off" spellCheck={false} maxLength={8} value={value} autoFocus={autoFocus}
        aria-invalid={!!alert || (!!value && !!p.err)} placeholder="例：17.5 / 17:30"
        onFocus={(e) => e.currentTarget.select()}
        onCompositionStart={() => { composing.current = true; before.current = value; }}
        onCompositionEnd={(e) => { composing.current = false; apply(e.currentTarget.value, before.current); }}
        onChange={(e) => { if (composing.current || (e.nativeEvent as InputEvent).isComposing) onChange(e.target.value); else apply(e.target.value, value); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter?.(); } }} />
      <span className="tf-clock">{p.v !== undefined ? clock(p.v) : " "}</span>
      {alert && <span className="tf-alert" role="alert">{alert}</span>}
      {!alert && p.v !== undefined && oddMinute(p.v) && <span className="tf-hint">{p.v} は {clock(p.v)} です（30分は .5、15分は .25）</span>}
    </label>
  );
}
