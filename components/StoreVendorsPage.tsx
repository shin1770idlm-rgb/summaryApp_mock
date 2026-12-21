"use client";
import { useEffect, useMemo, useState } from "react";
import { telHref } from "@/lib/vendors";
import { AlertBar } from "./NumInput";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";
import VaultPanel from "./VaultPanel";
import Loading from "./ui/Loading";
import Empty from "./ui/Empty";

type Vendor = { id: string; name: string; contact: string; phone: string; contactPhone?: string; note: string };
const norm = (s: string) => s.normalize("NFKC").toLowerCase();

/* ================= 取引先一覧（本部の経理管理で登録した取引先。店舗では見るだけ） ================= */
function Vendors({ id }: { id: string }) {
  const [list, setList] = useState<Vendor[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    fetch(`/api/stores/${id}/vendors`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (!r.ok) { setErr(r.status === 401 ? "ログインの有効期限が切れました。店舗ページでログインし直してください。" : "取引先一覧を読み込めませんでした。"); return; } setList(((await r.json()) as { vendors: Vendor[] }).vendors); })
      .catch(() => setErr("サーバーに接続できません。"));
  }, [id]);
  const view = useMemo(() => {
    const qq = norm(q.trim()), qd = qq.replace(/[^0-9]/g, "");
    return (list ?? []).filter((v) => !qq || norm(`${v.name} ${v.contact} ${v.note}`).includes(qq) || (qd.length >= 2 && `${v.phone} ${v.contactPhone ?? ""}`.replace(/[^0-9 ]/g, "").split(" ").some((x) => x.includes(qd))));
  }, [list, q]);
  return (
    <section>
      <h2>取引先一覧{list ? `（${list.length}件）` : ""}</h2>
      <p className="sub">本部の経理管理の「取引先一覧」で登録された取引先です。追加・変更は本部が行います。</p>
      {err && <p className="warn">{err}</p>}
      {!list && !err && <Loading />}
      {list && list.length === 0 && <Empty icon="list" title="取引先はまだ登録されていません" />}
      {list && list.length > 0 && <>
        <div className="acc-bar">
          <label className="inline">検索<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="取引先名・担当者・電話番号・備考" /></label>
          {q && <span className="sub">{view.length}件</span>}
        </div>
        <div className="wrap">
          <table className="dtable vd-table">
            <thead><tr><th>取引先名</th><th>担当者</th><th>電話番号</th><th>備考</th></tr></thead>
            <tbody>
              {view.map((v) => (
                <tr key={v.id}>
                  <td className="vd-name">{v.name}</td>
                  <td>{v.contact || (v.contactPhone ? "担当者" : <span className="mute">–</span>)}{v.contactPhone && <div className="vd-tel"><a href={telHref(v.contactPhone)}>{v.contactPhone}</a></div>}</td>
                  <td className="vd-tel">{v.phone ? <a href={telHref(v.phone)}>{v.phone}</a> : <span className="mute">–</span>}</td>
                  <td className="vd-note">{v.note || <span className="mute">–</span>}</td>
                </tr>
              ))}
              {!view.length && <tr><td colSpan={4} className="sub">「{q}」に当てはまる取引先はありません。</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
    </section>
  );
}

/** 店舗の「取引先・パスワード」ページ：パスワード管理（店長・本部。上）と、取引先一覧（全員。下） */
export default function StoreVendorsPage({ id }: { id: string }) {
  return (
    <StoreShell id={id} title="取引先・パスワード">
      {({ name, role }: { name: string; role: Role }) => (
        <main className="wide">
          <AlertBar />
          <StoreNav id={id} role={role} current="vendors" />
          <h1>{name} 取引先・パスワード</h1>
          {/* パスワード一覧（店長・本部）を上に、取引先一覧を下に */}
          {canManage(role) && <VaultPanel base={`/api/stores/${id}/vault`} />}
          <Vendors id={id} />
        </main>
      )}
    </StoreShell>
  );
}
