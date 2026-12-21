"use client";
import { useEffect, useState } from "react";
import { notify } from "@/lib/notify";
import { isExpr, normalizeNum, sumExpr } from "@/lib/logic";
import { timeText } from "@/lib/shift";

export function AlertBar() {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const on = (e: Event) => { setMsg((e as CustomEvent<string>).detail); clearTimeout(timer); timer = setTimeout(() => setMsg(""), 3500); };
    window.addEventListener("app-alert", on);
    return () => { window.removeEventListener("app-alert", on); clearTimeout(timer); };
  }, []);
  return msg ? <div className="alertbar" role="alert" onClick={() => setMsg("")}>{msg}</div> : null;
}

type Props = {
  value: string | number | undefined;
  onChange: (v: string) => void;   // 検証を通った文字列（空もあり）
  className?: string;
  readOnly?: boolean;
  /** time：時刻の書き方（17:30・1730）も受け付ける。sum：足し算・引き算（1200+850）も受け付ける。どちらも欄を離れたときに数に直す */
  mode?: "time" | "sum";
  label?: string;
  enterKeyHint?: "next" | "done" | "enter";
  placeholder?: string;             // 未入力のときに薄く出す文字（計算した値の目安など）
  /** いつもと比べて極端な値のときに出す注意（欄を黄色にし、マウスを乗せると文を出す。入力は止めない） */
  warn?: string;
};

/** 欄を選んでいないときの見た目：3桁ごとにカンマを入れる（時刻・小数の途中などはそのまま） */
const withComma = (v: string) => (/^-?\d{4,}(\.\d+)?$/.test(v) ? Number(v).toLocaleString("ja-JP", { maximumFractionDigits: 6 }) : v);

/**
 * 全角数字は半角に直し、数字と小数点以外が入ったら注意を出して入力を取り消す。
 * mode があれば、「:」や「+」「-」を含む入力は欄を離れるまで文字のまま持ち、離れたときに数に直して保存する（直せないときは注意を出して元に戻す）
 */
export default function NumInput({ value, onChange, className, readOnly, mode, label, enterKeyHint, placeholder, warn }: Props) {
  const [draft, setDraft] = useState<string | null>(null); // 入力中の文字（「1.」「17:」「1200+」など途中の状態を保つ）
  const [focus, setFocus] = useState(false);
  const special = (raw: string) => {
    const s = raw.normalize("NFKC").replace(/[,\s]/g, "");
    if (mode === "time" && /^[\d.:]*$/.test(s.replace(/：/g, ":")) && s.includes(":")) return true;
    if (mode === "sum" && /^[\d.+\-−ー]*$/.test(s) && /[+\-−ー]/.test(s)) return true;
    return false;
  };
  const apply = (raw: string) => {
    if (special(raw)) { setDraft(raw); return; } // 式・時刻は、欄を離れたときに直す
    const r = normalizeNum(raw);
    if (r === null) {
      notify(mode === "time" ? "時間は半角の数字で入力してください（17時30分は 17.5 か 17:30、深夜1時は 25）。"
        : mode === "sum" ? "数字で入力してください（「1200+850」のような足し算・引き算もできます）。"
        : "数値以外の文字は入力できません。半角の数字で入力してください（小数点は使えます）。");
      setDraft(null); return;
    }
    if (mode === "time" && /^\d{3,4}$/.test(r)) { setDraft(r); return; } // 「1730」は離れたときに 17.5 に直す
    setDraft(r);
    onChange(r);
  };
  /** 欄を離れたとき：時刻・式を数に直して保存する */
  const finish = () => {
    if (draft === null) return;
    const s = draft.normalize("NFKC").replace(/[,\s]/g, "");
    if (mode === "time" && (s.includes(":") || /^\d{3,4}$/.test(s))) {
      const t = timeText(s);
      if (t === null) notify(`「${draft}」は時刻として読めません。17時30分は 17.5 か 17:30 と入力してください。`);
      else onChange(t);
    } else if (mode === "sum" && isExpr(s)) {
      const v = sumExpr(s);
      if (v === null) notify(`「${draft}」は計算できません（結果がマイナスになる式も入力できません）。`);
      else onChange(String(v));
    }
    setDraft(null);
  };
  return (
    <input type="text" inputMode="decimal" autoComplete="off" className={[className, warn ? "warnv" : ""].filter(Boolean).join(" ") || undefined} readOnly={readOnly} aria-label={label} enterKeyHint={enterKeyHint} placeholder={placeholder}
      value={draft ?? (value === undefined || value === null ? "" : focus || mode === "time" ? String(value) : withComma(String(value)))}
      aria-invalid={warn ? true : undefined}
      title={warn ?? (mode === "time" ? "17.5 か 17:30 のように入力（深夜1時は 25）" : mode === "sum" ? "1200+850 のような足し算もできます" : undefined)}
      onFocus={() => setFocus(true)}
      onChange={(e) => { if ((e.nativeEvent as InputEvent).isComposing) setDraft(e.target.value); else apply(e.target.value); }}
      onCompositionEnd={(e) => apply(e.currentTarget.value)}
      onBlur={() => { setFocus(false); finish(); }} />
  );
}
