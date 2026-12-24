"use client";
import { useEffect, useState } from "react";
import { DEFAULT_WIN, type ShiftWin } from "./shift";

/** シフト希望の提出期間の設定（全店舗共通）。読み込むまで null、読めなければ初めの設定 */
export function useShiftWin(storeId: string): ShiftWin | null {
  const [w, setW] = useState<ShiftWin | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/stores/${encodeURIComponent(storeId)}/shiftwin`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { const j = r.ok ? ((await r.json()) as { win: ShiftWin }) : null; if (alive) setW(j?.win ?? DEFAULT_WIN); })
      .catch(() => { if (alive) setW(DEFAULT_WIN); });
    return () => { alive = false; };
  }, [storeId]);
  return w;
}
