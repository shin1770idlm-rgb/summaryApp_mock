"use client";
import { useMemo, useState } from "react";
import { WD, isHoliday } from "@/lib/shift";

/** 「17-23」のような勤務の時間を [始め, 終わり] に。休み・空は null */
const span = (v: string): [number, number] | null => {
  if (!v || !v.includes("-")) return null;
  const [a, b] = v.split("-").map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? [a, b] : null;
};

/**
 * シフト表の下の「時間帯ごとの出勤人数」：日ごと・1時間ごとに、働いている人数を色の濃さで出す。
 * 「何人以上ほしいか」を選ぶと、それより少ない時間帯を赤で示す（選んだ値はこの端末に覚える）。営業している時間帯（誰かが働いている時間）だけを並べる
 */
export default function ShiftCoverage({ ds, shifts }: { ds: Date[]; shifts: (d: Date) => string[] }) {
  const [need, setNeed] = useState(() => { try { return Number(localStorage.getItem("nikkei:shift-need")) || 0; } catch { return 0; } });
  const pick = (v: number) => { setNeed(v); try { localStorage.setItem("nikkei:shift-need", String(v)); } catch { /* 覚えなくても使える */ } };
  const data = useMemo(() => ds.map((d) => shifts(d).map(span).filter((x): x is [number, number] => !!x)), [ds, shifts]);
  const lo = Math.floor(Math.min(24, ...data.flat().map((x) => x[0])));
  const hi = Math.ceil(Math.max(0, ...data.flat().map((x) => x[1])));
  if (!(hi > lo)) return null;
  const hours = Array.from({ length: hi - lo }, (_, i) => lo + i);
  // その1時間のうちに働いている人数（30分刻みの勤務もあるので、時間の半分以上いれば1人と数える）
  const count = (L: [number, number][], h: number) => L.filter(([a, b]) => Math.min(b, h + 1) - Math.max(a, h) >= 0.5).length;
  const max = Math.max(1, ...data.flatMap((L) => hours.map((h) => count(L, h))));
  const hl = (h: number) => (h >= 24 ? h - 24 : h);
  return (
    <section className="cov">
      <div className="cov-h">
        <h2>時間帯ごとの出勤人数</h2>
        <label className="inline">ほしい人数<select value={need} onChange={(e) => pick(+e.target.value)}>
          <option value={0}>指定しない</option>{[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}人以上</option>)}
        </select></label>
      </div>
      <div className="wrapx"><table className="cov-t">
        <thead><tr><th>日付</th>{hours.map((h) => <th key={h}>{hl(h)}</th>)}</tr></thead>
        <tbody>{ds.map((d, i) => {
          const L = data[i], w = d.getDay(), any = L.length > 0;
          return (
            <tr key={+d} className={w === 0 || isHoliday(d) ? "sun" : w === 6 ? "sat" : undefined}>
              <th>{d.getMonth() + 1}/{d.getDate()}（{WD[w]}）</th>
              {hours.map((h) => {
                const n = count(L, h), short = any && need > 0 && n < need && n >= 0 && L.some(([a, b]) => a <= h) && L.some(([, b]) => b > h);
                return <td key={h} className={short ? "short" : undefined} style={n ? { background: `color-mix(in srgb, var(--acc) ${Math.round(12 + (n / max) * 58)}%, var(--card))`, color: n / max > 0.55 ? "#fff" : undefined } : undefined}
                  title={`${d.getMonth() + 1}/${d.getDate()} ${hl(h)}時台：${n}人${short ? `（${need}人に足りません）` : ""}`}>{n || ""}</td>;
              })}
            </tr>
          );
        })}</tbody>
      </table></div>
      <p className="cov-n">数字はその時間に働いている人数（色が濃いほど多い）。{need > 0 ? `${need}人に足りない時間帯（その日の最初の出勤から最後の退勤までの間）は赤で示します。` : "「ほしい人数」を選ぶと、足りない時間帯を赤で示します。"}24時以降は 0・1・2… と表示します。</p>
    </section>
  );
}
