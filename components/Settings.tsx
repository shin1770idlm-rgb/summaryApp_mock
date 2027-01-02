"use client";
import { useEffect, useState } from "react";
import { MonthTarget, State, setMonthTarget, targetsOf } from "@/lib/logic";
import { FitText } from "./VendorName";
import Note from "./ui/Note";

type Update = (fn: (d: State) => void) => void;

/** 月の設定の項目。k が "s"・"c"・"u" のものは、その月の目標（本部の「目標設定」と同じ値） */
type Key = keyof MonthTarget | "foodT" | "shokuT" | "drinkT" | "laborT" | "tax";
type Field = { k: Key; label: string; unit: "円" | "人" | "%"; note?: string };
const GROUPS: { title: string; fields: Field[] }[] = [
  { title: "目標（売上・客単価は税抜）", fields: [
    { k: "s", label: "売上目標", unit: "円" },
    { k: "c", label: "来客目標", unit: "人" },
    { k: "u", label: "客単価目標", unit: "円" },
  ] },
  { title: "原価率・人件費率の目標", fields: [
    { k: "foodT", label: "飲食原価率", unit: "%" },
    { k: "shokuT", label: "食材原価率", unit: "%" },
    { k: "drinkT", label: "飲料原価率", unit: "%" },
    { k: "laborT", label: "人件費率", unit: "%" },
  ] },
  { title: "税率", fields: [{ k: "tax", label: "消費税率", unit: "%" }] },
];
const ALL = GROUPS.flatMap((g) => g.fields);
const isTarget = (k: Key): k is keyof MonthTarget => k === "s" || k === "c" || k === "u";

/** 今の値（目標はその月の目標） */
function valuesOf(S: State): Record<Key, number> {
  const T = targetsOf(S);
  return { s: T.salesT, c: T.custT, u: T.unitT, foodT: S.foodT, shokuT: S.shokuT, drinkT: S.drinkT, laborT: S.laborT, tax: S.tax };
}
/** 項目名（例：12月の売上目標（税抜））。改行させず、枠に収まるよう文字を小さくする */
const labelOf = (f: Field, mo: number) => `${isTarget(f.k) ? `${mo}月の` : ""}${f.label}${f.note ? `（${f.note}）` : ""}`;
const show = (v: number, unit: Field["unit"]) => (unit === "%" ? `${v}%` : `${Math.round(v).toLocaleString("ja-JP")}${unit}`);

/** 入力を数に直す（全角・カンマ・空白は許す）。数でなければ null */
function toNum(raw: string): number | null {
  const s = raw.normalize("NFKC").replace(/[,\s円人%]/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/**
 * 月の設定（目標・原価率などの目標・消費税率）。日計表の上に常に出し、値を大きく見やすく表示する。
 * 直すときは「編集」を押してダイアログで入力し、「保存」でまとめて保存する。
 * 勤務形態（最低勤務時間・残業・休日出勤手当・公休日数）は、本部の社員給与ページの「会社設定」を使うため、ここでは設定も表示もしない
 */
export default function Settings({ S, update }: { S: State; update: Update }) {
  const [open, setOpen] = useState(false);
  const mo = Number(S.month.slice(5));
  const v = valuesOf(S);
  return (
    <section className="ms">
      <div className="ms-head">
        <h2>{mo}月の設定</h2>
        <button type="button" className="ms-edit" onClick={() => setOpen(true)}>✎ 編集</button>
      </div>
      <div className="ms-groups">
        {GROUPS.map((g) => (
          <div key={g.title} className="ms-group">
            <div className="ms-gt">{g.title}</div>
            <div className="ms-items">
              {g.fields.map((f) => (
                <div key={f.k} className="ms-item">
                  <div className="ms-l"><FitText text={labelOf(f, mo)} max={12} min={8} /></div>
                  <div className="ms-v">{show(v[f.k], f.unit)}</div>
                  {/* 売上目標・客単価目標は税抜。下に税込（税抜 × (1＋消費税率)）を小さく添える */}
                  {(f.k === "s" || f.k === "u") && v[f.k] > 0 && <div className="ms-inc">税込 {show(v[f.k] * (1 + v.tax / 100), "円")}</div>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {open && <SettingsDialog S={S} update={update} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** 月の設定の編集ダイアログ。保存を押すまで日計表には反映しない */
function SettingsDialog({ S, update, onClose }: { S: State; update: Update; onClose: () => void }) {
  const mo = Number(S.month.slice(5));
  const cur = valuesOf(S);
  const [draft, setDraft] = useState<Record<Key, string>>(() => Object.fromEntries(ALL.map((f) => [f.k, String(cur[f.k])])) as Record<Key, string>);
  const [errs, setErrs] = useState<Partial<Record<Key, string>>>({});

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  function save() {
    const next = {} as Record<Key, number>, er: Partial<Record<Key, string>> = {};
    ALL.forEach((f) => {
      const n = toNum(draft[f.k]);
      if (n === null) er[f.k] = "半角の数字で入力してください";
      else if (f.unit === "%" && n > 100) er[f.k] = "100以下で入力してください";
      else next[f.k] = n;
    });
    setErrs(er);
    if (Object.keys(er).length) return;
    update((d) => {
      // その月の目標は、変えたときだけ月ごとの目標として保存する（変えていなければ、店舗の目標のまま）
      const T = targetsOf(d);
      const tp: Partial<MonthTarget> = {};
      if (next.s !== T.salesT) tp.s = next.s;
      if (next.c !== T.custT) tp.c = next.c;
      if (next.u !== T.unitT) tp.u = next.u;
      if (Object.keys(tp).length) setMonthTarget(d, d.month, tp);
      d.foodT = next.foodT; d.shokuT = next.shokuT; d.drinkT = next.drinkT; d.laborT = next.laborT; d.tax = next.tax;
    });
    onClose();
  }

  return (
    <div className="ov" role="dialog" aria-modal="true" aria-label={`${mo}月の設定を編集`}>
      <div className="md ms-dlg">
        <b className="ms-dt">{mo}月の設定を編集</b>
        {GROUPS.map((g) => (
          <fieldset key={g.title} className="ms-fs">
            <legend>{g.title}</legend>
            <div className="ms-fields">
              {g.fields.map((f, i) => (
                <label key={f.k} className={errs[f.k] ? "bad" : undefined}>
                  <span className="ms-fl"><FitText text={labelOf(f, mo)} max={12.5} min={8} /></span>
                  <span className="ms-in">
                    <input type="text" inputMode="decimal" autoComplete="off" autoFocus={g === GROUPS[0] && i === 0} value={draft[f.k]}
                      onChange={(e) => { setDraft((x) => ({ ...x, [f.k]: e.target.value })); setErrs((x) => ({ ...x, [f.k]: undefined })); }}
                      onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) save(); }} />
                    <span className="ms-u">{f.unit}</span>
                  </span>
                  {errs[f.k] && <span className="ferr">{errs[f.k]}</span>}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <Note>売上・来客・客単価の目標は、この月だけの目標です（本部の「目標設定」と同じ値）。原価率・人件費率の目標と消費税率は、店舗の設定としてすべての月に使います。</Note>
        <div className="dr">
          <button type="button" onClick={onClose}>キャンセル</button>
          <button type="button" className="primary" onClick={save}>保存</button>
        </div>
      </div>
    </div>
  );
}
