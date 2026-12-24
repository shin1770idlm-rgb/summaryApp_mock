"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { notify } from "@/lib/notify";
import { ceilStep, hhmmDigits, hhmmText, parseHHMM, toHHMM } from "@/lib/shift";

/**
 * 時刻の4桁入力欄（日計表の勤務時間・休憩、シフトの時間で共通）。1600＝16:00、1615＝16:15、2530＝翌1:30。
 * - 数字だけを受け付ける（全角は半角に。「:」は黙って取り除く）。ほかの文字は注意を出して受け付けない。数字のキーボードを出す
 * - 欄を選んでいないときは「16:00」の形で表示し、選ぶと4桁（1600）になって全体が選ばれる（そのまま打ち直せる）
 * - 4桁を打つと、同じ組（group）の次の欄（開始 → 終了）へ自動で移る（onFull があればそれを呼ぶ）
 * - 1〜2桁は時だけ（16＝16:00）、3桁は先頭1桁が時（930＝9:30）として読む
 *
 * 値の持ち方は2通り：
 * - decimal（初め）：value は時間の数（17.5）。4桁を打ったとき・欄を離れたとき・Enter のときに onChange(時間の数の文字 / 空は "") を呼ぶ。読めないときは注意を出して元に戻す
 * - text：value は入力中の数字の文字（"1730"）。打つたびに onChange(数字の文字) を呼ぶ（確かめるのは保存するとき）
 *
 * step（分）があれば、区切りでない時刻を繰り上げる（15分ごとなら 1718 → 1730）。4桁を打ったときと欄を離れたときに直し、onRound(元, 直した後) で知らせる（text のとき）
 */
export default function HHMMInput({ value, onChange, text, label, className, group, onFull, onEnter, onMove, autoFocus, invalid, max, step, onRound }: {
  value: string | number | null | undefined; onChange: (v: string) => void; text?: boolean; label?: string; className?: string;
  group?: string; onFull?: (el: HTMLInputElement) => void; onEnter?: () => void; onMove?: (el: HTMLInputElement, dir: 1 | -1) => void;
  autoFocus?: boolean; invalid?: boolean; max?: number; step?: number; onRound?: (from: number, to: number) => void;
}) {
  const [focus, setFocus] = useState(false);
  const [draft, setDraft0] = useState(""); // decimal のときの入力中の数字
  const dRef = useRef(""); // 同じ操作の中で欄を離れたとき（4桁で次へ移ったときなど）も、最新の入力を読めるように
  const setDraft = (d: string) => { dRef.current = d; setDraft0(d); };
  const composing = useRef(false), ref = useRef<HTMLInputElement>(null), justFocused = useRef(false);
  // 欄を選んだら、中身（4桁）を全部選ぶ（そのまま打ち直せるように）。表示が「16:00」→「1600」に変わったあとで選ぶ
  useLayoutEffect(() => { if (focus) ref.current?.select(); }, [focus]);
  const cur = text ? String(value ?? "") : draft;
  /** 次の欄へ（同じ組の、後ろの欄） */
  const next = (el: HTMLInputElement) => {
    if (onFull) { onFull(el); return; }
    if (!group) return;
    const all = Array.from(document.querySelectorAll<HTMLInputElement>(`input[data-hg="${CSS.escape(group)}"]`));
    const i = all.indexOf(el);
    if (i >= 0 && all[i + 1]) { all[i + 1].focus(); all[i + 1].select(); }
  };
  /** decimal：入力中の数字を確かめて保存する。ok なら true */
  const commit = (d: string): boolean => {
    if (!d) { if (value !== "" && value !== undefined && value !== null) onChange(""); return true; }
    const r = parseHHMM(d, max);
    if (r.err) { notify(`${r.err}（元の時刻に戻しました）`); setDraft(toHHMM(value)); return false; }
    if (Number(value) !== r.v || value === "" || value === undefined || value === null) onChange(String(r.v));
    return true;
  };
  const take = (raw: string, el: HTMLInputElement) => {
    const { text: d, bad } = hhmmDigits(raw);
    if (bad) notify(`「${[...new Set(bad)].join("")}」は入力できません。時刻は4桁の数字で入力してください（例：1600＝16:00、1615＝16:15、深夜1時は2500）。`);
    if (text) {
      if (d.length === 4) { const r = parseHHMM(d, max); if (r.err) { onChange(d); notify(r.err); } else { onChange(rounded(d, r.v!)); next(el); } return; }
      onChange(d);
      return;
    }
    setDraft(d);
    if (d.length < 4) return;
    const r = parseHHMM(d, max);
    if (r.err) { notify(r.err); return; } // 赤くして、そのまま直せるようにする（欄を離れたら元に戻す）
    commit(d); next(el);
  };
  /** step の区切りに繰り上げた4桁（変わらなければ入力のまま） */
  const rounded = (d: string, v: number) => {
    if (!step || step <= 1) return d;
    const u = Math.min(ceilStep(v, step), max ?? 36);
    if (Math.abs(u - v) < 1e-9) return d;
    onRound?.(v, u);
    return toHHMM(u);
  };
  const p = cur ? parseHHMM(cur, max) : null;
  const shown = focus ? cur : text ? (p && !p.err ? hhmmText(p.v) : cur) : hhmmText(value);
  return (
    <input type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" spellCheck={false} maxLength={focus ? 4 : 6} enterKeyHint="next"
      className={"hhmm" + (className ? " " + className : "")} aria-label={label} autoFocus={autoFocus} data-hg={group} data-gi={onMove ? "" : undefined}
      aria-invalid={invalid || (focus && !!cur && cur.length >= 3 && !!p?.err) || (!focus && text && !!cur && !!p?.err)}
      placeholder={focus ? "1600" : ""} title="4桁の数字で入力（1600＝16:00、1615＝16:15、深夜1時は2500）"
      value={shown}
      ref={ref}
      onFocus={() => { setFocus(true); justFocused.current = true; if (!text) setDraft(toHHMM(value)); }}
      onMouseUp={(e) => { if (justFocused.current) { e.preventDefault(); justFocused.current = false; } }} // クリックで選んだときに、選択が外れないように
      onBlur={() => {
        setFocus(false);
        if (!text) { commit(dRef.current); return; }
        // 1〜3桁（16・930）は4桁に直し、区切りでない時刻は繰り上げる
        const d = String(value ?? ""), r = d ? parseHHMM(d, max) : null;
        if (r && !r.err) { const t = rounded(toHHMM(r.v), r.v!); if (t !== d) onChange(t); }
      }}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={(e) => { composing.current = false; take(e.currentTarget.value, e.currentTarget); }}
      onChange={(e) => { justFocused.current = false; if (composing.current || (e.nativeEvent as InputEvent).isComposing) { if (text) onChange(e.target.value); else setDraft(e.target.value); return; } take(e.target.value, e.currentTarget); }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (!text && !commit(dRef.current)) return;
        if (onMove) onMove(e.currentTarget, e.shiftKey ? -1 : 1);
        else if (onEnter) onEnter();
        else next(e.currentTarget);
      }} />
  );
}
