/**
 * 業者一覧（本部・会社共通）：業者名・担当者・電話番号・備考。画面とサーバーで共通の定義と入力の確認。
 */
/** auto：日計表に入力があって自動で追加した取引先（src：どの店舗・月・分類から。done：経理担当者が情報を入れて保存した） */
export type VendorAuto = { src: string; at: number; done?: boolean };
export type VendorRec = { id: string; name: string; contact: string; phone: string; note: string; createdAt: number; updatedAt: number; auto?: VendorAuto };
/** 自動で追加して、まだ経理担当者が情報を入れていない取引先 */
export const vendorPending = (v: Pick<VendorRec, "auto">) => !!v.auto && !v.auto.done;
/** 足りない情報（担当者・電話番号） */
export const vendorMissing = (v: Pick<VendorRec, "contact" | "phone">) => [!v.contact.trim() && "担当者", !v.phone.trim() && "電話番号"].filter(Boolean) as string[];
export type VendorInput = Pick<VendorRec, "name" | "contact" | "phone" | "note">;
export const VENDOR_MAX = 1000;
export const VENDOR_LIMITS = { name: 60, contact: 40, phone: 30, note: 500 } as const;

/** 比べるための業者名（全角半角・大文字小文字・空白・「株式会社」などの違いを無視） */
export const vendorKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)/g, "").replace(/[\s　・･]/g, "");

/** 電話番号を整える（全角→半角、ハイフンのような記号は「-」にそろえる）。使える文字：数字・+・-・()・空白 */
export function normPhone(s: string) {
  return s.normalize("NFKC").replace(/[‐‑‒–—―ー−]/g, "-").replace(/\s+/g, " ").trim();
}
export const phoneOk = (s: string) => !s || (/^[0-9+\-() ]+$/.test(s) && (s.match(/\d/g)?.length ?? 0) >= 4 && (s.match(/\d/g)?.length ?? 0) <= 15);
/** 電話をかけるリンク用（数字と + だけ） */
export const telHref = (s: string) => "tel:" + s.replace(/[^0-9+]/g, "");

export function checkVendor(b: Record<string, unknown> | null): { ok: true; value: VendorInput } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const str = (k: keyof typeof VENDOR_LIMITS) => {
    const v = typeof b?.[k] === "string" ? (b[k] as string).replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim() : "";
    if (v.length > VENDOR_LIMITS[k]) e[k] = `${VENDOR_LIMITS[k]}文字までにしてください。`;
    return v;
  };
  const name = str("name"), contact = str("contact"), note = str("note"), phone = normPhone(str("phone"));
  if (!name) e.name = "取引先名を入力してください。";
  if (!e.phone && !phoneOk(phone)) e.phone = "電話番号は数字・ハイフン・＋・かっこで入力してください（数字4〜15桁）。";
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: { name, contact, phone, note } };
}

/**
 * 食材管理で使っているのに、業者一覧（取引先一覧）にない業者名（使用中の食材だけ）。n はその業者の品目数。
 * 本部ダッシュボードの「要対応」に出し、業者一覧に登録すると消える
 */
export function unregisteredVendors(ings: { vendor: string; active: boolean }[], vendors: { name: string }[]): { name: string; n: number }[] {
  const have = new Set(vendors.map((v) => vendorKey(v.name)));
  const m = new Map<string, { name: string; n: number }>();
  for (const g of ings) {
    const name = g.vendor.trim();
    if (!g.active || !name || have.has(vendorKey(name))) continue;
    const k = vendorKey(name), cur = m.get(k);
    if (cur) cur.n++; else m.set(k, { name, n: 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "ja"));
}
