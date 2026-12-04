"use client";
import { useEffect, useState } from "react";
import App from "./App";

/** 店舗の日計表。店舗名を取得してから、日計表を表示する（ログインしていなければ、日計表の中で案内を出す） */
export default function DailyPage({ id }: { id: string }) {
  const [name, setName] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    fetch(`/api/stores/${id}`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { name?: string } | null) => setName(j?.name ?? null))
      .catch(() => setName(null));
  }, [id]);
  if (name === undefined) return <main><h1>日計表</h1><p className="sub">読み込み中…</p></main>;
  return <App storeId={id} storeName={name ?? undefined} />;
}
