"use client";
import { findSimilar } from "@/lib/dupcheck";
import { vendorKey } from "@/lib/vendors";

/**
 * 取引先名の入力のまわり（日計表・経理管理の「取引先を登録・追加」で共通）。
 * - 取引先一覧の名前を候補に出す（datalist）
 * - 入力欄の下に「✓ 取引先一覧にあります」／「取引先一覧では『○○』です（そろえる）」／「取引先一覧にない取引先です」
 * - 一覧にない名前で登録しようとしたとき、一覧に近い名前があれば知らせて「『○○』を使う」で置きかえられる
 */

/** 取引先一覧にある名前か（表記ゆれ・「株式会社」の有無は同じとみなす） */
export const inVendorList = (name: string, names: string[] | null) => !!names && names.some((x) => vendorKey(x) === vendorKey(name));
/** 一覧にない名前のとき、一覧の近い名前（最大5件）。一覧にあれば空 */
export const nearVendors = (name: string, names: string[] | null) => (!names || !name.trim() || inVendorList(name, names) ? [] : findSimilar(name.trim(), names, (x) => x).slice(0, 5));

/** 候補（datalist）と、入力欄の下の案内 */
export function VendorNameHint({ name, names, listId, act, onPick, newNote }: { name: string; names: string[] | null; listId: string; act: string; onPick: (n: string) => void; newNote?: string }) {
  const t = name.trim(), same = t && names ? names.find((x) => vendorKey(x) === vendorKey(t)) : undefined;
  return <>
    {names && <datalist id={listId}>{names.map((x) => <option key={x} value={x} />)}</datalist>}
    {names && t && (same === t ? <span className="vreg ok">✓ 取引先一覧にあります</span>
      : same ? <span className="vreg">取引先一覧では「{same}」です。<button type="button" className="linkbtn" onClick={() => onPick(same)}>「{same}」にそろえる</button></span>
        : <span className="vreg new">取引先一覧にない取引先です（このまま{act}できます{newNote ? `。${newNote}` : ""}）</span>)}
  </>;
}

/** 一覧にない名前で登録しようとしたときの、近い名前の警告と「『○○』を使う」 */
export function VendorNearWarn({ near, act, onPick }: { near: string[] | null; act: string; onPick: (n: string) => void }) {
  if (!near?.length) return null;
  return (
    <div className="warn vreg-warn">
      取引先一覧に近い名前の取引先があります。同じ取引先なら、一覧の名前を使ってください。別の取引先なら、もう一度「{act}」を押すと、一覧にない取引先として{act}します。
      <div className="vreg-pick">{near.map((x) => <button key={x} type="button" onClick={() => onPick(x)}>「{x}」を使う</button>)}</div>
    </div>
  );
}
