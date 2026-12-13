"use client";
import { useCallback } from "react";
import AnnualPanel from "./AnnualPanel";
import StoreShell, { StoreNav, canManage } from "./StoreShell";

/** 店舗の年間一覧（店長・本部のみ）：この店舗の1年分の売上・来客・客単価・原価・人件費・利益率を、グラフと月別の表で見る */
export default function StoreAnnualPage({ id }: { id: string }) {
  const toLogin = useCallback(() => { window.location.href = `/stores/${id}`; }, [id]);
  return (
    <StoreShell id={id} title="年間一覧">
      {({ name, role }) => (
        <main className="wide">
          <StoreNav id={id} role={role} current="annual" />
          <h1>{name}：年間一覧</h1>
          {canManage(role)
            ? <AnnualPanel storeId={id} onUnauthorized={toLogin} />
            : <p className="warn">年間一覧は店長・本部だけが見られます（人件費・利益を含むため）。</p>}
        </main>
      )}
    </StoreShell>
  );
}
