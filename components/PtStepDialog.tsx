"use client";
import { useEffect, useState } from "react";
import { PT_STEPS, PT_STEP_DEFAULT } from "@/lib/logic";
import { toast } from "@/lib/toast";
import Note from "./ui/Note";

/** 例の勤務（17:00〜21:20）で、単位ごとに何時間分の時給になるか */
const ex = (step: number) => { const m = Math.floor(260 / step) * step; return `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ""}`; };

/**
 * アルバイトの時給を何分ごとに加算するか（店舗ごと。本部の「アルバイト給与」から開く）。
 * 選ぶとすぐに保存し、その店舗の日計表のアルバイト人件費・FL確認・アルバイト給与の計算に使う
 */
export default function PtStepDialog({ stores, onClose, onChanged, onUnauthorized }: {
  stores: { id: string; name: string; hidden?: boolean }[]; onClose: () => void; onChanged: () => void; onUnauthorized: () => void;
}) {
  const [steps, setSteps] = useState<Record<string, number | null> | null>(null), [err, setErr] = useState("");
  const [st, setSt] = useState<Record<string, "saving" | "saved" | "error" | "none">>({});
  useEffect(() => {
    fetch("/api/admin/ptstep", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.status === 401) { onUnauthorized(); return; } if (!r.ok) throw new Error(); setSteps(((await r.json()) as { stores: Record<string, number | null> }).stores); })
      .catch(() => setErr("読み込めませんでした。開き直してください。"));
  }, [onUnauthorized]);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  async function set(id: string, name: string, step: number) {
    const prev = steps?.[id];
    if (prev === step || prev === null || prev === undefined) return;
    setSteps((x) => ({ ...x, [id]: step })); setSt((x) => ({ ...x, [id]: "saving" }));
    try {
      const r = await fetch("/api/admin/ptstep", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ store: id, step }) });
      if (r.status === 401) { onUnauthorized(); return; }
      if (r.status === 409 && ((await r.json().catch(() => ({}))) as { error?: string }).error === "no_settings") { setSteps((x) => ({ ...x, [id]: null })); setSt((x) => ({ ...x, [id]: "none" })); return; }
      if (!r.ok) throw new Error();
      setSt((x) => ({ ...x, [id]: "saved" })); toast(`${name}：時給を${step}分ごとに計算します`); onChanged();
    } catch { setSteps((x) => ({ ...x, [id]: prev })); setSt((x) => ({ ...x, [id]: "error" })); }
  }
  return (
    <div className="emp-back" onClick={onClose}>
      <div className="emp-modal psd" role="dialog" aria-modal="true" aria-label="時給の計算単位（店舗ごと）" onClick={(e) => e.stopPropagation()}>
        <h2>時給の計算単位（店舗ごと）</h2>
        <p className="sub">アルバイトの勤務時間に対して、時給を何分ごとに加算するかを店舗ごとに決めます。単位に満たない端数は切り捨てます（例：17:00〜21:20 の勤務は、30分ごとなら4時間分、15分ごとなら4時間15分分、1分ごとなら4時間20分分の時給）。選ぶとすぐに保存され、その店舗の日計表のアルバイト人件費・FL確認・この画面の給与の計算に使います（過去の月も、この単位で計算し直します）。</p>
        {err ? <p className="warn">{err}</p> : !steps ? <p className="sub">読み込んでいます…</p> : (
          <div className="wrap"><table className="dtable psd-table">
            <thead><tr><th className="l">店舗</th><th>時給を加算する単位</th><th className="l">例：17:00〜21:20</th></tr></thead>
            <tbody>{stores.map((s) => {
              const v = steps[s.id], k = st[s.id];
              return (
                <tr key={s.id}>
                  <td className="l psd-nm">{s.name}{s.hidden && <small>（非表示）</small>}</td>
                  <td>{v === null || v === undefined ? <span className="ss-unset">日計表をまだ開いていないため選べません</span> : (
                    <div className="ss-type psd-steps" role="radiogroup" aria-label={`${s.name}の時給の計算単位`}>
                      {PT_STEPS.map((n) => <button key={n} role="radio" aria-checked={v === n} className={v === n ? "on" : ""} disabled={k === "saving"} onClick={() => void set(s.id, s.name, n)}>{n === 60 ? "1時間" : `${n}分`}</button>)}
                    </div>
                  )}
                    <div className={"ss-st " + (k ?? "")}>{k === "saving" ? "保存中…" : k === "saved" ? "保存しました" : k === "error" ? "保存できませんでした" : ""}</div>
                  </td>
                  <td className="l psd-ex">{v ? `${ex(v)}分の時給` : ""}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
        <Note>初めは{PT_STEP_DEFAULT}分ごとです。22時以降は、同じ単位で1.25倍の時給を加算します。変更は操作ログに残ります。店舗の日計表（「アルバイト合計勤務時間」の行）にも、この単位が表示されます。</Note>
        <div className="tools"><button className="primary" onClick={onClose}>閉じる</button></div>
      </div>
    </div>
  );
}
