"use client";
import { useEffect, useState } from "react";

/** 経理管理の取引先一覧の名前（本部の画面で、取引先名・業者名の候補に使う）。読めないときは空 */
export function useVendorNames(): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    fetch("/api/admin/vendors", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.ok && alive) setNames(((await r.json()) as { vendors: { name: string }[] }).vendors.map((v) => v.name).sort((a, b) => a.localeCompare(b, "ja"))); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return names;
}
