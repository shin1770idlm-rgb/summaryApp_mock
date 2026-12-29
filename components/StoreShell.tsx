"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import Icon, { type IconName } from "./Icon";
import Loading from "./ui/Loading";
import { prefetchStore } from "@/lib/useStore";

export type Role = "admin" | "manager" | "staff";
export const ROLE_LABEL: Record<Role, string> = { admin: "本部", manager: "店長", staff: "スタッフ" };
/** 給与・目標・品目などを扱える役割 */
export const canManage = (r: Role) => r === "admin" || r === "manager";

type Info = { name: string; role: Role };
/** ログインのあとに戻ってよい店舗の中のページ（これ以外には移らない） */
export const NEXT_PAGES = ["daily", "report", "shift", "inventory", "haccp", "vendors", "fl", "annual", "submit"] as const;
/** 今のページ（/stores/<id>/<page>）。ログインのあとここへ戻す */
const curPage = () => { try { const p = location.pathname.split("/")[3] ?? ""; return (NEXT_PAGES as readonly string[]).includes(p) ? p : ""; } catch { return ""; } };

/**
 * 店舗の中のページ（日計表・シフト・棚卸）の共通の枠：店舗名とログイン中の役割を確かめてから中身を出す。
 * ログインしていなければ、店舗ページのログインへ移り、ログインのあとこのページへ戻す（?next=）
 */
export default function StoreShell({ id, title, children, prefetch }: { id: string; title: string; children: (info: Info) => ReactNode; prefetch?: boolean }) {
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  useEffect(() => {
    if (prefetch) prefetchStore(id); // 日計表のデータは、ログインの確認と同時に読み始める（確認を待たない）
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
  if (info === undefined) return <main><h1>{title}</h1><Loading /></main>;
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

/** 店舗の中のページ（アイコンと色。店舗ページのメニューと、各ページの上の切り替えで共通） */
export const STORE_PAGES: { k: "daily" | "shift" | "inventory" | "haccp" | "vendors" | "fl" | "annual"; icon: IconName; label: string; c: string; mgr?: boolean }[] = [
  { k: "daily", icon: "daily", label: "日計表", c: "c1" },
  { k: "shift", icon: "shift", label: "シフト表", c: "c3" },
  { k: "inventory", icon: "inventory", label: "棚卸", c: "c5" },
  { k: "haccp", icon: "haccp", label: "HACCP", c: "c4" },
  { k: "vendors", icon: "vendors", label: "取引先・パスワード", c: "c2" },
  { k: "fl", icon: "fl", label: "FL確認", c: "c6", mgr: true },
  { k: "annual", icon: "annual", label: "年間一覧", c: "c1", mgr: true },
];

/** 店舗の中のページの上に出す、ページの切り替え（アイコンつきのタブ） */
export function StoreNav({ id, role, current }: { id: string; role: Role; current: "daily" | "report" | "shift" | "inventory" | "haccp" | "vendors" | "fl" | "annual" }) {
  const L = STORE_PAGES.filter((p) => !p.mgr || canManage(role));
  // スマートフォンでは画面の下に固定したメニューになる（globals.css）。今のページが見えるところまで横にずらす
  const nav = useRef<HTMLElement>(null);
  useEffect(() => { const on = nav.current?.querySelector<HTMLElement>(".on"); if (on && nav.current && nav.current.scrollWidth > nav.current.clientWidth) nav.current.scrollLeft = on.offsetLeft - nav.current.clientWidth / 2 + on.offsetWidth / 2; }, [current]);
  return (
    <nav className="snav st-nav" aria-label="店舗のページ" ref={nav}>
      {role === "admin" && <a className="st-hq" href="/" title="本部（全体管理）へ戻る"><span>← 本部へ</span></a>}{/* 本部でログイン中だけ */}
      <a className="st-home" href={`/stores/${id}`}><Icon name="home" size={16} /><span>店舗ページ</span></a>
      {L.map((p) => {
        const label = p.k === "vendors" && !canManage(role) ? "取引先一覧" : p.label;
        return p.k === current
          ? <b key={p.k} className="on" aria-current="page"><Icon name={p.icon} size={16} /><span>{label}</span></b>
          : <a key={p.k} href={`/stores/${id}/${p.k}`}><Icon name={p.icon} size={16} /><span>{label}</span></a>;
      })}
      <span className={"role role-" + role}>{ROLE_LABEL[role]}</span>
    </nav>
  );
}
