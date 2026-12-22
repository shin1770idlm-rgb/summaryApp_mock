"use client";
import { useCallback, useEffect, useState } from "react";

/**
 * 経理管理の取引先一覧の名前（本部の画面で、取引先名・業者名の候補に使う）と、読み直し。
 * 読み込み中・読めないときは null
 */
export function useVendorNames(): [string[] | null, () => void] {
  const [names, setNames] = useState<string[] | null>(null);
  const reload = useCallback(() => {
    fetch("/api/admin/vendors", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.ok) setNames(((await r.json()) as { vendors: { name: string }[] }).vendors.map((v) => v.name).sort((a, b) => a.localeCompare(b, "ja"))); })
      .catch(() => {});
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return [names, reload];
}

/** 取引先一覧に、名前だけで「情報の入力待ち」として登録する（経理管理で一覧にない取引先を登録したとき）。失敗しても止めない */
export async function addPendingVendor(name: string, src: string): Promise<boolean> {
  try {
    const r = await fetch("/api/admin/vendors", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, pending: true, src }) });
    return r.ok;
  } catch { return false; }
}
