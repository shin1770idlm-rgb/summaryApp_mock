"use client";
import { useEffect, useState } from "react";
import { WD } from "@/lib/shift";

/** JPGに人件費を入れるか（本部・店長だけが選べる） */
export type JpgCost = { cost: boolean; rate: boolean };

/** シフト表のJPG出力の設定：出力する日（開始日〜終了日）と、1枚あたりの人数、人件費・人件費率を入れるかを決めて出力する */
export default function ShiftJpgDialog({ days, staff, perInit, title, canCost, costInit, onClose, onExport }: {
  days: Date[]; staff: number; perInit: number; title: string;
  canCost: boolean; costInit: JpgCost;
  onClose: () => void; onExport: (days: Date[], per: number, cost: JpgCost) => Promise<void>;
}) {
  const [a, setA] = useState(0), [b, setB] = useState(days.length - 1);
  const [per, setPer] = useState<number | "">(perInit), [busy, setBusy] = useState(false);
  const [cost, setCost] = useState<JpgCost>(canCost ? costInit : { cost: false, rate: false });
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [busy, onClose]);
  const lab = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`;
  const P = typeof per === "number" && per >= 1 ? per : 0;
  const err = a > b ? "終了日は開始日と同じか、後の日にしてください。" : !P ? "人数を1〜100で入れてください。" : "";
  const pages = P ? Math.max(1, Math.ceil(staff / P)) : 0, n = b - a + 1;
  const run = async () => {
    if (err || busy) return;
    setBusy(true);
    try { await onExport(days.slice(a, b + 1), P, canCost ? cost : { cost: false, rate: false }); onClose(); } finally { setBusy(false); }
  };
  return (
    <div className="emp-back" onClick={() => !busy && onClose()}>
      <div className="emp-modal sjd" role="dialog" aria-modal="true" aria-label="シフト表のJPG出力" onClick={(e) => e.stopPropagation()}>
        <h2>シフト表のJPG出力</h2>
        <p className="sub">{title}のシフト表を画像（JPG）にします。出力する日と、1枚の画像に入れるスタッフの人数を決めてください。人数より多いときは、画像を分けて出力します（日付の見出しはどの画像にも入り、出勤人数は最後の画像に入ります）。</p>
        <div className="sjd-row">
          <label className="sjd-f">開始日
            <select value={a} disabled={busy} onChange={(e) => setA(+e.target.value)}>{days.map((d, i) => <option key={i} value={i}>{lab(d)}</option>)}</select>
          </label>
          <span className="sjd-to">〜</span>
          <label className="sjd-f">終了日
            <select value={b} disabled={busy} onChange={(e) => setB(+e.target.value)}>{days.map((d, i) => <option key={i} value={i}>{lab(d)}</option>)}</select>
          </label>
          <button type="button" className="sjd-all" disabled={busy || (a === 0 && b === days.length - 1)} onClick={() => { setA(0); setB(days.length - 1); }}>期間の全日</button>
        </div>
        <div className="sjd-row">
          <label className="sjd-f">1枚あたりの人数
            <span className="sjd-in"><input type="number" inputMode="numeric" min="1" max="100" value={per} disabled={busy} aria-label="1枚あたりのスタッフ数"
              onChange={(e) => setPer(e.target.value === "" ? "" : Math.min(100, Math.max(1, Math.floor(+e.target.value) || 1)))} />人</span>
          </label>
        </div>
        {canCost && <fieldset className="sjd-cost" disabled={busy}>
          <legend>人件費の表示</legend>
          <label><input type="checkbox" checked={cost.cost} onChange={(e) => setCost({ ...cost, cost: e.target.checked })} />人件費（予定）を入れる</label>
          <label><input type="checkbox" checked={cost.rate} onChange={(e) => setCost({ ...cost, rate: e.target.checked })} />人件費率を入れる</label>
          <small>入れると、出勤人数の下に日ごとの金額・率と、出力する日の合計が入ります（画像を分けるときは最後の画像）。スタッフに共有する画像には、入れないことをおすすめします。</small>
        </fieldset>}
        {err ? <p className="warn">{err}</p>
          : <p className="sjd-sum">{lab(days[a])}〜{lab(days[b])}の<b>{n}日分</b>・スタッフ{staff}人を、<b>{pages}枚</b>の画像に出力します。{canCost && <>人件費は<b>{cost.cost && cost.rate ? "人件費（予定）と人件費率を入れます" : cost.cost ? "人件費（予定）だけ入れます" : cost.rate ? "人件費率だけ入れます" : "入れません"}</b>。</>}</p>}
        <div className="tools">
          <button type="button" disabled={busy} onClick={onClose}>キャンセル</button>
          <button type="button" className="primary" disabled={!!err || busy || !staff} onClick={run}>{busy ? "出力しています…" : "JPGを出力"}</button>
        </div>
      </div>
    </div>
  );
}
