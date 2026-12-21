"use client";
import { AlertBar } from "./NumInput";
import VaultPanel from "./VaultPanel";

/**
 * パスワード管理（本部のみ）：本部のパスワードと、全店舗のパスワードの一覧。
 * 取引先（業者）の一覧は、経理管理の「取引先一覧」（/admin/accounting/vendors）に移した
 */
export default function VendorsPage() {
  return (
    <main className="wide vd">
      <AlertBar />
      <div className="top"><h1>パスワード管理</h1><div className="topbtns"><a className="btnlink" href="/admin/accounting/vendors">取引先一覧（経理管理）</a><a className="btnlink" href="/">← 本部（全体管理）へ</a></div></div>
      <VaultPanel base="/api/admin/vault" hq />
    </main>
  );
}
