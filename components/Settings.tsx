import { MonthTarget, State, setMonthTarget, targetsOf } from "@/lib/logic";
import Fold from "./Fold";
import NumInput from "./NumInput";

type Update = (fn: (d: State) => void) => void;

/**
 * 月の設定（目標・税率）。勤務形態（最低勤務時間・残業・休日出勤手当・公休日数）は、
 * 本部の社員給与ページの「会社設定」を使うため、ここでは設定しない
 */
export default function Settings({ S, update }: { S: State; update: Update }) {
  const field = (k: keyof State, label: string) => (
    <label key={k}>
      {label}
      <NumInput value={S[k] as number} onChange={(v) => update((d) => { (d as unknown as Record<string, number>)[k] = +v || 0; })} />
    </label>
  );
  // 売上・来客・客単価の目標は、この月の目標（本部の「目標設定」と同じ値）
  const T = targetsOf(S);
  const mfield = (k: keyof MonthTarget, v: number, label: string) => (
    <label key={k}>
      {label}
      <NumInput value={v} onChange={(x) => update((d) => setMonthTarget(d, d.month, { [k]: +x || 0 }))} />
    </label>
  );
  return (
    <Fold title="月の設定">
      <div className="one">
        {mfield("s", T.salesT, `${Number(S.month.slice(5))}月の売上目標（円・税抜）`)}
        {mfield("c", T.custT, `${Number(S.month.slice(5))}月の来客目標（人）`)}
        {mfield("u", T.unitT, `${Number(S.month.slice(5))}月の客単価目標（円・税抜）`)}
        {field("foodT", "飲食原価率目標（%）")}
        {field("shokuT", "食材原価率目標（%）")}
        {field("drinkT", "飲料原価率目標（%）")}
        {field("laborT", "人件費率目標（%）")}
        {field("tax", "消費税率（%）")}
      </div>
      <p className="note">社員の勤務形態（1日の最低勤務時間・残業・休日出勤手当・公休日数）は、本部の社員給与ページの「会社設定」で設定します。
        現在：最低 {S.minH}時間／1日の残業上限 {S.maxOT}時間／月の残業上限 {S.maxMOT}時間／残業時給 {S.otRate.toLocaleString("ja-JP")}円／休日出勤手当 {S.holPay.toLocaleString("ja-JP")}円／公休 {S.holiday}日</p>
    </Fold>
  );
}
