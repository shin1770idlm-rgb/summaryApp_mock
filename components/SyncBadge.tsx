"use client";
import type { SyncStatus } from "@/lib/useStore";

/** 保存の状態の表示（日計表・シフト表・棚卸・FL確認で共通。同じ場所・同じ言葉・同じ色） */
const LABEL: Record<SyncStatus, string> = {
  loading: "読み込み中…", syncing: "最新を確認中…", saving: "保存中…", saved: "✓ 保存済み",
  error: "! 保存できていません（自動で送り直します）", locked: "ログインが必要です", local: "この端末だけに保存",
};
const TITLE: Record<SyncStatus, string> = {
  loading: "データを読み込んでいます", syncing: "前回の内容を先に表示し、サーバーの最新の内容を確認しています（入力はそのまま続けられます）", saving: "入力した内容をサーバーに保存しています", saved: "入力した内容は、サーバーに保存されています（ほかの端末でも見られます）",
  error: "通信が不安定なため保存できていません。入力した内容はこの画面に残っていて、通信が戻ると自動で送ります。画面を閉じないでください",
  locked: "ログインの有効期限が切れました", local: "サーバーにつながっていないため、この端末にだけ保存しています",
};
export default function SyncBadge({ status, note }: { status: SyncStatus; note?: string }) {
  return (
    <span className={"sync sync-" + status} title={TITLE[status]} role="status" aria-live="polite">
      {LABEL[status]}{status === "local" && note ? `（${note}）` : ""}
    </span>
  );
}
export const syncLabel = (s: SyncStatus) => LABEL[s];
