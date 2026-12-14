"use client";
import { ReactNode, useEffect, useState } from "react";

export type Role = "admin" | "manager" | "staff";
export const ROLE_LABEL: Record<Role, string> = { admin: "本部", manager: "店長", staff: "スタッフ" };
/** 給与・目標・品目などを扱える役割 */
export const canManage = (r: Role) => r === "admin" || r === "manager";

type Info = { name: string; role: Role };
/** ログインのあとに戻ってよい店舗の中のページ（これ以外には移らない） */
export const NEXT_PAGES = ["daily", "shift", "inventory", "haccp", "vendors", "fl", "annual", "submit"] as const;
/** 今のページ（/stores/<id>/<page>）。ログインのあとここへ戻す */
const curPage = () => { try { const p = location.pathname.split("/")[3] ?? ""; return (NEXT_PAGES as readonly string[]).includes(p) ? p : ""; } catch { return ""; } };

/**
 * 店舗の中のページ（日計表・シフト・棚卸）の共通の枠：店舗名とログイン中の役割を確かめてから中身を出す。
 * ログインしていなければ、店舗ページのログインへ移り、ログインのあとこのページへ戻す（?next=）
 */
export default function StoreShell({ id, title, children }: { id: string; title: string; children: (info: Info) => ReactNode }) {
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  useEffect(() => {
    fetch(`/api/stores/${id}/session`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean; name?: string; role?: Role } | null) => {
        if (j?.ok && j.name && j.role) { setInfo({ name: j.name, role: j.role }); return; }
        setInfo(null);
        const nx = curPage();
        if (nx) location.replace(`/stores/${id}?next=${nx}`); // ログインのあと、このページへ戻る
      })
      .catch(() => setInfo(null));
  }, [id]);
  if (info === undefined) return <main><h1>{title}</h1><p className="sub">読み込み中…</p></main>;
  if (info === null) {
    return (
      <main>
        <h1>{title}</h1>
        <p className="sub">ログインの有効期限が切れたか、ログインしていません。</p>
        <p><a className="btnlink" href={`/stores/${id}${curPage() ? `?next=${curPage()}` : ""}`}>店舗ページでログインする</a></p>
      </main>
    );
  }
  return <>{children(info)}</>;
}

/** 店舗の中のページの上に出す、ページの切り替え */
export function StoreNav({ id, role, current }: { id: string; role: Role; current: "daily" | "shift" | "inventory" | "haccp" | "vendors" | "fl" | "annual" }) {
  const L: [typeof current, string][] = [["daily", "日計表"], ["shift", "シフト表"], ["inventory", "棚卸"], ["haccp", "HACCP"], ["vendors", "業者・パスワード"], ...(canManage(role) ? [["fl", "FL確認"], ["annual", "年間一覧"]] as [typeof current, string][] : [])];
  return (
    <nav className="snav">
      <a href={`/stores/${id}`}>← 店舗ページ</a>
      {L.map(([k, label]) => (k === current ? <b key={k}>{label}</b> : <a key={k} href={`/stores/${id}/${k}`}>{label}</a>))}
      <span className={"role role-" + role}>{ROLE_LABEL[role]}</span>
    </nav>
  );
}
